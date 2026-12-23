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
  const call = (area, id, expanded, target) =>
    nativeDebugger("preview", { area, id, expanded, target });
  const entries = createEntryView(
    call,
    paint,
    (a) =>
      a === active &&
      allowed() &&
      a.view === view &&
      a.id === currentDevice().id,
  );
  function clear() {
    const last = active;
    if (!last) return;
    active = null;
    last.dispose?.();
    entries.hide(last);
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
    if (a.target && !stores.length)
      return tr("This entry is no longer available.");
    if (limited)
      return a.pages.length
        ? tr("Open a value or go to the next page to see more.")
        : tr("The snapshot is too large to display in full.");
    if (stores.some((s) => s.browse))
      return tr(
        "Choose a key to read its value. Refresh reloads the key list.",
      );
    if (stores.length || (a.view === "state" && a.data.filtered)) return "";
    return a.view === "state"
      ? tr(
          "No store connected. Add pulse.redux to your middleware or register a state adapter, then reload the app.",
        )
      : tr("Connect MMKV or a persistence adapter to browse saved entries.");
  }
  function navigate(a, target, root = false, replace = false) {
    // Keep only addresses and the view position. Fetch fresh data on return.
    if (target) {
      if (!replace)
        a.stack.push({
          target: a.target,
          query: a.query,
          scroll: a.viewport?.position(),
        });
      a.target = target;
      a.query = "";
      a.restore = { offset: 0 };
    } else {
      const previous = root ? a.stack.splice(0)[0] : a.stack.pop();
      if (!previous) return;
      a.target = previous.target;
      a.query = previous.query;
      a.restore = previous.scroll;
    }
    entries.hide(a, false);
    a.data = null;
    a.error = false;
    a.revealed.clear();
    a.searchCollapsed.clear();
    if (a.busy) a.pending = true;
    else refresh();
    paint();
  }
  function navigation(a) {
    if (!a.target) return "";
    const { source, path, offset } = a.target;
    return `<div class="liveLocation"><button type="button" class="link" data-live="back">${tr("Back")}</button>${a.stack.length > 1 ? `<button type="button" class="link" data-live="root">${tr("All entries")}</button>` : ""}<code>${[source, ...path].map(esc).join(" › ")}${offset ? " · " + tr("Starting at") + " " + (offset + 1) : ""}</code></div>`;
  }
  function libraryTools(a) {
    if (!a.data?.stores.length) return "";
    const select =
      a.sources?.length > 1
        ? `<select data-live-store aria-label="${tr("Current library entries")}"><option value="">${tr("All stores")}</option>${a.sources.map((name, i) => `<option value="${i}" ${a.target?.source === name ? "selected" : ""}>${esc(name)}</option>`).join("")}</select>`
        : "";
    const mask =
      a.view === "storage"
        ? `<button type="button" class="link" data-live="mask" aria-pressed="${!!a.hideValues}">${a.hideValues ? tr("Show values") : tr("Hide values")}</button>`
        : "";
    return select || mask
      ? `<div class="liveLibraries">${select}${mask}</div>`
      : "";
  }
  // Build a bounded hint from the received tree. Never ask the app for extra
  // fields just to illustrate a collapsed Redux slice.
  function sliceSample(root) {
    const values = [];
    let left = 24,
      more = false;
    const compact = (text, n) =>
      text.length > n
        ? text.slice(0, n).replace(/[\ud800-\udbff]$/, "") + "…"
        : text;
    function collect(node, path, depth) {
      if (!node || node.restricted || node.unavailable) return;
      if (node.next || node.deferred) more = true;
      if (node.deferred) return;
      if (Object.hasOwn(node, "value")) {
        const v =
          typeof node.value === "string" ? compact(node.value, 48) : node.value;
        values.push(path + " = " + JSON.stringify(v));
        return;
      }
      for (const [key, child] of node.children || []) {
        if (!left || depth === 5 || values.length === 2) {
          more = true;
          break;
        }
        left--;
        const segment = compact(key, 24);
        const part =
          node.kind === "Array" && /^\d+$/.test(key)
            ? "[" + key + "]"
            : /^[\w$]+$/.test(segment)
              ? (path ? "." : "") + segment
              : "[" + JSON.stringify(segment) + "]";
        collect(child, path + part, depth + 1);
      }
    }
    collect(root, "", 0);
    return values.length ? values.join(" · ") + (more ? " · …" : "") : "";
  }
  function paint() {
    const a = active;
    if (!a) return;
    const node = a.node;
    a.dispose?.();
    a.dispose = undefined;
    const viewport = createLiveWindow(
      node,
      a.restore ?? a.viewport?.position(),
    );
    a.viewport = viewport;
    const storage = a.view !== "state";
    const stores = a.data?.stores || [];
    a.entries = [];
    a.formats = [];
    if (storage && !a.target && a.data)
      a.sources = a.data.legacy ? [] : stores.map((s) => s.name);
    const plain = new Set(
      stores
        .filter((s) => a.view === "storage" && s.persist)
        .map((s) => s.name),
    );
    let limited = a.data?.limited;
    const prior = document.activeElement;
    const query = a.query.toLowerCase();
    const searching = query && !a.data?.legacy;
    const collapsed = searching ? a.searchCollapsed : a.collapsed;
    const revealed = new Map();
    const pages = [];
    function page(entry, path, depth = 0) {
      if (a.data?.legacy || !(entry?.deferred || entry?.next)) return "";
      const [source, ...keys] = path;
      const index =
        pages.push({
          source,
          path: keys,
          offset: entry.next || 0,
          ...((keys.length <= 1 || a.target?.format === "json") &&
          a.target?.format
            ? { format: a.target.format }
            : {}),
          ...(a.target?.keyFilter ? { keyFilter: a.target.keyFilter } : {}),
        }) - 1;
      if (entry.deferred)
        return `<button type="button" class="branch" style="--level:${depth}" data-page="${index}"><span>${esc(path.at(-1))}</span><code>${tr("Open value")}</code></button>`;
      const jump =
        entry.kind === "Array" && entry.size > 0
          ? `<form data-index="${index}"><input type="number" aria-label="${tr("Array index")}" required min="0" max="${esc(entry.size - 1)}" step="1" placeholder="0–${esc(entry.size - 1)}"><button type="submit" class="link">${tr("Go to index")}</button></form>`
          : "";
      return `<div class="liveMore" style="--level:${depth}"><button type="button" class="link" data-page="${index}">${tr("Next page")} · ${entry.next + 1}${entry.size != null ? " / " + esc(entry.size) : ""}</button>${jump}</div>`;
    }
    const leaves = [],
      sliceGroups = [];
    const original = a.view === "storage" && a.target?.format !== "json";
    function tree(
      rows,
      entry,
      path,
      depth = 0,
      parentMatch = false,
      store = null,
    ) {
      if (!entry) return false;
      const key = path.at(-1);
      const restricted = entry.restricted === true;
      const leaf = restricted || Object.hasOwn(entry, "value");
      const masked =
        storage &&
        leaf &&
        !entry.unavailable &&
        !restricted &&
        (a.view !== "storage" || !!a.hideValues);
      const id = !leaf || masked ? JSON.stringify(path) : null;
      const shown =
        masked && a.revealed.has(id) && a.revealed.get(id) === entry.value;
      const open = a.data.legacy ? a.expanded.has(id) : !collapsed.has(id);
      if (entry.limited) limited = true;
      const sample =
        !storage && !a.data.legacy && !query && !open && !leaf && store?.redux
          ? sliceSample(entry)
          : "";
      function value() {
        if (restricted) return tr("Values hidden by the app");
        if (!leaf)
          return (
            sample ||
            entry.kind + (entry.size != null ? " (" + entry.size + ")" : "")
          );
        return masked && !shown
          ? "********"
          : persistView.value(entry, original);
      }
      const matches =
        searching && (parentMatch || String(key).toLowerCase().includes(query));
      // Reserve the parent's position before walking its children. Search
      // examines collapsed branches too, without building any offscreen HTML.
      const start = rows.length;
      rows.push({ path, render, layout });
      if (!leaf && (open || searching))
        for (const [k, v] of entry.children || [])
          tree(rows, v, [...path, k], depth + 1, matches);
      if (
        query &&
        !matches &&
        rows.length === start + 1 &&
        !(key + " " + value()).toLowerCase().includes(query)
      ) {
        rows.length = start;
        return false;
      }
      if (!open) rows.length = start + 1;
      if (shown) revealed.set(id, entry.value);
      const more =
        !restricted && (open || entry.deferred) ? page(entry, path, depth) : "";
      const index = masked ? leaves.push({ id, value: entry.value }) - 1 : null;
      return true;

      function layout(width) {
        if (
          more ||
          sample ||
          restricted ||
          entry.unavailable ||
          entry.ambiguous ||
          store?.persist ||
          masked
        )
          return;
        return viewport.line(width, key, depth, leaf, entry.value, original);
      }

      function render() {
        const selector = store && persistView.select(a, store, key);
        const line = (row) =>
          selector ? `<div class="entryLine">${row}${selector}</div>` : row;
        if (entry.deferred && !restricted) return line(more);
        const tag = leaf && !masked ? "div" : "button";
        let attrs = restricted ? "data-restricted" : "";
        if (entry.ambiguous && !masked)
          attrs = `title="${tr("MMKV returns the same data for false and empty text. Choose a type to read this key.")}"`;
        if (masked) {
          attrs = `data-leaf="${index}" aria-pressed="${shown}" title="${tr(shown ? "Hide value" : "Show value")}"`;
        } else if (!leaf) {
          attrs = `data-branch="${esc(id)}" aria-expanded="${open}"`;
          if (sample) attrs += " data-sample";
        }
        if (original && leaf && (!masked || shown)) attrs += " data-original";
        const row = `<${tag} class="branch" style="--level:${depth}" ${attrs}><span>${leaf ? "" : icon(open ? "down" : "right", 13)}${esc(key)}</span>${viewport.code(value())}</${tag}>`;
        return line(row) + more;
      }
    }
    const rows = stores
      .map((s) => {
        const root = s.root;
        const path = [s.name, ...(a.target?.path || [])];
        if (root?.limited) limited = true;
        const browse =
          !!s.browse && (a.view === "keychain" || a.view === "keystore");
        const persistent =
          (browse || plain.has(s.name)) && !a.target?.path.length;
        const slices = ((!storage && s.redux) || persistent) && root?.children;
        const branches = slices
          ? slices
              .filter(([, v]) => !v.restricted && v.children?.length)
              .map(([k]) => JSON.stringify([s.name, k]))
          : [];
        const fields = [];
        let matched = 0;
        if (root?.children) {
          for (const [k, v] of root.children) {
            if (browse) {
              const html = entries.row(a, s, k);
              if (html) {
                fields.push({ path: [...path, k], render: () => html });
                matched++;
              }
            } else if (
              tree(fields, v, [...path, k], 0, false, slices ? s : null)
            )
              matched++;
          }
        } else tree(fields, root, path);
        let heading = `<h3>${esc(s.name)}</h3>`;
        if (path.length === 2 && plain.has(s.name))
          heading = `<div class="sliceHeader">${heading}${persistView.select(a, s, path[1], true)}</div>`;
        if (slices) {
          const count = query ? matched + " / " + slices.length : slices.length;
          let toggle = "";
          if (branches.length && !query) {
            const expand = branches.every((id) => a.collapsed.has(id));
            const index = sliceGroups.push({ branches, expand }) - 1;
            const action = persistent
              ? expand
                ? tr("Expand entries")
                : tr("Collapse entries")
              : expand
                ? tr("Expand slices")
                : tr("Collapse slices");
            toggle = `<button type="button" class="link" data-slices="${index}">${action}</button>`;
          }
          heading = `<div class="sliceHeader">${heading}<small>${persistent ? tr("Keys") : tr("Slices")} · ${persistent && !query ? (root.size ?? count) : count}</small>${toggle}${persistent ? persistView.search(a, s) : ""}</div>`;
        }
        const missing =
          a.query || a.target?.keyFilter
            ? tr("No matches")
            : storage && !persistent
              ? tr("Waiting for a read or write through this library.")
              : tr("No visible entries");
        return `<section>${heading}${root?.children ? page(root, path) : ""}${s.unavailable ? empty(tr("Unavailable")) : viewport.section(fields) || empty(missing)}</section>`;
      })
      .join("");
    a.pages = pages;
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
        : !rows && !a.target && a.data && !a.error
          ? guidance(a.view)
          : "";
    // Retain a reveal only while the same value at the same path stays visible.
    a.revealed = revealed;
    a.leaves = leaves;
    a.sliceGroups = sliceGroups;
    const header = `<div class="panelHead"><h2>${storage ? tr("Current library entries") : tr("Current state")}</h2>
     ${a.id ? `<button class="link" data-live="refresh" ${a.busy || a.selected?.pending ? "disabled" : ""}>${tr("Refresh")}</button>` : ""}
    </div>${storage ? libraryTools(a) : ""}${navigation(a)}${message && !(a.data?.off && action) ? `<p class="liveNote">${message}</p>` : ""}${action}`;
    const filters = rows
      ? `<label>${icon("search", 14)}<input type="search" aria-label="${tr("Filter keys and values")}" placeholder="${tr("Filter keys and values")}" value="${esc(a.query)}"></label><small>${tr("Live only")} · ${esc(new Date(a.updated).toLocaleTimeString(locale))}</small>`
      : "";
    const surface = node.querySelector(".liveTree");
    if (rows && surface?.isConnected) {
      // Detaching the native scroll surface cancels trackpad momentum.
      surface.previousElementSibling.innerHTML = header;
      surface.innerHTML = rows;
      surface.nextElementSibling.innerHTML = filters;
    } else {
      node.innerHTML = `<div class="liveHeading">${header}</div>${rows ? `<div class="liveTree">${rows}</div><div class="tableFilters">${filters}</div>` : ""}`;
    }
    if (rows) {
      a.dispose = viewport.mount(node.querySelector(".liveTree"));
      a.restore = undefined;
      if (prior?.type === "search" && !prior.isConnected) {
        const field = node.querySelector(`input[type="search"]`);
        field.focus({ preventScroll: true });
        field.setSelectionRange(prior.selectionStart, prior.selectionEnd);
      } else if (prior?.dataset.entry != null) {
        node
          .querySelector(`[data-entry="${prior.dataset.entry}"]`)
          ?.focus({ preventScroll: true });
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
    const target = a.target;
    let unchanged = false;
    a.busy = true;
    if (entries.hide(a, false)) paint();
    a.error = false;
    const button = a.node.querySelector('[data-live="refresh"]');
    if (button) button.disabled = true;
    try {
      const data = await call(
        a.view,
        a.id,
        Array.from(a.expanded, (key) => JSON.parse(key)),
        target,
      );
      if (
        active !== a ||
        !allowed() ||
        currentDevice().id !== a.id ||
        target !== a.target
      )
        return;
      if (
        !Array.isArray(data?.stores) ||
        (target &&
          !data.off &&
          (!data.targeted || data.stores.some((s) => s.name !== target.source)))
      )
        throw Error();
      unchanged =
        !data.legacy &&
        !data.off &&
        (a.view === "state" || a.view === "storage") &&
        sameLiveSnapshot(a.data, data);
      if (!unchanged) a.data = data;
    } catch {
      if (target !== a.target) return;
      a.error = true;
      a.data = null;
    } finally {
      if (a === active) {
        a.updated = Date.now();
        a.busy = false;
        if (unchanged) {
          const refreshButton = a.node.querySelector('[data-live="refresh"]');
          if (refreshButton) refreshButton.disabled = false;
          const time = a.node.querySelector(".tableFilters small");
          if (time)
            time.textContent =
              tr("Live only") +
              " · " +
              new Date(a.updated).toLocaleTimeString(locale);
        } else paint();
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
        locale,
        collapsed: new Set(),
        searchCollapsed: new Set(),
        stack: [],
        expanded: new Set(),
        revealed: new Map(),
        query: "",
      };
      node.addEventListener?.(
        "scroll",
        () => {
          if (active?.node === node) active.lastMove = Date.now();
        },
        { capture: true, passive: true },
      );
      node.oninput = (e) => {
        if (e.target.type === "search") {
          entries.hide(active);
          active.query = e.target.value;
          active.restore = { offset: 0 };
          active.searchCollapsed.clear();
          paint();
        }
      };
      node.onchange = (e) => {
        if (!active || active.node !== node || !allowed()) return;
        if (e.target.dataset.format != null) {
          const selection = persistView.change(active, e.target);
          if (selection)
            navigate(active, selection.target, false, selection.replace);
          return;
        }
        if (e.target.dataset.liveStore == null) return;
        if (!e.target.value) return navigate(active, null, true);
        const source = active.sources[e.target.value];
        if (source) navigate(active, { source, path: [], offset: 0 });
      };
      node.onsubmit = (e) => {
        e.preventDefault();
        if (!active || active.node !== node || !allowed()) return;
        if (e.target.dataset.find != null) {
          const filtered = persistView.filter(active, e.target);
          if (filtered) navigate(active, filtered);
          return;
        }
        const field = e.target.querySelector("input");
        const target = active.pages[e.target.dataset.index];
        if (!target || !field?.checkValidity()) return;
        navigate(active, {
          source: target.source,
          path: [...target.path, String(field.valueAsNumber)],
          ...(target.format === "json" ? { format: "json" } : {}),
          offset: 0,
        });
      };
      node.onclick = (e) => {
        const b = e.target.closest("button");
        if (
          !b ||
          b.getAttribute?.("type") === "submit" ||
          b.dataset.action ||
          !active ||
          !allowed()
        )
          return;
        const a = active;
        if (b.dataset.live === "refresh") return refresh();
        if (b.dataset.entry != null)
          return entries.select(a, b.dataset.entry, b.dataset.continue != null);
        if (b.dataset.live === "mask") {
          a.hideValues = !a.hideValues;
          a.revealed.clear();
          return paint();
        }
        if (b.dataset.live === "back" || b.dataset.live === "root")
          return navigate(a, null, b.dataset.live === "root");
        if (b.dataset.page != null) {
          const target = a.pages[b.dataset.page];
          if (target) return navigate(a, target);
          return;
        }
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
          const set = a.query ? a.searchCollapsed : a.collapsed;
          if (!set.delete(b.dataset.branch)) set.add(b.dataset.branch);
        }
        paint();
      };
    }
    if (active.node.parentElement !== slot) {
      slot.replaceChildren(active.node);
      active.viewport?.reconnect();
    }
    if (first || active.locale !== locale || !id) {
      active.locale = locale;
      paint();
    }
    if (first && id) refresh();
  }
  function tick() {
    const a = active;
    if (!a) return;
    if (!allowed() || a.id !== currentDevice().id) return mount();
    if (
      !a.busy &&
      !a.selected &&
      !a.data?.stores.some((s) => s.browse) &&
      !a.node.querySelector(
        ".liveMore input:focus, .liveKeys:focus-within, [data-live-store]:focus, [data-format]:focus",
      ) &&
      !a.data?.off &&
      polling &&
      Date.now() - a.updated > 1500 &&
      Date.now() - (a.lastMove || 0) > 180 &&
      !$("#dialog").open
    )
      refresh();
  }
  window.addEventListener("pagehide", clear);
  window.addEventListener("blur", () => {
    if (active && (entries.hide(active) || active.revealed.size)) {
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
