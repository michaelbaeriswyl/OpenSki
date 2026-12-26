// Reserve before opening a room or rematch. A closed gate never cancels a race.
export async function reserve(env) {
  try {
    const res = await env.COUNTS.getByName('daily').fetch('https://counts.internal/capacity/open', { method: 'POST' });
    if (res.ok && res.headers.has('X-Budget-Day')) return { day: res.headers.get('X-Budget-Day') };
    if (res.status === 429) return { reason: 'Daily race limit reached' };
  } catch { /* Leave solo play available if admission is offline. */ }
  return { reason: 'Racing temporarily unavailable' };
}
