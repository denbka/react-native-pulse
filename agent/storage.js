"use strict";
const { body, text } = require("./serialize");
// Inspector reads bypass our instrumentation, including when a live reader
// is attached after an operation observer.
const originals = new WeakMap();
exports.method = (store, key) => {
  const fn = store[key];
  if (typeof fn === "function") return (originals.get(fn) || fn).bind(store);
};
const operations = [
  "getItem",
  "getItemAsync",
  "getString",
  "getNumber",
  "getBoolean",
  "setItem",
  "setItemAsync",
  "set",
  "removeItem",
  "removeItemAsync",
  "removeItemSync",
  "deleteItem",
  "deleteItemAsync",
  "deleteItemSync",
  "delete",
  "remove",
  "clear",
  "clearAll",
  "multiGet",
  "multiSet",
  "multiRemove",
  "executeSql",
  "runAsync",
  "getAllAsync",
  "write",
  "action",
  "getGenericPassword",
  "hasGenericPassword",
  "setGenericPassword",
  "resetGenericPassword",
  "getAllGenericPasswordServices",
  "getInternetCredentials",
  "setInternetCredentials",
  "resetInternetCredentials",
  "hasInternetCredentials",
  "getItemSync",
  "setItemSync",
];
const label = (x) =>
  text(x)
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .trim()
    .slice(0, 60) || "Unknown";
const secureName = /Password|Credentials|Secure[-_ ]?Store|Keychain|Keystore/i;

// Keep live data separate from the history event passed to emit and filter.
// Only ordinary key/value libraries may be queried for pre-existing entries.
exports.liveEntries = function liveEntries(store, opts) {
  const entries = new Map();
  let defaultService = "default";
  function put(key, value) {
    if (typeof key !== "string") return;
    if (value == null) entries.delete(key);
    else entries.set(key, value);
  }
  function record(method, args, result) {
    const [key, value] = args;
    if (method === "multiGet" || method === "multiSet") {
      for (const [k, v] of method === "multiGet" ? result : key) put(k, v);
    } else if (method === "multiRemove") {
      for (const k of key) entries.delete(k);
    } else if (/^(clear|clearAll)$/.test(method)) {
      entries.clear();
    } else if (
      /^(get|set|reset)(GenericPassword|InternetCredentials)$/.test(method)
    ) {
      const generic = method.endsWith("GenericPassword");
      const requested = generic ? args[args.length - 1]?.service : key;
      if (generic && !requested && result?.service)
        defaultService = result.service;
      const service = requested ?? defaultService;
      if (method.startsWith("get")) put(service, result || null);
      else if (result !== false) {
        const [username, password] = generic ? args : args.slice(1);
        put(
          service,
          method.startsWith("reset") ? null : { username, password },
        );
      }
    } else if (/^get(Item(Async|Sync)?|String|Number|Boolean)$/.test(method)) {
      put(key, result);
    } else if (/^set(Item(Async|Sync)?)?$/.test(method)) {
      if (result !== false) put(key, value);
    } else if (/^(delete|remove)(Item(Async|Sync)?)?$/.test(method)) {
      if (result !== false) entries.delete(key);
    }
  }

  function clear() {
    entries.clear();
    defaultService = "default";
  }
  const observed = () => Object.fromEntries(entries);
  if (
    (opts.area && opts.area !== "storage") ||
    secureName.test(opts.name) ||
    typeof store.getAllKeys !== "function"
  )
    return { read: observed, record, clear };

  // Capture the original methods before watch wraps them. Inspector reads
  // must not generate new operations in the app's Timeline.
  const { getAllKeys, multiGet, getItem, getString, getNumber, getBoolean } =
    store;
  const getters = (
    getItem ? [getItem] : [getString, getNumber, getBoolean]
  ).filter((get) => typeof get === "function");
  if (typeof multiGet !== "function" && !getters.length)
    return { read: observed, record, clear };
  async function readKey(key) {
    for (const get of getters) {
      try {
        const value = await get.call(store, key);
        if (value !== undefined) return [key, value];
      } catch {
        // A typed reader can reject a key of a different type.
      }
    }
    return [key, entries.get(key) ?? "[unavailable]"];
  }
  async function read() {
    try {
      const keys = await getAllKeys.call(store);
      if (typeof multiGet === "function")
        return Object.fromEntries(await multiGet.call(store, keys));
      return Object.fromEntries(await Promise.all(keys.map(readKey)));
    } catch {
      return observed();
    }
  }
  return { read, record, clear };
};

