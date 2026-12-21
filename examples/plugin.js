// Pass to pulse.use(). No imports from the host or any framework required.
module.exports = function eventLoopDelay({ metric }) {
  const period = 1000;
  let previous = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    const elapsed = now - previous;
    if (elapsed < 5000)
      metric("Event loop", "Timer delay", Math.max(0, elapsed - period), "ms");
    previous = now;
  }, period);
  return () => clearInterval(timer);
};
