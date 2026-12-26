import { allowsCounts } from '../app/count.js';
import { grace } from './rules.js';

// Credentials live in this tab. Only the invitation goes into a link.
// Reconnect with a personal seat key, never by joining a second time.
export function connect(request, events) {
  let socket, seat, closed = false, timeout, retry, lastSeen;
  let deadline = 0, offset = 0, best = Infinity;
  const now = () => performance.now() + offset;

  function send(message) {
    if (socket?.readyState === WebSocket.OPEN && socket.bufferedAmount < 8192) {
      socket.send(JSON.stringify(message));
      return true;
    }
    return false;
  }
  function close() {
    closed = true;
    clearTimeout(timeout);
    clearTimeout(retry);
    clearInterval(pulse);
    send({ type: 'leave' });
    socket?.close();
  }
  function open() {
    const url = new URL('/_race/' + (seat?.room ?? request.room ?? 'new'), location.origin);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    socket = new WebSocket(url);
    lastSeen = performance.now();
    timeout = setTimeout(() => socket.close(), 8000);
    socket.onopen = () => {
      send({ type: 'join', ...(seat ? { resume: seat.resume } : request), count: allowsCounts() });
      send({ type: 'ping', stamp: performance.now() });
    };
    socket.onmessage = e => {
      if (closed) return;
      lastSeen = performance.now();
      const data = JSON.parse(e.data);
      if (data.type === 'seat') {
        clearTimeout(timeout);
        deadline = 0;
        best = Infinity;
        offset = data.now - lastSeen;
        seat = data;
      } else if (data.type === 'pong') {
        const rtt = lastSeen - data.stamp;
        if (rtt < best) {
          offset = data.now - lastSeen + rtt / 2;
          best = rtt;
        }
      } else if (seat) events.message(data, seat);
    };
    socket.onclose = e => {
      clearTimeout(timeout);
      if (closed) return;
      if (!deadline) deadline = performance.now() + grace;
      if (!seat || e.code === 4001 || performance.now() >= deadline) {
        close();
        events.error(e.code === 4001 && e.reason || 'Couldn’t connect');
      } else {
        events.reconnecting();
        retry = setTimeout(open, 650);
      }
    };
  }
  const pulse = setInterval(() => {
    if (performance.now() - lastSeen > 10000) socket.close();
    else send({ type: 'ping', stamp: performance.now() });
  }, 3000);
  open();
  return { send, close, now };
}