exports.watch = function watch(store, opts, emit, now, proxy = false, record) {
  const area = opts.area || "storage";
  if (!["storage", "keychain", "keystore"].includes(area))
    throw Error("Invalid storage area");
  const name = label(opts.name || "Storage");
  const wrappers = new Map(),
    undos = [];
  const methods =
    opts.methods ||
    (opts.browse ? [...operations, "getAllKeys", "hasItem"] : operations);
  for (const method of methods) {
    if (typeof store[method] !== "function") continue;
    const original = store[method],
      own = Object.prototype.hasOwnProperty.call(store, method);
    function observed(...args) {
      const start = now();
      function report(result, ok) {
        if (ok && record) {
          try {
            record(method, args, result);
          } catch {}
        }
        try {
          const secure =
            area !== "storage" || secureName.test(name + " " + method);
          const keyed =
            /^(getItem|getString|getNumber|getBoolean|setItem|set|removeItem|delete|remove)$/.test(
              method,
            );
          const raw = /GenericPassword$/.test(method)
            ? args[args.length - 1]?.service
            : args[0];
          const key =
            (secure ? opts.showNames === true : keyed) &&
            typeof raw === "string"
              ? label(raw)
              : null;
          const value = method.startsWith("set") ? args[1] : result;
          const event = {
            type: "storage",
            area,
            name,
            operation: label(method),
            key,
            ms: Math.max(0, now() - start),
            ok,
            size: !secure && typeof value === "string" ? value.length : null,
            value:
              !secure && ok && opts.values === true && key ? body(value) : null,
          };
          emit(event);
        } catch {}
      }
      try {
        const result = original.apply(proxy ? store : this, args);
        if (result && typeof result.then === "function")
          return result.then(
            (v) => {
              report(v, true);
              return v;
            },
            (e) => {
              report(null, false);
              throw e;
            },
          );
        report(result, true);
        return result;
      } catch (e) {
        report(null, false);
        throw e;
      }
    }
    originals.set(observed, originals.get(original) || original);
    wrappers.set(method, observed);
    if (!proxy)
      try {
        store[method] = observed;
        undos.push(() => {
          if (store[method] === observed) {
            if (own) store[method] = original;
            else delete store[method];
          }
        });
      } catch {}
  }
  // An empty facade also works with frozen ES module namespaces and native host objects.
  if (proxy)
    return new Proxy(
      {},
      {
        get(_, prop) {
          const x = wrappers.get(prop) || store[prop];
          return wrappers.has(prop) || typeof x !== "function"
            ? x
            : x.bind(store);
        },
        has(_, prop) {
          return prop in store;
        },
      },
    );
  return () => undos.reverse().forEach((fn) => fn());
};

exports.snapshot = async function snapshot(type, provider, options, emit) {
  const source = label(options?.name || type);
  try {
    const showNames = options?.showNames === true;
    let items;
    if (typeof provider?.listMetadata === "function")
      items = await provider.listMetadata(showNames);
    else if (
      type === "keychain" &&
      typeof provider?.getAllGenericPasswordServices === "function"
    )
      items = (
        await provider.getAllGenericPasswordServices({ skipUIAuth: true })
      ).map((name) => ({ name, kind: "Service" }));
    else throw Error("Unavailable");
    if (!Array.isArray(items)) throw Error("Unavailable");
    const rows = items.slice(0, 100).map((x, i) => ({
      name: showNames && x.name ? label(x.name) : "#" + (i + 1),
      kind: label(x.kind || "Entry"),
      protection: x.protection ? label(x.protection) : null,
      algorithm: x.algorithm ? label(x.algorithm) : null,
      bits:
        Number.isInteger(x.bits) && x.bits > 0 && x.bits <= 65536
          ? x.bits
          : null,
      auth: typeof x.auth === "boolean" ? x.auth : null,
    }));
    emit({ type, source, rows, count: items.length, available: true });
    return items.length;
  } catch {
    emit({ type, source, rows: [], count: 0, available: false });
    return null;
  }
};
