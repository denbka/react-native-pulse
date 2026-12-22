const test = require("node:test");
const assert = require("node:assert/strict");
const { runInNewContext } = require("node:vm");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const serve = require("./serve");

let server, source, directory;
test.before(async () => {
  directory = await mkdtemp(join(tmpdir(), "pulse-offline-"));
  server = await serve(directory);
  source = await (await fetch(server.address + "/pulse-rn.js")).text();
});
test.after(async () => {
  await server?.stop();
  await rm(directory, { recursive: true, force: true });
});

const turn = () => new Promise((resolve) => setImmediate(resolve));
const ok = { ok: true, json: async () => ({}) };
const unavailable = { ok: false, status: 503 };

async function run(t, request, options = {}) {
  let now = 0,
    id = 0;
  const calls = [],
    delivered = [],
    timers = new Map();
  function arm(fn, ms, repeat = false) {
    timers.set(++id, { fn, ms, at: now + ms, repeat });
    return id;
  }
  const cancel = (key) => timers.delete(key);
  async function advance(end) {
    assert.ok(now <= end);
    for (let i = 0; i < 10000; i++) {
      const closest = [...timers.entries()].sort(
        ([, a], [, b]) => a.at - b.at,
      )[0];
      if (!closest || closest[1].at > end) {
        now = end;
        return;
      }
      const [key, timer] = closest;
      now = timer.at;
      if (timer.repeat) timer.at += timer.ms;
      else cancel(key);
      timer.fn(now);
      await turn();
    }
    assert.fail("Unbounded retry loop");
  }
  const module = { exports: {} };
  runInNewContext(source, {
    module,
    __DEV__: true,
    performance: {
      now: () => now,
      rnStartupTiming: { startTime: 10, endTime: 422 },
    },
    setTimeout: arm,
    clearTimeout: cancel,
    setInterval: (fn, ms) => arm(fn, ms, true),
    clearInterval: cancel,
    requestAnimationFrame: (fn) => arm(fn, 16),
    cancelAnimationFrame: cancel,
    AbortController,
    fetch: async (url, init) => {
      if (init.method === "DELETE") return ok;
      const events = url.endsWith("/events")
        ? JSON.parse(init.body).events
        : [];
      const call = { at: now, events, url, init };
      calls.push(call);
      const response = await request(call);
      if (response.ok) delivered.push(...events);
      return response;
    },
  });
  const agent = module.exports.start({
    errors: false,
    network: false,
    samples: false,
    ...options,
  });
  t.after(async () => {
    const closing = agent.stop();
    await turn();
    await advance(now + 10000);
    await closing;
    assert.equal(timers.size, 0);
  });
  await turn();
  return { agent, advance, calls, delivered };
}

for (const failure of ["refused", "503", "timeout"]) {
  test(`${failure} keeps probes bounded and counts every skipped metric once`, async (t) => {
    const { agent, calls, advance, delivered } = await run(
      t,
      ({ at, init }) => {
        if (at >= 60100) return ok;
        if (failure === "503") return unavailable;
        if (failure === "timeout")
          return new Promise((_, reject) =>
            init.signal.addEventListener("abort", () =>
              reject(Error("Timeout")),
            ),
          );
        throw Error("No desktop");
      },
    );
    for (let n = 0; n < 1200; n++) {
      await advance(n * 50);
      agent.metric("Test", "Old reading", n);
    }
    await advance(60100);
    assert.ok(calls.length <= 20, String(calls.length));
    const failed = calls.length;
    await advance(66000);
    assert.ok(calls[failed].at <= 64100);
    assert.deepEqual(
      delivered.map((e) => [e.type, e.count]),
      [["dropped", 1200]],
    );
    agent.mark("New reading");
    await advance(66100);
    assert.equal(delivered.at(-1).name, "New reading");
    assert.ok(calls.at(-1).at <= 66075);
  });
}

test("a failed batch and probe keep just the first frame and the accumulated count, including overflow", async (t) => {
  let online = false;
  const { agent, calls, advance, delivered } = await run(
    t,
    ({ events, at }) => (online || (!events.length && !at) ? ok : unavailable),
    { samples: true, stateValues: true },
  );
  await advance(16);
  for (let n = 0; n < 600; n++) agent.mark("old detail");
  await agent.flush();
  assert.equal(calls.at(-1).events.length, 256);
  agent.state("Store", "edit", { item: "previous value" });
  await advance(1300);
  const end = calls.length;
  online = true;
  await agent.flush();
  assert.equal(calls.length, end + 1);
  assert.deepEqual(
    delivered.map((e) => e.type),
    ["startup", "dropped"],
  );
  assert.equal(delivered[0].at, 16);
  assert.equal(delivered[0].ms, 412);
  assert.equal(delivered[1].count, 602);
  assert.equal(
    JSON.stringify(calls.slice(end)).includes("previous value"),
    false,
  );
  const reply = await server.post(agent.session, delivered);
  assert.equal(reply.status, 200);
  const { summary } = await server.read("/summary/" + agent.session.id);
  assert.equal(summary.startup, 412);
  assert.equal(summary.dropped, 602);
});

