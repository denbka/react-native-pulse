import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Test the exact artifact that will be uploaded, outside the build tree.
const [os, executable, extension] = {
  darwin: ["macOS", "Pulse RN.app/Contents/MacOS/PulseRN", "zip"],
  win32: ["Windows", "Pulse RN.exe", "zip"],
  linux: ["Linux", "pulse-rn-desktop", "tar.gz"],
}[process.platform];
const archive = `dist/Pulse-RN-${os}-${process.arch}.${extension}`;
const dir = mkdtempSync(join(tmpdir(), "pulse-test-"));
try {
  execFileSync(process.platform === "win32" ? "tar.exe" : "tar", [
    "-xf",
    archive,
    "-C",
    dir,
  ]);
  const app = join(dir, "Pulse RN", executable);
  execFileSync(app, ["--smoke-test"], { stdio: "inherit", timeout: 60000 });
} finally {
  // WebView2 processes may briefly retain file handles after the app exits.
  rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
}
