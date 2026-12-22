const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { start } = require("../agent");

async function serve(dir) {
  const cmd = process.env.PULSE_BIN || "./target/debug/pulse-rn";
  const child = spawn(cmd, {
    env: { ...process.env, PULSE_PORT: 0, PULSE_DB: join(dir, "test.sqlite") },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const address = await Promise.race([
    once(child.stdout, "data").then(
      ([data]) => data.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0],
    ),
    once(child, "exit").then(() => {
      throw Error("Server exited");
    }),
  ]);
  const api = address + "/api/v1";
  return {
    api,
    address,
    db: join(dir, "test.sqlite"),
    async stop() {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      await exited;
    },
    async read(path, params) {
      const r = await fetch(api + path, params);
      assert.equal(r.status, 200);
      return r.json();
    },
    async post(session, events) {
      return fetch(api + "/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session, events }),
      });
    },
  };
}

test("Two sessions survive restart. Batches are atomic and event pages have no gaps.", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-api-"));
  let s = await serve(dir);
  t.after(async () => {
    await s.stop();
    await rm(dir, { recursive: true });
  });
  const session = { id: "a", source: "custom", device: "test", build: "v1" };
  assert.ok(
    (await (await fetch(s.address)).text()).includes(
      `data-version="${require("../agent/package.json").version}"`,
    ),
  );
  assert.deepEqual(await s.read("/sessions"), []);
  assert.equal((await fetch(s.api + "/summary/demo-a")).status, 404);
  const network = {
    type: "network",
    method: "POST",
    url: "https://example.test",
    status: 201,
    at: 1,
    ms: 13,
    request: { body: 1 },
    response: { body: 2 },
  };
  const events = [
    { type: "startup", at: 10, ms: 830, kind: "test" },
    { type: "sample", at: 1000, memory: 30, fps: 50 },
    { type: "sample", at: 2000, memory: 40, fps: 60 },
    { type: "screen", name: "Home", ms: 200, at: 200 },
    { type: "screen", name: "Home", ms: 250, at: 800 },
    {
      type: "render",
      name: "Price + Tax",
      at: 2,
      instance: 1,
      phase: "mount",
      commit: 1,
      ms: 36,
      reasons: [],
    },
    ...Array.from({ length: 60 }, (_, i) => ({
      type: "render",
      name: "Price + Tax",
      at: i + 3,
      instance: 1,
      phase: "update",
      commit: i + 2,
      ms: i === 0 ? null : 1,
      reasons: ["Props · price"],
    })),
    network,
  ];
  assert.equal((await s.post(session, events)).status, 200);
  const [recording] = await s.read("/sessions");
  assert.equal(recording.active, true);
  assert.equal(
    (
      await s.post({ ...session, id: "b", build: "v2" }, [
        { type: "sample", at: 3, fps: 60 },
      ])
    ).status,
    200,
  );
  assert.equal(
    (
      await s.post(session, [
        network,
        { type: "screen", at: 4, ms: -1, name: "X" },
      ])
    ).status,
    400,
  );
  assert.equal(
    (await s.post({ ...session, build: "collision" }, [network])).status,
    400,
  );
  assert.equal(
    (await s.post({ ...session, id: "demo-a" }, [network])).status,
    403,
  );
  assert.equal(
    (
      await fetch(s.api + "/sessions", {
        headers: { origin: "https://example.test" },
      })
    ).status,
    403,
  );
  await s.stop();
  s = await serve(dir);
  const archive = await s.read("/sessions");
  assert.equal(archive.length, 2);
  assert(archive.every((s) => s.active === false));
  const a = (await s.read("/summary/a")).summary,
    b = (await s.read("/summary/b")).summary;
  assert.equal(a.memory, 35);
  assert.equal(a.fps, 55);
  assert.equal(a.startup, 830);
  assert.equal(b.memory, null);
  assert.equal(b.fps, 60);
  assert.equal(a.screen, 225);
  assert.equal(a.screens.Home.p95, 250);
  const component = a.renders["Price + Tax"];
  assert.equal(component.mounts, 1);
  assert.equal(component.updates, 60);
  assert.equal(component.timing.total, 59);
  assert.equal(component.reasons["Props · price"], 60);
  assert.equal(a.counts.network, 1);
  assert.equal((await s.read("/events/a/network")).events[0].response.body, 2);
  const path = "/events/a/render?name=Price%20%2B%20Tax";
  const first = await s.read(path),
    second = await s.read(path + "&before=" + first.before);
  assert.equal(first.events.length, 50);
  assert.equal(second.events.length, 11);
  assert.equal(
    new Set([...first.events, ...second.events].map((e) => e.seq)).size,
    61,
  );
  assert.equal(second.before, null);
  assert.equal(
    (await fetch(s.api + "/sessions/b", { method: "DELETE" })).status,
    200,
  );
  assert.equal((await fetch(s.api + "/summary/b")).status, 404);
});

test("RN agent sends real HTTP requests without capturing its own telemetry", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-agent-"));
  const server = await serve(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true });
  });
  const agent = start({
    mode: "inspect",
    endpoint: server.address,
    build: "v2",
    device: "Mock",
    renders: false,
    samples: false,
  });
  agent.state("Store", "login", { token: "private", mode: "guest" });
  agent.metric("Cache", "Hits", 85, "%");
  agent.captureError(new Error("example"));
  agent.screen("Home", 191);
  await agent.stop();
  const id = agent.session.id;
  const { summary } = await server.read("/summary/" + id);
  assert.deepEqual(summary.counts, {
    state: 1,
    metric: 1,
    error: 1,
    screen: 1,
  });
  assert.equal(summary.metrics[0].stats.mean, 85);
  const page = await server.read("/events/" + id + "/state");
  assert.equal(page.events[0].changes.token, "private");
});

