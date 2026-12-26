export const capacity = 8;
export const inviteLife = 600_000;
export const grace = 15_000;
export const raceLimit = 480_000;
export const finishWindow = 60_000;

const key = /^[A-Za-z0-9_-]{16}$/;
function encode(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_');
}
export function raceKey() {
  return encode(crypto.getRandomValues(new Uint8Array(12)));
}

// The first invite doubles as the lookup key. Only its digest goes in socket URLs.
export async function roomForInvite(code) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
  return encode(new Uint8Array(digest, 0, 12));
}
export function validKey(value) {
  return typeof value === 'string' && key.test(value);
}
export function inviteHash(room, code, compact) {
  // Replacement codes must still reach the original room.
  return '#' + (compact ? code : room + '.' + code);
}
export async function parseInvite(hash) {
  if (!hash.startsWith('#')) return;
  const code = hash.slice(1);
  if (validKey(code)) return { room: await roomForInvite(code), code };
  const parts = (hash.startsWith('#race=') ? hash.slice(6) : code).split('.');
  if (parts.length === 2 && parts.every(validKey)) return { room: parts[0], code: parts[1] };
}
export const colors = ['Ember', 'Lagoon', 'Cobalt', 'Berry', 'Alpine', 'Pine', 'Violet', 'Graphite'];

export function rank(players) {
  const sorted = players.slice().sort((a, b) =>
    (a.time ?? Infinity) - (b.time ?? Infinity) ||
    Number(a.out) - Number(b.out) || b.progress - a.progress);
  let place = 0, first = -Infinity;
  return sorted.map((p, i) => {
    // Treat close calls as ties. Compare against the first in each group
    // so a chain of tiny gaps cannot turn into a many-second tie.
    if (p.time == null || p.time - first > 100) {
      place = i + 1;
      first = p.time;
    }
    return { ...p, place };
  });
}
