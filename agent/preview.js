"use strict";

const { liveEntries } = require("./storage");
const none = () => {};
// Older desktops display storage leaves verbatim. Only advertise full
// snapshots to versions that mask them before rendering.
const version = "2";

const {
  budget: createBudget,
  share,
  snapshot,
  stringCost,
  validTarget,
} = require("./tree");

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
  async function send({ area, ticket, target }) {
    if (
      !enabled ||
      isStopped() ||
      !Number.isSafeInteger(ticket) ||
      !["state", "storage", "keychain", "keystore"].includes(area)
    )
      return;
    const serial = ++current;
    const budget = createBudget();
    const data = { stores: [] };
    if (!allowed(area)) data.off = true;
    else if (area === "state" && options.stateFiltered) data.filtered = true;
    if (target != null) data.targeted = true;
    const readers =
      data.off || (target != null && !validTarget(target))
        ? []
        : Array.from(sources.values()).filter(
            (source) =>
              area === source.area &&
              (!target || target.source === source.name) &&
              (area !== "state" ||
                !options.allowStore ||
                options.allowStore(source.name)),
          );
    for (const [index, source] of readers.entries()) {
      if (!source.reader) continue;
      budget.left -= 256 + stringCost(source.name);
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
        if (
          source.reader.adapter === "redux" &&
          !target?.path.length &&
          value &&
          typeof value === "object" &&
          !Array.isArray(value)
        )
          item.redux = true;
        item.root = share(budget, readers.length - index - 1, () =>
          snapshot(value, {
            name: source.name,
            storage: area !== "state",
            budget,
            target,
            allow: area === "state" && options.allowStatePath,
            redux: item.redux && options,
          }),
        );
        if (!item.root) continue;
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
