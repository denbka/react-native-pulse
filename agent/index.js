"use strict";
const observeRenders = require("./renders");
const observeNetwork = require("./network");
const errors = require("./errors");
const storage = require("./storage");
const sockets = require("./sockets");
const stores = require("./stores");
const previews = require("./preview");
const { copyValue, text } = require("./serialize");

let current;
const time = () => globalThis.performance?.now?.() ?? Date.now();
const label = (s) =>
  text(s)
    .trim()
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .slice(0, 60) || "Unknown";

function deviceLabel() {
  try {
    if (globalThis.navigator?.product === "ReactNative") {
      const { NativeModules, Platform } = require("react-native");
      const info = NativeModules?.RNDeviceInfo;
      return (
        info?.getDeviceNameSync?.() ||
        Platform.constants.Model ||
        Platform.constants.interfaceIdiom ||
        Platform.OS
      );
    }
  } catch {}
  return "React Native";
}

function start(options = {}) {
  if (current) return current;
  const mode = options.mode || "inspect";
  if (mode === "light")
    options = { renders: false, bodies: false, stateValues: false, ...options };
  const startTime = time();
  const endpoint = (options.endpoint || "http://127.0.0.1:7391").replace(
    /\/$/,
    "",
  );
  const session = {
    id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10),
    build: label(options.build || "Development"),
    device: label(options.device || deviceLabel()),
    source: "rn",
  };
  const transport = globalThis.fetch?.bind(globalThis);
  const preview = previews(endpoint, transport, session.id, () => stopped);
  const headers = {
    "Content-Type": "application/json",
    "X-Pulse-Presence": "1",
  };
  if (preview.enabled) headers["X-Pulse-Inspect"] = preview.version;
  if (
    typeof options.deviceId === "string" &&
    /^[a-zA-Z0-9_-]{1,96}$/.test(options.deviceId)
  )
    headers["X-Pulse-Device"] = options.deviceId;
  let lastContact = 0,
    pinging;
  async function handleReply(response) {
    if (!response.json || (!options.allowMocks && !preview.enabled)) return;
    try {
      const reply = await response.json();
      if (options.allowMocks && Object.hasOwnProperty.call(reply, "mock"))
        mock = reply.mock;
      if (preview.enabled && reply.preview)
        void preview.send(reply.preview).catch(() => {});
    } catch {}
  }
  async function presence(disconnect = false) {
    if (!transport) return;
    const controller = globalThis.AbortController
      ? new AbortController()
      : null;
    const timeout = controller && setTimeout(() => controller.abort(), 1500);
    try {
      const result = await transport(
        endpoint + "/api/v1/presence" + (disconnect ? "/" + session.id : ""),
        {
          method: disconnect ? "DELETE" : "POST",
          headers,
          signal: controller?.signal,
          body: disconnect ? undefined : JSON.stringify(session),
        },
      );
      if (result.ok) {
        lastContact = time();
        if (!disconnect) await handleReply(result);
      }
    } catch {
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }
  let mock = options.mock;
  let stopped = false,
    dropped = 0,
    sending = null,
    scheduled = null,
    retryAt = 0;
  const interval = Math.max(40, options.interval || 75);
  function schedule() {
    if (sending || stopped || (!queue.length && !dropped)) return;
    if (scheduled && queue.length !== 128) return;
    if (scheduled) clearTimeout(scheduled);
    scheduled = setTimeout(
      flush,
      Math.max(retryAt - time(), queue.length >= 128 ? 0 : interval),
    );
  }
  const queue = [],
    cleanup = new Set();
  function register(fn) {
    if (!fn) return () => {};
    cleanup.add(fn);
    return () => {
      if (cleanup.delete(fn)) fn();
    };
  }
  function emit(event, timestamp = time()) {
    if (stopped) return;
    if (queue.length >= 512) {
      dropped++;
      return;
    }
    try {
      if (options.filter && !options.filter(event)) return;
      const at = Math.max(0, Math.round(timestamp - startTime));
      queue.push({
        ...event,
        at,
      });
      if (
        event.type === "network" &&
        options.errors !== false &&
        (!event.status || event.status >= 400)
      ) {
        emit(
          {
            type: "error",
            name: event.status ? "HTTP " + event.status : "Network error",
            message:
              event.method +
              " " +
              event.url +
              (event.response?.failure
                ? "\n" + text(event.response.failure)
                : ""),
            stack: null,
          },
          timestamp,
        );
      }
      schedule();
      return at;
    } catch {
      dropped++;
    }
  }

  async function send() {
    while (queue.length || dropped) {
      if (dropped && queue.length < 512) {
        queue.push({
          at: Math.round(time() - startTime),
          type: "dropped",
          count: dropped,
        });
        dropped = 0;
      }
      // Cap the UTF-8 request even for non-ASCII payloads and keep only one POST in flight.
      const parts = [];
      let length = 0;
      while (queue.length && parts.length < 256) {
        const part = JSON.stringify(queue[0]);
        if (part.length > 65536) {
          queue.shift();
          dropped++;
          continue;
        }
        if (length + part.length > 150000) break;
        length += part.length;
        parts.push(part);
        queue.shift();
      }
      if (!parts.length) continue;
      const controller = globalThis.AbortController
        ? new AbortController()
        : null;
      const timeout = controller && setTimeout(() => controller.abort(), 3000);
      try {
        const response = await transport(endpoint + "/api/v1/events", {
          method: "POST",
          headers,
          signal: controller?.signal,
          body:
            '{"session":' +
            JSON.stringify(session) +
            ',"events":[' +
            parts.join(",") +
            "]}",
        });
        if (!response.ok) throw new Error("Rejected");
        lastContact = time();
        retryAt = 0;
        await handleReply(response);
      } catch {
        retryAt = time() + 1000;
        dropped += parts.length;
        break;
      } finally {
        if (timeout) clearTimeout(timeout);
      }
    }
  }
  function flush() {
    if (scheduled) clearTimeout(scheduled);
    scheduled = null;
    if (!sending)
      sending = send().finally(() => {
        sending = null;
        schedule();
      });
    return sending;
  }

  const captureError = (err, source) => {
    errors.capture(emit, err, source);
    if (source === "Fatal JS error") void flush();
  };
  function state(plugin, name, changes) {
    if (stopped || queue.length >= 512) {
      dropped++;
      return;
    }
    emit({
      type: "state",
      plugin: label(plugin),
      name: label(name),
      changes:
        options.stateValues === false
          ? Object.keys(changes || {})
          : copyValue(changes),
    });
  }
  function screen(name, ms) {
    if (Number.isFinite(ms) && ms >= 0)
      emit({ type: "screen", name: label(name), ms });
  }
  function startScreen(name) {
    const began = time();
    let done = false;
    return () => {
      if (!done) screen(name, time() - began);
      done = true;
    };
  }
  function heap() {
    if (options.memory === false) return null;
    try {
      const used = globalThis.performance?.memory?.usedJSHeapSize;
      if (Number.isFinite(used) && used >= 0) return used / 1048576;
      const hermes =
        globalThis.HermesInternal?.getInstrumentedStats?.()
          ?.hermes_allocatedBytes;
      if (Number.isFinite(hermes) && hermes >= 0) return hermes / 1048576;
    } catch {}
    return null;
  }
  const tracked = new Map();
  function checkpoint(name) {
    if (stopped) return;
    const memory = heap();
    if (memory != null) api.metric("Heap checkpoint", name, memory, "MiB");
    for (const [key, count] of tracked)
      api.metric("Open resources", key, count, "count");
  }
  const transitions = new Map();
  const screenListeners = ({ route }) => ({
    transitionStart: (e) => {
      if (!e.data?.closing) transitions.set(route.key, startScreen(route.name));
    },
    transitionEnd: (e) => {
      if (!e.data?.closing) transitions.get(route.key)?.();
      if (e.data?.closing && mode === "profile") checkpoint(route.name);
      transitions.delete(route.key);
    },
    beforeRemove: () => {
      transitions.delete(route.key);
    },
  });
  const installed = new Set();
  const api = {
    session,
    checkpoint,
    track(name) {
      if (stopped) return () => {};
      const key = label(name);
      tracked.set(key, (tracked.get(key) || 0) + 1);
      let active = true;
      return () => {
        if (active) tracked.set(key, tracked.get(key) - 1);
        active = false;
      };
    },
    mark(name) {
      emit({
        type: "metric",
        plugin: "Markers",
        name: label(name),
        value: 1,
        unit: "event",
      });
    },
    flush,
    state,
    screen,
    startScreen,
    screenListeners,
    captureError,
    uiFps(value) {
      if (
        options.samples !== false &&
        Number.isFinite(value) &&
        value >= 0 &&
        value <= 1000
      )
        api.metric("UI thread", "Frame rate", value, "FPS");
    },
    metric(plugin, name, value, unit = "") {
      if (Number.isFinite(value) && Math.abs(value) <= 1e20)
        emit({
          type: "metric",
          plugin: label(plugin),
          name: label(name),
          value,
          unit: String(unit).slice(0, 8),
        });
    },
    install(plugin) {
      if (stopped) return () => {};
      if (
        !plugin ||
        plugin.api !== 1 ||
        typeof plugin.id !== "string" ||
        !/^[a-z][a-z0-9._-]{0,47}$/.test(plugin.id) ||
        typeof plugin.setup !== "function"
      )
        throw Error("Invalid Pulse plugin v1");
      const id = plugin.id;
      if (installed.has(id)) throw Error("Duplicate plugin: " + id);
      installed.add(id);
      let active = true;
      try {
        const remove = plugin.setup(
          Object.freeze({
            metric: (name, value, unit) => {
              if (active) api.metric(id, name, value, unit);
            },
            state: (name, changes) => {
              if (active) api.state(id, name, changes);
            },
            error: (err) => {
              if (active) api.captureError(err, id);
            },
          }),
        );
        if (remove != null && typeof remove !== "function")
          throw Error("Expected synchronous plugin cleanup");
        return register(() => {
          active = false;
          installed.delete(id);
          remove?.();
        });
      } catch (err) {
        active = false;
        installed.delete(id);
        throw err;
      }
    },
    use(plugin) {
      return register(plugin(api));
    },
    storage(store, config = {}) {
      if (stopped) return () => {};
      const remove = preview.storage(store, config);
      const undo = storage.watch(
        store,
        config,
        emit,
        time,
        false,
        remove.record,
      );
      return register(() => {
        remove();
        undo();
      });
    },
    observeStorage(store, config) {
      if (stopped) return store;
      const remove = preview.storage(store, config);
      return storage.watch(store, config, emit, time, true, remove.record);
    },
    inspectState(name, read) {
      if (stopped) return () => {};
      return register(preview.state(label(name), read));
    },
    scope(name) {
      return stores(
        (plugin, event, data) =>
          state(label(name) + " / " + plugin, event, data),
        register,
        options.errors !== false ? captureError : null,
        (plugin, read) => preview.state(label(name) + " / " + plugin, read),
      );
    },
    keychain(provider, options) {
      return stopped
        ? Promise.resolve(null)
        : storage.snapshot("keychain", provider, options, emit);
    },
    keystore(provider, options) {
      return stopped
        ? Promise.resolve(null)
        : storage.snapshot("keystore", provider, options, emit);
    },
    ...stores(
      state,
      register,
      options.errors !== false ? captureError : null,
      preview.state,
    ),
    async stop() {
      if (stopped) return;
      stopped = true;
      preview.clear();
      current = null;
      if (scheduled) clearTimeout(scheduled);
      for (const remove of cleanup) {
        try {
          remove();
        } catch {}
      }
      cleanup.clear();
      transitions.clear();
      if (sending) await sending;
      await flush();
      if (pinging) await pinging;
      await presence(true);
    },
  };
  if (typeof __DEV__ !== "undefined" && !__DEV__) {
    stopped = true;
    const noop = () => {};
    for (const key of [
      "use",
      "apollo",
      "xstate",
      "form",
      "zustand",
      "jotai",
      "mobx",
      "query",
    ])
      api[key] = () => noop;
    api.redux = () => (next) => next;
    api.scope = () => api;
    return api;
  }
  current = api;
  if (options.network !== false)
    register(
      observeNetwork(emit, time, { ...options, endpoint, getMock: () => mock }),
    );
  if (options.sockets) register(sockets(emit, options));
  if (options.errors !== false) register(errors.observe(captureError));
  if (options.renders !== false) {
    let remove;
    try {
      remove = observeRenders(
        emit,
        options.include,
        mode === "profile" && (options.profileComponent || true),
      );
    } catch {}
    if (remove) register(remove);
    else
      captureError(
        "React DevTools hook unavailable. Start after React Native initializes in a dev build.",
        "Inspector",
      );
  }
  let raf,
    frames = 0,
    last,
    started = false;
  function frame() {
    if (stopped) return;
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
      last = t;
    } else {
      frames++;
      if (t - last >= 1000) {
        const memory = heap();
        if (t - last < 5000)
          emit({ type: "sample", memory, fps: (1000 * frames) / (t - last) });
        frames = 0;
        last = t;
      }
    }
    raf = globalThis.requestAnimationFrame(frame);
  }
  if (globalThis.requestAnimationFrame && options.samples !== false) {
    raf = globalThis.requestAnimationFrame(frame);
    register(() => globalThis.cancelAnimationFrame?.(raf));
  }
  if (options.thread ?? (mode !== "light" && options.samples !== false)) {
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
      // Metro installs this binding only for the desktop profiler. Use the same
      // clock reading as the metric, independent of HTTP batching and retries.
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
        // A detached inspector must never affect the JS timer.
      }
    }, 100);
    register(() => clearInterval(monitor));
  }
  // Normal batches renew the connection. Only idle agents need a heartbeat.
  const heartbeat = setInterval(() => {
    if (!stopped && !pinging && !sending && time() - lastContact >= 2200)
      pinging = presence().finally(() => {
        pinging = null;
      });
  }, 1250);
  register(() => clearInterval(heartbeat));
  return api;
}

module.exports = { start };
