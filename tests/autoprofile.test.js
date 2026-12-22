const test = require("node:test");
const assert = require("node:assert/strict");

const url = "http://localhost:8081/index.bundle?dev=true";
const script = {
  scriptId: "7",
  url,
  sourceMapURL: url.replace(".bundle", ".map"),
};
const scripts = new Map([[script.scriptId, script]]);
const clock = { start: 1000, end: 1300 };
const delay = { now: 1200, ms: 70, at: 400 };

function node(id, functionName, children, lineNumber) {
  return {
    id,
    children,
    callFrame: {
      functionName,
      scriptId: "0",
      url: lineNumber ? url : "",
      lineNumber,
      columnNumber: 4,
    },
  };
}
const profile = {
  nodes: [
    node(1, "[root]", [2, 4]),
    node(2, "onPress", [3], 2),
    node(3, "calculateBalances", [5], 3),
    node(4, "unrelated", [], 4),
    node(5, "[Native] dateNow", []),
  ],
  startTime: 1000000,
  endTime: 1300000,
  samples: [4, 3, 3, 5, 1, 4],
  timeDeltas: [0, 150000, 20000, 10000, 5000, 115000],
};

test("only samples in the late part of the timer count, including idle and native work", async () => {
  const { SampleWindow } = await import("../src/ui/autoprofile.mjs");
  const window = new SampleWindow();
  window.append(profile, scripts, clock);
  const { total, top } = window.delay(delay);
  assert.equal(total, 4);
  assert.deepEqual(
    top.map((x) => [x.frame.name, x.count]),
    [
      ["calculateBalances", 2],
      ["[Native] dateNow", 1],
    ],
  );
  assert.deepEqual(top[0].frame.location, {
    scriptId: "7",
    lineNumber: 2,
    columnNumber: 3,
  });
  assert.equal(top[1].frame.location, undefined);
  assert.deepEqual(
    top[1].stack.map((f) => f.name),
    ["[Native] dateNow", "calculateBalances", "onPress"],
  );
  assert.deepEqual(
    window.delay({ now: 1150, ms: 50 }).top.map((x) => x.frame.name),
    ["calculateBalances"],
  );
  assert.deepEqual(window.delay({ now: 1299, ms: 50 }), { total: 0, top: [] });
});

test("matches a delay across rotations with a different device clock origin", async () => {
  const { SampleWindow } = await import("../src/ui/autoprofile.mjs");
  const window = new SampleWindow();
  window.append(
    { ...profile, endTime: 1160000, samples: [3], timeDeltas: [150000] },
    scripts,
    { start: 6000, end: 6150, received: 6170 },
  );
  window.append(
    { ...profile, startTime: 1160000, samples: [3], timeDeltas: [10000] },
    scripts,
    { start: 6160, end: 6300 },
  );
  const result = window.delay({ ...delay, now: 6200 });
  assert.equal(result.total, 2);
  assert.equal(result.top[0].count, 2);
  assert.throws(
    () => window.append({ ...profile, timeDeltas: [] }, scripts, clock),
    /timestamps/,
  );
  assert.throws(
    () => window.append(profile, scripts, { start: 1000, end: 4000 }),
    /clock mismatch/,
  );
});

test("the Android emulator host can differ, but ambiguous script URLs never link a guessed source", async () => {
  const { SampleWindow } = await import("../src/ui/autoprofile.mjs");
  const window = new SampleWindow();
  const android = new SampleWindow();
  android.append(
    profile,
    new Map([["7", { ...script, url: url.replace("localhost", "10.0.2.2") }]]),
    clock,
  );
  assert.equal(android.delay(delay).top[0].frame.location.scriptId, "7");
  window.append(
    profile,
    new Map([...scripts, ["8", { ...script, scriptId: "8" }]]),
    clock,
  );
  assert.equal(window.delay(delay).top[0].frame.location, undefined);
});

async function setup(t, agentId = "session") {
  const { AutoProfiler } = await import("../src/ui/autoprofile.mjs");
  const calls = [];
  let receive;
  const invoke = async (command, { request }) => {
    assert.equal(command, "hermes");
    if (request.op === "next")
      return new Promise((resolve) => (receive = resolve));
    calls.push(request.method || request.op);
    if (request.op === "map") return [{ index: 2, path: "src/Wallet.ts" }];
    if (request.op === "resolve")
      return request.locations.map((loc) => ({
        index: 2,
        line: loc.lineNumber + 10,
      }));
    if (request.op === "detach") return receive([]);
    if (request.op !== "send") return;
    const replies = [
      {
        id: request.id,
        result: request.method === "Profiler.stop" ? { profile } : {},
      },
    ];
    if (request.method === "Runtime.addBinding") {
      assert.deepEqual(request.params, { name: "__pulseRNCPU" });
      replies.push(
        { method: "Debugger.scriptParsed", params: script },
        {
          method: "Runtime.bindingCalled",
          params: {
            name: request.params.name,
            payload: JSON.stringify({ id: agentId, now: 1000 }),
          },
        },
      );
    }
    queueMicrotask(() => receive(replies));
  };
  const profiler = new AutoProfiler(invoke, "session", 8081, "phone", () => {});
  t.after(() => profiler.stop());
  await profiler.connect();
  return { profiler, calls };
}

test("a mismatched agent detaches before profiling starts", async (t) => {
  const { profiler, calls } = await setup(t, "different-device");
  assert.equal(profiler.error, "target");
  assert.equal(calls.includes("Profiler.start"), false);
  assert.equal(calls.at(-1), "detach");
});

test("delay captures restart sampling, map source coordinates, and stay readable after turning off", async (t) => {
  const { profiler, calls } = await setup(t);
  assert.equal(profiler.recording, true);
  profiler.event("Runtime.bindingCalled", {
    name: "__pulseRNCPU",
    payload: JSON.stringify({ id: "session", ...delay }),
  });
  profiler.now = () => 1300;
  await profiler.rotate();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls.slice(-4), [
    "Profiler.stop",
    "Profiler.start",
    "map",
    "resolve",
  ]);
  const capture = profiler.results.get(delay.at);
  assert.equal(capture.total, 4);
  assert.equal(capture.top[0].frame.path, "src/Wallet.ts");
  assert.equal(capture.top[0].frame.line, 12);
  assert.equal(capture.top[0].frame.location.lineNumber, 2);
  profiler.stop();
  assert.equal(profiler.recording, false);
  assert.equal(profiler.window, null);
  await profiler.connect(true);
  assert.equal(profiler.results.get(delay.at), capture);
  assert.equal(profiler.scripts.get("7"), script);
  assert.equal(calls.at(-1), "Runtime.addBinding");
  assert.equal(profiler.recording, false);
  profiler.event("Runtime.executionContextsCleared", {});
  assert.equal(calls.at(-1), "detach");
});
