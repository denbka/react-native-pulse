"use strict";

// Each level adds three JSON containers. The collector accepts 8 MiB and
// serde_json accepts 128 levels. Cap wide branches separately for the UI.
const maxBytes = 8 * 1024 * 1024;
const maxDepth = 40;
const pageSize = 1024;
const textSize = 65536;
const restricted = { kind: "Restricted", children: [], restricted: true };

function stringCost(value) {
  if (/^[\x20-\x21\x23-\x5b\x5d-\x7e]*$/.test(value)) return value.length;
  return value.length * (/[\x00-\x1f\ud800-\udfff]/.test(value) ? 6 : 3);
}

function budget() {
  return { left: maxBytes - 1024, nodes: 12288 };
}

// Leave room for later stores and siblings, even when the first is huge.
function share(parent, remaining, fn, balance = false) {
  if (!remaining) return fn();
  // Each Redux slice gets a share of the remaining response, including
  // space left by smaller slices. Nested objects reserve room for siblings.
  const bytes = balance
    ? parent.left - Math.ceil(parent.left / (remaining + 1))
    : Math.min(Math.floor(parent.left / 2), 4096 * remaining);
  const nodes = balance
    ? parent.nodes - Math.ceil(parent.nodes / (remaining + 1))
    : Math.min(Math.floor(parent.nodes / 2), 16 * remaining);
  parent.left -= bytes;
  parent.nodes -= nodes;
  try {
    return fn();
  } finally {
    parent.left += bytes;
    parent.nodes += nodes;
  }
}

function validTarget(target) {
  return (
    typeof target?.source === "string" &&
    (target.format == null ||
      (target.listing == null &&
        (target.format === "json" ||
          (["raw", "string", "number", "boolean", "bytes"].includes(
            target.format,
          ) &&
            target.path?.length <= 1)))) &&
    (target.listing == null ||
      (Number.isSafeInteger(target.listing) &&
        target.listing > 0 &&
        target.path?.length === 1 &&
        !target.keyFilter)) &&
    (target.keyFilter == null ||
      (typeof target.keyFilter === "string" &&
        target.keyFilter.length <= 256)) &&
    Array.isArray(target.path) &&
    target.path.length <= 128 &&
    target.path.every((k) => typeof k === "string") &&
    target.path.reduce((size, k) => size + k.length, target.source.length) <=
      16384 &&
    Number.isSafeInteger(target.offset ?? 0) &&
    (target.offset ?? 0) >= 0
  );
}

