const production = ['https://openski.dev', 'https://www.openski.dev'];
const exclude = 'openski.exclude';
const tabKey = 'openski.play';
const windowMs = 30 * 60 * 1000;
const sources = ['github','linkedin','instagram','facebook','reddit','youtube','x','search','signal','whatsapp','email'];
let tab = {};
let skipPage = false;

function source() {
  const tag = new URLSearchParams(location.search).get('utm_source')?.toLowerCase();
  if (sources.includes(tag)) return tag;
  if (!document.referrer) return;
  const url = new URL(document.referrer);
  if (production.includes(url.origin)) return;
  const host = url.hostname;
  const from = domain => host === domain || host.endsWith('.' + domain);
  if (from('t.co') || from('twitter.com')) return 'x';
  if (from('lnkd.in')) return 'linkedin';
  if (from('youtu.be')) return 'youtube';
  if (from('bing.com') || from('duckduckgo.com') || /^(www\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host)) return 'search';
  return sources.find(name => from(name + '.com')) || 'other';
}

// Only a time, a source category and a started flag live in this tab.
// No random ID, full URL or browser history leaves the browser.
function classify(event) {
  const now = Date.now();
  try { tab = JSON.parse(sessionStorage.getItem(tabKey)) || tab } catch {}
  if (!(tab.last <= now && now - tab.last < windowMs)) tab = {};
  const entry = event === 'home' || event === 'play';
  if (!tab.started && entry) tab.source = source() || tab.source;
  let body = event;
  if (!entry && event !== 'copy') {
    const first = [...sources,'other'].includes(tab.source) ? tab.source : 'direct';
    body += ':' + (tab.started ? 'again' : first);
    tab.started = true;
  }
  tab.last = now;
  try { sessionStorage.setItem(tabKey, JSON.stringify(tab)) } catch {}
  return body;
}

// Storage events only reach other documents. Notify the current page too.
const preference = 'openski-counts-change';
export function watchCounts(sync) {
  const events = ['storage', 'pageshow', preference];
  for (const event of events) globalThis.addEventListener?.(event, sync);
  return () => {
    for (const event of events) globalThis.removeEventListener?.(event, sync);
  };
}

export function setupCounts(box) {
  if (location.protocol !== 'https:') return () => {};
  box.parentElement.hidden = false;
  function unavailable() {
    skipPage = true;
    box.checked = box.disabled = true;
    const note = document.createElement('p');
    note.setAttribute('role', 'alert');
    note.textContent = 'Counts are off on this page. This browser could not save your preference for other pages.';
    box.parentElement.after(note);
  }
  function sync() {
    if (skipPage) return;
    try { box.checked = localStorage.getItem(exclude) === '1' }
    catch { unavailable() }
  }
  sync();
  const stop = watchCounts(sync);
  function change() {
    try {
      if (box.checked) localStorage.setItem(exclude, '1');
      else localStorage.removeItem(exclude);
      if ((localStorage.getItem(exclude) === '1') !== box.checked) unavailable();
    } catch { unavailable() }
    tab = {};
    try { sessionStorage.removeItem(tabKey) } catch {}
    globalThis.dispatchEvent(new Event(preference));
  }
  box.addEventListener('change', change);
  return () => {
    stop();
    box.removeEventListener('change', change);
  };
}

export function allowsCounts() {
  try {
    return navigator.onLine && !navigator.globalPrivacyControl &&
      !['1', 'yes'].includes(navigator.doNotTrack) && !skipPage && localStorage.getItem(exclude) !== '1';
  } catch { return false; }
}

export async function count(event) {
  try {
    if (!production.includes(location.origin)) return;
    if (!allowsCounts()) return;
    if (!['home','play','copy','ski','board','flight','speed'].includes(event)) return;
    await fetch('/_counts', {
      method:'POST', body:classify(event), mode:'same-origin', redirect:'error',
      credentials:'omit', referrer:'', referrerPolicy:'same-origin', keepalive:true
    });
  } catch {
    // Counts are optional. Do not retry or interrupt play.
  }
}