test("Virtual request windows stay anchored and expose payloads only on demand", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-rows-"));
  const s = await serve(dir);
  t.after(async () => {
    await s.stop();
    await rm(dir, { recursive: true });
  });
  const session = { id: "logs", source: "rn", device: "test", build: "dev" };
  const request = (at) => ({
    type: "network",
    method: at % 2 ? "POST" : "GET",
    at,
    ms: 13,
    status: at === 150 ? 0 : at === 152 ? 501 : 200,
    url: "https://api.test/path?page=" + at,
    request: {
      headers: { "X-Trace": "private-header" },
      body: { query: "query GetItems($id: String!) { items }" },
    },
    response: { body: "payload-" + at + "!" },
  });
  for (let start = 1; start <= 5000; start += 250) {
    assert.equal(
      (
        await s.post(
          session,
          Array.from({ length: 250 }, (_, i) => request(start + i)),
        )
      ).status,
      200,
    );
  }
  const path = "/rows/logs/network";
  const page = await s.read(path);
  assert.equal(page.total, 5000);
  assert.equal(page.events.length, 96);
  const first = page.events[0];
  assert.equal(first.operationName, "GetItems");
  assert.equal(first.seq, page.anchor);
  assert.doesNotMatch(
    JSON.stringify(page),
    /private-header|payload-|String!|request|response/,
  );
  const item = await s.read("/event/logs/" + first.seq);
  assert.equal(item.response.body, "payload-5000!");
  assert.equal(item.request.headers["X-Trace"], "private-header");
  assert.equal((await fetch(s.api + "/event/other/" + first.seq)).status, 404);
  assert.equal((await fetch(s.api + path + "?offset=-1")).status, 400);
  assert.equal((await s.read(path + "?method=failed")).total, 2);
  assert.equal(
    (await s.read(path + "?method=GET&q=PAYLOAD-150!")).events[0].at,
    150,
  );
  assert.equal((await s.read(path + "?method=POST&q=payload-150!")).total, 0);
  assert.equal((await s.post(session, [request(5001)])).status, 200);
  const next = await s.read(path + "?offset=96&anchor=" + page.anchor);
  assert.equal(next.events[0].at, 4904);
  assert.equal(next.total, 4999);
  assert.equal((await s.read(path + "?offset=4999")).events[0].at, 2);
  assert.equal((await s.read("/summary/logs")).summary.evicted, 1);
  const groups = await s.read("/endpoints/logs");
  assert.equal(groups.length, 2);
  assert.equal(groups[0].count, 2500);
  assert.equal(groups[0].url, "https://api.test/path");
});

test("Collector reports evicted payloads and keeps the most recent 500 errors", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-limit-"));
  const s = await serve(dir);
  t.after(async () => {
    await s.stop();
    await rm(dir, { recursive: true });
  });
  const events = Array.from({ length: 512 }, (_, at) => ({
    type: "error",
    at,
    name: "Error",
    message: String(at),
  }));
  const result = await s.post(
    { id: "limits", build: "dev", device: "test", source: "rn" },
    events,
  );
  assert.equal(result.status, 200);
  const { summary } = await s.read("/summary/limits");
  assert.equal(summary.evicted, 12);
  assert.equal(summary.counts.error, 500);
  assert.equal((await s.read("/events/limits/error")).events[0].message, "511");
});

test("downloaded standalone agent needs no node_modules and correlates state with commit time", async (t) => {
  const { writeFile } = require("node:fs/promises");
  const dir = await mkdtemp(join(tmpdir(), "pulse-standalone-"));
  const server = await serve(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true });
  });
  const file = join(dir, "pulse-rn.js");
  const source = await (await fetch(server.address + "/pulse-rn.js")).text();
  await writeFile(file, source);
  const agent = require(file).start({
    mode: "inspect",
    endpoint: server.address,
    renders: false,
    samples: false,
  });
  agent.state("Store", "setName", { name: "Rita", tokenBalance: 42 });
  await agent.stop();
  const id = agent.session.id;
  const recent = await server.read("/activity/" + id + "?at=100");
  assert.equal(recent[0].changes.name, "Rita");
  assert.equal(recent[0].changes.tokenBalance, 42);
  assert.deepEqual(await server.read("/activity/" + id + "?at=700"), []);
});

test("timeline filters by event time, stable ties and actionable insights", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-timeline-"));
  const s = await serve(dir);
  t.after(async () => {
    await s.stop();
    await rm(dir, { recursive: true });
  });
  const session = { id: "trace", build: "dev", device: "test", source: "rn" };
  const events = Array.from({ length: 105 }, (_, i) => ({
    type: "render",
    name: "Card",
    instance: 4,
    phase: "update",
    commit: i,
    at: 350,
    ms: 2,
    reasons: ["Props · item"],
    detail: { self_ms: 1, parent: "List", refs: ["item · same values"] },
  }));
  assert.equal(
    (
      await s.post(session, [
        ...events,
        { type: "screen", name: "Cart", at: 50, ms: 600 },
      ])
    ).status,
    200,
  );
  const a = await s.read("/timeline/trace"),
    b = await s.read("/timeline/trace?after=" + a.after);
  assert.equal(a.events[0].name, "Cart");
  assert.deepEqual(
    b.events.map((x) => x.commit),
    [99, 100, 101, 102, 103, 104],
  );
  assert.equal(
    (await s.read("/timeline/trace?from=51&kind=screen")).events.length,
    0,
  );
  const result = await s.read("/analysis/trace");
  assert.equal(result.findings.length, 3);
  assert.equal(result.findings[0].level, "high");
});

