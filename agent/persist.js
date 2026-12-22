"use strict";

const { method } = require("./storage");
const pageSize = 128;

// Redux Persist encodes each slice separately inside one outer JSON object.
// Only decode that extra layer for a persist key, keeping ordinary strings as-is.
function unpack(value, persisted) {
  if (typeof ArrayBuffer !== "undefined" && value instanceof ArrayBuffer)
    return new Uint8Array(value);
  if (!persisted || typeof value !== "string") return value;
  let fields;
  try {
    fields = JSON.parse(value);
  } catch {
    return value;
  }
  if (!fields || typeof fields !== "object" || Array.isArray(fields))
    return value;
  for (const key of Object.keys(fields)) {
    if (typeof fields[key] !== "string") continue;
    try {
      fields[key] = JSON.parse(fields[key]);
    } catch {}
  }
  return fields;
}

function sourceName(store, config) {
  if (config)
    return config.key != null
      ? "Redux Persist · " + config.key
      : "Zustand · " + config.name;
  if (typeof store.getString === "function") {
    const id = store.id;
    return typeof id === "string" && id && id !== "mmkv.default"
      ? "MMKV · " + id
      : "MMKV";
  }
  return typeof store.name === "string" && store.name ? store.name : "Storage";
}

function listKeys(store, keys) {
  if (keys != null) return typeof keys === "function" ? keys : () => keys;
  const list = method(store, "getAllKeys") || method(store, "keys");
  if (list) return list;
  const at = method(store, "key");
  if (at) return () => Array.from({ length: store.length }, (_, i) => at(i));
}

function getters(store, custom) {
  if (custom) return [custom];
  const single =
    method(store, "getItem") ||
    method(store, "getItemAsync") ||
    method(store, "getItemSync");
  return single
    ? [single]
    : ["getString", "getNumber", "getBoolean", "getBuffer", "get"]
        .map((k) => method(store, k))
        .filter(Boolean);
}

function adapter(input, options) {
  const config =
    (typeof input.key === "string" || typeof input.name === "string") &&
    input.storage
      ? input
      : null;
  const store = config ? config.storage : input;
  const isRedux = typeof config?.key === "string";
  const configKey = isRedux
    ? (config.keyPrefix ?? "persist:") + config.key
    : config?.name;
  const list = listKeys(store, config ? [configKey] : options.keys);
  const getMany = !options.read && method(store, "multiGet");
  const methods = getters(store, options.read);
  const name = options.name || sourceName(store, config);

  async function readKey(key) {
    for (const get of methods) {
      try {
        const value = await get(key);
        if (value !== undefined) return value;
      } catch {
        // A typed MMKV reader can reject a key of another type.
        if (methods.length === 1) return "[unavailable]";
      }
    }
    return config ? undefined : "[unavailable]";
  }

  async function values(keys) {
    if (getMany) {
      try {
        const result = new Map(await getMany(keys));
        return keys.map((k) =>
          result.has(k) ? result.get(k) : "[unavailable]",
        );
      } catch {
        if (!methods.length) throw Error("Storage unavailable");
      }
    }
    return Promise.all(keys.map(readKey));
  }

  async function read(target, active) {
    if (!list || (!methods.length && !getMany))
      throw Error("Storage adapter needs keys and a reader");
    const result = await list();
    if (!active()) return;
    if (typeof result === "string" || !result?.[Symbol.iterator])
      throw Error("Invalid storage keys");
    const filter = target?.keyFilter?.toLowerCase();
    const keys = Array.from(new Set(result)).filter(
      (key) =>
        typeof key === "string" &&
        (!filter || key.toLowerCase().includes(filter)),
    );
    const chosen = target?.path[0];
    const start = chosen == null ? target?.offset || 0 : 0;
    const page =
      chosen == null
        ? keys.slice(start, start + pageSize)
        : keys.includes(chosen)
          ? [chosen]
          : [];
    const entries = page.length ? await values(page) : [];
    if (!active()) return;
    const value = Object.create(null);
    for (const [i, key] of page.entries()) {
      if (config && entries[i] == null) continue;
      value[key] = unpack(entries[i], isRedux || key.startsWith("persist:"));
    }
    return {
      value,
      start,
      total: config ? Object.keys(value).length : keys.length,
    };
  }

  return { persist: true, name, read };
}

module.exports = adapter;
