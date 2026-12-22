const test = require("node:test");
const { runInNewContext } = require("node:vm");
const assert = require("node:assert/strict");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { start } = require("../agent");
const { preset, flags } = require("../agent/capture");
const serve = require("./serve");

function standalone(script, os, bundleId, transport = fetch) {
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
            bundleId,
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
    fetch: transport,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  });
  return module.exports;
}

test("standalone infers the RN app and classifies secure operations on both platforms", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-platform-"));
  const server = await serve(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const script = await (await fetch(server.address + "/pulse-rn.js")).text();
  for (const os of ["ios", "android"]) {
    const sdk = standalone(script, os, "com.example." + os);
    const agent = sdk.start({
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

test("two zero-option agents share a simulator without sharing recording controls", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-apps-"));
  const server = await serve(dir);
  const agents = [];
  t.after(async () => {
    await Promise.all(agents.map((a) => a.stop()));
    await server.stop();
    await rm(dir, { recursive: true });
  });
  const script = await (await fetch(server.address + "/pulse-rn.js")).text();
  function boot(bundleId) {
    const sdk = standalone(script, "ios", bundleId, (url, init) => {
      assert(url.startsWith("http://127.0.0.1:7391/"));
      return fetch(url.replace("http://127.0.0.1:7391", server.address), init);
    });
    const agent = sdk.start();
    agents.push(agent);
    return agent;
  }
  async function check(agent, mode) {
    for (let i = 0; i < 2; ++i) {
      agent.mark("test");
      await agent.flush();
    }
    const state = await server.read("/capture/" + agent.session.id);
    assert.equal(state.status.mode, mode);
    assert.equal(state.revision, state.status.applied);
    assert.deepEqual(state.status.enabled.sort(), preset(mode).enabled.sort());
  }
  const first = boot("example.shop");
  const second = boot("example.cart");
  await Promise.all([check(first, "light"), check(second, "light")]);
  await server.read("/capture/" + first.session.id, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      revision: 0,
      remember: true,
      profile: preset("inspect"),
    }),
  });
  await Promise.all([check(first, "inspect"), check(second, "light")]);
  await first.stop();
  const reloaded = boot("example.shop");
  await Promise.all([check(reloaded, "inspect"), check(second, "light")]);
  const devices = await server.read("/devices");
  assert.deepEqual(
    devices.map((d) => d.id).sort(),
    [reloaded.session.id, second.session.id].sort(),
  );
  assert(devices.every((d) => d.active));
});

test("capture settings are scoped to a live agent, versioned and restored only for the same app and device", async (t) => {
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
  assert.deepEqual(await presence("one", "b"), { connected: false });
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
  const watch = () =>
    server.read("/devices", {
      headers: { "X-Pulse-Watch": "one/0/" + revision },
    });
  const pending = watch();
  assert.equal((await presence("one", "a", applied)).capture, undefined);
  for (const list of [await pending, await watch()]) {
    const row = list.find((d) => d.id === "one");
    assert.equal(row.capture.pending, false);
    assert.equal(row.revision, 0);
  }
  assert.equal((await current("one")).capture.pending, false);
  assert.deepEqual((await presence("one", "a")).capture, { profile, revision });
  assert.equal((await current("one")).capture.mode, "profile");
  await presence("other", "a", { ...status, app: "example.other" });
  assert.equal((await server.read("/capture/other")).profile, null);
  assert.equal((await current("one")).capture.app, status.app);
  assert.notEqual((await current("one")).key, (await current("other")).key);
  assert.equal((await current("one")).active, true);
  await presence("restart", "a");
  assert.equal((await post("one", { ...change, revision })).status, 409);
  assert.equal((await current("other")).active, true);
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

test("saved profiles distinguish two apps on one phone and reset safely without a running app", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pulse-saved-"));
  let server = await serve(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true });
  });
  const device = "Phone & <test>";
  const session = (id) => ({ id, device, build: "dev", source: "rn" });
  const contact = (app, id, applied = 0, events = false) => {
    const status = {
      v: 1,
      app,
      applied,
      mode: "light",
      enabled: preset("light").enabled,
      locked: [],
      missing: [],
      mocks: false,
    };
    const batch = {
      session: session(id),
      events: [
        {
          type: "metric",
          name: "items",
          plugin: "Cache",
          at: 5,
          value: 1,
          unit: "count",
        },
      ],
    };
    return server.read(events ? "/events" : "/presence", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Pulse-Presence": "1",
        "X-Pulse-Capture": JSON.stringify(status),
      },
      body: JSON.stringify(events ? batch : batch.session),
    });
  };
  const remember = (id, mode, revision = 0) =>
    server.read("/capture/" + id, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        revision,
        remember: true,
        profile: { ...preset(mode), excludeUrls: ["/private-filter"] },
      }),
    });
  const saved = () => server.read("/capture-profiles");
  const reset = ({ id, revision }) =>
    fetch(server.api + "/capture-profiles/" + id + "?revision=" + revision, {
      method: "DELETE",
    });

  await contact("example.a", "first");
  await contact("example.b", "second", 0, true);
  const live = await server.read("/devices");
  assert.equal(live.length, 2);
  assert.equal(new Set(live.map((d) => d.key)).size, 2);
  const first = await remember("first", "inspect");
  const second = await remember("second", "profile");
  const [stale] = await saved();
  const updated = await remember("first", "profile", first.revision);
  assert.equal((await reset(stale)).status, 409);
  const list = await saved();
  assert.deepEqual(
    list.map((p) => p.app),
    ["example.a", "example.b"],
  );
  assert(!JSON.stringify(list).includes("private-filter"));
  assert.equal(list[0].device, device);
  assert.equal(list[0].revision, updated.revision);
  assert.equal((await reset({ ...list[0], revision: "x" })).status, 400);
  assert.equal(
    (await reset({ ...list[1], revision: first.revision })).status,
    409,
  );
  await server.read("/presence/first", { method: "DELETE" });
  const extra = await server.post(session("first"), [
    {
      type: "metric",
      name: "items",
      plugin: "Cache",
      at: 18,
      value: 5,
      unit: "count",
    },
  ]);
  assert.deepEqual(await extra.json(), { accepted: 1 });
  assert.equal((await contact("example.b", "first")).capture, undefined);
  const paused = (await server.read("/devices")).find((d) => d.id === "first");
  assert.equal(paused.active, false);
  assert.equal(paused.revision, 1);
  assert.equal((await fetch(server.api + "/capture/first")).status, 409);
  assert.equal((await reset(list[0])).status, 200);
  assert.equal((await reset(list[0])).status, 409);
  const restored = await contact("example.a", "first", updated.revision);
  assert.equal(restored.capture.profile, null);
  assert.notEqual(restored.capture.revision, updated.revision);
  assert.equal((await server.read("/capture/first")).remember, false);
  assert.equal(
    (await server.read("/capture/second")).revision,
    second.revision,
  );
  assert.equal((await saved()).length, 1);
  const secondSession = await contact("example.b", "new", 0, true);
  assert.equal(secondSession.capture.profile.mode, "profile");
  await contact("example.b", "second", second.revision);
  assert.deepEqual((await server.read("/devices")).map((d) => d.id).sort(), [
    "first",
    "new",
  ]);
  assert.equal((await reset(list[1])).status, 200);
  assert.equal(
    (await contact("example.b", "new", secondSession.capture.revision)).capture
      .profile,
    null,
  );
  await remember("first", "light", restored.capture.revision);
  const [offline] = await saved();
  await server.stop();
  server = await serve(dir);
  assert.deepEqual(await server.read("/devices"), []);
  assert.equal((await reset(offline)).status, 200);
  assert.deepEqual(await saved(), []);
  assert.equal((await contact("example.a", "restart")).capture, undefined);
  assert.deepEqual((await server.read("/sessions")).map((s) => s.id).sort(), [
    "first",
    "new",
    "second",
  ]);
});

test("capture settings reach the npm and standalone agents over events and idle heartbeats without polluting history", async (t) => {
  const { writeFile } = require("node:fs/promises");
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