test("repeated checkpoints distinguish a transient spike from sustained retention", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-heap-"));
  const s = await serve(dir);
  t.after(async () => {
    await s.stop();
    await rm(dir, { recursive: true });
  });
  const events = [
    ["cart", 10, 50, 12, 25],
    ["search", 10, 14, 18, 21],
  ].flatMap(([name, ...values]) =>
    values.map((value, at) => ({
      type: "metric",
      plugin: "Heap checkpoint",
      unit: "MiB",
      name,
      at,
      value,
    })),
  );
  await s.post({ id: "heap", build: "dev", device: "t", source: "rn" }, events);
  const x = await s.read("/analysis/heap");
  assert.deepEqual(
    x.trends.map((t) => t.growing),
    [false, true],
  );
});

test("MCP stdio, recording bookmarks and scenario series use the same local database", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-automation-"));
  const s = await serve(dir);
  const { createInterface } = require("node:readline");
  const { writeFile } = require("node:fs/promises");
  const { promisify } = require("node:util");
  const exec = promisify(require("node:child_process").execFile);
  const env = { ...process.env, PULSE_DB: s.db },
    cmd = process.env.PULSE_BIN || "./target/debug/pulse-rn";
  const child = spawn(cmd, ["mcp"], { env });
  t.after(async () => {
    child.kill();
    await s.stop();
    await rm(dir, { recursive: true });
  });
  const lines = createInterface({ input: child.stdout })[
    Symbol.asyncIterator
  ]();
  let id = 0;
  async function rpc(method, params = {}) {
    child.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", method, params, id: ++id }) + "\n",
    );
    const x = JSON.parse((await lines.next()).value);
    assert.equal(x.id, id);
    return x.result;
  }
  async function call(name, args) {
    const r = await rpc("tools/call", {
      name: "pulse_" + name,
      arguments: args,
    });
    assert.equal(r.isError, false, r.content[0].text);
    return JSON.parse(r.content[0].text);
  }
  const hello = await rpc("initialize", { protocolVersion: "2025-11-25" });
  assert.equal(hello.serverInfo.name, "pulse-rn");
  assert.equal(hello.protocolVersion, "2025-11-25");
  const fallback = await rpc("initialize", { protocolVersion: "unsupported" });
  assert.equal(fallback.protocolVersion, "2025-06-18");
  assert(
    !(await rpc("tools/list")).tools.some(
      (x) => x.name === "pulse_run_scenario",
    ),
  );
  const session = {
    id: "base",
    source: "custom",
    device: "runner",
    build: "A",
  };
  await s.post(session, [{ type: "sample", fps: 30, at: 0 }]);
  await call("start_recording", { session: "base" });
  await s.post(session, [{ type: "sample", fps: 60, at: 1 }]);
  assert.equal(
    (await call("stop_recording", { session: "base" })).summary.fps,
    60,
  );
  await writeFile(
    join(dir, "driver.cjs"),
    `const n=Number(process.env.PULSE_ITERATION);fetch("${s.api}/events",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({session:{id:"run"+n,device:"runner",source:"custom",build:"B"},events:[{type:"sample",at:0,fps:50+n*10}]})}).then(r=>{if(!r.ok)process.exitCode=1;});`,
  );
  const path = join(dir, "scenario.json");
  await writeFile(
    path,
    JSON.stringify({
      driver: "node",
      file: "driver.cjs",
      device: "runner",
      build: "B",
      repeat: 2,
      timeout_s: 10,
    }),
  );
  const r = await exec(cmd, ["run", path], { env });
  assert.equal(JSON.parse(r.stdout).length, 2);
  const measurements = await s.read("/runs?ids=run0,run1");
  assert.deepEqual(
    measurements.map((run) => run.values.avg_fps),
    [50, 60],
  );
  assert.equal((await fetch(s.api + "/series")).status, 404);
});

test("optional CDP capture, profile import and crash parsing against a local test runtime", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-cpu-"));
  const s = await serve(dir);
  const target = spawn(
    process.execPath,
    ["--inspect=127.0.0.1:0", "-e", "setInterval(()=>Math.sqrt(100),2)"],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  t.after(async () => {
    target.kill();
    await s.stop();
    await rm(dir, { recursive: true });
  });
  const address = new URL(
    (await once(target.stderr, "data"))[0].toString().match(/ws:\/\/[^\s]+/)[0],
  );
  const file = join(dir, "capture.cpuprofile");
  await require("node:util").promisify(require("node:child_process").execFile)(
    process.execPath,
    ["scripts/capture.mjs", address.pathname.slice(1), "0.15", file],
    { env: { ...process.env, METRO_PORT: address.port } },
  );
  const path = "/import/cpu-demo/";
  await s.post({ id: "cpu-demo", device: "t", build: "v1", source: "custom" }, [
    { type: "sample", at: 300, fps: 56 },
  ]);
  const upload = (kind, body) =>
    s.read(path + kind, {
      method: "POST",
      body,
      headers: { "Content-Type": "application/octet-stream" },
    });
  const r = await upload(
    "cpu",
    await require("node:fs/promises").readFile(file),
  );
  assert(r.samples > 0);
  assert((await s.read("/profile/cpu-demo")).frames.length > 0);
  const result = await upload(
    "crash",
    "FATAL EXCEPTION: main\nAndroidRuntime: at Task.run(Task.java:31)\nAndroidRuntime: Caused by: Timeout https://example.test?token=demo",
  );
  assert.equal(result.at, 300);
  assert.equal(
    (await s.read("/events/cpu-demo/error")).events[0].stack,
    "at Task.run(Task.java:31)\nCaused by: Timeout https://example.test?token=demo",
  );
});

