"use strict";

// An opened protected entry belongs only to the current panel and selection.
// It never enters the tree, its search index, preferences or session history.
function createEntryView(call, paint, current) {
  function hide(a, cancel = true) {
    const selection = a.selected;
    a.selected = null;
    if (cancel && selection?.pending) call("cancel", a.id).catch(() => {});
    return !!selection;
  }

  function display(root, nested = false) {
    if (Object.hasOwn(root, "value")) {
      if (!nested && typeof root.value === "string" && root.value.length)
        return root.value;
      return JSON.stringify(root.value);
    }
    const array = root.kind === "Array";
    const pairs = (root.children || []).map(
      ([k, v]) => (array ? "" : JSON.stringify(k) + ": ") + display(v, true),
    );
    return (array ? "[" : "{") + pairs.join(", ") + (array ? "]" : "}");
  }

  function row(a, store, key) {
    if (a.query && !key.toLowerCase().includes(a.query.toLowerCase()))
      return "";
    const source = store.name;
    const index = a.entries.push({ source, key, listing: store.listing }) - 1;
    const chosen = a.selected;
    const open = chosen?.source === source && chosen.key === key;
    let value = "";
    if (open) {
      const root = chosen.root;
      const text = chosen.pending
        ? tr("Waiting for the agent…")
        : root
          ? display(root)
          : tr("Unavailable");
      value = `<code>${esc(text)}</code>`;
      if (root?.next)
        value += `<button type="button" class="link" data-entry="${index}" data-continue>${tr("Next page")} · ${root.next + 1}</button>`;
    }
    return `<div class="branch" style="--level:0"><span>${esc(key)}</span><div class="protectedValue"><button type="button" class="link" data-entry="${index}" aria-pressed="${open}" ${a.busy ? "disabled" : ""}>${open ? tr("Hide value") : tr("Show value")}</button>${value}</div></div>`;
  }

  async function select(a, index, more) {
    const item = a.entries[index];
    if (!item || a.busy || !Number.isSafeInteger(item.listing)) return;
    const selected =
      a.selected?.source === item.source && a.selected.key === item.key;
    if (selected && !more) {
      hide(a);
      return paint();
    }
    if (more && (!selected || !a.selected.root?.next)) return;
    const target = {
      source: item.source,
      path: [item.key],
      listing: item.listing,
      offset: more ? a.selected.root.next : 0,
    };
    const request = { ...item, pending: true };
    a.selected = request;
    paint();
    try {
      const data = await call(a.view, a.id, [], target);
      if (!current(a) || a.selected !== request) return;
      const store = data?.stores?.[0];
      if (
        data?.targeted &&
        !data.off &&
        data.stores?.length === 1 &&
        store?.browse &&
        store.name === item.source &&
        !store.unavailable
      )
        request.root = store.root;
    } catch {
      // A failure has no value. Never surface the platform exception text.
    } finally {
      if (current(a) && a.selected === request) {
        request.pending = false;
        paint();
      }
    }
  }
  return { row, select, hide };
}
