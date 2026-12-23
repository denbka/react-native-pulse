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

// Keep only paths and coordinates across navigation. Neither a row index nor
// a pixel offset identifies the same field after an insertion or a resize.
function createLiveWindow(panel, initial = { offset: 0 }) {
  const blocks = [],
    records = [],
    texts = [];
  const blockSize = 32,
    rowHeight = 33;
  const dom = typeof panel.querySelectorAll === "function";
  let root,
    last = initial;

  // Raw storage text has its own horizontal and vertical scroll range.
  // Keep coordinates by path, without keeping the contents of an old row.
  const readings = new Map();
  function findRow(path) {
    return records.find(
      (row) =>
        row.path.length === path.length &&
        path.every((k, i) => row.path[i] === k),
    );
  }
  function rememberText(code) {
    if (!code.matches("[data-original]:not([data-leaf]) code")) return;
    const id = code.closest("[data-live-row]").dataset.liveRow;
    const { scrollLeft: left, scrollTop: top } = code;
    if (left || top) readings.set(id, { path: records[id].path, left, top });
    else readings.delete(id);
  }
  function restoreText(container) {
    if (!readings.size) return;
    for (const code of container.querySelectorAll(
      "[data-original]:not([data-leaf]) code",
    )) {
      const saved = readings.get(
        code.closest("[data-live-row]").dataset.liveRow,
      );
      if (saved) {
        code.scrollLeft = saved.left;
        code.scrollTop = saved.top;
      }
    }
  }

  function position() {
    const offset = root?.scrollTop || 0;
    const text = readings.size ? [...readings.values()] : undefined;
    if (!dom || !offset) return { offset, text };
    const { top, bottom } = root.getBoundingClientRect();
    const anchors = [];
    for (const cell of root.querySelectorAll("[data-live-row]")) {
      const rect = cell.getBoundingClientRect();
      if (rect.bottom <= top) continue;
      if (rect.top >= bottom) break;
      const { path } = records[cell.dataset.liveRow];
      anchors.push({ path, delta: rect.top - top });
      // If the first field disappears, try its immediate neighbours.
      if (anchors.length === 3) break;
    }
    return { offset, anchors, text };
  }

  function cell(row) {
    return (row.html ??= `<div data-live-row="${row.index}">${row.render()}</div>`);
  }

  function section(rows) {
    if (!dom) return rows.map((row) => row.render()).join("");
    for (const row of rows) row.index = records.push(row) - 1;
    if (rows.length <= 128) return rows.map(cell).join("");
    let html = "";
    for (let i = 0; i < rows.length; i += blockSize) {
      const group = rows.slice(i, i + blockSize);
      const id = blocks.push({ group }) - 1;
      for (const row of group) row.block = blocks[id];
      html += `<div data-live-block="${id}" style="height:${rowHeight * group.length}px"></div>`;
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
  function fill(container) {
    for (const element of container.querySelectorAll("code[data-text]"))
      element.textContent = texts[element.dataset.text];
  }

  function show(block) {
    if (block.node.hasChildNodes()) return;
    block.node.innerHTML = block.group.map(cell).join("");
    fill(block.node);
    restoreText(block.node);
  }

  // The key and value occupy fixed columns. Use conservative advances for
  // short text (including wide glyphs), and measure anything that may wrap.
  function line(width, key, depth, leaf, value, original) {
    const column = Math.max(155, (width - 28) * 0.36);
    const indent = Math.min(column * 0.7, depth * 14 + (leaf ? 17 : 0));
    const keyWidth = column - indent - (leaf ? 0 : 17);
    const fits = (text, space) =>
      text.length * 8 <= space &&
      !/[\\\x00-\x1f]/.test(text) &&
      (text.length * 20 <= space ||
        /^[ -~]*$/.test(text) ||
        (text.length * 12 <= space && /^[ -~\u0400-\u04ff]*$/.test(text)));
    if (!fits(key, keyWidth)) return;
    const available = width - 28 - column;
    if (!leaf || typeof value !== "string")
      return available >= 200 ? rowHeight : undefined;
    if (fits(value, available - 16) && (original || !value.includes('"')))
      return rowHeight;
    // In a monospace column, substituting a digit for another digit keeps
    // both character widths and word breaks. Reuse the layout of repeated
    // labels and numbered records only within this measurement pass.
    if (!original && /^[ -~]+$/.test(value) && !value.includes("\\"))
      return value.replace(/[0-9]/g, "0");
  }

  // Determine the scroll range once, never as the thumb moves. Ordinary
  // one-line fields have a known height. Lay out only exceptional rows
  // (wrapped text, controls, continuation links) together at the real width.
  function measure() {
    const parent = blocks[0].node.parentElement;
    const width = parent.clientWidth - 32;
    const samples = new Map();
    for (const block of blocks) {
      block.height = block.group.length * rowHeight;
      for (const row of block.group) {
        const size = row.layout?.(width);
        if (size === rowHeight) continue;
        const key = size ?? row;
        const group = samples.get(key);
        if (group) group.push(row);
        else samples.set(key, [row]);
      }
    }
    if (samples.size) {
      const probe = document.createElement("div");
      probe.style.cssText = "height:0;overflow:hidden;visibility:hidden";
      const groups = Array.from(samples.values());
      probe.innerHTML = groups.map(([first]) => cell(first)).join("");
      fill(probe);
      parent.append(probe);
      let i = 0;
      for (const node of probe.children) {
        const extra = node.getBoundingClientRect().height - rowHeight;
        for (const row of groups[i++]) row.block.height += extra;
      }
      probe.remove();
    }
    for (const { node, height } of blocks) node.style.height = height + "px";
    const top = root.getBoundingClientRect().top - root.scrollTop;
    for (const block of blocks)
      block.top = block.node.getBoundingClientRect().top - top;
  }

  function restore(saved) {
    for (const { path, delta } of saved.anchors || []) {
      const row = findRow(path);
      if (!row) continue;
      if (row.block) show(row.block);
      const el = root.querySelector(`[data-live-row="${row.index}"]`);
      const rect = el.getBoundingClientRect();
      // Keep at least one pixel of a shortened anchor in view.
      const shift =
        rect.top -
        root.getBoundingClientRect().top -
        Math.max(delta, 1 - rect.height);
      if (Math.abs(shift) >= 0.5) root.scrollTop += shift;
      return;
    }
    if (root.scrollTop !== saved.offset) root.scrollTop = saved.offset;
  }

  function mount(element) {
    root = element;
    if (!dom) {
      root.scrollTop = initial.offset;
      return;
    }
    for (const saved of initial.text || []) {
      const row = findRow(saved.path);
      if (row) readings.set(String(row.index), saved);
    }
    fill(root);
    restoreText(root);
    for (const node of root.querySelectorAll("[data-live-block]"))
      blocks[node.dataset.liveBlock].node = node;
    if (blocks.length) measure();
    restore(initial);

    let width = root.clientWidth,
      height = window.innerHeight;
    const resized = () =>
      width !== root.clientWidth || height !== window.innerHeight;
    function update(event) {
      if (event && event.target !== root) return rememberText(event.target);
      if (!root.isConnected || resized()) return;
      const top = root.scrollTop,
        bottom = top + root.clientHeight;
      for (const block of blocks) {
        const { node } = block;
        if (block.top + block.height >= top - 480 && block.top <= bottom + 480)
          show(block);
        else if (node.hasChildNodes() && !node.contains(document.activeElement))
          node.replaceChildren();
      }
      // A resize observer runs after wrapping has already changed. Take
      // the anchor while the user is still seeing the previous geometry.
      last = position();
    }
    update();
    const observer = new ResizeObserver(() => {
      if (!root.isConnected) return;
      if (resized()) {
        width = root.clientWidth;
        height = window.innerHeight;
        if (blocks.length) measure();
        restore(last);
      }
      update();
    });
    observer.observe(root);
    root.addEventListener("scroll", update, { capture: true, passive: true });
    return () => {
      root.removeEventListener("scroll", update, true);
      observer.disconnect();
    };
  }
  // WebKit resets scrollTop when the surrounding connection panel is rebuilt.
  function reconnect() {
    if (!root?.isConnected) return;
    if (last.offset) restore(last);
    restoreText(root);
  }
  return { section, code, mount, position, line, reconnect };
}