test("CI budgets fail closed on missing data, missed targets and inconsistent runs", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-ci-"));
  t.after(() => rm(dir, { recursive: true }));
  const { writeFile } = require("node:fs/promises");
  const files = ["runs", "budget"].map((name) => join(dir, name + ".json"));
  const run = (id, fps, errors) => [
    {
      session: { id, device: "test", build: id, source: "rn" },
      values: { avg_fps: fps, error: errors },
      incomplete: false,
    },
  ];
  async function check(runs) {
    const inputs = [
      runs,
      {
        min_runs: 1,
        metrics: {
          avg_fps: { stat: "median", min: 55 },
          error: { stat: "max", max: 0 },
        },
      },
    ];
    await Promise.all(
      inputs.map((data, i) => writeFile(files[i], JSON.stringify(data))),
    );
    const r = require("node:child_process").spawnSync(
      process.env.PULSE_BIN || "./target/debug/pulse-rn",
      ["check", ...files],
      { encoding: "utf8" },
    );
    return [r.status, r.stdout && JSON.parse(r.stdout)];
  }
  assert.equal((await check(run("b", 60, 0)))[0], 0);
  assert.equal((await check(run("b", 50, 1)))[1].failures.length, 2);
  assert.equal((await check(run("b", undefined, 0)))[0], 2);
  assert.equal((await check([...run("a", 60, 0), ...run("b", 60, 0)]))[0], 1);
});
test("metadata schema blocks extra password fields and secure operation payloads", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-vault-"));
  const s = await serve(dir);
  t.after(async () => {
    await s.stop();
    await rm(dir, { recursive: true });
  });
  const session = { id: "secure", build: "dev", device: "t", source: "rn" };
  const row = { name: "#1", kind: "Key", bits: 256 };
  const e = {
    type: "keystore",
    at: 1,
    source: "Auth",
    available: true,
    count: 1,
    rows: [row],
  };
  assert.equal((await s.post(session, [e])).status, 200);
  assert.equal(
    (
      await s.post(session, [
        { ...e, rows: [{ ...row, password: "anything" }] },
      ])
    ).status,
    400,
  );
  const op = {
    type: "storage",
    at: 11,
    area: "keychain",
    name: "Provider",
    operation: "read",
    ms: 1,
    ok: true,
    value: "not permitted",
  };
  assert.equal((await s.post(session, [op])).status, 400);
});

test("two storage libraries keep separate histories in the same vault without values", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-libraries-"));
  const server = await serve(dir);
  const pulse = start({
    mode: "light",
    endpoint: server.address,
    samples: false,
    network: false,
    errors: false,
  });
  t.after(async () => {
    await pulse.stop();
    await server.stop();
    await rm(dir, { recursive: true });
  });
  const a = Object.freeze({
    async getGenericPassword() {
      return { password: "hidden-content" };
    },
  });
  const b = Object.freeze({
    async getItemAsync() {
      throw Error("hidden-failure");
    },
  });
  const auth = pulse.observeStorage(a, {
    name: "Auth · Keychain",
    area: "keychain",
  });
  const settings = pulse.observeStorage(b, {
    name: "App · SecureStore",
    area: "keychain",
  });
  assert.equal(
    (await auth.getGenericPassword({ service: "hidden-label" })).password,
    "hidden-content",
  );
  await assert.rejects(settings.getItemAsync("hidden-label"), /hidden-failure/);
  await pulse.keychain(
    {
      async getAllGenericPasswordServices() {
        return ["hidden-label"];
      },
    },
    { name: "Auth · Keychain" },
  );
  await pulse.flush();
  const id = pulse.session.id;
  const vault = await server.read("/vault/" + id + "/keychain");
  assert.doesNotMatch(JSON.stringify(vault), /hidden-/);
  assert.equal(vault.events[0].rows[0].name, "#1");
  assert.deepEqual(
    vault.operations.map((e) => [e.name, e.operation, e.ok]),
    [
      ["App · SecureStore", "getItemAsync", false],
      ["Auth · Keychain", "getGenericPassword", true],
    ],
  );
  const page = await server.read(
    "/events/" + id + "/storage?name=" + encodeURIComponent("Auth · Keychain"),
  );
  assert.equal(page.events.length, 1);
  assert.equal(page.events[0].operation, "getGenericPassword");
  assert.deepEqual(
    (await server.read("/vault/" + id + "/keystore")).operations,
    [],
  );
});

