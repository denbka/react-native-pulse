"use strict";

const { liveEntries } = require("./storage");
const none = () => {};
// Older desktops display storage leaves verbatim. Only advertise full
// snapshots to versions that mask them before rendering.
const version = "2";

// Keep the live reply within the collector's 8 MiB and serde_json's nesting
// limit. A child adds three containers (node, children and [key, node]).
const maxBytes = 8 * 1024 * 1024;
const maxDepth = 40;

// UTF-8 needs at most three bytes per UTF-16 code unit. Escaped control
// characters and unpaired surrogates can take six bytes in JSON.
function stringCost(value) {
  if (/^[\x20-\x21\x23-\x5b\x5d-\x7e]*$/.test(value)) return value.length;
  return value.length * (/[\x00-\x1f\ud800-\udfff]/.test(value) ? 6 : 3);
}

function tree(value, storage, budget, seen = new Set()) {
  if (storage && typeof value === "string" && /^\s*(?:\{|\[)/.test(value)) {
    try {
      value = JSON.parse(value);
    } catch {
      // An incomplete JSON string is still a valid storage value.
    }
  }
  if (!value || typeof value !== "object") {
    if (typeof value === "bigint") value = String(value) + "n";
    else if (typeof value === "number" && !Number.isFinite(value))
      value = String(value);
    else if (
      value !== null &&
      !["string", "boolean", "number"].includes(typeof value)
    )
      value = "[" + typeof value + "]";
    if (typeof value === "string") {
      const size = stringCost(value);
      if (size > budget.left) {
        budget.limited = true;
        return { value: "[limit]" };
      }
      budget.left -= size;
    }
    return { value };
  }
  if (seen.has(value)) return { value: "[circular]" };
  if (seen.size >= maxDepth) {
    budget.limited = true;
    return { value: "[depth limit]" };
  }
  const array = Array.isArray(value);
  const node = { kind: array ? "Array" : "Object", children: [] };
  if (array) node.size = value.length;
  seen.add(value);
  try {
    for (const prop in value) {
      if (!Object.prototype.hasOwnProperty.call(value, prop)) continue;
      budget.left -= 96 + stringCost(prop);
      if (budget.left < 0) {
        budget.limited = true;
        break;
      }
      let child;
      try {
        // Never invoke an app getter, method or toJSON during inspection.
        const field = Object.getOwnPropertyDescriptor(value, prop);
        child =
          field && "value" in field
            ? tree(field.value, storage, budget, seen)
            : { value: "[accessor]" };
      } catch {
        child = { value: "[unavailable]" };
      }
      node.children.push([prop, child]);
    }
  } finally {
    seen.delete(value);
  }
  return node;
}

module.exports = function previews(endpoint, transport, id, isStopped) {
  const enabled =
    typeof __DEV__ !== "undefined" &&
    __DEV__ === true &&
    /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(endpoint);
  const sources = new Map();
  let current = 0;
  function add(area, name, reader) {
    if (!enabled || isStopped() || typeof reader.read !== "function")
      return none;
    const key = area + "/" + name;
    sources.get(key)?.remove();
    const source = { area, name, reader, remove };
    sources.set(key, source);
    function remove() {
      if (sources.get(key) === source) sources.delete(key);
      // A proxy returned by observeStorage can outlive the session.
      source.reader = null;
    }
    if (reader.record)
      remove.record = (method, args, value) =>
        source.reader?.record(method, args, value);
    return remove;
  }
  const state = (name, read) => add("state", name, { read });
  function storage(store, opts) {
    if (!enabled) return none;
    return add(
      opts.area || "storage",
      opts.name || "Storage",
      liveEntries(store, opts),
    );
  }
  async function send({ area, ticket }) {
    if (
      !enabled ||
      isStopped() ||
      !Number.isSafeInteger(ticket) ||
      !["state", "storage", "keychain", "keystore"].includes(area)
    )
      return;
    const serial = ++current;
    const budget = { left: maxBytes - 1024 };
    const data = { stores: [] };
    for (const source of sources.values()) {
      if (area !== source.area) continue;
      budget.left -= 128 + stringCost(source.name);
      if (budget.left < 0) {
        budget.limited = true;
        break;
      }
      let timer;
      const item = { name: source.name };
      try {
        const result = source.reader.read();
        const value =
          result instanceof Promise
            ? await Promise.race([
                result,
                new Promise((_, fail) => {
                  timer = setTimeout(fail, 1800);
                }),
              ])
            : result;
        if (isStopped() || serial !== current) return;
        if (!source.reader) continue;
        item.root = tree(value, area !== "state", budget);
      } catch {
        item.unavailable = true;
      } finally {
        clearTimeout(timer);
      }
      data.stores.push(item);
    }
    if (isStopped() || serial !== current) return;
    if (budget.limited) data.limited = true;
    const controller = globalThis.AbortController
      ? new AbortController()
      : null;
    const timer = controller && setTimeout(() => controller.abort(), 2000);
    try {
      await transport(endpoint + "/api/v1/preview", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Pulse-Inspect": version,
        },
        signal: controller?.signal,
        body: JSON.stringify({ id, ticket, data }),
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return {
    enabled,
    version,
    state,
    storage,
    send,
    clear() {
      current++;
      for (const source of sources.values()) source.remove();
    },
  };
};
