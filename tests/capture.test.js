const assert = require("node:assert/strict");
const test = require("node:test");
const { start } = require("../agent");
const { preset, flags } = require("../agent/capture");
const turn = () => new Promise((resolve) => setImmediate(resolve));

async function connect(t, options, request) {
  const keys = [
    "fetch",
    "__DEV__",
    "__REACT_DEVTOOLS_GLOBAL_HOOK__",
    "WebSocket",
  ];
  const before = keys.map((k) => Object.getOwnPropertyDescriptor(global, k));
  global.__DEV__ = true;
  const events = [],
    headers = [],
    aliases = [],
    previews = [];
  let reply = {},
    revision = 0,
    ticket = 0;
  const original = () => {};
  const hook = (global.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    onCommitFiberRoot: original,
  });
  global.WebSocket = class extends EventTarget {
    send() {}
  };
  const socket = global.WebSocket;
  const transport = (global.fetch = async (url, init) => {
    if (!String(url).includes("/api/v1/"))
      return request ? request(url, init) : new Response('{"ok":true}');
    if (url.endsWith("/preview")) previews.push(JSON.parse(init.body));
    else {
      aliases.push(init.headers["X-Pulse-Device"]);
      headers.push(
        init.headers["X-Pulse-Capture"] &&
          JSON.parse(init.headers["X-Pulse-Capture"]),
      );
      if (url.endsWith("/events")) events.push(...JSON.parse(init.body).events);
    }
    const value = reply;
    return { ok: true, json: async () => value };
  });
  const agent = options === undefined ? start() : start(options);
  t.after(async () => {
    await agent.stop();
    keys.forEach((key, i) => {
      if (before[i]) Object.defineProperty(global, key, before[i]);
      else delete global[key];
    });
  });
  async function send(data = {}) {
    reply = data;
    agent.mark("sync");
    await agent.flush();
    reply = {};
    await turn();
    return headers.at(-1);
  }
  await turn();
  return {
    agent,
    events,
    hook,
    socket,
    transport,
    original,
    headers,
    aliases,
    send,
    apply: (profile) => send({ capture: { profile, revision: ++revision } }),
    read: async (area, target) => {
      await send({ preview: { area, ticket: ++ticket, target } });
      return previews.find((p) => p.ticket === ticket)?.data;
    },
  };
}

test("zero-option start is light and only records future details after the desktop changes modes", async (t) => {
  const {
    agent,
    events,
    hook,
    original,
    headers,
    send,
    apply,
    transport,
    socket,
  } = await connect(t);
  const wrapped = global.fetch;
  assert.equal(headers[0].mode, "light");
  assert.equal(hook.onCommitFiberRoot, original);
  assert.equal(start(), agent);
  const submit = async () => {
    const r = await fetch("https://test.example/cart", {
      method: "POST",
      body: "draft",
    });
    await r.text();
    agent.state("Cart", "update", { item: 3 });
    await turn();
  };
  await submit();
  const inspect = preset("inspect");
  inspect.enabled.push("sockets");
  await apply(inspect);
  assert.notEqual(hook.onCommitFiberRoot, original);
  assert.notEqual(global.WebSocket, socket);
  assert.equal(global.fetch, wrapped);
  await submit();
  const socket1 = new WebSocket("wss://test.example/cart");
  socket1.send("first");
  const status = await send();
  assert.equal(status.applied, 1);
  assert.equal(status.mode, "inspect");
  const profile = preset("profile");
  profile.components = ["*Screen", "Row", "Cart*"];
  profile.excludeUrls = ["/analytics"];
  await apply(profile);
  socket1.send("second");
  assert.equal(global.WebSocket, socket);
  const root = {
    current: {
      type: { displayName: "CartRow" },
      tag: 0,
      flags: 1,
      actualDuration: 2,
      actualStartTime: 5,
    },
  };
  const render = () => hook.onCommitFiberRoot(1, root);
  render();
  await fetch("https://test.example/ANALYTICS");
  await fetch("file:///example");
  await apply(preset("light"));
  render();
  assert.equal(hook.onCommitFiberRoot, original);
  await apply(profile);
  render();
  root.current.type.displayName = "Noise";
  render();
  await apply(null);
  assert.equal((await send()).mode, "light");
  await agent.stop();
  assert.equal(global.fetch, transport);
  assert.equal(hook.onCommitFiberRoot, original);
  const requests = events.filter((e) => e.type === "network");
  assert.equal(requests.length, 2);
  assert.equal(requests[0].request.body, null);
  assert.equal(requests[0].response.bodyState, "disabled");
  assert.equal(requests[1].request.body, "draft");
  assert.deepEqual(requests[1].response.body, { ok: true });
  assert.deepEqual(
    events.filter((e) => e.type === "socket").map((e) => e.body),
    ["first"],
  );
  assert.deepEqual(
    events.filter((e) => e.type === "state").map((e) => e.changes),
    [["item"], { item: 3 }],
  );
  assert.deepEqual(
    events
      .filter((e) => e.type === "render")
      .map((e) => [e.name, e.instance, e.commit, e.detail.self_ms]),
    [
      ["CartRow", 1, 1, 2],
      ["CartRow", 1, 2, 2],
    ],
  );
});