test("Errors include only the matching failed request on detail lookup", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-error-"));
  const s = await serve(dir);
  t.after(async () => {
    await s.stop();
    await rm(dir, { recursive: true });
  });
  const session = { id: "failure", build: "dev", source: "rn", device: "test" };
  const req = {
    type: "network",
    at: 500,
    method: "POST",
    url: "https://api.test/path",
    status: 502,
    ms: 73,
    request: { body: { item: 1 } },
    response: {
      headers: { "x-trace": "123" },
      body: { message: "Upstream failed" },
    },
  };
  const error = {
    type: "error",
    at: 500,
    name: "HTTP 502",
    message: "POST " + req.url,
    stack: null,
  };
  assert.equal(
    (
      await s.post(session, [
        req,
        error,
        { ...error, at: 501 },
        { ...error, message: "GET " + req.url },
        { ...error, name: "HTTP 503" },
      ])
    ).status,
    200,
  );
  const page = await s.read("/rows/failure/error");
  assert.equal(page.total, 4);
  assert.ok(!JSON.stringify(page).includes("Upstream failed"));
  const entries = await Promise.all(
    page.events.map((x) => s.read("/event/failure/" + x.seq)),
  );
  assert.equal(entries.pop().network.response.body.message, "Upstream failed");
  assert.ok(entries.every((e) => !e.network));
});

test("Device presence survives idle intervals without fake events and follows a reload", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-devices-"));
  const server = await serve(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true });
  });
  const session = { id: "phone1", source: "rn", build: "dev", device: "Phone" };
  const send = (id, alias) =>
    server.read("/presence", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Pulse-Device": alias },
      body: JSON.stringify({ ...session, id }),
    });
  await send("phone1", "one");
  await send("phone2", "two");
  assert.deepEqual(await server.read("/sessions"), []);
  assert.equal((await server.read("/devices")).length, 2);
  await send("reload", "one");
  await server.read("/presence/phone1", { method: "DELETE" });
  let list = await server.read("/devices");
  assert.equal(list.length, 2);
  assert.ok(list.find((x) => x.id === "reload").active);
  await server.read("/presence/reload", { method: "DELETE" });
  assert.equal(
    (await server.read("/devices")).find((x) => x.id === "reload").active,
    false,
  );
  const options = {
    device: "Idle",
    deviceId: "signed-out",
    endpoint: server.address,
    mode: "light",
    samples: false,
    errors: false,
    network: false,
  };
  const agent = start(options);
  t.after(() => agent.stop());
  agent.state("Test", "first", { ok: true });
  await agent.flush();
  list = await server.read("/devices");
  assert.ok(
    list.find(
      (d) => d.key === "rn:id:signed-out" && d.active && d.revision === 1,
    ),
  );
  await new Promise((resolve) => setTimeout(resolve, 3000));
  await agent.stop();
  const [recording] = await server.read("/sessions");
  assert.equal(recording.active, false);
  assert.equal(recording.revision, 1);
});

test("Continuous time and render windows apply exclusions and error sources before slicing", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-filters-"));
  const s = await serve(dir);
  t.after(async () => {
    await s.stop();
    await rm(dir, { recursive: true });
  });
  const session = { id: "flow", build: "dev", source: "rn", device: "Phone" };
  const sources = [
    "HTTP 502",
    "Network error",
    "Redux",
    "TypeError",
    "console.error",
    "Unhandled rejection",
    "Native report",
  ];
  const failures = sources.map((name, i) => ({
    type: "error",
    at: i + 5,
    name,
    message: "failure " + i,
    stack: "trace",
  }));
  const renders = Array.from({ length: 300 }, (_, i) => ({
    type: "render",
    name: "Product",
    at: 300 - i,
    commit: i,
    instance: 1,
    phase: i % 2 ? "update" : "mount",
    ms: 1,
    reasons: [i % 3 ? "props" : "hooks"],
  }));
  const send = async (events) =>
    assert.equal((await s.post(session, events)).status, 200);
  await send([...renders, ...failures]);
  const rows = (path) => s.read("/rows/flow/" + path);
  const errors = await rows("error");
  assert.deepEqual(
    errors.events.map((e) => e.category),
    ["Native", "Promise", "Console", "Local JS", "Redux", "Network", "Network"],
  );
  assert.deepEqual(
    (await rows("error?hide=Network,Redux,Local%20JS")).events.map(
      (e) => e.category,
    ),
    ["Native", "Promise", "Console"],
  );
  const filtered = await rows("error?hide=Network,Redux,Local%20JS");
  assert.deepEqual(
    filtered.groups.map((e) => e.name),
    ["Native report", "Unhandled rejection", "console.error"],
  );
  assert.equal((await rows("error?q=TRACE&exclude=FAILURE%203")).total, 6);
  assert.equal(
    (await rows("error?hide=Network,Redux,Local%20JS,Console,Promise,Native"))
      .total,
    0,
  );
  assert.equal(
    (await rows("render?name=Product&phase=update&exclude=hooks")).total,
    100,
  );
  await send([
    {
      type: "network",
      method: "POST",
      status: 201,
      at: 9,
      url: "https://example.test/ok",
      request: {},
      response: {},
      ms: 4,
    },
    {
      type: "network",
      method: "GET",
      status: 503,
      at: 9,
      url: "https://example.test/down",
      request: {},
      response: {},
      ms: 8,
    },
    { type: "state", plugin: "Redux", name: "add", at: 9, changes: {} },
    {
      type: "storage",
      area: "storage",
      name: "Cache",
      operation: "getItem",
      value: null,
      at: 9,
      ok: true,
      ms: 2,
    },
  ]);
  const rev = (await s.read("/devices"))[0].revision;
  const pending = fetch(s.api + "/devices", {
    headers: { "X-Pulse-Watch": "flow/" + rev },
  });
  await new Promise((resolve) => setTimeout(resolve, 30));
  await send([{ ...renders[0], at: 501 }]);
  assert.equal((await (await pending).json())[0].revision, rev + 1);
  const mixed = await rows(
    "timeline?kind=network,state,error,storage&hide=Redux,Network&method=failed",
  );
  assert.deepEqual(
    mixed.events.map((e) => [e.at, e.type]),
    [
      [11, "error"],
      [10, "error"],
      [9, "storage"],
      [9, "state"],
      [9, "network"],
      [9, "error"],
      [8, "error"],
    ],
  );
  assert.equal(mixed.events[0].category, "Native");
  assert.equal(mixed.events[4].status, 503);
  assert.equal((await rows("timeline?kind=none")).total, 0);
  assert.equal(
    (await rows("timeline?kind=network%2Cstate&method=POST")).total,
    2,
  );
  const timeline = await rows("timeline?kind=render&from=1&to=299");
  assert.equal(timeline.total, 299);
  assert.equal(timeline.events.length, 96);
  assert.equal(timeline.events[0].at, 299);
  await send([{ ...renders[0], at: 200 }]);
  const end = await rows(
    "timeline?kind=render&from=1&to=299&offset=298&anchor=" + timeline.anchor,
  );
  assert.deepEqual(
    end.events.map((e) => e.at),
    [1],
  );
  assert.equal((await rows("timeline?kind=error&from=6&to=7")).total, 2);
  assert.equal(
    (await fetch(s.api + "/rows/flow/timeline?from=2&to=1")).status,
    400,
  );
});

