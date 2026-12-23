"use strict";

const { method } = require("./storage");
const { keyPage } = require("./entries");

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
  const single =
    custom ||
    method(store, "getItem") ||
    method(store, "getItemAsync") ||
    method(store, "getItemSync");
  if (single) return new Map([["raw", single]]);
  const typed = new Map();
  for (const [type, key] of [
    ["string", "getString"],
    ["number", "getNumber"],
    ["boolean", "getBoolean"],
    ["bytes", "getBuffer"],
  ]) {
    const get = method(store, key);
    if (get) typed.set(type, get);
  }
  const fallback = method(store, "get");
  if (fallback) typed.set("raw", fallback);
  return typed;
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

  const formats = methods.size ? [...methods.keys()] : ["raw"];
  async function readKey(key, ambiguous) {
    // Native MMKV can return "" for stored doubles and for false. Prefer a
    // valid number in that case, and let the user resolve false vs empty text.
    let empty = false;
    for (const [type, get] of methods) {
      if (empty && (type === "bytes" || type === "raw")) break;
      try {
        const value = await get(key);
        if (type === "string" && value === "") {
          empty = true;
          continue;
        }
        if (empty && type === "boolean" && value === false) {
          ambiguous.add(key);
          return "";
        }
        if (value !== undefined) return value;
      } catch {
        if (methods.size === 1) return "[unavailable]";
      }
    }
    return empty ? "" : config ? undefined : "[unavailable]";
  }

  async function values(keys, format, ambiguous) {
    if (format && methods.has(format)) {
      const value = await methods.get(format)(keys[0]);
      if (value === undefined) throw Error("Unavailable");
      return [value];
    }
    if (getMany) {
      try {
        const result = new Map(await getMany(keys));
        return keys.map((k) =>
          result.has(k) ? result.get(k) : "[unavailable]",
        );
      } catch {
        if (!methods.size) throw Error("Storage unavailable");
      }
    }
    return Promise.all(keys.map((k) => readKey(k, ambiguous)));
  }

  async function read(target, active) {
    const format = target?.format;
    if (format && (!formats.includes(format) || target.path.length !== 1))
      return;
    if (!list || (!methods.size && !getMany))
      throw Error("Storage adapter needs keys and a reader");
    const result = await list();
    if (!active()) return;
    const { page, start, total } = keyPage(result, target);
    const ambiguous = new Set();
    const entries = page.length ? await values(page, format, ambiguous) : [];
    if (!active()) return;
    const value = Object.create(null);
    for (const [i, key] of page.entries()) {
      if (config && entries[i] == null) continue;
      value[key] = unpack(
        entries[i],
        !format && (isRedux || key.startsWith("persist:")),
      );
    }
    return {
      value,
      ambiguous,
      start,
      total: config ? Object.keys(value).length : total,
    };
  }

  return { persist: true, name, formats, read };
}

module.exports = adapter;
