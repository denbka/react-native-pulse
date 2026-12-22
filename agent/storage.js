"use strict";
const { body, text, secret } = require("./privacy");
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
  "deleteItemAsync",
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

exports.watch = function watch(store, opts, emit, now, proxy = false, record) {
  const area = opts.area || "storage";
  if (!["storage", "keychain", "keystore"].includes(area))
    throw Error("Invalid storage area");
  const name = label(opts.name || "Storage");
  const wrappers = new Map(),
    undos = [];
  const methods = opts.methods || operations;
  for (const method of methods) {
    if (typeof store[method] !== "function") continue;
    const original = store[method],
      own = Object.prototype.hasOwnProperty.call(store, method);
    function observed(...args) {
      const start = now();
      function report(result, ok) {
        try {
          const secure =
            area !== "storage" ||
            /Password|Credentials|SecureStore|Keychain|Keystore/i.test(
              name + " " + method,
            );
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
              !secure && ok && opts.values === true && key && !secret.test(key)
                ? body(value)
                : null,
          };
          emit(event);
          if (!secure) record?.(event);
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