test("Health separates JS and UI samples, memory gaps and event loop delays", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-health-"));
  const s = await serve(dir);
  t.after(async () => {
    await s.stop();
    await rm(dir, { recursive: true });
  });
  const session = { id: "health", source: "rn", build: "dev", device: "Phone" };
  assert.equal(
    (
      await s.post(session, [
        { type: "sample", at: 2000, fps: 24 },
        {
          type: "metric",
          at: 1001,
          plugin: "UI thread",
          name: "Frame rate",
          unit: "FPS",
          value: 120,
        },
        { type: "sample", at: 1000, fps: 60, memory: 42 },
        {
          type: "metric",
          at: 1500,
          plugin: "JS thread",
          name: "Event loop delay",
          unit: "ms",
          value: 91,
        },
      ])
    ).status,
    200,
  );
  const html = await (await fetch(s.address)).text();
  assert.deepEqual(
    [...html.matchAll(/<script defer src="([^"]+)"/g)].map((m) => m[1]),
    ["/app.js"],
  );
  const script = await fetch(s.address + "/app.js");
  const source = await script.text();
  assert.equal(
    Number(script.headers.get("content-length")),
    Buffer.byteLength(source),
  );
  assert.doesNotThrow(() => new (require("node:vm").Script)(source));
  const h = await s.read("/health/health");
  assert.deepEqual(h.samples, [
    [1000, 42, 60],
    [2000, null, 24],
  ]);
  assert.deepEqual(h.ui, [[1001, null, 120]]);
  assert.deepEqual(h.stalls, [[1500, 91]]);
  assert.deepEqual(h.recentStalls, [
    { at: 1500, ms: 91, from: 1309, activity: {} },
  ]);
  assert.equal((await s.read("/summary/health")).summary.fps, 42);
});

test("Health summarizes the last 100 timer intervals without leaking event payloads", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-stalls-"));
  const s = await serve(dir);
  t.after(async () => {
    await s.stop();
    await rm(dir, { recursive: true });
  });
  const session = { id: "stalls", source: "rn", build: "dev", device: "Phone" };
  const delay = (at, value) => ({
    type: "metric",
    at,
    plugin: "JS thread",
    name: "Event loop delay",
    unit: "ms",
    value,
  });
  const render = (at, name, ms) => ({
    type: "render",
    at,
    name,
    ms,
    instance: 1,
    commit: at,
    phase: "update",
    reasons: [],
  });
  const action = (at, name) => ({
    type: "state",
    at,
    name,
    plugin: "Redux",
    changes: { private: true },
  });
  const events = [
    delay(5000, 1200.5),
    render(3698, "TooEarly", 99),
    render(3699, "Cart", 47),
    render(4120, "Item", 6),
    render(5000, "Button", null),
    render(5001, "TooLate", 95),
    action(4200, "cart/loaded"),
    action(3800, "cart/fetch"),
    {
      type: "metric",
      at: 4100,
      plugin: "Markers",
      name: "Refresh",
      value: 1,
      unit: "event",
    },
    { type: "screen", at: 4800, name: "Checkout", ms: 150 },
    {
      type: "network",
      at: 3900,
      method: "GET",
      url: "private",
      status: 200,
      ms: 4000,
      request: null,
      response: "private",
    },
    { type: "error", at: 4000, name: "TypeError", message: "private" },
    {
      type: "storage",
      at: 4700,
      name: "MMKV",
      operation: "getString",
      key: "private",
      value: "private",
      ms: 2,
      ok: true,
    },
    delay(50, 50),
    render(0, "App", null),
  ];
  assert.equal((await s.post(session, events)).status, 200);
  await s.post({ ...session, id: "other" }, [render(4500, "Other", 100)]);
  const health = await s.read("/health/stalls");
  assert.deepEqual(health.recentStalls, [
    {
      at: 5000,
      ms: 1200.5,
      from: 3699,
      activity: {
        render: { count: 3, name: "Cart", ms: 47 },
        state: { count: 2, name: "Redux / cart/loaded" },
        screen: { count: 1, name: "Checkout" },
        marker: { count: 1, name: "Refresh" },
        network: { count: 1 },
        error: { count: 1, name: "TypeError" },
        storage: { count: 1, name: "MMKV.getString" },
      },
    },
    {
      at: 50,
      ms: 50,
      from: 0,
      activity: { render: { count: 1, name: "App" } },
    },
  ]);
  assert.doesNotMatch(JSON.stringify(health), /private/);
  await s.post(
    session,
    Array.from({ length: 99 }, (_, i) => delay(6000 + i * 200, 80)),
  );
  const more = await s.read("/health/stalls");
  assert.equal(more.stalls.length, 101);
  assert.equal(more.recentStalls.length, 100);
  assert.equal(more.recentStalls.at(-1).at, 5000);
});

