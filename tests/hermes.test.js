const test = require("node:test");
const assert = require("node:assert/strict");

test("Hermes starts Runtime before Debugger and routes replies during a pause", async () => {
  const { Hermes } = await import("../src/ui/hermes.mjs");
  const calls = [],
    events = [];
  let receive;
  const invoke = async (command, { request }) => {
    assert.equal(command, "hermes");
    if (request.op === "next")
      return new Promise((resolve) => (receive = resolve));
    calls.push(request);
    if (request.op === "send" && request.method.endsWith(".enable")) {
      queueMicrotask(() => receive([{ id: request.id, result: {} }]));
    }
    if (request.op === "detach") receive([]);
  };
  const h = new Hermes(
    invoke,
    (...args) => events.push(args),
    () => {},
  );
  await h.start(8081, "ios-1");
  assert.deepEqual(
    calls.map((c) => c.method || c.op),
    ["attach", "Runtime.enable", "Debugger.enable"],
  );
  const a = h.call("Debugger.pause");
  const b = h.call("Runtime.getProperties", { objectId: "-1" });
  receive([
    { method: "Debugger.paused", params: { reason: "other" } },
    { id: 4, result: { value: 123 } },
    { id: 3, result: {} },
  ]);
  assert.deepEqual(await a, {});
  assert.deepEqual(await b, { value: 123 });
  assert.deepEqual(events, [["Debugger.paused", { reason: "other" }]]);
  const rejected = h.call("Debugger.stepOver");
  receive([{ id: 5, error: { message: "No paused frame" } }]);
  await assert.rejects(rejected, /No paused frame/);
  const pending = h.call("Debugger.resume");
  h.stop();
  await assert.rejects(pending, /disconnected/);
  assert.equal(h.pending.size, 0);
  assert.equal(calls.at(-1).op, "detach");
});

test("mapped breakpoints keep zero columns, reject empty lines and work on generated scripts", async () => {
  const { breakpointLocation, sourceRank, valueText } =
    await import("../src/ui/hermes.mjs");
  const file = { script: "5", path: "src/App.tsx" };
  const source = { lines: { 8: [3999, 0] } };
  assert.deepEqual(breakpointLocation(file, source, 8), {
    scriptId: "5",
    lineNumber: 3999,
    columnNumber: 0,
  });
  assert.equal(breakpointLocation(file, source, 1), null);
  assert.deepEqual(
    breakpointLocation({ ...file, generated: true }, source, 0),
    { scriptId: "5", lineNumber: 0, columnNumber: 0 },
  );
  assert(
    sourceRank(file) < sourceRank({ path: "node_modules/react/index.js" }),
  );
  assert.equal(valueText({ value: false }), "false");
  assert.equal(valueText({ value: null }), "null");
  assert.equal(valueText({ type: "undefined" }), "undefined");
  assert.equal(valueText({ unserializableValue: "NaN" }), "NaN");
  assert.equal(valueText(undefined), "(accessor)");
});
