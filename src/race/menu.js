import { jackets } from '../athletes/outfit.js';
import { setupCounts } from '../app/count.js';
import { mountain, pisteLayer } from '../world/region.js';
import { courses, pointAt } from './course.js';
import { colors } from '../world/pistes.js';
import { riderMotion } from './motion.js';
import { finishWindow, inviteHash, parseInvite, rank, validKey } from './rules.js';
import { connect } from './connection.js';

const el = id => document.getElementById(id);
const color = id => '#' + jackets[id][0].toString(16).padStart(6, '0');
const sportName = sport => sport === 'ski' ? 'Ski' : 'Snowboard';
const time = ms => {
  const cs = Math.round(ms / 10);
  return Math.floor(cs / 6000) + ':' + ((cs % 6000) / 100).toFixed(2).padStart(5, '0');
};

function remaining(ms) {
  return Math.max(0, Math.ceil(ms / 1000)) + 's left';
}

function node(tag, text, className) {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (className) n.className = className;
  return n;
}
function button(text, action, primary = false) {
  const b = node('button', text, primary ? 'go' : '');
  b.onclick = action;
  return b;
}
function dot(id) {
  const n = node('i');
  n.style.backgroundColor = color(id);
  return n;
}

// Reuse the solo map only when the host opens the picker. All four thumbnails
// share north, scale and finish position so riders can compare the courses.
function courseMaps(courses, relief) {
  const segments = courses.flatMap(course => course.segments);
  const xs = segments.map(s => s.x), zs = segments.map(s => s.z);
  const left = Math.min(...xs), top = Math.min(...zs);
  const w = Math.max(...xs) - left, h = Math.max(...zs) - top;
  const scale = Math.min(48 / w, 34 / h);
  return courses.map(course => {
    const canvas = node('canvas');
    canvas.width = 180;
    canvas.height = 132;
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d');
    function draw() {
      ctx.setTransform(3, 0, 0, 3, 0, 0);
      ctx.translate(30 - (left + w / 2) * scale, 22 - (top + h / 2) * scale);
      ctx.scale(scale, scale);
      ctx.drawImage(relief, 0, 0, 6000, 6000);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const points = [pointAt(course, course.start),
        ...course.segments.filter(s => s.at > course.start && s.at < course.finish),
        pointAt(course, course.finish)];
      ctx.beginPath();
      for (const p of points) ctx.lineTo(p.x, p.z);
      ctx.strokeStyle = 'white';
      ctx.lineWidth = 4 / scale;
      ctx.stroke();
      ctx.lineWidth = 2.3 / scale;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1], b = points[i];
        ctx.strokeStyle = colors[a.grade];
        ctx.beginPath();
        ctx.moveTo(a.x, a.z);
        ctx.lineTo(b.x, b.z);
        ctx.stroke();
      }
    }
    if (relief.naturalWidth) draw();
    else relief.addEventListener('load', draw, { once: true });
    return canvas;
  });
}

const sport = () => document.querySelector('[data-sport][aria-pressed=true]').dataset.sport;

// Reserve both actions before downloading terrain so the card stays put.
export function raceAction(solo) {
  const raceButton = node('button', 'Ride with Friends');
  raceButton.disabled = true;
  const row = node('div', '', 'startActions');
  solo.before(row);
  row.append(solo, raceButton);
  function sports() { raceButton.hidden = !['ski', 'board'].includes(sport()); }
  el('sports').addEventListener('click', sports);
  sports();
  return raceButton;
}