test("an idle dev app wakes on its own without manufacturing an event", async (t) => {
  const { advance, delivered, calls } = await run(t, ({ at }) =>
    at < 60100 ? unavailable : ok,
  );
  await advance(60100);
  assert.ok(calls.length <= 20);
  const index = calls.length;
  await advance(64100);
  assert.ok(calls[index].url.endsWith("/presence"));
  assert.deepEqual(delivered, []);
});

test("repeatedly failed loss reports preserve their original count on the manual transport", async (t) => {
  let online = false;
  const { agent, delivered, calls, advance } = await run(
    t,
    () => (online ? ok : unavailable),
    { desktop: false },
  );
  assert.equal(calls.length, 0);
  for (let i = 0; i < 40; i++) agent.mark("missing");
  await advance(2500);
  assert.equal(calls.filter((c) => c.events.length).length, 3);
  online = true;
  await agent.flush();
  assert.deepEqual(
    delivered.map((e) => [e.type, e.count]),
    [["dropped", 40]],
  );
});

test("a collector without presence still gets events after the network recovers", async (t) => {
  const { agent, advance, delivered } = await run(t, ({ at, events }) =>
    !at ? unavailable : events.length ? ok : { ok: false, status: 404 },
  );
  agent.mark("offline");
  await advance(1500);
  agent.mark("online");
  await advance(1600);
  assert.deepEqual(
    delivered.map((e) => e.count || e.name),
    [1, "online"],
  );
});

test("a stale presence failure cannot put a working event connection to sleep", async (t) => {
  const presence = Promise.withResolvers();
  const { agent, advance, delivered } = await run(t, ({ events }) =>
    events.length ? ok : presence.promise,
  );
  agent.mark("first");
  await advance(100);
  presence.resolve(unavailable);
  await turn();
  agent.mark("second");
  await advance(200);
  assert.deepEqual(
    delivered.map((e) => e.name),
    ["first", "second"],
  );
});

test("offline events still honor app filters, stop cancels recovery", async (t) => {
  const { agent, calls, advance } = await run(t, () => unavailable, {
    filter: (event) => event.name !== "ignored",
  });
  agent.mark("ignored");
  agent.mark("retained as count");
  await agent.stop();
  assert.deepEqual(
    calls.at(-1).events.map((e) => e.count),
    [1],
  );
  const count = calls.length;
  await advance(10000);
  assert.equal(calls.length, count);
});

test("the first frame survives a full buffer behind a failing request", async (t) => {
  const batch = Promise.withResolvers();
  const { agent, advance, delivered } = await run(
    t,
    ({ events, at }) => (events.length && !at ? batch.promise : ok),
    { samples: true },
  );
  for (let n = 0; n < 256; n++) agent.mark("in flight");
  const pending = agent.flush();
  for (let n = 0; n < 512; n++) agent.mark("waiting");
  await advance(16);
  batch.resolve(unavailable);
  await pending;
  await advance(1450);
  assert.deepEqual(
    delivered.map((e) => e.type),
    ["startup", "dropped"],
  );
  assert.equal(delivered[0].ms, 412);
  assert.equal(delivered[1].count, 769);
});

test("profile fallback keeps running during backoff and the same revision can be applied on recovery", async (t) => {
  const profiles = [];
  const profile = require("../agent/capture").preset("profile");
  const { advance, agent } = await run(t, ({ init, at }) => {
    const { mode, applied } = JSON.parse(init.headers["X-Pulse-Capture"]);
    profiles.push({ at, mode, applied });
    if (at > 0 && at < 12000) return { ok: false, status: 429 };
    return {
      ok: true,
      json: async () => ({ capture: { profile, revision: 9 } }),
    };
  });
  await advance(19000);
  assert.ok(
    profiles.some(
      (p) => p.at > 0 && p.at < 7000 && p.mode === "profile" && p.applied === 9,
    ),
  );
  assert.ok(
    profiles.some(
      (p) =>
        p.at >= 7000 && p.at < 12000 && p.mode === "light" && p.applied === 0,
    ),
  );
  agent.mark("recovered");
  await agent.flush();
  assert.equal(profiles.at(-1).applied, 9);
  assert.equal(profiles.at(-1).mode, "profile");
});

