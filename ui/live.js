"use strict";

// Live values only exist in this panel. They are never added to logPage,
// session reports, storage operation history or persistent preferences.
const previewPanel = (() => {
  let active,
    sequence = 0;
  const allowed = () =>
    nativeDebugger &&
    autoSelect &&
    online &&
    currentDevice()?.source === "rn" &&
    currentDevice().active &&
    !document.hidden;
  const secure = () => view === "keychain" || view === "keystore";
  const call = (area, id, expanded = []) =>
    nativeDebugger("preview", { area, id, expanded });
  function clear() {
    const last = active;
    if (!last) return;
    active = null;
    sequence++;
    clearTimeout(last.timeout);
    if (last.busy) call("cancel", last.id).catch(() => {});
    last.node.replaceChildren();
  }
  function hide() {
    clear();
    mount();
  }
  function paint() {
    const a = active;
    if (!a) return;
    const node = a.node;
    const selectedSource = $("#library")?.value;
    const stores = (a.data?.stores || []).filter(
      (s) =>
        !selectedSource ||
        s.name === selectedSource ||
        s.name.startsWith(selectedSource + " · "),
    );
    const message = !allowed()
      ? tr("Available in a live desktop session.")
      : !a.visible
        ? tr(
            "Only development entries shared by each library are shown. Access expires in 60 seconds.",
          )
        : a.error
          ? tr("No live response. Check the agent version and connection.")
          : !a.data
            ? tr("Waiting for the agent…")
            : a.data.off
              ? secure()
                ? tr("Enable dangerAccess in the development agent.")
                : tr("Live state is disabled in the agent.")
              : a.data.limited
                ? tr("Preview limit reached. Collapse unused branches.")
                : !stores.length
                  ? view !== "state"
                    ? tr("No library has supplied previewEntries.")
                    : tr("Waiting for a connected store.")
                  : "";
    const old = node.querySelector(".liveTree")?.scrollTop || 0;
    const prior = node.querySelector("input");
    const focused = prior === document.activeElement;
    const tree = (entry, path, depth = 0) => {
      if (!entry) return "";
      const key = path.at(-1),
        id = JSON.stringify(path);
      const open = a.expanded.has(id);
      const leaf = Object.hasOwn(entry, "value");
      const value = leaf
        ? JSON.stringify(entry.value)
        : entry.kind + (entry.size != null ? " (" + entry.size + ")" : "");
      const children =
        open && entry.children
          ? entry.children
              .map(([k, v]) => tree(v, [...path, k], depth + 1))
              .join("")
          : "";
      if (
        a.query &&
        !children &&
        !(key + " " + value).toLowerCase().includes(a.query.toLowerCase())
      )
        return "";
      const tag = leaf ? "div" : "button";
      return `<${tag} class="branch" style="--level:${depth}" ${leaf ? "" : `data-branch="${esc(id)}" aria-expanded="${open}"`}><span>${leaf ? "" : icon(open ? "down" : "right", 13)}${esc(key)}</span><code>${esc(value)}</code></${tag}>${children}${entry.limited && open ? `<small>${tr("Preview limit reached. Collapse unused branches.")}</small>` : ""}`;
    };
    const rows = stores
      .map((s) => {
        const root = s.root;
        const fields = root?.children
          ?.map(([k, v]) => tree(v, [s.name, k]))
          .join("");
        return `<section><h3>${esc(s.name)}</h3>${s.unavailable ? empty(tr("Unavailable")) : fields || (root?.children ? empty(a.query ? tr("No matches") : tr("No visible entries")) : tree(root, [s.name]))}${root?.limited ? `<small>${tr("Preview limit reached. Collapse unused branches.")}</small>` : ""}</section>`;
      })
      .join("");
    node.innerHTML = `<div class="panelHead"><h2>${view !== "state" ? tr("Current library entries") : tr("Current state")}</h2><div class="liveActions">
     ${a.visible ? `<button class="link" data-live="refresh" ${a.busy ? "disabled" : ""}>${tr("Refresh")}</button>` : ""}
     ${secure() && allowed() ? `<button class="outline" data-live="reveal">${a.visible ? tr("Hide values") : tr("Show development values")}</button>` : ""}
    </div></div>${message ? `<p class="liveNote">${message}</p>` : ""}
    ${rows ? `<div class="liveTree">${rows}</div><div class="tableFilters"><label>${icon("search", 14)}<input type="search" aria-label="${tr("Filter keys and values")}" placeholder="${tr("Filter keys and values")}" value="${esc(a.query)}"></label><small>${tr("Live only")} · ${esc(new Date(a.updated).toLocaleTimeString(locale))}</small></div>` : ""}`;
    if (rows) {
      node.querySelector(".liveTree").scrollTop = old;
      if (focused) {
        const field = node.querySelector("input");
        field.focus({ preventScroll: true });
        field.setSelectionRange(prior.selectionStart, prior.selectionEnd);
      }
    }
  }
  async function refresh() {
    const a = active;
    if (
      !a?.visible ||
      !allowed() ||
      a.id !== currentDevice().id ||
      view !== a.view
    )
      return;
    const ticket = ++sequence;
    a.busy = true;
    a.error = false;
    paint();
    try {
      const data = await call(
        a.view,
        a.id,
        [...a.expanded].map((key) => JSON.parse(key)),
      );
      if (
        ticket !== sequence ||
        active !== a ||
        !allowed() ||
        currentDevice().id !== a.id
      )
        return;
      if (!Array.isArray(data?.stores)) throw Error();
      a.data = data;
      a.updated = Date.now();
    } catch {
      if (ticket !== sequence) return;
      a.error = true;
      a.data = null;
    } finally {
      if (ticket === sequence && a === active) {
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
        visible: !!id && !secure(),
        expanded: new Set(),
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
        if (b.dataset.live === "reveal") {
          if (a.visible) return hide();
          a.visible = true;
          a.timeout = setTimeout(hide, 60000);
        } else if (b.dataset.branch) {
          if (!a.expanded.delete(b.dataset.branch)) {
            if (a.expanded.size >= 64)
              return toast(
                tr("Preview limit reached. Collapse unused branches."),
              );
            a.expanded.add(b.dataset.branch);
          }
        }
        refresh();
      };
    }
    const a = active;
    slot.replaceChildren(a.node);
    paint();
    if (first && a.visible) refresh();
  }
  function tick() {
    const a = active;
    if (!a) return;
    if (!allowed() || a.id !== currentDevice().id) {
      if (a.id) hide();
      return;
    }
    if (
      a.visible &&
      !a.busy &&
      !a.error &&
      !a.data?.off &&
      polling &&
      Date.now() - a.updated > (secure() ? 5000 : 1500) &&
      !$("#dialog").open
    )
      refresh();
  }
  window.addEventListener("pagehide", clear);
  window.addEventListener("blur", () => {
    if (active?.visible && secure()) hide();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) clear();
    else mount();
  });
  return { mount, clear, tick };
})();
