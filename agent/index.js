"use strict";
const capture = require("./capture");
const createDelivery = require("./delivery");
const recorders = require("./recorders");
const errors = require("./errors");
const storage = require("./storage");
const stores = require("./stores");
const previews = require("./preview");
const persistence = require("./persist");
const { copyValue, text } = require("./serialize");

let current;
const time = () => globalThis.performance?.now?.() ?? Date.now();
const label = (s) =>
  text(s)
    .trim()
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .slice(0, 60) || "Unknown";

function appInfo() {
  try {
    if (globalThis.navigator?.product === "ReactNative") {
      const { NativeModules, Platform } = require("react-native");
      const info = NativeModules?.RNDeviceInfo;
      let device;
      try {
        device = info?.getDeviceNameSync?.();
      } catch {}
      return {
        platform: Platform.OS,
        device:
          device ||
          info?.model ||
          Platform.constants?.Model ||
          Platform.constants?.interfaceIdiom ||
          Platform.OS,
        app: info?.bundleId,
        build: [
          info?.appName,
          info?.appVersion,
          info?.buildNumber && "(" + info.buildNumber + ")",
        ]
          .filter(Boolean)
          .join(" "),
      };
    }
  } catch {}
  return {};
}

function deviceAlias(id) {
  const valid = (value) =>
    typeof value === "string" && /^[a-zA-Z0-9_-]{1,96}$/.test(value);
  if (valid(id)) return id;
  if (!id?.store || !id.key) return;
  try {
    const saved = id.store.getString(id.key);
    if (valid(saved)) return saved;
    // Never overwrite an existing value that was not generated as an alias.
    if (saved != null) return;
    const alias =
      Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 12);
    id.store.set(id.key, alias);
    return alias;
  } catch {
    // Read-only and unavailable stores fall back to the device label.
  }
}

