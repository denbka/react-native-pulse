import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Git Bash can put GNU tar first. It treats drive letters as remote hosts
// and cannot write ZIPs. Windows ships libarchive's bsdtar in System32.
export const tar =
  process.platform === "win32"
    ? join(process.env.SystemRoot, "System32", "tar.exe")
    : "tar";

export function extract(archive, directory) {
  if (archive.endsWith(".zip")) {
    assert.equal(
      readFileSync(archive).readUInt32LE(0),
      0x04034b50,
      "Expected a ZIP local file header",
    );
  }
  execFileSync(tar, ["-xf", archive, "-C", directory], { stdio: "inherit" });
}
