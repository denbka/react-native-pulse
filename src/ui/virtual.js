"use strict";

// Fixed-height rows share a single scroll surface. Only the rows around the
// viewport are mounted. A remote list keeps at most four pages of previews.
function createVirtualTable() {
  const pageSize = 96;
  const height = 48;
  const margin = 8;
  let release;

  function dispose() {
    release?.();
    release = null;
  }

  function mount(root, { total, columns, row, items, loadPage, first, label }) {
    dispose();
    if (!root || !total) return;
    root.scrollTop = 0;
    root.classList.add("virtual");
    root.innerHTML = `<div class="scrollSpace" style="height:${total * height}px">
      <table class="windowRows" aria-rowcount="${total}"><colgroup>${columns.map((width) => `<col style="width:${width}">`).join("")}</colgroup><tbody></tbody></table>
    </div>`;
    const table = root.querySelector("table");
    table.setAttribute("aria-label", label);
    const body = table.tBodies[0];
    const cache = new Map();
    const pending = new Map();
    if (first) cache.set(0, first);
    let active = true,
      frame,
      start = 0,
      end = 0,
      dirty = true,
      focusIndex;

    function schedule() {
      if (active && !frame) frame = requestAnimationFrame(paint);
    }

    function fetchPage(offset) {
      if (pending.has(offset) || cache.has(offset)) return;
      const request = new AbortController();
      pending.set(offset, request);
      loadPage(offset, request.signal)
        .then((page) => {
          if (!active || request.signal.aborted) return;
          // Eviction removes the oldest rows. Earlier offsets remain stable.
          if (page.total < total) {
            total = page.total;
            root.firstElementChild.style.height = `${total * height}px`;
            table.setAttribute("aria-rowcount", total);
            if (!total) {
              dispose();
              root.innerHTML = empty(tr("Entries expired. Refresh the list."));
              return;
            }
          }
          cache.set(offset, page.events);
          if (cache.size > 4) {
            const farthest = [...cache.keys()].sort(
              (a, b) => Math.abs(b - start) - Math.abs(a - start),
            )[0];
            cache.delete(farthest);
          }
          // A second page can finish before the scheduled paint. Keep the
          // visible range intact so eviction never discards that response.
          dirty = true;
          // Background WebKit can pause animation frames during keyboard navigation.
          if (focusIndex != null) paint();
          else schedule();
        })
        .catch((err) => {
          if (active && !request.signal.aborted) toast(err.message);
        })
        .finally(() => {
          if (pending.get(offset) === request) pending.delete(offset);
        });
    }

    function paint() {
      frame = 0;
      if (!active || !root.isConnected) return;
      const top = Math.floor(root.scrollTop / height);
      const bottom = Math.min(
        total,
        Math.ceil((root.scrollTop + root.clientHeight) / height),
      );
      if (
        !dirty &&
        top >= start + (start ? 3 : 0) &&
        bottom <= end - (end === total ? 0 : 3)
      )
        return;
      dirty = false;
      start = Math.max(0, top - margin);
      end = Math.min(total, bottom + margin);
      for (const [offset, request] of pending) {
        if (offset >= end || offset + pageSize <= start) {
          request.abort();
          pending.delete(offset);
        }
      }
      const focused = document.activeElement?.closest("tr[aria-rowindex]");
      if (focusIndex == null && body.contains(focused))
        focusIndex = Number(focused.getAttribute("aria-rowindex")) - 1;
      const rows = [];
      for (let i = start; i < end; i++) {
        const offset = i - (i % pageSize);
        if (loadPage) fetchPage(offset);
        const item = items ? items[i] : cache.get(offset)?.[i - offset];
        const html = item
          ? row(item, i)
          : `<tr class="loadingRow"><td colspan="${columns.length}">${tr("Loading…")}</td></tr>`;
        rows.push(html.replace("<tr", `<tr aria-rowindex="${i + 1}"`));
      }
      table.style.transform = `translateY(${start * height}px)`;
      body.innerHTML = rows.join("");
      if (focusIndex != null) {
        const target = body.querySelector(
          `[aria-rowindex="${focusIndex + 1}"]`,
        );
        if (!target?.classList.contains("loadingRow")) {
          (target?.querySelector("button") || target)?.focus({
            preventScroll: true,
          });
          focusIndex = undefined;
        }
      }
    }

    function keyboard(e) {
      const current = e.target.closest("tr[aria-rowindex]");
      if (!current || !["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key))
        return;
      e.preventDefault();
      const index = Number(current.getAttribute("aria-rowindex")) - 1;
      focusIndex = Math.max(
        0,
        Math.min(
          total - 1,
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? total - 1
              : index + (e.key === "ArrowUp" ? -1 : 1),
        ),
      );
      const y = focusIndex * height;
      if (y < root.scrollTop) root.scrollTop = y;
      else if (y + height > root.scrollTop + root.clientHeight)
        root.scrollTop = y + height - root.clientHeight;
      dirty = true;
      paint();
    }
    const resize = new ResizeObserver(schedule);
    resize.observe(root);
    root.addEventListener("scroll", schedule, { passive: true });
    root.addEventListener("keydown", keyboard);
    release = () => {
      active = false;
      resize.disconnect();
      cancelAnimationFrame(frame);
      for (const request of pending.values()) request.abort();
      root.removeEventListener("scroll", schedule);
      root.removeEventListener("keydown", keyboard);
    };
    paint();
  }
  return { mount, dispose };
}
const virtualTable = createVirtualTable(),
  renderTable = createVirtualTable();