test("app restrictions, state paths and custom storage readers cannot be widened by a profile", async (t) => {
  let vetoed = 0,
    unsafe = 0;
  const { agent, apply, read, events, send } = await connect(t, {
    statePaths: ["Redux.ui.theme", "Redux.items.#.status"],
    allowStatePath: (path) => path.at(-1) !== "1",
    dangerAccess: false,
    bodies: false,
    ignoreURL: (url) => url.includes("private"),
  });
  agent.inspectState("Redux", () => ({
    ui: { theme: "mint", secret: "denied" },
    items: [{ status: "ok", token: "denied" }, { status: "denied" }],
  }));
  agent.inspectState("Other", () => {
    vetoed++;
    return "denied";
  });
  agent.storage(
    {
      getAllKeys() {
        unsafe++;
        return ["denied"];
      },
    },
    { methods: [], name: "App", previewEntries: () => ({ preferred: "demo" }) },
  );
  agent.storage(
    {},
    {
      area: "keychain",
      previewEntries: () => {
        unsafe++;
        return { test: "denied" };
      },
    },
  );
  const profile = preset("profile");
  await apply(profile);
  await fetch("https://test.example/private");
  await fetch("https://test.example/public", {
    method: "POST",
    body: "denied",
  });
  agent.state("Redux", "event", { ui: "denied" });
  const status = await send();
  for (const key of ["stateValues", "bodies", "secureStorage"]) {
    assert(status.locked.includes(key));
    assert(!status.enabled.includes(key));
  }
  assert.equal((await read("keychain")).off, true);
  assert.match(JSON.stringify(await read("storage")), /preferred/);
  const state = JSON.stringify(await read("state"));
  assert.match(state, /mint/);
  assert.match(state, /status/);
  assert.doesNotMatch(state, /denied|secret|token/);
  profile.statePaths = ["Redux.ui.theme", "Other.*"];
  await apply(profile);
  const restricted = JSON.stringify(await read("state"));
  assert.doesNotMatch(restricted, /items|denied/);
  assert.match(restricted, /mint/);
  assert.equal(unsafe, 0);
  assert.equal(vetoed, 0);
  assert.doesNotMatch(JSON.stringify(events), /denied|private/);
});

