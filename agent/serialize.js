"use strict";

function text(input) {
  return String(input).slice(0, 8192);
}

function copyValue(input, depth = 0, budget = { left: 180, chars: 16384 }) {
  if (--budget.left < 0 || depth > 7 || budget.chars <= 0) return "[truncated]";
  if (typeof input === "string") {
    const output = text(input.slice(0, budget.chars));
    budget.chars -= output.length;
    return output;
  }
  if (input == null || typeof input === "number" || typeof input === "boolean")
    return input ?? null;
  if (typeof input !== "object") return "[" + typeof input + "]";
  const out = Array.isArray(input) ? [] : Object.create(null);
  for (const key of Object.keys(input).slice(0, 60)) {
    if (budget.left < 1) break;
    try {
      out[key.slice(0, 120)] = copyValue(input[key], depth + 1, budget);
    } catch {
      out[key] = "[unavailable]";
    }
  }
  return out;
}

function body(value) {
  if (typeof value === "string") {
    if (value.length > 16384) return "[omitted: over 16 KiB]";
    try {
      value = JSON.parse(value);
    } catch {
      return text(value);
    }
  }
  if (
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== null
  )
    return "[binary or multipart]";
  return copyValue(value);
}

module.exports = { copyValue, body, text };
