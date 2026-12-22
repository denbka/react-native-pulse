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

const restricted = { kind: "Restricted", children: [], restricted: true };

function tree(value, storage, budget, seen, allow, path, redux) {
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
  function visit(prop, next) {
    try {
      // Never invoke an app getter, method or toJSON during inspection.
      const field = Object.getOwnPropertyDescriptor(value, prop);
      if (!field || !("value" in field)) return { value: "[accessor]" };
      if (
        allow &&
        (!field.value || typeof field.value !== "object") &&
        !allow(next, true)
      )
        return redux?.allowSliceName?.(next, true) ? restricted : null;
      return tree(field.value, storage, budget, seen, allow, next);
    } catch {
      return { value: "[unavailable]" };
    }
  }
  try {
    for (const prop in value) {
      if (!Object.prototype.hasOwnProperty.call(value, prop)) continue;
      const next = allow && [...path, prop];
      const hidden = allow && !allow(next);
      if (hidden && !redux?.allowSliceName?.(next)) continue;
      budget.left -= 96 + stringCost(prop);
      if (budget.left < 0) {
        budget.limited = true;
        break;
      }
      if (redux) {
        // Reserve all root labels before one large branch can use the budget.
        node.children.push([prop, hidden ? restricted : null]);
      } else {
        const child = visit(prop, next);
        if (child) node.children.push([prop, child]);
      }
    }
    if (redux) {
      for (const pair of node.children) {
        if (pair[1]) continue;
        pair[1] =
          budget.left < 0
            ? { value: "[limit]" }
            : visit(pair[0], allow && [...path, pair[0]]);
      }
      node.children = node.children.filter(([, child]) => child);
    }
  } finally {
    seen.delete(value);
  }
  return node;
}

module.exports = function previews(
  endpoint,
  transport,
  id,
  isStopped,
  options,
) {
  const enabled =
    typeof __DEV__ !== "undefined" &&
    __DEV__ === true &&
    /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(endpoint);
  const sources = new Map();
  let current = 0;
  function allowed(area) {
    if (area === "state") return options.liveState;
    if (area === "storage") return options.liveStorage;
    return options.secureStorage;
  }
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
        allowed(area) && source.reader?.record(method, args, value);
    return remove;
  }
  const state = (name, read, adapter) => add("state", name, { read, adapter });
  function storage(store, opts) {
    if (!enabled) return none;
    const area = opts.area || "storage";
    if (area !== "storage" && options.dangerAccess === false) return none;
    if (opts.previewEntries)
      return add(area, opts.name || "Storage", { read: opts.previewEntries });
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
    if (!allowed(area)) data.off = true;
    else if (area === "state" && options.stateFiltered) data.filtered = true;
    for (const source of sources.values()) {
      if (data.off || area !== source.area) continue;
      if (
        area === "state" &&
        options.allowStore &&
        !options.allowStore(source.name)
      )
        continue;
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
        const path = [source.name];
        const allow = area === "state" && options.allowStatePath;
        if (
          allow &&
          (!value || typeof value !== "object") &&
          (!allow(path) || !allow(path, true))
        )
          continue;
        if (
          source.reader.adapter === "redux" &&
          value &&
          typeof value === "object" &&
          !Array.isArray(value)
        )
          item.redux = true;
        item.root = tree(
          value,
          area !== "state",
          budget,
          new Set(),
          allow,
          path,
          item.redux && options,
        );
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
    changed() {
      current++;
      for (const source of sources.values())
        if (!allowed(source.area)) source.reader?.clear?.();
    },
    clear() {
      current++;
      for (const source of sources.values()) source.remove();
    },
  };
};
