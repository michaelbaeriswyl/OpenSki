import { allowsCounts, watchCounts } from '../app/count.js';
import { grace } from './rules.js';

// Credentials live in this tab. Only the invitation goes into a link.
// Reconnect with a personal seat key, never by joining a second time.
export function connect(request, events) {
  let socket, seat, closed = false, timeout, retry, lastPong;
  let deadline = 0, offset = 0, best = Infinity;
  const now = () => performance.now() + offset;

  function send(message) {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    // Drop replaceable positions early so draining the queue won't flood the
    // room. Keep space for loaded, recover and reset acknowledgements. The
    // socket preserves their order and a new connection uses a fresh snapshot.
    if (message.type === 'move' && socket.bufferedAmount >= 2048) return false;
    if (socket.bufferedAmount >= 9216) {
      if (!closed) disconnected();
      return false;
    }
    socket.send(JSON.stringify(message));
    return true;
  }
  // Withdrawing applies to this seat through reconnects and rematches.
  // A later opt-in takes effect on a new seat only.
  let excluded = false, receipt;
  const stopWatching = watchCounts(() => {
    if (!excluded && !allowsCounts()) {
      excluded = true;
      send({ type: 'exclude' });
    }
  });
  function close() {
    stopWatching();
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
    receipt = undefined;
    socket = new WebSocket(url);
    lastPong = performance.now();
    timeout = setTimeout(disconnected, 8000);
    socket.onopen = () => {
      excluded ||= !allowsCounts();
      send({ type: 'join', ...(seat ? { resume: seat.resume } : request), count: !excluded });
      send({ type: 'ping', stamp: performance.now() });
    };
    socket.onmessage = e => {
      if (closed) return;
      const received = performance.now();
      const data = JSON.parse(e.data);
      if (data.type === 'seat') {
        clearTimeout(timeout);
        deadline = 0;
        best = Infinity;
        offset = data.now - received;
        seat = data;
      } else if (data.type === 'pong') {
        receipt = data.receipt;
        lastPong = received;
        const rtt = received - data.stamp;
        if (rtt < best) {
          offset = data.now - received + rtt / 2;
          best = rtt;
        }
      } else if (seat) events.message(data, seat);
    };
    socket.onclose = disconnected;
  }
  function disconnected(e = {}) {
    clearTimeout(timeout);
    if (closed) return;
    // A stalled write can also delay the close handshake. Detach the old
    // socket before resuming the seat so late frames cannot affect the race.
    socket.onopen = socket.onmessage = socket.onclose = null;
    socket.close();
    socket = null;
    if (!deadline) deadline = performance.now() + grace;
    if (!seat || e.code === 4001 || performance.now() >= deadline) {
      close();
      events.error(e.code === 4001 && e.reason || 'Couldn’t connect');
    } else {
      events.reconnecting();
      retry = setTimeout(open, 650);
    }
  }
  const pulse = setInterval(() => {
    // Incoming race frames alone cannot prove our messages reach the room.
    if (!socket) return;
    if (performance.now() - lastPong > 10000) disconnected();
    else send({ type: 'ping', stamp: performance.now(), receipt });
  }, 3000);
  open();
  return { send, close, now };
}
