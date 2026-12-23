"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdtemp, rm, writeFile } = require("node:fs/promises");
const { createRequire } = require("node:module");
const { tmpdir } = require("node:os");
const { dirname, join, resolve } = require("node:path");
const serve = require("./serve");
const exercise = require("./hermes-live");

async function run(project) {
  if (!project)
    throw Error(
      "Usage: npm run test:live-hermes -- <path to an installed RN project>",
    );
  const load = createRequire(resolve(project, "package.json"));
  const sdk = dirname(load.resolve("react-native/package.json"));
  const folder = {
    darwin: "osx-bin",
    linux: "linux64-bin",
    win32: "win64-bin",
  }[process.platform];
  const engine =
    process.env.HERMES_BIN ||
    join(
      sdk,
      "sdks",
      "hermesc",
      folder,
      process.platform === "win32" ? "hermes.exe" : "hermes",
    );
  const dir = await mkdtemp(join(tmpdir(), "pulse-live-hermes-"));
  try {
    const inspector = await serve(dir);
    let agent;
    try {
      const response = await fetch(inspector.address + "/pulse-rn.js");
      assert.equal(response.status, 200);
      agent = await response.text();
    } finally {
      await inspector.stop();
    }
    const filename = join(dir, "fixture.js");
    const program = `
      var __DEV__ = true, module = {exports:{}};
      var navigator = {product:"ReactNative"};
      function setInterval(){return 1}
      function clearInterval(){}
      function require(name){
        if(name==="react-native")return {Platform:{OS:platform,constants:{}},NativeModules:{}};
        throw Error("Unexpected module "+name);
      }
      ${agent}
      (${exercise})(module.exports,platform).then(
        () => print("PASS "+platform),
        error => print("FAIL "+error.message+" "+error.stack)
      );`;
    const { code } = load("@babel/core").transformSync(program, {
      configFile: false,
      babelrc: false,
      filename,
      sourceType: "script",
      presets: [
        [
          load.resolve("@react-native/babel-preset"),
          {
            enableBabelRuntime: false,
            hermesParser: true,
            unstable_transformProfile: "hermes-stable",
          },
        ],
      ],
    });
    for (const platform of ["ios", "android"]) {
      await writeFile(filename, `var platform="${platform}";\n${code}`);
      const output = execFileSync(
        engine,
        ["-w", "-Xmicrotask-queue", filename],
        {
          encoding: "utf8",
          timeout: 15000,
        },
      ).trim();
      assert.equal(
        output,
        "PASS " + platform,
        output || "Hermes exited without a result",
      );
      console.log("Live inspection in Hermes · " + output);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
run(process.argv[2]).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