test("integration examples are available before recording and no analyzer worker is served", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-integrations-"));
  const server = await serve(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  assert.deepEqual(await server.read("/sessions"), []);
  const examples = await server.read("/plugins");
  assert.deepEqual(examples, require("../plugins/catalog.json"));
  const ids = new Set(examples.map((p) => p.id));
  for (const id of [
    "redux",
    "zustand",
    "mobx",
    "query",
    "jotai",
    "apollo",
    "xstate",
    "form",
    "storage",
    "keychain",
    "keystore",
    "custom",
    "navigation",
    "frames",
    "read-state",
    "read-storage",
  ]) {
    assert(ids.has(id), id);
  }
  assert.equal((await fetch(server.address + "/worker.js")).status, 404);
  const ui = await fetch(server.address + "/app.js");
  assert.doesNotMatch(ui.headers.get("content-security-policy"), /unsafe-eval/);
  assert.doesNotMatch(await ui.text(), /wasmResult|new Worker\(/);
  assert.deepEqual(await server.read("/sessions"), []);
});

test("standalone infers the RN app and classifies secure operations on both platforms", async (t) => {
  const { runInNewContext } = require("node:vm");
  const dir = await mkdtemp(join(tmpdir(), "pulse-platform-"));
  const server = await serve(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const script = await (await fetch(server.address + "/pulse-rn.js")).text();
  for (const os of ["ios", "android"]) {
    const module = { exports: {} };
    runInNewContext(script, {
      module,
      __DEV__: true,
      navigator: { product: "ReactNative" },
      require(name) {
        assert.equal(name, "react-native");
        return {
          Platform: { OS: os },
          NativeModules: {
            RNDeviceInfo: {
              bundleId: "com.example." + os,
              appName: "Shop",
              appVersion: "2.4",
              buildNumber: "31",
              model: "Test phone",
              getDeviceNameSync() {
                if (os === "android") throw Error("no device name");
                return "Simulator";
              },
            },
          },
        };
      },
      fetch,
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    });
    const agent = module.exports.start({
      endpoint: server.address,
      dangerAccess: false,
      errors: false,
    });
    t.after(() => agent.stop());
    const id = agent.session.id;
    assert.equal(agent.session.build, "Shop 2.4 (31)");
    assert.equal(
      agent.session.device,
      os === "ios" ? "Simulator" : "Test phone",
    );
    const store = agent.observeStorage(
      { getItem: () => "test-value" },
      { name: "Test", area: "secure" },
    );
    assert.equal(store.getItem("test-key"), "test-value");
    await agent.flush();
    const capture = await server.read("/capture/" + id);
    assert.equal(capture.status.app, "com.example." + os);
    assert(capture.status.locked.includes("secureStorage"));
    const { events } = await server.read("/events/" + id + "/storage");
    assert.equal(events.length, 1);
    assert.equal(events[0].area, os === "ios" ? "keychain" : "keystore");
    assert.doesNotMatch(JSON.stringify(events), /test-value|test-key/);
    await agent.stop();
  }
});

test("capture settings are scoped to a live agent, versioned and restored only for the same app and device", async (t) => {
  const { preset, flags } = require("../agent/capture");
  const dir = await mkdtemp(join(tmpdir(), "pulse-capture-"));
  let server = await serve(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true });
  });
  const session = (id) => ({ id, source: "rn", device: "Phone", build: "dev" });
  const status = {
    v: 1,
    app: "example.demo",
    applied: 0,
    mode: "light",
    enabled: preset("light").enabled,
    locked: [],
    missing: [],
    mocks: false,
  };
  const presence = (id, alias, info = status) =>
    server.read("/presence", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Pulse-Device": alias,
        ...(info && { "X-Pulse-Capture": JSON.stringify(info) }),
      },
      body: JSON.stringify(session(id)),
    });
  const post = (id, change, content = "application/json") =>
    fetch(server.api + "/capture/" + id, {
      method: "POST",
      headers: { "Content-Type": content },
      body: JSON.stringify(change),
    });
  const profile = {
    ...preset("profile"),
    enabled: flags,
    components: ["*Screen", "Row"],
    excludeUrls: ["/analytics"],
    statePaths: ["Redux.ui.theme"],
  };
  const change = { revision: 0, remember: true, profile };
  await presence("legacy", "old", null);
  assert.equal((await post("legacy", change)).status, 409);
  await presence("unknown", "unknown", { ...status, app: null });
  assert.equal((await post("unknown", change)).status, 409);
  await presence("one", "a");
  await presence("two", "b");
  assert.equal((await post("one", change, "text/plain")).status, 415);
  assert.equal((await post("one", "x".repeat(25 * 1024))).status, 413);
  for (const field of [
    { mode: "raw" },
    { components: ["x".repeat(161)] },
    { components: ["Item,Other"] },
    { statePaths: [" Name "] },
    { excludeUrls: [""] },
    { statePaths: Array(33).fill("a") },
    { allowMocks: true },
    { enabled: ["bodies", "bodies"] },
    { enabled: ["bogus"] },
  ]) {
    assert.equal(
      (await post("one", { ...change, profile: { ...profile, ...field } }))
        .status,
      400,
    );
  }
  assert.equal((await server.read("/capture/one")).revision, 0);
  const updated = await post("one", change);
  assert.equal(updated.status, 200);
  const { revision } = await updated.json();
  assert(revision > 0);
  assert.equal((await post("one", change)).status, 409);
  assert.equal((await presence("two", "b")).capture, undefined);
  assert.equal(
    (await presence("one", "a", { ...status, app: "wrong" })).capture,
    undefined,
  );
  assert.deepEqual((await presence("one", "a")).capture, { profile, revision });
  const current = async (id) =>
    (await server.read("/devices")).find((d) => d.id === id);
  assert.equal((await current("one")).capture.pending, true);
  const applied = {
    ...status,
    applied: revision,
    mode: "profile",
    enabled: flags,
  };
  assert.equal((await presence("one", "a", applied)).capture, undefined);
  assert.equal((await current("one")).capture.pending, false);
  assert.deepEqual((await presence("one", "a")).capture, { profile, revision });
  assert.equal((await current("one")).capture.mode, "profile");
  await presence("other", "a", { ...status, app: "example.other" });
  assert.equal((await server.read("/capture/other")).profile, null);
  assert.equal((await post("one", { ...change, revision })).status, 409);
  await server.stop();
  server = await serve(dir);
  assert.equal((await presence("another", "b")).capture, undefined);
  const resumed = await presence("reload", "a");
  assert.deepEqual(resumed.capture.profile, profile);
  const clear = "/capture/reload?revision=";
  assert.equal(
    (await fetch(server.api + clear + "0", { method: "DELETE" })).status,
    409,
  );
  const reset = await server.read(clear + resumed.capture.revision, {
    method: "DELETE",
  });
  assert.equal(reset.profile, null);
  assert.equal(reset.remember, false);
  assert.deepEqual((await presence("reload", "a")).capture, {
    profile: null,
    revision: reset.revision,
  });
  assert.equal((await presence("again", "a")).capture, undefined);
  await server.read("/presence/again", { method: "DELETE" });
  assert.equal((await post("again", change)).status, 409);
  assert.deepEqual(await server.read("/sessions"), []);
});

