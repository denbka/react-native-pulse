"use strict";

const { method } = require("./storage");
const pageSize = 128;

function keyPage(result, target) {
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
  return { page, start, total: keys.length };
}

// An explicit app adapter supplies its own normal access checks. Keep only the
// visible names between requests. Never prefetch or cache protected values.
function secureEntries(store) {
  const keys = method(store, "getAllKeys");
  const get =
    method(store, "getItem") ||
    method(store, "getItemAsync") ||
    method(store, "getItemSync");
  let page;
  async function read(target, active, ticket) {
    if (!keys || !get)
      throw Error("Storage adapter needs getAllKeys and a reader");
    if (target?.path.length) {
      const key = target.path[0];
      if (
        target.path.length !== 1 ||
        !page ||
        target.listing !== page.ticket ||
        !page.names.has(key)
      )
        return;
      // The key may have been removed or access revoked in the meantime.
      const current = await keys();
      if (!active() || !Array.isArray(current) || !current.includes(key))
        return;
      const value = await get(key);
      if (!active() || value == null) return;
      return { value: { [key]: value } };
    }
    page = null;
    const listed = await keys();
    if (!active() || !Array.isArray(listed)) return;
    const { page: names, start, total } = keyPage(listed, target);
    page = { ticket, names: new Set(names) };
    return {
      value: Object.fromEntries(names.map((k) => [k, null])),
      listing: ticket,
      start,
      total,
    };
  }
  return {
    browse: true,
    read,
    clear() {
      page = null;
    },
  };
}

module.exports = { keyPage, secureEntries };
