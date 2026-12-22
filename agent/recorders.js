"use strict";

const observeRenders = require("./renders");
const observeNetwork = require("./network");
const errors = require("./errors");
const sockets = require("./sockets");

// Keep timers and hooks independent. Editing a URL filter must not replace the
// global fetch wrapper, reset frame sampling or lose an in-flight transition.
module.exports = function recorders(
  options,
  emit,
  captureError,
  time,
  heap,
  session,
  startTime,
) {
  const active = new Map();
  const renders = { ids: new WeakMap(), commit: 0, instance: 0 };
  let started = false;

  function samples() {
    if (!globalThis.requestAnimationFrame) return;
    let raf,
      last,
      frames = 0,
      running = true;
    function frame() {
      if (!running) return;
      const t = time();
      if (!started) {
        started = true;
        let timing;
        try {
          timing = globalThis.performance?.rnStartupTiming;
        } catch {}
        if (
          Number.isFinite(timing?.endTime) &&
          Number.isFinite(timing?.startTime) &&
          timing.endTime > timing.startTime
        ) {
          emit({
            type: "startup",
            kind: "RN startup",
            ms: timing.endTime - timing.startTime,
          });
        } else {
          emit({
            type: "startup",
            kind: "Agent to first RAF",
            ms: t - startTime,
          });
        }
      }
      if (last == null) last = t;
      else {
        frames++;
        if (t - last >= 1000) {
          if (t - last < 5000)
            emit({
              type: "sample",
              memory: heap(),
              fps: (1000 * frames) / (t - last),
            });
          frames = 0;
          last = t;
        }
      }
      raf = globalThis.requestAnimationFrame(frame);
    }
    raf = globalThis.requestAnimationFrame(frame);
    return () => {
      running = false;
      globalThis.cancelAnimationFrame?.(raf);
    };
  }

  function thread() {
    let previous = time(),
      lastSignal = -Infinity;
    const monitor = setInterval(() => {
      const now = time(),
        lag = now - previous - 100;
      previous = now;
      const at =
        lag >= 50 && lag < 5000
          ? emit(
              {
                type: "metric",
                plugin: "JS thread",
                name: "Event loop delay",
                value: lag,
                unit: "ms",
              },
              now,
            )
          : undefined;
      // The desktop CPU sampler and timer metric need the same clock reading.
      try {
        const signal = globalThis.__pulseRNCPU;
        if (
          typeof signal === "function" &&
          (at != null || now - lastSignal >= 1500)
        ) {
          lastSignal = now;
          signal(
            JSON.stringify({
              id: session.id,
              now,
              at,
              ms: at == null ? undefined : lag,
            }),
          );
        }
      } catch {
        // Detaching the debugger must not affect the timer.
      }
    }, 100);
    return () => clearInterval(monitor);
  }

  const install = {
    network: () => observeNetwork(emit, time, options),
    sockets: () => sockets(emit, options),
    errors: () => errors.observe(captureError),
    renders: () =>
      observeRenders(
        emit,
        (name) => options.include(name),
        (name) =>
          options.mode === "profile" &&
          (!options.profileComponent || options.profileComponent(name)),
        renders,
      ),
    samples,
    thread,
  };

  function remove(key) {
    const undo = active.get(key);
    active.delete(key);
    try {
      undo?.();
    } catch {}
  }

  function sync() {
    const missing = [];
    for (const [key, start] of Object.entries(install)) {
      if (!options[key]) {
        remove(key);
      } else if (!active.has(key)) {
        try {
          const undo = start();
          if (undo) active.set(key, undo);
        } catch {}
        if (!active.has(key)) missing.push(key);
      }
    }
    return missing;
  }
  return {
    sync,
    stop: () => {
      for (const key of active.keys()) remove(key);
    },
  };
};
