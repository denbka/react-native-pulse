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
    !currentDevice().capture?.pending &&
    !document.hidden;
  const call = (area, id, expanded) =>
    nativeDebugger("preview", { area, id, expanded });
  function clear() {
    const last = active;
    if (!last) return;
    active = null;
    if (last.busy) call("cancel", last.id).catch(() => {});
    last.node.replaceChildren();
  }
  function status(a, stores, limited) {
    if (currentDevice()?.capture?.pending && autoSelect)
      return tr("Waiting for the agent…");
    if (!allowed()) return tr("Available in a live desktop session.");
    if (a.error)
      return tr("No live response. Check the agent version and connection.");
    if (!a.data) return tr("Waiting for the agent…");
    if (a.data.off && !a.data.legacy)
      return tr(
        "Live inspection is off for this source. Check Recording and app permissions.",
      );
    if (a.data.off)
      return a.view === "state"
        ? tr("Live state is disabled in the agent.")
        : tr("Update the agent to 0.6.0 or later to inspect secure storage.");
    if (limited) return tr("The snapshot is too large to display in full.");
    if (stores.length || (a.view === "state" && a.data.filtered)) return "";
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
    let limited = a.data?.limited;
    const old = node.querySelector(".liveTree")?.scrollTop || 0;
    const prior = document.activeElement;
    const query = a.query.toLowerCase();
    const searching = !storage && query && !a.data?.legacy;
    const collapsed = searching ? a.searchCollapsed : a.collapsed;
    const revealed = new Map();
    const leaves = [],
      sliceGroups = [];
    function tree(entry, path, depth = 0, parentMatch = false) {
      if (!entry) return "";
      const key = path.at(-1),
        id = JSON.stringify(path);
      const restricted = !storage && entry.restricted === true;
      const leaf = restricted || Object.hasOwn(entry, "value");
      const masked = storage && leaf;
      const shown =
        masked && a.revealed.has(id) && a.revealed.get(id) === entry.value;
      const open = a.data.legacy ? a.expanded.has(id) : !collapsed.has(id);
      if (entry.limited) limited = true;
      const value = restricted
        ? tr("Values hidden by the app")
        : !leaf
          ? entry.kind + (entry.size != null ? " (" + entry.size + ")" : "")
          : masked && !shown
            ? "********"
            : JSON.stringify(entry.value);
      const matches =
        searching && (parentMatch || String(key).toLowerCase().includes(query));
      const children =
        !restricted && (open || searching) && entry.children
          ? entry.children
              .map(([k, v]) => tree(v, [...path, k], depth + 1, matches))
              .join("")
          : "";
      if (
        query &&
        !matches &&
        !children &&
        !(key + " " + value).toLowerCase().includes(query)
      )
        return "";
      const tag = leaf && !masked ? "div" : "button";
      let attrs = restricted ? "data-restricted" : "";
      if (masked) {
        if (shown) revealed.set(id, entry.value);
        const index = leaves.push({ id, value: entry.value }) - 1;
        attrs = `data-leaf="${index}" aria-pressed="${shown}" title="${tr(shown ? "Hide value" : "Show value")}"`;
      } else if (!leaf) {
        attrs = `data-branch="${esc(id)}" aria-expanded="${open}"`;
      }
      return `<${tag} class="branch" style="--level:${depth}" ${attrs}><span>${leaf ? "" : icon(open ? "down" : "right", 13)}${esc(key)}</span><code>${esc(value)}</code></${tag}>${open ? children : ""}`;
    }
    const rows = stores
      .map((s) => {
        const root = s.root;
        if (root?.limited) limited = true;
        const slices = !storage && s.redux && root?.children;
        const branches = slices
          ? slices
              .filter(([, v]) => !v.restricted && v.children?.length)
              .map(([k]) => JSON.stringify([s.name, k]))
          : [];
        if (slices && !a.initialized.has(s.name)) {
          // A large store opens as a list, so an early branch cannot hide
          // the remaining slice names below many screens of nested fields.
          if (slices.length >= 12)
            for (const id of branches) a.collapsed.add(id);
          a.initialized.add(s.name);
        }
        const fields = root?.children
          ?.map(([k, v]) => tree(v, [s.name, k]))
          .filter(Boolean);
        let heading = `<h3>${esc(s.name)}</h3>`;
        if (slices) {
          const count = query
            ? fields.length + " / " + slices.length
            : slices.length;
          let toggle = "";
          if (branches.length && !query) {
            const expand = branches.every((id) => a.collapsed.has(id));
            const index = sliceGroups.push({ branches, expand }) - 1;
            toggle = `<button type="button" class="link" data-slices="${index}">${expand ? tr("Expand slices") : tr("Collapse slices")}</button>`;
          }
          heading = `<div class="sliceHeader">${heading}<small>${tr("Slices")} · ${count}</small>${toggle}</div>`;
        }
        const missing = a.query
          ? tr("No matches")
          : storage
            ? tr("Waiting for a read or write through this library.")
            : tr("No visible entries");
        return `<section>${heading}${s.unavailable ? empty(tr("Unavailable")) : fields?.join("") || (root?.children ? empty(missing) : tree(root, [s.name]))}</section>`;
      })
      .join("");
    const message = status(a, stores, limited);
    const key = {
      state: "liveState",
      storage: "liveStorage",
      keychain: "secureStorage",
      keystore: "secureStorage",
    }[a.view];
    const filter = !storage && a.data?.filtered && !a.data.off;
    const action = filter
      ? `<p class="liveNote">${tr("Recording filters limit this tree.")} ${currentDevice()?.capture ? `<button type="button" class="link" data-action="capture" data-enable="statePaths">${tr("Edit paths")}</button>` : ""}</p>`
      : a.data?.off
        ? capturePanel.offer(key)
        : !rows && a.data && !a.error
          ? guidance(a.view)
          : "";
    // Retain a reveal only while the same value at the same path stays visible.
    a.revealed = revealed;
    a.leaves = leaves;
    a.sliceGroups = sliceGroups;
    node.innerHTML = `<div class="panelHead"><h2>${storage ? tr("Current library entries") : tr("Current state")}</h2>
     ${a.id ? `<button class="link" data-live="refresh" ${a.busy ? "disabled" : ""}>${tr("Refresh")}</button>` : ""}
    </div>${message && !(a.data?.off && action) ? `<p class="liveNote">${message}</p>` : ""}${action}
    ${rows ? `<div class="liveTree">${rows}</div><div class="tableFilters"><label>${icon("search", 14)}<input type="search" aria-label="${tr("Filter keys and values")}" placeholder="${tr("Filter keys and values")}" value="${esc(a.query)}"></label><small>${tr("Live only")} · ${esc(new Date(a.updated).toLocaleTimeString(locale))}</small></div>` : ""}`;
    if (rows) {
      node.querySelector(".liveTree").scrollTop = old;
      if (prior?.type === "search" && !prior.isConnected) {
        const field = node.querySelector("input");
        field.focus({ preventScroll: true });
        field.setSelectionRange(prior.selectionStart, prior.selectionEnd);
      } else if (prior?.dataset.slices != null) {
        node
          .querySelector(`[data-slices="${prior.dataset.slices}"]`)
          ?.focus({ preventScroll: true });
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
      const data = await call(
        a.view,
        a.id,
        Array.from(a.expanded, (key) => JSON.parse(key)),
      );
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
        if (a.pending) {
          a.pending = false;
          refresh();
        }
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
        searchCollapsed: new Set(),
        initialized: new Set(),
        expanded: new Set(),
        revealed: new Map(),
        query: "",
      };
      node.oninput = (e) => {
        if (e.target.type === "search") {
          active.query = e.target.value;
          active.searchCollapsed.clear();
          paint();
        }
      };
      node.onclick = (e) => {
        const b = e.target.closest("button");
        if (!b || b.dataset.action || !active || !allowed()) return;
        const a = active;
        if (b.dataset.live === "refresh") return refresh();
        if (b.dataset.slices != null) {
          const group = a.sliceGroups[b.dataset.slices];
          if (!group) return;
          for (const id of group.branches) {
            if (group.expand) a.collapsed.delete(id);
            else a.collapsed.add(id);
          }
        } else if (b.dataset.leaf != null) {
          const { id, value } = a.leaves[b.dataset.leaf];
          if (!a.revealed.delete(id)) a.revealed.set(id, value);
        } else if (b.dataset.branch && a.data.legacy) {
          // v1 sends only the top level and explicitly requested branches.
          const key = b.dataset.branch;
          if (a.expanded.delete(key)) {
            const prefix = key.slice(0, -1) + ",";
            for (const path of a.expanded)
              if (path.startsWith(prefix)) a.expanded.delete(path);
          } else {
            if (a.expanded.size >= 64)
              return toast(tr("Collapse a branch before opening another."));
            a.expanded.add(key);
            if (a.busy) a.pending = true;
            else refresh();
          }
        } else if (b.dataset.branch) {
          const set =
            a.view === "state" && a.query ? a.searchCollapsed : a.collapsed;
          if (!set.delete(b.dataset.branch)) set.add(b.dataset.branch);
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
      !a.data?.off &&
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