test("a permanent rejection discards just the rejected batch and keeps the normal delivery path", async (t) => {
  let reject = true;
  const { agent, advance, delivered } = await run(t, ({ events }) => {
    if (reject && events.length) {
      reject = false;
      return { ok: false, status: 400 };
    }
    return ok;
  });
  agent.mark("rejected");
  await advance(100);
  agent.mark("valid");
  await advance(1200);
  assert.deepEqual(
    delivered.map((e) => e.name || e.count),
    ["valid", 1],
  );
});

test("repeated loss reports cannot acknowledge an app recording before or after a heartbeat", async () => {
  const session = {
    id: "only-loss",
    device: "Loss probe",
    build: "Test",
    source: "rn",
  };
  const current = async () =>
    (await server.read("/devices")).find((d) => d.id === session.id);
  const ping = async () =>
    server.read("/presence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(session),
    });
  const loss = { type: "dropped", at: 1, count: 19 };
  const real = {
    type: "metric",
    name: "Live",
    plugin: "App",
    at: 10,
    value: 1,
    unit: "count",
  };
  await ping();
  assert.equal((await current()).hasEvents, false);
  for (const [events, expected] of [
    [[loss], false],
    [[loss, loss], false],
    [[loss, real], true],
    [[loss], true],
  ]) {
    assert.equal((await server.post(session, events)).status, 200);
    const before = await current();
    assert.ok(before.revision > 0);
    assert.equal(before.hasEvents, expected);
    await ping();
    assert.equal((await current()).hasEvents, expected);
  }
  assert.equal((await server.read("/summary/only-loss")).summary.dropped, 95);
});

test("offline and full queues count Redux actions without reading or diffing state", async (t) => {
  const { agent, advance, delivered } = await run(t, ({ at }) =>
    at < 1000 ? unavailable : ok,
  );
  let reads = 0;
  const dispatch = agent.redux({
    getState() {
      reads++;
      return {};
    },
  })((a) => a);
  for (let i = 0; i < 50; i++) dispatch({ type: "offline" });
  assert.equal(reads, 0);
  await advance(1600);
  assert.deepEqual(
    delivered.map((e) => e.count),
    [50],
  );
  for (let i = 0; i < 512; i++) agent.mark("fill");
  dispatch({ type: "full" });
  assert.equal(reads, 0);
  await agent.flush();
  assert.deepEqual(
    delivered.filter((e) => e.type === "dropped").map((e) => e.count),
    [50, 1],
  );
  dispatch({ type: "online" });
  await agent.flush();
  assert.equal(reads, 2);
  assert.equal(delivered.at(-1).name, "online");
});

test("offline app filters can still decide which Redux changes to count", async (t) => {
  const { agent, advance, delivered } = await run(
    t,
    ({ at }) => (at < 1000 ? unavailable : ok),
    {
      filter: (event) => event.changes?.includes("selected"),
    },
  );
  let current = { selected: 1, ignored: 1 };
  const dispatch = agent.redux({ getState: () => current })((a) => {
    current = { ...current, [a.type]: 2 };
    return a;
  });
  dispatch({ type: "ignored" });
  dispatch({ type: "selected" });
  await advance(1600);
  assert.deepEqual(
    delivered.map((e) => e.count),
    [1],
  );
});

test("draining a full queue inside dispatch cannot turn a missed diff into an empty action", async (t) => {
  const { agent, delivered } = await run(t, () => ok);
  let pending;
  const dispatch = agent.redux({ getState: () => ({}) })((action) => {
    pending = agent.flush();
    return action;
  });
  for (let i = 0; i < 512; i++) agent.mark("fill");
  dispatch({ type: "drain" });
  await pending;
  await agent.flush();
  assert.equal(delivered.length, 513);
  assert.equal(delivered.at(-1).type, "dropped");
  assert.equal(delivered.at(-1).count, 1);
});

test("a failing Redux reader never intercepts dispatch or creates a false change", async (t) => {
  const { agent, advance, delivered } = await run(t, () => ok);
  let success = false;
  const dispatch = agent.redux({
    getState() {
      if (!success) throw Error("store unavailable");
      return { value: 1 };
    },
  })((action) => {
    success = !success;
    return action;
  });
  const action = { type: "toggle" };
  assert.equal(dispatch(action), action);
  assert.equal(dispatch(action), action);
  await advance(74);
  assert.equal(delivered.length, 0);
  await advance(75);
  assert.deepEqual(
    delivered.map((e) => [e.type, e.count]),
    [["dropped", 2]],
  );
});
