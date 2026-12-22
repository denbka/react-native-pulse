"use strict";

const secret =
  /authorization|cookie|token|password|passwd|passphrase|api[-_]?key|secret|credential|session[-_]?id|private[-_]?key|mnemonic|seed(?:[-_ ]?phrase)?|recovery[-_ ]?phrase|signature|\bpin\b|\botp\b/i;
const hidden = "[redacted]";

function text(input) {
  return String(input)
    .slice(0, 8192)
    .replace(
      /((?:seed(?: phrase)?|recovery phrase|mnemonic|private key|passphrase)\s*[:=]\s*)[^\n&]*/gi,
      "$1[redacted]",
    )
    .replace(/(https?:\/\/)[^/\s@]+@/gi, "$1[redacted]@")
    .replace(/\b(Bearer|Basic)\s+[^\s,;"']+/gi, "$1 [redacted]")
    .replace(
      /(["']?[\w.-]+["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^&\s,;}]+)/g,
      (all, key) => (secret.test(key) ? key + hidden : all),
    )
    .replace(/([?&])([^=&#]+)=([^&#]*)/g, (all, sep, k) => {
      try {
        return secret.test(decodeURIComponent(k))
          ? sep + k + "=" + hidden
          : all;
      } catch {
        return sep + k + "=" + hidden;
      }
    });
}

function clean(input, depth = 0, budget = { left: 180, chars: 16384 }) {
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
      out[key.slice(0, 120)] = secret.test(key)
        ? hidden
        : clean(input[key], depth + 1, budget);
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
  return clean(value);
}

module.exports = { clean, body, text, secret };