test("turning off a live source drops cached values and cancels outstanding reads", async (t) => {
  const { agent, apply, read } = await connect(t);
  const secure = agent.observeStorage({ setItem() {} }, { area: "keystore" });
  secure.setItem("a", "before");
  assert.match(JSON.stringify(await read("keystore")), /before/);
  const disabled = preset("light");
  disabled.enabled = [];
  await apply(disabled);
  secure.setItem("b", "during");
  assert.equal((await read("keystore")).off, true);
  await apply(null);
  assert.doesNotMatch(JSON.stringify(await read("keystore")), /before|during/);
  let resolve;
  agent.inspectState(
    "async",
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  assert.equal(await read("state"), undefined);
  await apply(disabled);
  resolve({ a: "late" });
  await turn();
  assert.equal((await read("state")).off, true);
});

test("invalid settings never install code and non-local and opted-out clients ignore control", async (t) => {
  const { send, apply, headers } = await connect(t);
  for (const profile of [
    { ...preset("inspect"), mode: "other" },
    { ...preset("inspect"), enabled: [...flags, "mock"] },
    { ...preset("profile"), components: ["x".repeat(161)] },
    { ...preset("profile"), filter: "() => true" },
  ])
    await apply(profile);
  assert.equal((await send()).applied, 0);
  assert(headers.every((h) => h.mode === "light"));
});

for (const options of [
  { desktop: false },
  { endpoint: "https://example.test" },
]) {
  test(
    "desktop settings are ignored with " + JSON.stringify(options),
    async (t) => {
      const { apply, headers, hook, original } = await connect(t, options);
      await apply(preset("inspect"));
      assert.equal(hook.onCommitFiberRoot, original);
      assert(headers.length && headers.every((h) => h == null));
    },
  );
}

test("changing settings while fetch is pending cannot capture a previously excluded body", async (t) => {
  let resolve;
  const { apply, events, send } = await connect(
    t,
    {},
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const pending = fetch("https://test.example/inflight", {
    method: "POST",
    body: "excluded",
  });
  await apply(preset("inspect"));
  resolve(new Response("excluded"));
  assert.equal(await (await pending).text(), "excluded");
  const other = fetch("https://test.example/second", {
    method: "POST",
    body: "excluded",
  });
  await apply(preset("light"));
  resolve(new Response("excluded"));
  assert.equal(await (await other).text(), "excluded");
  await send();
  assert.equal(events.filter((e) => e.type === "network").length, 2);
  assert.doesNotMatch(JSON.stringify(events), /excluded/);
});

test("a read-only network method does not leave partially installed hooks behind", (t) => {
  const xhr = global.XMLHttpRequest;
  t.after(() => {
    if (xhr) global.XMLHttpRequest = xhr;
    else delete global.XMLHttpRequest;
  });
  class Request {
    open() {}
    setRequestHeader() {}
    send() {}
  }
  global.XMLHttpRequest = Request;
  const { open, setRequestHeader } = Request.prototype;
  Object.defineProperty(Request.prototype, "send", { writable: false });
  const observe = require("../agent/network");
  assert.throws(() => observe(() => {}, Date.now, {}), TypeError);
  assert.equal(Request.prototype.open, open);
  assert.equal(Request.prototype.setRequestHeader, setRequestHeader);
});

test("offline desktop settings expire, then the same revision can reconnect", async (t) => {
  let now = 100,
    heartbeat;
  t.mock.method(global.performance, "now", () => now);
  t.mock.method(global, "setInterval", (callback, ms) => {
    if (ms === 1250) heartbeat = callback;
    return {};
  });
  const { hook, original, send, headers } = await connect(t);
  const command = { capture: { profile: preset("profile"), revision: 42 } };
  await send(command);
  assert.notEqual(hook.onCommitFiberRoot, original);
  now += 7000;
  heartbeat();
  await turn();
  assert.equal(hook.onCommitFiberRoot, original);
  assert.equal(headers.at(-1).applied, 0);
  assert.equal(headers.at(-1).mode, "light");
  await send(command);
  assert.notEqual(hook.onCommitFiberRoot, original);
  assert.equal((await send()).applied, 42);
});

test("failed error hooks restore the previous global handler and release listeners", async (t) => {
  const prior = global.ErrorUtils;
  const original = () => {};
  let handler = original;
  const descriptor = Object.getOwnPropertyDescriptor(console, "error");
  const listeners = new Set();
  const add = global.addEventListener;
  const remove = global.removeEventListener;
  t.after(() => {
    Object.defineProperty(console, "error", descriptor);
    for (const [name, value] of [
      ["ErrorUtils", prior],
      ["addEventListener", add],
      ["removeEventListener", remove],
    ]) {
      if (value) global[name] = value;
      else delete global[name];
    }
  });
  global.ErrorUtils = {
    getGlobalHandler: () => handler,
    setGlobalHandler: (fn) => {
      handler = fn;
    },
  };
  global.addEventListener = (_, fn) => listeners.add(fn);
  global.removeEventListener = (_, fn) => listeners.delete(fn);
  Object.defineProperty(console, "error", { writable: false });
  const { headers, agent } = await connect(t);
  assert(headers[0].missing.includes("errors"));
  assert.equal(handler, original);
  assert.equal(listeners.size, 0);
  await agent.stop();
  assert.equal(handler, original);
});

test("an empty local list denies all reads", async (t) => {
  const { agent, read, apply } = await connect(t, { statePaths: [] });
  let calls = 0;
  agent.inspectState("Redux", () => ++calls);
  await apply(preset("inspect"));
  assert.deepEqual((await read("state")).stores, []);
  assert.equal(calls, 0);
  await agent.stop();
});

test("grouped state fields and read-only storage snapshots stay app-controlled", async (t) => {
  const { agent, apply, read, headers, events, send } = await connect(t, {
    statePaths: {
      "Redux.view": ["theme", "loading"],
      "Cache.items.#.state": ["status"],
    },
    dangerAccess: false,
  });
  let restricted = 0;
  const data = {
    view: { theme: "mint", loading: true, extra: "denied" },
    user: "denied",
  };
  agent.inspectState("Redux", () => data);
  agent.inspectState("Cache", () => ({
    items: [{ state: { status: "ready", data: "denied" }, key: "denied" }],
  }));
  agent.inspectState("Private", () => {
    restricted++;
    return {};
  });
  const remove = agent.inspectStorage("Metadata", () => ({ theme: "mint" }));
  const secure = { getItem: () => "denied" };
  agent.storage(secure, { name: "Protected", area: "secure" });
  await apply({ ...preset("inspect"), enabled: flags });
  assert.equal(secure.getItem("sensitive"), "denied");
  agent.state("Redux", "update", data);
  await send();
  const state = JSON.stringify(await read("state"));
  assert.match(state, /mint/);
  assert.match(state, /loading/);
  assert.match(state, /ready/);
  assert.doesNotMatch(state, /denied|extra|user|Private/);
  assert.equal(restricted, 0);
  assert.match(JSON.stringify(await read("storage")), /mint/);
  remove();
  assert.deepEqual((await read("storage")).stores, []);
  assert(headers.at(-1).locked.includes("stateValues"));
  assert(headers.at(-1).locked.includes("secureStorage"));
  assert.doesNotMatch(JSON.stringify(events), /denied|sensitive|mint/);
});

test("a local device alias is created once and reused without reading other keys", async (t) => {
  const values = new Map();
  const reads = [];
  let writes = 0;
  const deviceId = {
    key: "pulse.test",
    store: {
      getString(key) {
        reads.push(key);
        return values.get(key);
      },
      set(key, value) {
        writes++;
        values.set(key, value);
      },
    },
  };
  for (let n = 0; n < 2; n++) {
    await t.test("start " + n, async (t) => {
      const { aliases } = await connect(t, { deviceId });
      assert.match(aliases[0], /^[a-zA-Z0-9_-]+$/);
      assert.equal(aliases[0], values.get("pulse.test"));
    });
  }
  assert.equal(writes, 1);
  assert.deepEqual(reads, ["pulse.test", "pulse.test"]);
  values.set("pulse.test", "invalid alias");
  const { aliases } = await connect(t, { deviceId });
  assert.equal(aliases[0], undefined);
  assert.equal(writes, 1);
});

test("a release never accesses the alias store, including on stop", async (t) => {
  const previous = global.__DEV__;
  t.after(() => {
    if (previous === undefined) delete global.__DEV__;
    else global.__DEV__ = previous;
  });
  global.__DEV__ = false;
  let reads = 0;
  const agent = start({
    deviceId: {
      key: "id",
      store: {
        getString() {
          reads++;
        },
      },
    },
  });
  agent.inspectStorage("metadata", () => {
    reads++;
    return {};
  });
  await agent.stop();
  assert.equal(reads, 0);
});

test("state paths never authorize scalar ancestors", async (t) => {
  const next = await connect(t, { statePaths: ["Redux.ui.theme"] });
  next.agent.inspectState("Redux", () => ({ ui: "sensitive parent" }));
  assert.deepEqual((await next.read("state")).stores[0].root.children, []);
});

test("Redux exposes opted-in root names separately from allowed fields, even after replacing reducers", async (t) => {
  const { agent, read, apply, events } = await connect(t, {
    statePaths: {
      "Redux.ui": ["theme"],
      "Redux.settings": ["flag"],
      "Redux._persist": ["version"],
      "Redux.features": ["enabled"],
    },
    reduxSliceNames: true,
  });
  let blocked = 0;
  let state = {
    ui: { theme: "mint", other: "excluded" },
    settings: { flag: false },
    _persist: { version: 1 },
    features: { enabled: true },
    ...Object.fromEntries(
      Array.from({ length: 27 }, (_, i) => [
        "slice" + i,
        new Proxy(
          {},
          {
            ownKeys() {
              blocked++;
              throw Error("hidden");
            },
          },
        ),
      ]),
    ),
    primitive: "excluded",
    get secret() {
      blocked++;
      throw Error("getter");
    },
  };
  agent.redux({ getState: () => state });
  const snapshot = async () => (await read("state")).stores[0];
  const first = await snapshot();
  assert.equal(first.redux, true);
  assert.equal(first.root.children.length, 33);
  assert.deepEqual(
    first.root.children.map(([k]) => k),
    Object.keys(state),
  );
  assert.equal(first.root.children.filter(([, v]) => v.restricted).length, 29);
  assert.equal(first.root.children[0][1].children[0][1].value, "mint");
  assert.doesNotMatch(
    JSON.stringify(first),
    /excluded|other|getter|unavailable/,
  );
  delete state.slice1;
  state.next = { private: "excluded" };
  const second = await snapshot();
  assert.deepEqual(
    second.root.children.map(([k]) => k),
    Object.keys(state),
  );
  assert.equal(second.root.children.at(-1)[1].restricted, true);
  await apply({ ...preset("inspect"), statePaths: ["Redux.ui.theme"] });
  const narrowed = await read("state");
  assert.equal(narrowed.filtered, true);
  assert.deepEqual(
    narrowed.stores[0].root.children.map(([k]) => k),
    ["ui"],
  );
  await apply({ ...preset("profile"), statePaths: ["Redux.secret.value"] });
  assert.equal((await snapshot()).root.children[0][1].restricted, true);
  await apply(preset("light"));
  assert.equal((await snapshot()).root.children.length, 33);
  assert.doesNotMatch(JSON.stringify(events), /slice0|secret|excluded|mint/);
  assert.equal(blocked, 0);
});

test("slice names require an explicit app grant and the Redux adapter", async (t) => {
  const { agent, read } = await connect(t, { statePaths: ["Redux.ui.theme"] });
  const state = { ui: { theme: "dark" }, private: "excluded" };
  agent.redux({ getState: () => state });
  assert.doesNotMatch(JSON.stringify(await read("state")), /private|excluded/);
  await agent.stop();
  const next = await connect(t, {
    statePaths: ["Redux.ui.theme", "Test / Redux.ui.theme"],
    reduxSliceNames: true,
  });
  next.agent.inspectState("Redux", () => state);
  next.agent.scope("Test").redux({ getState: () => state });
  const { stores } = await next.read("state");
  assert.doesNotMatch(JSON.stringify(stores[0]), /private|excluded/);
  assert.equal(stores[1].name, "Test / Redux");
  assert.equal(stores[1].root.children[1][1].restricted, true);
  assert.doesNotMatch(JSON.stringify(stores), /excluded/);
});

test("Redux root labels respect denied stores, custom predicates and disabled live state", async (t) => {
  let reads = 0;
  const store = {
    getState() {
      reads++;
      return {
        ui: { theme: "dark" },
        hidden: { value: 1 },
        other: { value: 2 },
      };
    },
  };
  const first = await connect(t, { statePaths: [], reduxSliceNames: true });
  first.agent.redux(store);
  assert.deepEqual((await first.read("state")).stores, []);
  assert.equal(reads, 0);
  await first.agent.stop();
  const { agent, read, apply } = await connect(t, {
    statePaths: ["Redux.ui.theme"],
    reduxSliceNames: true,
    allowStatePath: (p) => p[1] !== "hidden",
  });
  agent.redux(store);
  const result = await read("state");
  assert.deepEqual(
    result.stores[0].root.children.map(([k]) => k),
    ["ui", "other"],
  );
  assert.doesNotMatch(JSON.stringify(result), /hidden/);
  const off = preset("light");
  off.enabled = off.enabled.filter((key) => key !== "liveState");
  await apply(off);
  assert.deepEqual(await read("state"), { stores: [], off: true });
  assert.equal(reads, 1);
});

test("Redux dispatch skips history work while live State, errors and scope remain independent", async (t) => {
  const { agent, events, apply, read } = await connect(t, {
    samples: false,
    network: false,
  });
  const paused = preset("light");
  paused.enabled = paused.enabled.filter((key) => key !== "stateHistory");
  await apply(paused);
  let reads = 0,
    walks = 0;
  let current = new Proxy(
    { cart: 11 },
    {
      ownKeys(target) {
        walks++;
        return Reflect.ownKeys(target);
      },
    },
  );
  const store = {
    getState() {
      reads++;
      return current;
    },
  };
  const dispatch = agent.redux(store)((action) => {
    if (action.type === "inc") current = { cart: current.cart + 1 };
    if (action.type === "throw") throw action.reason;
    return action;
  });
  const scoped = agent.scope("Demo").redux(store)((a) => a);
  const action = { type: "idle" };
  assert.equal(dispatch(action), action);
  assert.equal(scoped(action), action);
  const reason = new Error("failed dispatch");
  assert.throws(
    () => dispatch({ type: "throw", reason }),
    (e) => e === reason,
  );
  dispatch({ type: "load", error: true });
  assert.equal(reads, 0);
  assert.equal(walks, 0);
  const live = await read("state");
  assert.deepEqual(
    live.stores.map((s) => s.name),
    ["Redux", "Demo / Redux"],
  );
  assert.equal(live.stores[0].root.children[0][1].value, 11);
  assert.equal(reads, 2);
  assert.equal(
    events.filter((e) => e.type === "error" && e.name === "Redux").length,
    2,
  );
  assert.ok(!events.some((e) => e.type === "state"));
  await apply(preset("light"));
  walks = 0;
  scoped(action);
  assert.equal(walks, 0);
  dispatch({ type: "inc" });
  await apply(preset("inspect"));
  dispatch({ type: "inc" });
  await agent.stop();
  assert.deepEqual(
    events.filter((e) => e.type === "state").map((e) => [e.plugin, e.changes]),
    [
      ["Demo / Redux", []],
      ["Redux", ["cart"]],
      ["Redux", { cart: { from: 12, to: 13 } }],
    ],
  );
  reads = 0;
  dispatch(action);
  scoped(action);
  assert.equal(reads, 0);
});

test("Zustand compares only while recording and avoids walking unchanged objects", async (t) => {
  const { agent, apply, events } = await connect(t, {
    samples: false,
    network: false,
  });
  let update,
    walks = 0;
  const from = new Proxy(
    { a: 1 },
    {
      ownKeys(target) {
        walks++;
        return Reflect.ownKeys(target);
      },
    },
  );
  agent.scope("Demo").zustand({
    subscribe(fn) {
      update = fn;
      return () => {};
    },
  });
  await apply({ ...preset("light"), enabled: [] });
  update({ a: 2 }, from);
  assert.equal(walks, 0);
  await apply(preset("light"));
  update(from, from);
  assert.equal(walks, 0);
  update({ a: 2 }, from);
  await agent.stop();
  assert.deepEqual(
    events.filter((e) => e.type === "state").map((e) => [e.plugin, e.changes]),
    [
      ["Demo / Zustand", []],
      ["Demo / Zustand", ["a"]],
    ],
  );
});

test("desktop subtree paths preserve local restrictions, literal app keys and scalar parents", async (t) => {
  const { agent, apply, read } = await connect(t, {
    statePaths: ["Redux.ui.theme", "Redux.settings.**", "Redux.sub.only.value"],
  });
  agent.redux({
    getState: () => ({
      ui: { theme: "mint", secret: "denied" },
      settings: { "**": "literal", other: "denied" },
      sub: { only: "denied" },
    }),
  });
  await apply({ ...preset("inspect"), statePaths: ["Redux.**"] });
  const result = JSON.stringify(await read("state"));
  assert.match(result, /mint/);
  assert.match(result, /literal/);
  assert.doesNotMatch(result, /denied/);
  await apply({
    ...preset("light"),
    statePaths: ["Redux.ui.theme.unknown.**"],
  });
  assert.doesNotMatch(JSON.stringify(await read("state")), /mint|literal/);
});

test("disabling a protected browser invalidates its listing even after re-enabling", async (t) => {
  const { agent, apply, read } = await connect(t);
  let reads = 0;
  agent.storage(
    {
      getAllKeys: () => ["item"],
      getItem: () => {
        reads++;
        return "value";
      },
    },
    { area: "keystore", name: "App", browse: true },
  );
  const first = (await read("keystore")).stores[0];
  const target = { source: "App", path: ["item"], listing: first.listing };
  const disabled = preset("light");
  disabled.enabled = disabled.enabled.filter((key) => key !== "secureStorage");
  await apply(disabled);
  assert.equal((await read("keystore", target)).off, true);
  await apply(null);
  assert.deepEqual((await read("keystore", target)).stores, []);
  assert.equal(reads, 0);
  target.listing = (await read("keystore")).stores[0].listing;
  assert.equal((await read("keystore", target)).stores[0].root.value, "value");
  assert.equal(reads, 1);
});
