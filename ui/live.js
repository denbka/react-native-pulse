"use strict";

// Keep live snapshots and reveal choices out of session history and preferences.
const previewPanel = (() => {
  let active;
  const allowed = () =>
    nativeDebugger &&
    autoSelect &&
    online &&
    currentDevice()?.source === "rn" &&
    currentDevice().active &&
    !document.hidden;
  const call = (area, id) => nativeDebugger("preview", { area, id });
  function clear() {
    const last = active;
    if (!last) return;
    active = null;
    if (last.busy) call("cancel", last.id).catch(() => {});
    last.node.replaceChildren();
  }
  function status(a, stores) {
    if (!allowed()) return tr("Available in a live desktop session.");
    if (a.error)
      return tr("No live response. Check the agent version and connection.");
    if (!a.data) return tr("Waiting for the agent…");
    if (a.data.limited)
      return tr("The snapshot is too large to display in full.");
    if (stores.length) return "";
    return a.view === "state"
      ? tr("Waiting for a connected store.")
      : tr(
          "Connect a storage library to the agent and perform a read or write.",
        );
  }
  function paint() {
    const a = active;
    if (!a) return;
    const node = a.node;
    const storage = a.view !== "state";
    const selectedSource = $("#library")?.value;
    const stores = (a.data?.stores || []).filter(
      (s) =>
        !selectedSource ||
        s.name === selectedSource ||
        s.name.startsWith(selectedSource + " · "),
    );
    const message = status(a, stores);
    const old = node.querySelector(".liveTree")?.scrollTop || 0;
    const prior = document.activeElement;
    const query = a.query.toLowerCase();
    const revealed = new Map();
    const leaves = [];
    function tree(entry, path, depth = 0) {
      if (!entry) return "";
      const key = path.at(-1),
        id = JSON.stringify(path);
      const leaf = Object.hasOwn(entry, "value");
      const masked = storage && leaf;
      const shown =
        masked && a.revealed.has(id) && a.revealed.get(id) === entry.value;
      const open = !a.collapsed.has(id);
      const value = !leaf
        ? entry.kind + (entry.size != null ? " (" + entry.size + ")" : "")
        : masked && !shown
          ? "********"
          : JSON.stringify(entry.value);
      const children =
        open && entry.children
          ? entry.children
              .map(([k, v]) => tree(v, [...path, k], depth + 1))
              .join("")
          : "";
      if (
        query &&
        !children &&
        !(key + " " + value).toLowerCase().includes(query)
      )
        return "";
      const tag = leaf && !masked ? "div" : "button";
      let attrs = "";
      if (masked) {
        if (shown) revealed.set(id, entry.value);
        const index = leaves.push({ id, value: entry.value }) - 1;
        attrs = `data-leaf="${index}" aria-pressed="${shown}" title="${tr(shown ? "Hide value" : "Show value")}"`;
      } else if (!leaf) {
        attrs = `data-branch="${esc(id)}" aria-expanded="${open}"`;
      }
      return `<${tag} class="branch" style="--level:${depth}" ${attrs}><span>${leaf ? "" : icon(open ? "down" : "right", 13)}${esc(key)}</span><code>${esc(value)}</code></${tag}>${children}`;
    }
    const rows = stores
      .map((s) => {
        const root = s.root;
        const fields = root?.children
          ?.map(([k, v]) => tree(v, [s.name, k]))
          .join("");
        const missing = a.query
          ? tr("No matches")
          : storage
            ? tr("Waiting for a read or write through this library.")
            : tr("No visible entries");
        return `<section><h3>${esc(s.name)}</h3>${s.unavailable ? empty(tr("Unavailable")) : fields || (root?.children ? empty(missing) : tree(root, [s.name]))}</section>`;
      })
      .join("");
    // Retain a reveal only while the same value at the same path stays visible.
    a.revealed = revealed;
    a.leaves = leaves;
    node.innerHTML = `<div class="panelHead"><h2>${storage ? tr("Current library entries") : tr("Current state")}</h2>
     ${a.id ? `<button class="link" data-live="refresh" ${a.busy ? "disabled" : ""}>${tr("Refresh")}</button>` : ""}
    </div>${message ? `<p class="liveNote">${message}</p>` : ""}
    ${rows ? `<div class="liveTree">${rows}</div><div class="tableFilters"><label>${icon("search", 14)}<input type="search" aria-label="${tr("Filter keys and values")}" placeholder="${tr("Filter keys and values")}" value="${esc(a.query)}"></label><small>${tr("Live only")} · ${esc(new Date(a.updated).toLocaleTimeString(locale))}</small></div>` : ""}`;
    if (rows) {
      node.querySelector(".liveTree").scrollTop = old;
      if (prior?.type === "search" && !prior.isConnected) {
        const field = node.querySelector("input");
        field.focus({ preventScroll: true });
        field.setSelectionRange(prior.selectionStart, prior.selectionEnd);
      } else if (prior?.dataset.leaf != null) {
        node
          .querySelector(`[data-leaf="${prior.dataset.leaf}"]`)
          ?.focus({ preventScroll: true });
      } else if (prior?.dataset.branch) {
        node
          .querySelector(`[data-branch="${CSS.escape(prior.dataset.branch)}"]`)
          ?.focus({ preventScroll: true });
      }
    }
  }
  async function refresh() {
    const a = active;
    if (
      !a ||
      a.busy ||
      !allowed() ||
      a.id !== currentDevice().id ||
      view !== a.view
    )
      return;
    a.busy = true;
    a.error = false;
    const button = a.node.querySelector('[data-live="refresh"]');
    if (button) button.disabled = true;
    try {
      const data = await call(a.view, a.id);
      if (active !== a || !allowed() || currentDevice().id !== a.id) return;
      if (!Array.isArray(data?.stores)) throw Error();
      a.data = data;
    } catch {
      a.error = true;
      a.data = null;
    } finally {
      if (a === active) {
        a.updated = Date.now();
        a.busy = false;
        paint();
      }
    }
  }
  function mount() {
    const slot = $("#livePreview");
    if (!slot || !["state", "storage", "keychain", "keystore"].includes(view))
      return clear();
    const id = allowed() ? currentDevice().id : null;
    if (active && (active.id !== id || active.view !== view)) clear();
    const first = !active;
    if (first) {
      const node = document.createElement("section");
      node.className = "panel tableBox liveValues";
      active = {
        node,
        id,
        view,
        collapsed: new Set(),
        revealed: new Map(),
        query: "",
      };
      node.oninput = (e) => {
        if (e.target.type === "search") {
          active.query = e.target.value;
          paint();
        }
      };
      node.onclick = (e) => {
        const b = e.target.closest("button");
        if (!b || !active || !allowed()) return;
        const a = active;
        if (b.dataset.live === "refresh") return refresh();
        if (b.dataset.leaf != null) {
          const { id, value } = a.leaves[b.dataset.leaf];
          if (!a.revealed.delete(id)) a.revealed.set(id, value);
        } else if (b.dataset.branch) {
          if (!a.collapsed.delete(b.dataset.branch))
            a.collapsed.add(b.dataset.branch);
        }
        paint();
      };
    }
    slot.replaceChildren(active.node);
    paint();
    if (first && id) refresh();
  }
  function tick() {
    const a = active;
    if (!a) return;
    if (!allowed() || a.id !== currentDevice().id) return mount();
    if (
      !a.busy &&
      polling &&
      Date.now() - a.updated > 1500 &&
      !$("#dialog").open
    )
      refresh();
  }
  window.addEventListener("pagehide", clear);
  window.addEventListener("blur", () => {
    if (active?.revealed.size) {
      active.revealed.clear();
      paint();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clear();
    else mount();
  });
  return { mount, clear, tick };
})();
