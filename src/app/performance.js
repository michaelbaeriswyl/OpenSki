// One page contributes at most one startup outcome, one graphics loss and
// one ten-second sample. No frame history, device details or exact timings.
export function samplePerformance(report) {
  let loading = true, lost = false;
  let last = null, elapsed = 0, frames = 0, stalls = 0;
  return {
    preview() {
      if (!loading) return;
      loading = false;
      const ms = performance.now();
      report('perf:load:' + (ms < 2000 ? 0 : ms < 4000 ? 1 : ms < 8000 ? 2 : ms < 15000 ? 3 : 4));
    },
    skipPreview() { loading = false },
    failed() {
      if (!loading) return;
      loading = false;
      report('perf:failed');
    },
    graphicsLost() {
      if (lost) return;
      lost = true;
      loading = false;
      report('perf:lost');
    },
    // The next active frame starts a fresh interval after a pause or tab switch.
    pause() { last = null },
    frame(now) {
      if (elapsed >= 10000) return;
      if (last !== null && now > last) {
        const dt = now - last;
        frames++;
        elapsed += dt;
        if (dt > 100) stalls++;
        if (elapsed >= 10000) {
          const fps = frames * 1000 / elapsed;
          const rate = fps < 20 ? 0 : fps < 30 ? 1 : fps < 45 ? 2 : fps < 55 ? 3 : 4;
          const severity = stalls === 0 ? 0 : stalls === 1 ? 1 : stalls < 5 ? 2 : 3;
          report('perf:frames:' + rate + ':' + severity);
        }
      }
      last = now;
    }
  };
}
