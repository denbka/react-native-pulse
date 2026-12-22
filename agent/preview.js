"use strict";

const { secret, text } = require("./privacy");
const none = () => {};
const sensitive = (key) =>
  secret.test(key) ||
  /passcode|recovery|xprv|keystore|private.?data|^pin$|session|bearer/i.test(
    key,
  );
function printable(value) {
  if (value === null || typeof value === "boolean" || typeof value === "number")
    return value;
  if (typeof value !== "string") return "[" + typeof value + "]";
  if (
    /-----BEGIN .*PRIVATE KEY|\b[a-zA-Z0-9_-]{48,}\b|\b(?:[a-z]{3,} ){11,23}[a-z]{3,}\b/i.test(
      value,
    )
  )
    return "[redacted]";
  return text(value.slice(0, 2048)) + (value.length > 2048 ? "…" : "");
}

// Only walk expanded, enumerable branches. A desktop request cannot evaluate
// expressions or call store methods. Avoid getters on objects supplied by apps.
function tree(value, path, open, budget, seen, guard) {
  if (budget.rows-- <= 0 || budget.left <= 0) return { value: "[limit]" };
  const key = path[path.length - 1];
  if (path.length > 1 && sensitive(key)) return { value: "[redacted]" };
  if (guard && path.length > 1 && !guard(path)) return { value: "[redacted]" };
  if (!value || typeof value !== "object") {
    const leaf = printable(value);
    budget.left -= String(leaf).length;
    return { value: leaf };
  }
  if (seen.has(value)) return { value: "[circular]" };
  const array = Array.isArray(value);
  const node = { kind: array ? "Array" : "Object" };
  if (array) node.size = value.length;
  if (path.length > 1 && !open.has(JSON.stringify(path))) return node;
  if (path.length >= 16) return { value: "[depth limit]" };
  seen.add(value);
  node.children = [];
  for (const prop in value) {
    if (!Object.prototype.hasOwnProperty.call(value, prop)) continue;
    if (budget.rows <= 0 || budget.left <= 0 || node.children.length >= 256) {
      node.limited = true;
      break;
    }
    const name = printable(prop).slice(0, 120);
    budget.left -= name.length;
    let child;
    try {
      const field = Object.getOwnPropertyDescriptor(value, prop);
      child =
        name !== prop || sensitive(prop)
          ? { value: "[redacted]" }
          : !field || !("value" in field)
            ? { value: "[accessor]" }
            : tree(field.value, [...path, prop], open, budget, seen, guard);
    } catch {
      child = { value: "[unavailable]" };
    }
    if (
      !child.kind &&
      (child.value === "[accessor]" ||
        child.value === "[redacted]" ||
        child.value === "[unavailable]")
    )
      budget.rows--;
    node.children.push([name, child]);
  }
  seen.delete(value);
  return node;
}

module.exports = function previews(
  options,
  liveState,
  endpoint,
  transport,
  id,
  isStopped,
) {
  const enabled =
    typeof __DEV__ !== "undefined" &&
    __DEV__ === true &&
    /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(endpoint);
  const sources = new Map();
  let current = 0;
  function add(area, name, read) {
    if (
      !enabled ||
      typeof read !== "function" ||
      (area === "state"
        ? !liveState
        : area !== "storage" && !options.dangerAccess)
    )
      return none;
    const source = { area, name: text(name).slice(0, 60), read };
    const key = area + "/" + source.name;
    sources.set(key, source);
    return () => {
      if (sources.get(key) === source) sources.delete(key);
    };
  }
  function storage(opts) {
    if (!opts.area || opts.area === "storage") {
      const name = opts.name || "Storage";
      if (
        !enabled ||
        /Password|Credentials|SecureStore|Keychain|Keystore/i.test(name)
      )
        return none;
      if (opts.previewEntries) return add("storage", name, opts.previewEntries);
      // A partial view of successful calls. Never enumerate or read the underlying storage here.
      const entries = new Map();
      const remove = add("storage", name, () => Object.fromEntries(entries));
      remove.record = ({ area, key, value, operation, ok }) => {
        if (!ok || area !== "storage") return;
        if (/^(clear|clearAll)$/.test(operation)) return entries.clear();
        if (!key) return;
        if (
          /^(delete|remove|removeItem)$/.test(operation) ||
          (opts.values === true && operation.startsWith("get") && value == null)
        )
          return entries.delete(key);
        if (!/^(get|set)/.test(operation)) return;
        entries.delete(key);
        entries.set(
          key,
          opts.values === true && !sensitive(key) ? value : "[redacted]",
        );
        if (entries.size > 256) entries.delete(entries.keys().next().value);
      };
      return remove;
    }
    if (
      !["keychain", "keystore"].includes(opts?.area) ||
      !opts.name ||
      options.dangerAccess !== true
    )
      return none;
    return add(opts.area, opts.name, opts.previewEntries);
  }
  const state = (name, read) => add("state", name, read);
  async function send({ area, ticket, expanded = [] }) {
    if (
      !enabled ||
      isStopped() ||
      !Number.isSafeInteger(ticket) ||
      !["state", "storage", "keychain", "keystore"].includes(area)
    )
      return;
    const serial = ++current;
    const secure = area === "keychain" || area === "keystore";
    const off = secure
      ? options.dangerAccess !== true
      : area === "state" && !liveState;
    const budget = { rows: 640, left: 42000 };
    const open = new Set(expanded.slice(0, 64).map((p) => JSON.stringify(p)));
    const data = { off, stores: [] };
    if (!off)
      for (const [key, source] of sources) {
        if (area !== source.area) continue;
        if (data.stores.length >= 32 || budget.rows <= 0 || budget.left <= 0) {
          data.limited = true;
          break;
        }
        let timer;
        const item = { name: source.name };
        try {
          const result = source.read();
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
          if (sources.get(key) !== source) continue;
          if (
            secure &&
            (!value || typeof value !== "object" || Array.isArray(value))
          )
            throw Error();
          item.root = tree(
            value,
            [source.name],
            open,
            budget,
            new Set(),
            area === "state" ? options.allowStatePath : null,
          );
        } catch {
          item.unavailable = true;
        } finally {
          clearTimeout(timer);
        }
        data.stores.push(item);
      }
    if (isStopped() || serial !== current) return;
    let body = JSON.stringify({ id, ticket, data });
    if (body.length > 150000)
      body = JSON.stringify({
        id,
        ticket,
        data: { limited: true, stores: [] },
      });
    const controller = globalThis.AbortController
      ? new AbortController()
      : null;
    const timer = controller && setTimeout(() => controller.abort(), 2000);
    try {
      await transport(endpoint + "/api/v1/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Pulse-Inspect": "1" },
        signal: controller?.signal,
        body,
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return {
    enabled,
    state,
    storage,
    send,
    clear() {
      current++;
      sources.clear();
    },
  };
};