export function raceMenu(game, routeIds, relief, raceButton) {
  const coursesById = courses(pisteLayer.runs, routeIds);
  const dialog = node('dialog'), title = node('h2'), info = node('p');
  const body = node('div', '', 'raceBody'), actions = node('div', '', 'raceActions');
  const note = node('p', '', 'raceNote');
  note.setAttribute('role', 'status');
  dialog.id = 'race';
  title.id = 'raceTitle';
  info.id = 'raceInfo';
  dialog.setAttribute('aria-labelledby', 'raceTitle');
  const cancel = button('×', () => dismiss());
  cancel.setAttribute('aria-label', 'Close');
  dialog.append(cancel, title, info, body, note, actions);
  const cue = node('div');
  cue.id = 'raceCue';
  cue.setAttribute('role', 'status');
  const position = node('b');
  position.id = 'place';
  el('tools').append(position);
  document.body.append(dialog, cue);
  new ResizeObserver(game.invalidate).observe(dialog);

  let link, seat, room, self, active, seq = 0, next = 0, disconnected = false;
  let finishTimer, stopCounts, managing;
  let selected = 0, name = '', running = false;
  const send = (type, extra) => link?.send({ type, round: room.round, ...extra });
  raceButton.onclick = () => setup();
  raceButton.disabled = false;

  function show(heading, subhead, content, buttons) {
    clearInterval(finishTimer);
    stopCounts?.();
    stopCounts = null;
    title.textContent = heading;
    info.textContent = subhead;
    body.replaceChildren(...content);
    actions.replaceChildren(...buttons);
    note.textContent = '';
    if (!dialog.open) dialog.showModal();
    document.body.classList.add('raceOpen');
  }
  function hide() {
    clearInterval(finishTimer);
    stopCounts?.();
    stopCounts = null;
    managing = null;
    dialog.close();
    document.body.classList.remove('raceOpen');
  }
  function racing(enabled) {
    document.body.toggleAttribute('data-racing', enabled);
    el('miniButton').disabled = enabled;
    el('miniButton').title = enabled ? 'Race positions' : 'Map (M)';
    el('miniButton').setAttribute('aria-label', enabled ? 'Race positions' : 'Open run map');
  }
  function exit() {
    clearTimeout(expiresTimer);
    link?.close();
    link = room = active = self = seat = null;
    disconnected = running = false;
    hide();
    racing(false);
    cue.textContent = position.textContent = '';
    game.home();
  }
  function dismiss() {
    if (managing) return managing === 'menu' ? lobby() : manage();
    if (active && !disconnected && room.phase === 'running' && self.time == null) hide();
    else exit();
  }
  dialog.oncancel = e => { e.preventDefault(); dismiss(); };

  let maps;
  function picker() {
    maps ??= courseMaps(coursesById, relief);
    const group = node('fieldset', '', 'coursePicker');
    group.append(node('legend', 'Choose a run'));
    for (const [index, course] of coursesById.entries()) {
      const label = node('label'), input = node('input');
      input.type = 'radio';
      input.name = 'course';
      input.value = String(index);
      input.checked = index === selected;
      input.onchange = () => { selected = index; };
      const km = ((course.finish - course.start) / 1000).toFixed(2);
      label.append(maps[index], node('span', course.name), node('small', km + ' km'), input);
      group.append(label);
    }
    return group;
  }
  function setup(invite) {
    const input = node('input');
    input.id = 'riderName';
    input.maxLength = 12;
    input.value = name;
    input.autocomplete = 'off';
    const jacket = document.querySelector('input[name=jacket]:checked').value;
    const field = node('div', '', 'riderField');
    const label = node('label', 'Your name ');
    label.htmlFor = input.id;
    label.append(node('small', '(optional)'));
    const entry = node('div', '', 'raceName');
    entry.append(dot(jacket), input);
    field.append(label, entry);
    const submit = button(invite ? 'Join race' : 'Create race', () => {
      name = input.value.trim();
      const request = invite ?? { sport: sport(), route: selected, hour: el('hour').valueAsNumber };
      show('Connecting…', '', [], [button('Cancel', exit)]);
      link = connect({ ...request, color: jacket, name }, { message, error, reconnecting });
    }, true);
    input.onkeydown = e => { if (e.key === 'Enter') submit.click(); };
    show(invite ? 'Join friends' : 'Ride with Friends',
      mountain.name + ' · ' + (invite ? 'Up to 8 riders' : sportName(sport()) + ' · Up to 8 riders'),
      invite ? [field] : [picker(), field], [submit]);
  }

  async function share() {
    const code = room.code;
    const url = location.origin + location.pathname + inviteHash(seat.room, code, room.compact);
    const expiry = new Date(Date.now() + room.expires - link.now()).toLocaleTimeString([], {
      hour: '2-digit', minute: '2-digit', timeZoneName: 'short'
    });
    const text = 'Race me down ' + coursesById[room.route].name + ' in OpenSki!\nJoin by ' + expiry + '.';
    const message = text + '\n' + url;
    try {
      if (navigator.share) {
        // Some share targets drop the invitation when the URL is a separate item.
        await navigator.share({ text: message });
        return;
      }
      await navigator.clipboard.writeText(message);
      if (room?.code !== code || managing) return;
      note.textContent = 'Link copied · Valid until ' + expiry;
    } catch (err) {
      if (err.name === 'AbortError' || room?.code !== code || managing) return;
      const field = node('textarea');
      field.value = message;
      field.readOnly = true;
      field.setAttribute('aria-label', 'Race invitation');
      note.replaceChildren(field);
      field.select();
    }
  }
  function list(results = false) {
    const grid = node('ul', '', results ? 'standings' : 'riders');
    for (const p of results ? rank(room.players) : room.players) {
      const row = node('li'), who = node('b', p.name);
      if (p.id === seat.id) who.append(node('small', ' you'));
      const status = results ? (p.time != null ? time(p.time) : p.out ? 'Didn’t finish' : p.offline ? 'Reconnecting…' : 'Racing…') :
        p.offline ? 'Reconnecting…' : p.ready ? '✓ Ready' : 'Waiting';
      if (results) row.append(node('span', p.time == null ? '–' : String(p.place)));
      row.append(dot(p.id), who, node('span', status, p.ready && !p.offline && !results ? 'ready' : ''));
      grid.append(row);
    }
    return grid;
  }
  let expiresTimer;
  function manage(target = 'menu') {
    clearTimeout(expiresTimer);
    const rider = room.players.find(p => p.rider === target && !p.host);
    const valid = room.code && room.expires > link.now();
    if (rider || target === 'link' && valid) {
      // Other riders can change readiness while the host is confirming.
      if (managing === target) return;
      managing = target;
      const back = button('Cancel', () => manage(), true);
      back.setAttribute('aria-describedby', 'raceTitle raceInfo');
      const confirm = button(rider ? 'Remove' : 'Revoke link', () => {
        confirm.disabled = true;
        if (rider) send('remove', { rider: rider.rider });
        else send('revoke');
      });
      show(rider ? 'Remove ' + rider.name + '?' : 'Revoke invite link?',
        rider ? 'They’ll lose their place. The current invite link will stop working for everyone.' :
          'The link will stop working. Riders already here keep their places.', [], [back, confirm]);
      back.focus();
      return;
    }
    const focus = document.activeElement?.id;
    const scroll = body.querySelector('.manageRiders')?.scrollTop;
    managing = 'menu';
    const grid = node('ul', '', 'manageRiders');
    for (const p of room.players) {
      if (p.host) continue;
      const row = node('li');
      const remove = button('Remove', () => manage(p.rider));
      remove.id = 'remove-' + p.rider;
      remove.setAttribute('aria-label', 'Remove ' + p.name);
      row.append(dot(p.id), node('b', p.name), remove);
      grid.append(row);
    }
    const done = button('Done', lobby, true);
    done.setAttribute('aria-describedby', 'raceTitle raceInfo');
    const invite = button(valid ? 'Revoke link' : 'New link', () => valid ? manage('link') : send('renew'));
    invite.id = 'manageInvite';
    invite.setAttribute('aria-describedby', 'raceInfo');
    show('Manage race', valid ? 'Invite link active' : 'No active invite link',
      grid.childElementCount ? [grid] : [], [done, invite]);
    if (valid) expiresTimer = setTimeout(() => manage(), room.expires - link.now());
    if (scroll) grid.scrollTop = scroll;
    (el(focus) || done).focus();
  }
  function lobby() {
    const returning = managing;
    managing = null;
    clearTimeout(expiresTimer);
    const n = room.players.length;
    const ready = room.players.filter(p => p.ready && !p.offline).length;
    const buttons = [];
    if (!self.ready || !self.host) {
      buttons.push(button(self.ready ? 'Not ready' : 'Ready', () => send('ready', { ready: !self.ready }), !self.ready));
    } else {
      const start = button('Start race', () => send('start'), true);
      start.disabled = ready < n || n < 2;
      buttons.push(start);
    }
    if (self.host && n < 8) {
      const invite = button(room.code && link.now() < room.expires ? 'Invite' : 'New link', () => {
        if (!room.code || link.now() >= room.expires) send('renew');
        else share();
      });
      invite.id = 'invite';
      buttons.push(invite);
    }
    if (self.host) buttons.push(button('Manage', () => manage()));
    show(coursesById[room.route].name, mountain.name + ' · ' + sportName(room.sport) +
      ' · ' + ready + ' of ' + n + ' ready', [list()], buttons);
    if (returning) buttons.at(-1).focus();
    if (el('invite') && room.code) {
      const invite = el('invite');
      expiresTimer = setTimeout(() => { invite.textContent = 'New link'; }, Math.max(0, room.expires - link.now()));
    }
    if (!self.host && self.ready) note.textContent = 'Waiting for the host';
  }
  function results() {
    const done = room.phase === 'results';
    const content = [list(true)], buttons = [];
    if (self.host && done) {
      content.push(picker());
      buttons.push(button('Race again', () => send('again', { route: selected }), true));
    }
    buttons.push(button('Leave', exit));
    show(done ? 'Results' : 'Finished', coursesById[room.route].name, content, buttons);
    if (!done) {
      const update = () => { note.textContent = 'Waiting for the others · ' + remaining(room.ends - link.now()); };
      update();
      finishTimer = setInterval(update, 1000);
    } else if (!self.host) note.textContent = 'Waiting for the host';
  }
  function reconnecting() {
    disconnected = true;
    clearTimeout(expiresTimer);
    managing = null;
    game.freeze();
    show('Reconnecting…', 'Saving your place for 15 seconds.', [], [button('Leave', exit)]);
  }
  function error(text) {
    exit();
    const tip = text === 'Daily race limit reached' ? 'Try again after midnight UTC or ride solo.' :
      text === 'Graphics unavailable' ? 'Use a browser with WebGL 2 enabled.' : 'Ask the host for a new link or ride solo.';
    show(text, tip, [], [button('Back to start', exit, true)]);
  }
  function message(data, identity) {
    if (data.type === 'notice') {
      note.textContent = data.text === 'Daily race limit reached' ? 'Daily race limit reached. Try again after midnight UTC.' : data.text;
      return;
    }
    if (data.type === 'reset') {
      if (!active || room.phase !== 'running' || self.time != null) return;
      game.reset(data.pose);
      send('ack', { generation: data.generation });
      return;
    }
    if (data.type === 'frame') {
      if (!active) return;
      for (const [id, progress, x, z, heading, air, v, edge, at, tuck = 0, pole = 0, stroke = 0, brake = 0] of data.riders) {
        const p = active.players.find(other => other.id === id);
        if (!p) continue;
        p.progress = progress;
        active.motion.get(id)?.push(at, { x, z, heading, air, v, edge, tuck, pole, stroke, brake });
      }
      const order = rank(active.players);
      position.textContent = order.find(p => p.id === seat.id).place + '/' + order.length;
      return;
    }
    if (data.type !== 'room') return;
    room = data;
    seat = identity;
    self = room.players.find(p => p.id === seat.id);
    if (!self) return error('Race ended');
    const resumed = disconnected;
    disconnected = false;
    if (room.phase === 'lobby') {
      if (active || resumed) {
        active = null;
        cue.textContent = position.textContent = '';
        racing(false);
        game.home();
      }
      selected = room.route;
      if (managing && self.host) manage(managing);
      else lobby();
    } else {
      if (active) active.players = room.players;
      if (room.phase === 'results' || self.time != null) {
        game.freeze();
        cue.textContent = '';
        results();
      } else if (!active || resumed) {
        hide();
        const motion = new Map();
        for (const p of room.players) if (p.id !== seat.id) motion.set(p.id, riderMotion(p.pose));
        active = { ...room, id: seat.id, course: coursesById[room.route], motion };
        racing(true);
        running = false;
        next = 0;
        try { game.launch(active, self.pose); }
        catch { return error('Graphics unavailable'); }
        if (room.phase === 'loading') send('loaded');
      }
    }
  }
  function pause() {
    if (!active || disconnected || room.phase !== 'running' || self.time != null) return;
    const label = node('label', '', 'raceCounts'), box = node('input');
    label.hidden = true;
    box.type = 'checkbox';
    label.append(box, 'Exclude this browser from counts');
    show('Leave race?', 'The clock keeps running.', [label], [button('Keep racing', hide, true), button('Leave', exit)]);
    stopCounts = setupCounts(box);
    game.release();
  }
  function tick(s, clock) {
    if (!active) return true;
    if (room.phase === 'loading') {
      cue.classList.remove('remaining');
      if (cue.textContent !== 'Ready') cue.textContent = 'Ready';
      return false;
    }
    const elapsed = link.now() - room.go;
    for (const p of active.players) {
      const track = active.motion.get(p.id);
      if (track) p.pose = track.sample(elapsed);
    }
    const left = room.ends - room.go - elapsed;
    const text = elapsed < 0 ? String(Math.min(3, Math.ceil(-elapsed / 1000))) :
      elapsed < 650 ? 'Go!' : left <= finishWindow ? remaining(left) : '';
    if (cue.textContent !== text) {
      cue.classList.toggle('remaining', left <= finishWindow);
      cue.textContent = text;
    }
    if (!running) clock.reset(performance.now());
    running = elapsed >= 0;
    if (running && elapsed >= next) {
      next = elapsed + 95;
      const { x, z, v, heading, air, edge, tuck, pole, stroke, brake } = s;
      send('move', { x, z, v, heading, air, edge, tuck, pole, stroke, brake, seq: seq++ });
    }
    return running;
  }
  function recover() {
    send('recover');
    game.freeze();
  }
  function map(ctx) {
    if (!active) return;
    for (const p of active.players) {
      if (p.id === seat.id || p.offline || p.out || p.time != null) continue;
      ctx.beginPath();
      ctx.arc(p.pose.x, p.pose.z, 17, 0, 2 * Math.PI);
      ctx.fillStyle = color(p.id);
      ctx.fill();
      ctx.strokeStyle = 'white';
      ctx.stroke();
    }
  }
  // Other page fragments must not open a race dialog over the solo menu.
  const hash = location.hash;
  if (hash.startsWith('#race=') || validKey(hash.slice(1).split('.', 1)[0])) {
    history.replaceState(null, '', location.pathname + location.search);
    parseInvite(hash).then(match => {
      if (match) setup(match);
      else error('Invalid link');
    }, () => error('Invalid link'));
  }
  return { get active() { return active; }, get open() { return dialog.open; }, pause, tick, map, recover, close() { if (active || dialog.open) exit(); } };
}