function start(local = {}) {
  if (current) return current;
  const options = { ...local, ...capture.resolve(local, null) };
  const dev = typeof __DEV__ === "undefined" || __DEV__;
  const info = dev ? appInfo() : {};
  const startTime = time();
  const endpoint = (options.endpoint || "http://127.0.0.1:7391").replace(
    /\/$/,
    "",
  );
  const session = {
    id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10),
    build: label(options.build || info.build || "Development"),
    device: label(options.device || info.device || "React Native"),
    source: "rn",
  };
  const transport = globalThis.fetch?.bind(globalThis);
  const preview = previews(
    endpoint,
    transport,
    session.id,
    () => stopped,
    options,
  );
  const controlled = preview.enabled && options.desktop !== false;
  const app = options.appId ?? info.app;
  const headers = {
    "Content-Type": "application/json",
    "X-Pulse-Presence": "1",
  };
  if (preview.enabled) headers["X-Pulse-Inspect"] = preview.version;
  const alias = dev && deviceAlias(options.deviceId);
  if (alias) headers["X-Pulse-Device"] = alias;
  let lastReply = 0,
    applied = 0,
    override = false,
    hooks;
  function configure(revision, profile) {
    Object.assign(options, capture.resolve(local, profile));
    preview.changed();
    const missing = hooks.sync();
    applied = revision;
    override = !!profile;
    if (controlled) {
      headers["X-Pulse-Capture"] = JSON.stringify({
        v: 1,
        app:
          typeof app === "string" && /^[a-zA-Z0-9._-]{1,160}$/.test(app)
            ? app
            : null,
        applied,
        mode: options.mode,
        enabled: capture.flags.filter((key) => options[key]),
        locked: capture.restrictions(local),
        missing,
        mocks: !!options.allowMocks,
      });
    }
  }
  async function handleReply(response, serial) {
    if (!response.json || (!options.allowMocks && !preview.enabled)) return;
    try {
      const reply = await response.json();
      if (stopped) return;
      if (controlled && serial > lastReply) {
        lastReply = serial;
        const change = reply.capture;
        if (
          change &&
          Number.isSafeInteger(change.revision) &&
          change.revision >= 0 &&
          change.revision !== applied &&
          (change.profile === null || capture.valid(change.profile))
        ) {
          configure(change.revision, change.profile);
          // Acknowledge even if the new profile disables every event source.
          delivery.acknowledge();
        }
      }
      if (options.allowMocks && Object.hasOwnProperty.call(reply, "mock"))
        mock = reply.mock;
      if (preview.enabled && reply.preview)
        void preview.send(reply.preview).catch(() => {});
    } catch {}
  }
  let mock = options.mock;
  let stopped = false;
  const cleanup = new Set();
  const delivery = createDelivery({
    endpoint,
    transport,
    session,
    headers,
    controlled,
    interval: Math.max(40, options.interval || 75),
    startTime,
    time,
    handleReply,
    onIdle(requested) {
      if (!override) return;
      // Do not keep a heavy desktop profile running after Pulse closes.
      lastReply = requested;
      configure(0, null);
    },
  });

  function register(fn) {
    if (!fn) return () => {};
    cleanup.add(fn);
    return () => {
      if (cleanup.delete(fn)) fn();
    };
  }
  function emit(event, timestamp = time()) {
    if (stopped || (event.type === "storage" && !options.storageHistory))
      return;
    try {
      if (options.filter && !options.filter(event)) return;
      const at = Math.max(0, Math.round(timestamp - startTime));
      if (!delivery.enqueue(event, at)) return;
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
      return at;
    } catch {
      delivery.drop();
    }
  }

  const captureError = (err, source) => {
    errors.capture(emit, err, source);
    if (source === "Fatal JS error" && !delivery.offline) void delivery.flush();
  };
  function automaticError(err, source) {
    if (options.errors) captureError(err, source);
  }
  const stateHistory = {
    ready() {
      // An app filter may need the changes to decide what counts as a loss.
      return (
        !stopped &&
        options.stateHistory &&
        !delivery.full &&
        (!delivery.offline || !!options.filter)
      );
    },
    skip() {
      if (!stopped && options.stateHistory) delivery.drop();
    },
  };
  function state(plugin, name, changes) {
    if (!stateHistory.ready()) return stateHistory.skip();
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
      if (e.data?.closing && options.mode === "profile") checkpoint(route.name);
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
    flush: delivery.flush,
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
    persist(store, config = {}) {
      if (stopped || !preview.enabled) return () => {};
      const reader = persistence(store, config);
      return register(preview.persist(label(reader.name), reader));
    },
    inspectStorage(name, read) {
      if (stopped) return () => {};
      return register(
        preview.storage({}, { name: label(name), previewEntries: read }),
      );
    },
    storage(store, config = {}) {
      if (stopped) return () => {};
      config = storageConfig(config);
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
    observeStorage(store, config = {}) {
      if (stopped) return store;
      config = storageConfig(config);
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
        automaticError,
        (plugin, read, adapter) =>
          preview.state(label(name) + " / " + plugin, read, adapter),
        stateHistory,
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
    ...stores(state, register, automaticError, preview.state, stateHistory),
    async stop() {
      if (stopped) return;
      stopped = true;
      preview.clear();
      current = null;
      for (const remove of cleanup) {
        try {
          remove();
        } catch {}
      }
      cleanup.clear();
      transitions.clear();
      await delivery.stop();
    },
  };
  function storageConfig(config) {
    if (config.area !== "secure") return config;
    return {
      ...config,
      area: info.platform === "ios" ? "keychain" : "keystore",
    };
  }
  if (!dev) {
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
  Object.assign(options, { endpoint, getMock: () => mock });
  hooks = recorders(
    options,
    emit,
    captureError,
    time,
    heap,
    session,
    startTime,
  );
  register(hooks.stop);
  configure(0, null);

  delivery.start();
  return api;
}

module.exports = { start };
