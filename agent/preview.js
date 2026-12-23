"use strict";

const { canList, liveEntries } = require("./storage");
const persistence = require("./persist");
const { secureEntries } = require("./entries");
const none = () => {};
// Only v2 desktops understand live trees and protected-entry controls.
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
      source.reader?.clear?.();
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
    if (opts.browse === true) {
      if (area !== "keychain" && area !== "keystore") return none;
      return unique(area, opts.name || "Storage", secureEntries(store));
    }
    const name = opts.name || "Storage";
    // Capture original methods before watch wraps them. Do not retain a
    // second copy of every observed value when we can read a current page.
    const reader =
      area === "storage" && canList(store, name)
        ? persistence(store, { name }, true)
        : liveEntries();
    return add(area, name, reader);
  }
  function unique(area, base, reader) {
    let name = base;
    for (let i = 2; sources.has(area + "/" + name); i++)
      name = base + " · " + i;
    return add(area, name, reader);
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
      const { persist, browse } = source.reader;
      if (target?.listing != null && !browse) continue;
      if (target?.format && !persist) continue;
      let timer,
        expired = false;
      const item = { name: source.name };
      if (persist) {
        item.persist = true;
        item.formats = source.reader.formats;
      }
      const active = () =>
        !expired && !isStopped() && serial === current && !!source.reader;
      try {
        const result =
          persist || browse
            ? source.reader.read(target, active, ticket)
            : source.reader.read();
        const response =
          result instanceof Promise
            ? await Promise.race([
                result,
                new Promise((_, fail) => {
                  timer = setTimeout(() => {
                    expired = true;
                    fail();
                  }, 1800);
                }),
              ])
            : result;
        if (isStopped() || serial !== current) return;
        if (!source.reader) continue;
        const page = (persist || browse) && response;
        if ((persist || browse) && !page) continue;
        if (browse) {
          item.browse = true;
          if (page.listing) item.listing = page.listing;
        }
        const value = page ? page.value : response;
        const listing = page && !target?.path.length;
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
            // Observed writes and selected entries preserve the stored text.
            // JSON decoding is an explicit choice on an ordinary adapter.
            decode: area === "storage" && target?.format === "json",
            original: area === "storage" && target?.format !== "json",
            budget,
            target: listing ? null : target,
            allow: area === "state" && options.allowStatePath,
            redux: item.redux && options,
          }),
        );
        if (!item.root) continue;
        if (persist) {
          for (const flag of ["ambiguous", "unavailable"]) {
            const names = page[flag];
            if (!names.size) continue;
            if (listing) {
              for (const [key, node] of item.root.children || [])
                if (names.has(key)) node[flag] = true;
            } else if (target.path.length === 1 && names.has(target.path[0]))
              item.root[flag] = true;
          }
        }
        if (listing) {
          item.root.size = page.total;
          const next =
            page.start + (item.root.next ?? item.root.children.length);
          if (next < page.total && next > page.start) {
            item.root.next = next;
            budget.limited = true;
          }
        }
      } catch {
        if (!source.reader) continue;
        if (browse) item.browse = true;
        item.unavailable = true;
      } finally {
        if (timer != null) clearTimeout(timer);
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
    persist: (name, reader) => unique("storage", name, reader),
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
