import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("agent/package.json"));
assert.match(version, /^\d+\.\d+\.\d+$/);
const files = {};
for (const name of [
  "Pulse-RN-macOS-arm64.zip",
  "Pulse-RN-macOS-x64.zip",
  "Pulse-RN-Windows-x64.zip",
  "Pulse-RN-Linux-x64.tar.gz",
]) {
  const bytes = readFileSync("dist/" + name);
  assert(bytes.length > 0 && bytes.length <= 64 * 1024 * 1024, name);
  files[name] = {
    size: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}
writeFileSync("dist/latest.json", JSON.stringify({ version, files }) + "\n");
