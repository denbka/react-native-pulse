"use strict";

const test = require("node:test");
const { Script } = require("node:vm");
const assert = require("node:assert/strict");
const { mkdtemp, rm, writeFile } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const ts = require("typescript");
const serve = require("./serve");

test("the embedded inspector script resolves names across all UI modules", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-ui-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const server = await serve(dir);
  const file = join(dir, "app.js");
  try {
    const response = await fetch(server.address + "/app.js");
    assert.equal(response.status, 200);
    const source = await response.text();
    // TypeScript can miss duplicate bindings in a concatenated JS script.
    new Script(source, { filename: "app.js" });
    await writeFile(file, source);
  } finally {
    await server.stop();
  }

  // Check the script as embedded by Rust, including injected globals. Type
  // inference for elements and native extensions is outside this check.
  const program = ts.createProgram([file], {
    allowJs: true,
    checkJs: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ES2022,
    types: [],
  });
  const errors = [
    ...program.getSyntacticDiagnostics(),
    ...program
      .getSemanticDiagnostics()
      .filter(({ code }) => [2304, 2552, 2448, 2454].includes(code)),
  ];
  assert.deepEqual(
    errors.map((d) => {
      const loc = d.file?.getLineAndCharacterOfPosition(d.start);
      return `app.js:${(loc?.line || 0) + 1} ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`;
    }),
    [],
  );
});
