"use strict";

// Live IPC returns a fresh JSON tree on every poll. Compare the data in place
// so unchanged trees keep their DOM, text selection and scroll positions.
function sameLiveSnapshot(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++)
      if (!sameLiveSnapshot(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) if (!sameLiveSnapshot(a[key], b[key])) return false;
  return true;
}

// A pixel offset alone drifts as tall blocks replace their estimated
// heights. Remember only geometry, never values from a previous snapshot.
function livePosition(root) {
  const offset = root?.scrollTop || 0;
  if (!offset || !root.querySelectorAll) return { offset };
  const top = root.getBoundingClientRect().top;
  const heights = [];
  let anchor;
  for (const node of root.querySelectorAll("[data-live-block]")) {
    const rect = node.getBoundingClientRect();
    if (!anchor && rect.top <= top && rect.bottom > top) {
      for (let i = 0; i < node.children.length; i++) {
        const row = node.children[i].getBoundingClientRect();
        if (row.bottom > top) {
          anchor = { block: heights.length, row: i, delta: row.top - top };
          break;
        }
      }
    }
    heights.push(rect.height);
  }
  return { offset, heights, anchor };
}

// Unlike the history table, tree rows can wrap, contain controls or show
// multiline text. Measure groups after rendering and reuse their height while
// off screen. The full page stays available to search and branch navigation.
function createLiveWindow(panel, position) {
  const blocks = [],
    texts = [];
  const blockSize = 32;
  const dom = typeof panel.querySelectorAll === "function";
  const join = (rows) => rows.map((render) => render()).join("");
  function section(rows) {
    if (!dom || rows.length <= 128) return join(rows);
    let html = "";
    for (let i = 0; i < rows.length; i += blockSize) {
      const group = rows.slice(i, i + blockSize);
      const id = blocks.push({ group }) - 1;
      html += `<div data-live-block="${id}" style="height:${position.heights?.[id] || 33 * group.length}px"></div>`;
    }
    return html;
  }

  // Bypass the HTML parser for long or binary-looking text. This preserves
  // literal CR, LF and NUL and avoids expanding thousands of embedded quotes.
  function code(value) {
    if (
      dom &&
      typeof value === "string" &&
      (value.length > 512 || /[\r\0]/.test(value))
    )
      return `<code data-text="${texts.push(value) - 1}"></code>`;
    return `<code>${esc(value)}</code>`;
  }
  function fill(root) {
    for (const element of root.querySelectorAll("code[data-text]"))
      element.textContent = texts[element.dataset.text];
  }

  function mount(root) {
    if (dom) fill(root);
    root.scrollTop = position.offset;
    if (!blocks.length) return;
    for (const node of root.querySelectorAll("[data-live-block]"))
      blocks[node.dataset.liveBlock].node = node;

    function update() {
      if (!root.isConnected) return;
      const { top, bottom } = root.getBoundingClientRect();
      const end =
        root.scrollTop > 0 &&
        root.scrollTop + root.clientHeight >= root.scrollHeight - 1;
      const changes = [];
      let anchor, previous;
      for (const block of blocks) {
        const { node } = block;
        const rect = node.getBoundingClientRect();
        const visible = rect.bottom >= top - 480 && rect.top <= bottom + 480;
        if (!anchor && rect.bottom > top) {
          anchor = node;
          previous = rect.top;
        }
        if (
          visible !== node.hasChildNodes() &&
          (visible || !node.contains(document.activeElement))
        )
          changes.push({ block, visible, height: rect.height });
      }
      if (!changes.length) return;
      for (const { block, visible, height } of changes) {
        const { node } = block;
        if (visible) {
          node.style.height = "";
          node.innerHTML = block.html ??= join(block.group);
          fill(node);
        } else {
          node.style.height = height + "px";
          node.replaceChildren();
        }
      }
      if (end) root.scrollTop = root.scrollHeight;
      else if (anchor)
        root.scrollTop += anchor.getBoundingClientRect().top - previous;
    }
    update();
    const saved = position.anchor;
    if (saved) {
      const row = blocks[saved.block]?.node.children[saved.row];
      if (row)
        root.scrollTop +=
          row.getBoundingClientRect().top -
          root.getBoundingClientRect().top -
          saved.delta;
    }
    const observer = new ResizeObserver(update);
    observer.observe(root);
    root.addEventListener("scroll", update, { passive: true });
    return () => {
      root.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }
  return { section, code, mount };
}
