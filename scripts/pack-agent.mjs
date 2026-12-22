// Produce one reviewed archive for both npm and the GitHub release.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync } from "node:fs";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const pkg = JSON.parse(readFileSync("agent/package.json"));
assert.equal(pkg.name, "@madreir/react-native-pulse");
assert.equal(pkg.publishConfig.access, "public");
assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
assert.equal(pkg.scripts, undefined);
assert.equal(Object.keys(pkg.dependencies ?? {}).length, 0);
if (process.env.GITHUB_REF_TYPE === "tag") {
  assert.equal(process.env.GITHUB_REF_NAME, "v" + pkg.version);
}
mkdirSync("dist", { recursive: true });
const [archive] = JSON.parse(
  execFileSync(
    "npm",
    [
      "pack",
      "./agent",
      "--json",
      "--ignore-scripts",
      "--pack-destination",
      "dist",
    ],
    { encoding: "utf8" },
  ),
);
assert.equal(archive.name, pkg.name);
assert.equal(archive.version, pkg.version);
assert.deepEqual(
  archive.files.map((file) => file.path).sort(),
  [...pkg.files, "package.json", "README.md"].sort(),
  "Agent archive must contain only the declared modules, types, manifest and README",
);
// Preserve the established GitHub asset URL after moving to the personal scope.
const asset = `dist/pulse-rn-agent-${pkg.version}.tgz`;
renameSync("dist/" + archive.filename, asset);
console.log(archive.id, asset, archive.integrity);