function parse(value, decode) {
  if (decode && typeof value === "string" && /^\s*(?:\{|\[)/.test(value)) {
    try {
      return JSON.parse(value);
    } catch {
      // Preserve incomplete JSON as a string.
    }
  }
  return value;
}

function property(value, key) {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor?.enumerable && "value" in descriptor ? descriptor : null;
}

function snapshot(
  value,
  { name, decode, original, budget, allow, redux, target },
) {
  const seen = new Set();
  const path = [name];
  const offset = target?.offset ?? 0;
  let previewSize = textSize;
  // A location identifies an entry, never permission to access it. Recheck
  // every segment even if it appeared in an earlier snapshot.
  for (const key of target?.path || []) {
    path.push(key);
    if (allow && !allow(path.slice())) return;
    value = parse(value, decode);
    if (!value || typeof value !== "object") return;
    const field = property(value, key);
    if (!field) return;
    value = field.value;
  }
  if (
    allow &&
    (!value || typeof value !== "object") &&
    ((!target?.path.length && !allow(path)) || !allow(path, true))
  )
    return;
  return visit(value, path, true);

  function deferred(label = "[limit]") {
    budget.limited = true;
    return { value: label, deferred: true };
  }

  function scalar(current, root) {
    if (typeof current === "bigint") current = String(current) + "n";
    else if (typeof current === "number" && !Number.isFinite(current))
      current = String(current);
    else if (
      current !== null &&
      !["string", "boolean", "number"].includes(typeof current)
    )
      current = "[" + typeof current + "]";
    if (typeof current !== "string") return { value: current };
    if (!original && current.length > textSize && !(target && root))
      return deferred();
    const start = root ? offset : 0;
    let end = Math.min(start + (root ? textSize : previewSize), current.length);
    // Keep surrogate pairs on the same page.
    if (end < current.length && /[\ud800-\udbff]/.test(current[end - 1])) end--;
    const part = current.slice(start, end);
    const cost = stringCost(part);
    if (cost > budget.left) return deferred();
    budget.left -= cost;
    if (end < current.length) {
      budget.limited = true;
      return { value: part, next: end, size: current.length };
    }
    return { value: part };
  }

  function visit(current, at, root = false) {
    current = parse(current, decode);
    if (!current || typeof current !== "object") return scalar(current, root);
    if (seen.has(current)) return { value: "[circular]" };
    if (seen.size >= maxDepth) return deferred("[depth limit]");
    const array = Array.isArray(current);
    const bytes =
      typeof Uint8Array !== "undefined" && current instanceof Uint8Array;
    const node = {
      kind: bytes ? "Bytes" : array ? "Array" : "Object",
      children: [],
    };
    if (array || bytes) node.size = current.length;
    const showName = root && redux?.allowSliceName;
    seen.add(current);
    try {
      // Reserve all root names first. Below them, charge for each field
      // as we visit it so a large array cannot spend its entire budget on
      // indices before we have read even one element.
      const indexed = array || bytes;
      const headers = root && !indexed ? [] : null;
      const start = root ? offset : 0;
      const firstPage =
        !start && !allow && indexed && current.length > pageSize;
      let keys = firstPage ? null : Object.keys(current);
      let count = 0;
      for (
        let position = start;
        position < (keys ? keys.length : current.length);
        position++
      ) {
        // Use the key list for sparse, filtered and continuation pages.
        // On a dense first page only inspect the indices we actually send.
        if (
          !keys &&
          !Object.prototype.propertyIsEnumerable.call(current, position)
        ) {
          keys = Object.keys(current);
          if (position >= keys.length) break;
        }
        const key = keys ? keys[position] : String(position);
        const next = allow && [...at, key];
        const hidden = allow && !allow(next);
        if (hidden && !(showName && showName(next))) continue;
        const cost = 128 + stringCost(key);
        if (count >= pageSize || budget.nodes < 1 || budget.left < cost) {
          if (!count) return deferred();
          budget.limited = true;
          node.next = position;
          break;
        }
        budget.left -= cost;
        budget.nodes--;
        count++;
        if (headers) {
          headers.push({ key, next, hidden });
          continue;
        }
        const item = child(
          key,
          next,
          hidden,
          indexed ? 0 : keys.length - position - 1,
        );
        if (!item) continue;
        // A short final row is less useful than starting the next page
        // at that index. Always keep the first row so paging can advance.
        if (
          indexed &&
          node.children.length &&
          !budget.nodes &&
          (item.deferred || item.next)
        ) {
          node.next = position;
          break;
        }
        node.children.push([key, item]);
      }
      if (headers) {
        // Leave room for every ordinary string, even when it expands
        // sixfold during JSON encoding.
        if (original && headers.length)
          previewSize = Math.min(
            textSize,
            Math.max(2, Math.floor(budget.left / (6 * headers.length))),
          );
        for (let i = 0; i < headers.length; i++) {
          const { key, next, hidden } = headers[i];
          const item = child(key, next, hidden, headers.length - i - 1);
          if (item) node.children.push([key, item]);
        }
      }

      function child(key, next, hidden, remaining) {
        if (hidden) return restricted;
        try {
          const field = property(current, key);
          if (!field) return { value: "[accessor]" };
          if (
            allow &&
            (!field.value || typeof field.value !== "object") &&
            !allow(next, true)
          )
            return showName && showName(next, true) ? restricted : null;
          if (!remaining || (!root && typeof field.value !== "object"))
            return visit(field.value, next);
          return share(
            budget,
            remaining,
            () => visit(field.value, next),
            !!(root && redux),
          );
        } catch {
          return { value: "[unavailable]" };
        }
      }
    } finally {
      seen.delete(current);
    }
    return node;
  }
}

module.exports = { budget, share, snapshot, stringCost, validTarget };
