// Windows timers may run several milliseconds late. Schedule against an
// absolute monotonic deadline, so normal timer rounding never accumulates.
// After a stall, send only the latest room snapshot and skip obsolete ones.
export function startClock(callback, {
  period = 100, clock = () => performance.now(), schedule = setTimeout,
  cancel = clearTimeout, unref = false
} = {}) {
  let deadline = clock() + period;
  let handle, active = true;
  function queue(now) {
    handle = schedule(run, Math.max(1, Math.ceil(deadline - now)));
    if (unref) handle.unref();
  }
  function run() {
    if (!active) return;
    callback();
    if (!active) return;
    const now = clock();
    deadline += period;
    // No bursts after laptop sleep or congested event loops.
    if (deadline < now + period * 0.5) deadline = now + period;
    queue(now);
  }
  queue(clock());
  return () => {
    active = false;
    cancel(handle);
  };
}
