"use strict";

const test = require("node:test");
const { Script } = require("node:vm");
const assert = require("node:assert/strict");
const { mkdtemp, readFile, rm, writeFile } = require("node:fs/promises");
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

test("a fast scroll across a page boundary keeps both responses until the next frame", async () => {
  const script = new Script(
    (await readFile("src/ui/virtual.js", "utf8")) + "\nvirtualTable",
  );
  for (const reverse of [false, true]) {
    const body = { contains: () => false };
    const table = { style: {}, tBodies: [body], setAttribute() {} };
    const listeners = {};
    const root = {
      clientHeight: 480,
      isConnected: true,
      classList: { add() {} },
      querySelector: () => table,
      addEventListener: (event, fn) => {
        listeners[event] = fn;
      },
      removeEventListener() {},
    };
    let frame;
    const calls = [],
      resolvers = [];
    const instance = script.runInNewContext({
      document: {},
      AbortController,
      requestAnimationFrame(fn) {
        frame = fn;
        return 1;
      },
      cancelAnimationFrame() {},
      ResizeObserver: class {
        observe() {}
        disconnect() {}
      },
      tr: (s) => s,
    });
    const total = 22000;
    const page = (offset) =>
      Array.from({ length: 96 }, (_, i) => ({ id: offset + i }));
    instance.mount(root, {
      total,
      columns: ["auto"],
      label: "Timeline",
      first: page(0),
      row: ({ id }) => `<tr><td>${id}</td></tr>`,
      loadPage: (offset) =>
        new Promise((resolve) => {
          calls.push(offset);
          resolvers.push(() => resolve({ total, events: page(offset) }));
        }),
    });
    // Fill the four-page cache, then land across two uncached pages.
    for (const index of [116, 212, 308, 1824]) {
      root.scrollTop = index * 48;
      listeners.scroll();
      frame();
      if (reverse) resolvers.reverse();
      for (const resolve of resolvers.splice(0)) resolve();
      await new Promise((resolve) => setImmediate(resolve));
      frame();
      assert.equal(root.scrollTop, index * 48);
      assert.doesNotMatch(body.innerHTML, /loadingRow/);
    }
    assert.deepEqual(calls, [96, 192, 288, 1728, 1824]);
    assert.match(body.innerHTML, /<td>1823<\/td>/);
    assert.match(body.innerHTML, /<td>1824<\/td>/);
    instance.dispose();
  }
});