test("capture settings reach the npm and standalone agents over events and idle heartbeats without polluting history", async (t) => {
  const { writeFile } = require("node:fs/promises");
  const { preset } = require("../agent/capture");
  const dir = await mkdtemp(join(tmpdir(), "pulse-capture-js-"));
  const server = await serve(dir);
  const old = global.__DEV__;
  global.__DEV__ = true;
  t.after(async () => {
    if (old === undefined) delete global.__DEV__;
    else global.__DEV__ = old;
    await server.stop();
    await rm(dir, { recursive: true });
  });
  const file = join(dir, "agent.js");
  await writeFile(
    file,
    await (await fetch(server.address + "/pulse-rn.js")).text(),
  );
  const options = {
    appId: "app.test",
    endpoint: server.address,
    deviceId: "both",
    renders: false,
    samples: false,
  };
  const agent = start(options);
  t.after(() => agent.stop());
  const id = agent.session.id;
  agent.state("Cart", "before", { total: 1 });
  await agent.flush();
  assert.equal((await server.read("/capture/" + id)).status.mode, "light");
  const result = await server.read("/capture/" + id, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      revision: 0,
      remember: true,
      profile: preset("inspect"),
    }),
  });
  agent.mark("switch");
  await agent.flush();
  agent.state("Cart", "after", { total: 2 });
  await agent.flush();
  const status = await server.read("/capture/" + id);
  assert.equal(status.status.applied, result.revision);
  assert(status.status.locked.includes("renders"));
  assert.deepEqual(
    (await server.read("/events/" + id + "/state")).events.map(
      (e) => e.changes,
    ),
    [{ total: 2 }, ["total"]],
  );
  await agent.stop();
  const next = require(file).start(options);
  t.after(() => next.stop());
  const path = "/capture/" + next.session.id;
  const waitFor = async (condition) => {
    const deadline = Date.now() + 6500;
    do {
      const response = await fetch(server.api + path);
      if (response.ok && condition(await response.json())) return;
      await new Promise((resolve) => setTimeout(resolve, 80));
    } while (Date.now() < deadline);
    assert.fail("missing capture acknowledgement");
  };
  await waitFor(
    (r) => r.status.mode === "inspect" && r.status.applied === r.revision,
  );
  assert.equal((await server.read("/sessions")).length, 1);
  next.state("Cart", "reloaded", { total: 3 });
  await next.flush();
  assert.deepEqual(
    (await server.read("/events/" + next.session.id + "/state")).events[0]
      .changes,
    { total: 3 },
  );
  await next.stop();
});
