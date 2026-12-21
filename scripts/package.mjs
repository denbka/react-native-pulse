import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  copyFileSync,
  readFileSync,
  writeFileSync,
  mkdtempSync,
  mkdirSync,
  statSync,
  lstatSync,
  rmSync,
  renameSync,
  symlinkSync,
} from "node:fs";
import { join, dirname, resolve } from "node:path";
import { strict as assert } from "node:assert";
process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const { platform, arch } = process;
const os = { darwin: "macOS", linux: "Linux", win32: "Windows" }[platform];
assert.ok(
  os && (arch === "x64" || (platform === "darwin" && arch === "arm64")),
  "Unsupported release target",
);
const slug = `Pulse-RN-${os}-${arch}`;
const version = JSON.parse(readFileSync("agent/package.json")).version;
const run = (bin, args, cwd = process.cwd()) =>
  execFileSync(bin, args, { cwd, stdio: "inherit" });
const out = resolve("dist");
const target = resolve(process.env.CARGO_TARGET_DIR || "target");
mkdirSync(out, { recursive: true });
const binary = platform === "win32" ? "pulse-rn.exe" : "pulse-rn";
const compiled = join(target, "release", binary);
const desktopTarget = resolve(process.env.CARGO_TARGET_DIR || "desktop/target");
const desktopName = platform === "win32" ? "Pulse RN.exe" : "pulse-rn-desktop";
const desktop = join(
  desktopTarget,
  "release",
  "pulse-rn-desktop" + (platform === "win32" ? ".exe" : ""),
);
run("cargo", ["build", "--release", "--locked"]);
run("cargo", [
  "build",
  "--release",
  "--locked",
  "--manifest-path",
  "desktop/Cargo.toml",
]);
const stage = mkdtempSync(join(target, "package-"));
try {
  const pkg = join(stage, "Pulse RN");
  mkdirSync(pkg);
  // Use only tracked files. A local database, IDE settings or an SDK's node_modules must never ship.
  const paths = execFileSync(
    "git",
    [
      "ls-files",
      "-z",
      "--",
      "agent",
      "plugins",
      "native",
      "examples",
      "docs",
      "ci",
      "scripts",
      "src",
      "desktop",
      "ui",
      "tests",
      ".github",
      "Cargo.toml",
      "Cargo.lock",
      "package.json",
      "package-lock.json",
      "README.md",
    ],
    { encoding: "utf8" },
  )
    .split("\0")
    .filter(Boolean);
  assert.ok(
    paths.includes("docs/portable.md") && paths.includes("agent/index.js"),
  );
  for (const path of paths) {
    assert.ok(lstatSync(path).isFile(), path);
    const dest = join(pkg, path === "README.md" ? "DEVELOPMENT.md" : path);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(path, dest);
  }
  writeFileSync(
    join(pkg, "README.md"),
    readFileSync("docs/portable.md", "utf8").replace(
      /\]\(([a-z]+\.md)\)/g,
      "](docs/$1)",
    ),
  );
  if (platform === "darwin") {
    run("sh", [
      "scripts/macos/dmg.sh",
      stage,
      version,
      arch,
      desktop,
      compiled,
    ]);
    renameSync(join(stage, slug + ".dmg"), join(out, slug + ".dmg"));
    renameSync(
      join(stage, "volume", "Pulse RN.app"),
      join(pkg, "Pulse RN.app"),
    );
    symlinkSync("Pulse RN.app/Contents/MacOS/pulse-rn", join(pkg, binary));
  } else {
    copyFileSync(compiled, join(pkg, binary));
    copyFileSync(desktop, join(pkg, desktopName));
  }
  const name = slug + (platform === "linux" ? ".tar.gz" : ".zip");
  if (platform === "darwin") {
    run("zip", ["-Xqry", name, "Pulse RN"], stage);
    run("unzip", ["-tq", name], stage);
  } else if (platform === "linux") {
    run("tar", ["-czf", name, "Pulse RN"], stage);
  } else {
    run("tar.exe", ["-a", "-cf", name, "Pulse RN"], stage);
  }
  const check = join(stage, "verify");
  mkdirSync(check);
  run(
    platform === "win32" ? "tar.exe" : "tar",
    ["-xf", join(stage, name)],
    check,
  );
  const unpacked = join(check, "Pulse RN");
  if (platform === "darwin") {
    run("codesign", [
      "--verify",
      "--deep",
      "--strict",
      join(unpacked, "Pulse RN.app"),
    ]);
  } else {
    for (const [file, original] of [
      [binary, compiled],
      [desktopName, desktop],
    ]) {
      assert.deepEqual(
        readFileSync(join(unpacked, file)),
        readFileSync(original),
      );
    }
  }
  assert.ok(statSync(join(unpacked, "agent", "index.js")).size);
  run(join(unpacked, binary), ["--help"], unpacked);
  if (process.env.PULSE_SMOKE_TEST === "1") {
    const app = join(
      unpacked,
      platform === "darwin"
        ? "Pulse RN.app/Contents/MacOS/PulseRN"
        : desktopName,
    );
    run(app, ["--smoke-test"], unpacked);
  }
  renameSync(join(stage, name), join(out, name));
  console.log(join(out, name));
} finally {
  rmSync(stage, { recursive: true, force: true });
}
