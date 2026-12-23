const test = require("node:test");
const assert = require("node:assert/strict");
const { start } = require("../agent");
const { configureStore } = require("@reduxjs/toolkit");
const { createStore } = require("zustand/vanilla");
const mobx = require("mobx");
const { QueryClient } = require("@tanstack/query-core");
const jotai = require("jotai/vanilla");

function capture(t, options = {}, respond) {
  const events = [];
  const fetch = global.fetch;
  global.fetch = async (url, params) => {
    if (String(url).includes("/api/v1/presence")) return { ok: true };
    if (!(url.url || url).includes("/api/v1/events"))
      return respond(url, params);
    const batch = JSON.parse(params.body);
    events.push(...batch.events);
    return { ok: true };
  };
  const pulse = start({
    mode: "inspect",
    samples: false,
    errors: false,
    network: false,
    renders: false,
    ...options,
  });
  t.after(async () => {
    await pulse.stop();
    global.fetch = fetch;
  });
  return { pulse, events };
}

test("Redux, Zustand, MobX, Jotai and TanStack Query deliver changes and unsubscribe safely", async (t) => {
  const { events, pulse } = capture(t);
  const redux = configureStore({
    reducer: (state = { count: 0 }, action) =>
      action.type === "inc" ? { count: 1, password: "s3cret" } : state,
    middleware: (def) => def().concat(pulse.redux),
  });
  assert.equal(redux.dispatch({ type: "inc" }).type, "inc");
  const z = createStore(() => ({ count: 0 }));
  const detach = pulse.zustand(z);
  z.setState({ count: 1 });
  detach();
  z.setState({ count: 2 });
  const m = mobx.observable({ count: 0 });
  pulse.mobx(mobx.spy);
  mobx.runInAction(() => {
    m.count = 1;
  });
  const store = jotai.createStore(),
    atom = jotai.atom(0);
  pulse.jotai(store, atom, "counter");
  store.set(atom, 1);
  const client = new QueryClient();
  pulse.query(client);
  client.setQueryData(["user"], { name: "Ada", token: "s3cret" });
  await pulse.stop();
  client.clear();
  assert.deepEqual(
    [...new Set(events.map((e) => e.plugin))],
    ["Redux", "Zustand", "MobX", "Jotai", "TanStack Query"],
  );
  assert.deepEqual(events[0].changes.count, { from: 0, to: 1 });
  assert.equal(events[0].changes.password.to, "s3cret");
  assert.equal(events.filter((e) => e.plugin === "Zustand").length, 1);
  assert.equal(events.at(-1).changes.data.token, "s3cret");
});

test("React 19 commits distinguish mounts, prop, hook and context changes with stable identity", async (t) => {
  let committed = 0;
  const original = () => {
    committed++;
  };
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    inject: () => 1,
    onCommitFiberRoot: original,
  };
  const React = require("react");
  const { act, create } = require("react-test-renderer");
  const { events, pulse } = capture(t, { renders: true });
  const Theme = React.createContext("a");
  Theme.displayName = "Theme";
  let update;
  function Price() {
    return null;
  }
  const Stable = React.memo(Price);
  function Product({ price }) {
    const [n, set] = React.useState(0);
    update = set;
    React.useContext(Theme);
    return React.createElement(Stable, { price });
  }
  const tree = (price, theme) =>
    React.createElement(
      Theme.Provider,
      { value: theme },
      React.createElement(Product, { price }),
    );
  let root;
  await act(() => {
    root = create(tree(1, "a"));
  });
  await act(() => update(1));
  await act(() => root.update(tree(2, "a")));
  await act(() => root.update(tree(2, "b")));
  await pulse.stop();
  assert.equal(committed, 4);
  const rows = events.filter((e) => e.name === "Product");
  assert.deepEqual(
    rows.map((e) => e.phase),
    ["mount", "update", "update", "update"],
  );
  assert.equal(new Set(rows.map((e) => e.instance)).size, 1);
  assert.deepEqual(
    rows.map((e) => e.reasons),
    [[], ["State · hook #1"], ["Props · price"], ["Context · Theme"]],
  );
  assert.equal(events.filter((e) => e.name === "Price").length, 2);
  assert.equal(
    global.__REACT_DEVTOOLS_GLOBAL_HOOK__.onCommitFiberRoot,
    original,
  );
  delete global.__REACT_DEVTOOLS_GLOBAL_HOOK__;
});

test("fetch preserves URLs, headers and JSON fields without consuming the response", async (t) => {
  const { pulse, events } = capture(
    t,
    { network: true },
    () =>
      new Response('{"hello":42,"accessToken":"s3cret"}', {
        status: 403,
        headers: { "Content-Type": "application/json", "set-cookie": "s3cret" },
      }),
  );
  const url = "https://api.example.test/items?token=s3cret&%61piKey=demo";
  const result = await fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer s3cret", Accept: "application/json" },
    body: '{"name":"Ada","password":"s3cret"}',
  });
  assert.equal((await result.json()).hello, 42);
  await new Promise((resolve) => setImmediate(resolve));
  await pulse.stop();
  assert.equal(events.length, 1);
  assert.equal(events[0].status, 403);
  assert.equal(events[0].url, url);
  assert.equal(events[0].request.headers.Authorization, "Bearer s3cret");
  assert.equal(events[0].request.body.name, "Ada");
  assert.equal(events[0].request.body.password, "s3cret");
  assert.equal(events[0].response.headers["set-cookie"], "s3cret");
  assert.equal(events[0].response.body.hello, 42);
  assert.equal(events[0].response.body.accessToken, "s3cret");
});

test("XHR records headers and body once, including a failed transport", async (t) => {
  class Xhr extends EventTarget {
    open() {}
    setRequestHeader() {}
    getAllResponseHeaders() {
      return "Set-Cookie: s3cret\r\nX-Trace: id";
    }
    send() {
      this.status = 0;
      this.response = "Timeout";
      this.dispatchEvent(new Event("loadend"));
    }
  }
  global.XMLHttpRequest = Xhr;
  const original = Xhr.prototype.send;
  const { pulse, events } = capture(t, { network: true });
  const xhr = new Xhr();
  xhr.open("POST", "https://example.test/submit");
  xhr.setRequestHeader("X-Api-Key", "s3cret");
  xhr.send("password=s3cret");
  await pulse.stop();
  assert.equal(Xhr.prototype.send, original);
  assert.equal(events.length, 1);
  assert.equal(events[0].request.headers["X-Api-Key"], "s3cret");
  assert.equal(events[0].request.body, "password=s3cret");
  assert.equal(events[0].response.headers["Set-Cookie"], "s3cret");
  assert.equal(events[0].response.headers["X-Trace"], "id");
  assert.equal(events[0].response.body, "Timeout");
  delete global.XMLHttpRequest;
});

test("WebSocket preserves query parameters and fields within the capture limits", async (t) => {
  const original = global.WebSocket;
  global.WebSocket = class extends EventTarget {
    send() {}
  };
  t.after(() => {
    global.WebSocket = original;
  });
  const { pulse, events } = capture(t, { sockets: true });
  const url = "wss://example.test/stream?session_id=test";
  const socket = new WebSocket(url);
  socket.send('{"tokenBalance":42,"signature":"demo"}');
  socket.send("x".repeat(16385));
  await pulse.stop();
  assert.equal(events[0].url, url);
  assert.deepEqual(events[0].body, { tokenBalance: 42, signature: "demo" });
  assert.equal(events[1].body, "[omitted: over 16 KiB]");
});

test("JS error capture preserves ErrorUtils, console and supports manual errors", async (t) => {
  let calls = 0;
  const old = () => {
    calls++;
  };
  let handler = old;
  global.ErrorUtils = {
    getGlobalHandler: () => handler,
    setGlobalHandler: (x) => {
      handler = x;
    },
  };
  const prev = console.error;
  console.error = old;
  t.after(() => {
    console.error = prev;
    delete global.ErrorUtils;
  });
  const { events, pulse } = capture(t, { errors: true });
  console.error(new Error("Oops"));
  handler(new Error("Crash"), true);
  pulse.captureError(new Error("Caught"));
  await pulse.stop();
  assert.equal(calls, 2);
  assert.equal(handler, old);
  assert.equal(console.error, old);
  assert.deepEqual(
    events.map((e) => e.message),
    ["Oops", "Crash", "Caught"],
  );
});

test("the CPU binding matches accepted delay metrics to the original device clock", async (t) => {
  let now = 12345.6,
    monitor;
  const signals = [];
  const perf = global.performance;
  global.performance = { now: () => now };
  t.mock.method(global, "setInterval", (callback, ms) => {
    if (ms === 100) monitor = callback;
  });
  t.after(() => {
    global.performance = perf;
    delete global.__pulseRNCPU;
  });
  const { pulse, events } = capture(t, {
    thread: true,
    filter: (e) => e.value !== 70,
  });
  global.__pulseRNCPU = (payload) => signals.push(JSON.parse(payload));
  now += 100;
  monitor();
  now += 170;
  monitor();
  now += 180.25;
  monitor();
  assert.deepEqual(signals, [
    { id: pulse.session.id, now: 12445.6 },
    { id: pulse.session.id, now, at: 450, ms: 80.25 },
  ]);
  global.__pulseRNCPU = () => {
    throw Error("detached");
  };
  now += 200;
  monitor();
  await pulse.stop();
  assert.deepEqual(
    events.map((e) => [e.at, e.value]),
    [
      [450, 80.25],
      [650, 100],
    ],
  );
});

test("sampling, stack transitions, manual markers and custom plugin shutdown", async (t) => {
  let next,
    now = 0,
    stopped = false;
  const perf = global.performance;
  global.performance = {
    now: () => now,
    rnStartupTiming: { startTime: 20, endTime: 570 },
    memory: { usedJSHeapSize: 10485760 },
  };
  global.requestAnimationFrame = (fn) => {
    next = fn;
  };
  t.after(() => {
    global.performance = perf;
    delete global.requestAnimationFrame;
  });
  const { events, pulse } = capture(t, { samples: true });
  for (let i = 0; i <= 60; i++) {
    now = (i * 1000) / 60;
    next();
  }
  const listeners = pulse.screenListeners({
    route: { key: "a", name: "Home" },
  });
  listeners.transitionStart({});
  now += 120;
  listeners.transitionEnd({});
  const finish = pulse.startScreen("Details");
  now += 20;
  finish();
  finish();
  pulse.use((api) => {
    api.metric("Memory", "Cache", 4, "MB");
    return () => {
      stopped = true;
    };
  });
  await pulse.stop();
  assert.deepEqual(
    events.map((e) => e.type),
    ["startup", "sample", "screen", "screen", "metric"],
  );
  assert.equal(events[0].ms, 550);
  assert.equal(events[1].fps, 60);
  assert.equal(events[1].memory, 10);
  assert.equal(events[2].ms, 120);
  assert.equal(events[3].ms, 20);
  assert(stopped);
});

test("native RN exceptions are observed without taking over LogBox and stop detaches", async (t) => {
  let handle;
  global.RN$registerExceptionListener = (fn) => {
    handle = fn;
  };
  t.after(() => delete global.RN$registerExceptionListener);
  const { events, pulse } = capture(t, { errors: true });
  const exception = {
    message: "Uncaught (in promise)",
    extraData: { rawStack: "at Task.js:42" },
    isFatal: false,
  };
  handle(exception);
  await pulse.stop();
  handle(exception);
  assert.equal(events.length, 1);
  assert.equal(events[0].stack, "at Task.js:42");
});

test("release guard leaves runtime and stores untouched", async (t) => {
  const original = global.fetch;
  global.__DEV__ = false;
  t.after(() => delete global.__DEV__);
  const pulse = start();
  pulse.use(() => assert.fail("plugin started"));
  const appStore = new Proxy(
    {},
    { get: () => assert.fail("inspected production store") },
  );
  pulse.persist(appStore)();
  pulse.storage(appStore, { area: "secure", browse: true })();
  assert.equal(
    pulse.observeStorage(appStore, { area: "secure", browse: true }),
    appStore,
  );
  pulse.zustand({ subscribe: () => assert.fail("subscribed") });
  assert.equal(global.fetch, original);
  await pulse.stop();
});

test("backpressure is visible after a burst rather than silently losing samples", async (t) => {
  const { events, pulse } = capture(t);
  for (let i = 0; i < 600; i++) pulse.screen("Home", 1);
  await pulse.stop();
  assert.equal(events.filter((x) => x.type === "screen").length, 512);
  assert.equal(events.find((x) => x.type === "dropped").count, 88);
});

test("network failures are searchable in Errors while the original rejection still reaches the app", async (t) => {
  const error = new TypeError("Failed to fetch");
  const { events, pulse } = capture(t, { network: true, errors: true }, () => {
    throw error;
  });
  await assert.rejects(
    fetch("https://example.test/items?token=s3cret"),
    (e) => e === error,
  );
  await pulse.stop();
  assert.deepEqual(
    events.map((e) => e.type),
    ["network", "error"],
  );
  assert.equal(events[0].status, 0);
  assert.match(events[1].message, /Failed to fetch/);
  assert.match(events[1].message, /items\?token=s3cret/);
});

test("profile distinguishes shallow reference churn without transmitting props", async (t) => {
  const hook = (global.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    onCommitFiberRoot() {},
  });
  t.after(() => delete global.__REACT_DEVTOOLS_GLOBAL_HOOK__);
  const { events, pulse } = capture(t, { mode: "profile", renders: true });
  const props = () => ({ onPress: () => {}, style: { color: "private-data" } });
  hook.onCommitFiberRoot(1, {
    current: {
      tag: 0,
      flags: 1,
      type: { name: "Item" },
      memoizedProps: props(),
      alternate: { memoizedProps: props() },
      actualDuration: 6,
      actualStartTime: 1,
      child: { flags: 0, actualStartTime: 2, actualDuration: 4 },
    },
  });
  await pulse.stop();
  assert.equal(events[0].detail.self_ms, 2);
  assert.deepEqual(events[0].detail.refs, [
    "onPress · new function",
    "style · same values",
  ]);
  assert(!JSON.stringify(events).includes("private-data"));
});

test("storage records all ordinary keys when values are enabled and restores methods", async (t) => {
  const { pulse, events } = capture(t);
  const original = async (k) => (k === "token" ? "demo" : '{"count":3}');
  const store = { getItem: original, set: () => true };
  const detach = pulse.storage(store, { name: "Test", values: true });
  assert.equal(await store.getItem("token"), "demo");
  await store.getItem("cart");
  assert(store.set("foo", "bar"));
  detach();
  pulse.storage(store, { name: "Test" });
  await store.getItem("token");
  await pulse.stop();
  assert.equal(events.length, 4);
  assert.equal(events[0].value, "demo");
  assert.equal(events[1].value.count, 3);
  assert.equal(events[2].value, "bar");
  assert.equal(events[3].value, null);
  assert.equal(store.getItem, original);
});
test("fetch mock is exact and never forwards matched requests", async (t) => {
  const url = "https://example.test/items";
  let calls = 0;
  const { pulse, events } = capture(
    t,
    {
      network: true,
      mock: { method: "GET", url, status: 503, body: { code: "mock" } },
    },
    () => {
      calls++;
      return new Response("{}");
    },
  );
  const r = await fetch(url);
  assert.equal(r.status, 503);
  assert.equal((await r.json()).code, "mock");
  await fetch(url + "-other");
  await new Promise((r) => setImmediate(r));
  await pulse.stop();
  assert.equal(calls, 1);
  assert.equal(events[0].response.mocked, true);
});

test("two secure libraries preserve calls but transmit metadata only", async (t) => {
  const { pulse, events } = capture(t);
  const credentials = Object.freeze({
    async getGenericPassword() {
      return { username: "NeverLog", password: "NeverLog" };
    },
    async getAllGenericPasswordServices(options) {
      assert(options.skipUIAuth);
      return ["NeverLog"];
    },
  });
  const a = pulse.observeStorage(credentials, {
    name: "Auth",
    area: "keychain",
    values: true,
  });
  const b = pulse.observeStorage(
    { getItemAsync: async () => "NeverLog" },
    { name: "Expo", area: "keystore", values: true },
  );
  assert.equal((await a.getGenericPassword()).password, "NeverLog");
  assert.equal(await b.getItemAsync("NeverLog"), "NeverLog");
  await pulse.keychain(credentials);
  await pulse.keystore({
    listMetadata: async () => [
      {
        name: "NeverLog",
        kind: "Key",
        algorithm: "AES",
        bits: 256,
        secret: "NeverLog",
      },
    ],
  });
  await pulse.stop();
  assert.deepEqual(
    events.slice(0, 2).map((e) => e.name),
    ["Auth", "Expo"],
  );
  assert(!JSON.stringify(events).includes("NeverLog"));
  assert.equal(events[3].rows[0].bits, 256);
});

test("plugin v1 validates, namespaces and disposes resources exactly once", async (t) => {
  const { pulse, events } = capture(t);
  let cleanup = 0;
  const plugin = {
    id: "images",
    api: 1,
    setup({ metric }) {
      metric("Hits", 9);
      return () => cleanup++;
    },
  };
  assert.throws(() => pulse.install({ ...plugin, api: 2 }));
  const remove = pulse.install(plugin);
  assert.throws(() => pulse.install(plugin));
  remove();
  remove();
  await pulse.stop();
  assert.equal(cleanup, 1);
  assert.equal(events[0].plugin, "images");
});
test("isolated named adapters for multiple state stores", async (t) => {
  const { pulse, events } = capture(t);
  const a = createStore(() => ({ count: 0 })),
    b = createStore(() => ({ count: 0 }));
  pulse.scope("profile").zustand(a);
  pulse.scope("basket").zustand(b);
  a.setState({ count: 2 });
  b.setState({ count: 3 });
  await pulse.stop();
  assert.deepEqual(
    events.map((x) => x.plugin),
    ["profile / Zustand", "basket / Zustand"],
  );
});

test("light mode does not inspect renders or capture bodies by default", async (t) => {
  const { events, pulse } = capture(
    t,
    { mode: "light", network: true },
    () => new Response('{"private":"no"}'),
  );
  await fetch("https://example.test/metadata", { method: "POST", body: "no" });
  pulse.state("Test", "Login", { user: "no" });
  await pulse.stop();
  assert.equal(events[0].request.body, null);
  assert.equal(events[0].request.bodyState, "disabled");
  assert.equal(events[0].response.bodyState, "disabled");
  assert.equal(events[0].response.body, null);
  assert.deepEqual(events[1].changes, ["user"]);
});

test("light mode can capture Request and Response payloads without consuming either stream", async (t) => {
  const { events, pulse } = capture(
    t,
    { mode: "light", network: true, bodies: true, errors: true },
    async (request) => {
      assert.equal((await request.json()).quantity, 2);
      return new Response(
        JSON.stringify({ message: "Out of stock", seed: "unsafe" }),
        {
          status: 409,
          headers: {
            "X-Trace": "trace-id",
            "Content-Type": "application/json",
          },
        },
      );
    },
  );
  const request = new Request("https://example.test/cart?pin=unsafe", {
    method: "POST",
    headers: {
      "X-App": "123",
      "Content-Type": "application/json",
      Authorization: "Bearer unsafe",
    },
    body: JSON.stringify({ quantity: 2, otp: "unsafe" }),
  });
  const response = await fetch(request);
  assert.equal((await response.json()).message, "Out of stock");
  for (let i = 0; i < 20 && !events.length; i++) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    await pulse.flush();
  }
  await pulse.stop();
  assert.equal(events.length, 2);
  assert.equal(events[0].request.headers["x-app"], "123");
  assert.equal(events[0].response.headers["x-trace"], "trace-id");
  assert.equal(events[0].request.body.quantity, 2);
  assert.equal(events[0].response.body.message, "Out of stock");
  assert.equal(events[1].name, "HTTP 409");
  assert.equal(events[1].at, events[0].at);
  assert.equal(events[0].request.headers.authorization, "Bearer unsafe");
  assert.equal(events[0].request.body.otp, "unsafe");
  assert.equal(events[0].response.body.seed, "unsafe");
  assert.equal(events[1].message, "POST " + request.url);
});

test("console error preserves object fields, caller stack and cause text", async (t) => {
  const prev = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = prev;
  });
  const { events, pulse } = capture(t, { errors: true });
  console.error("checkout", new TypeError("Invalid input"), {
    code: "CART",
    password: "unsafe",
  });
  console.error("Retry failed", 503);
  pulse.captureError(
    new Error("Cannot submit", {
      cause: new Error("Server offline: Basic demo"),
    }),
  );
  await pulse.stop();
  assert.match(events[0].message, /checkout Invalid input .*CART/);
  assert.ok(events[0].stack.includes("Invalid input"));
  assert.match(events[1].message, /Retry failed 503/);
  assert.match(events[1].stack, /agent.test.js/);
  assert.match(events[2].message, /Server offline: Basic demo/);
  assert.match(events[0].message, /"password":"unsafe"/);
});

test("XHR timeout preserves metadata even without an HTTP response", async (t) => {
  class Xhr extends EventTarget {
    open() {}
    send() {
      this.status = 0;
      this.dispatchEvent(new Event("timeout"));
      this.dispatchEvent(new Event("loadend"));
    }
    getAllResponseHeaders() {
      throw Error("No response");
    }
    setRequestHeader() {}
  }
  global.XMLHttpRequest = Xhr;
  t.after(() => {
    delete global.XMLHttpRequest;
  });
  const { events, pulse } = capture(t, {
    errors: true,
    network: true,
    bodies: true,
  });
  const xhr = new Xhr();
  xhr.open("POST", "https://example.test/post");
  xhr.setRequestHeader("X-App", "123");
  xhr.send('{"item":1}');
  await pulse.stop();
  assert.equal(events.length, 2);
  assert.equal(events[0].response.failure, "timeout");
  assert.equal(events[0].request.body.item, 1);
  assert.equal(events[0].request.headers["X-App"], "123");
  assert.match(events[1].message, /timeout/);
});

test("Redux preserves dispatch results and exceptions while reporting failed actions without payloads", async (t) => {
  const { pulse, events } = capture(t, { errors: true });
  const middleware = pulse.redux({ getState: () => ({}) });
  const reason = new Error("bad reducer");
  assert.throws(
    () =>
      middleware(() => {
        throw reason;
      })({ type: "cart/save" }),
    (e) => e === reason,
  );
  const rejected = {
    type: "cart/load/rejected",
    meta: { requestStatus: "rejected" },
    error: { message: "offline", stack: "from thunk" },
    payload: { sensitive: "private-payload" },
  };
  assert.equal(middleware((a) => a)(rejected), rejected);
  middleware((a) => a)({
    type: "cart/failed",
    error: true,
    payload: "private-payload",
  });
  middleware((a) => a)({ type: "cart/success" });
  await pulse.stop();
  const failures = events.filter((e) => e.type === "error");
  assert.deepEqual(
    failures.map((e) => [e.name, e.message]),
    [
      ["Redux", "cart/save · bad reducer"],
      ["Redux", "cart/load/rejected · offline"],
      ["Redux", "cart/failed"],
    ],
  );
  assert.match(failures[0].stack, /bad reducer/);
  assert.equal(failures[1].stack, "from thunk");
  assert.doesNotMatch(JSON.stringify(events), /private-payload/);
});

test("Disabling errors leaves Redux state tracking enabled", async (t) => {
  const { pulse, events } = capture(t, { errors: false });
  pulse.redux({ getState: () => ({}) })((a) => a)({
    type: "load",
    error: true,
  });
  await pulse.stop();
  assert.ok(events.some((e) => e.type === "state" && e.plugin === "Redux"));
  assert.ok(!events.some((e) => e.type === "error"));
});

test("optional UI callback counts frame intervals, skips suspension and keeps JS samples separate", async (t) => {
  const { pulse, events } = capture(t, { samples: true, thread: false });
  const fs = require("node:fs"),
    vm = require("node:vm");
  const exports = {};
  let frame;
  vm.runInNewContext(fs.readFileSync("agent/reanimated.js", "utf8"), {
    exports,
    require: () => ({
      useSharedValue: (value) => ({ value }),
      runOnJS: (fn) => fn,
      useCallback: (fn) => fn,
      useFrameCallback: (fn) => {
        frame = fn;
      },
    }),
  });
  assert.equal(exports.PulseUIFrames({ pulse }), null);
  for (let i = 0; i <= 120; i++) frame({ timestamp: (1000 * i) / 120 });
  for (let i = 0; i <= 30; i++) frame({ timestamp: 8000 + (1000 * i) / 30 });
  pulse.uiFps(-1);
  pulse.uiFps(NaN);
  pulse.uiFps(2000);
  await pulse.stop();
  assert.deepEqual(
    events.map((x) => [x.plugin, x.unit, x.value]),
    [
      ["UI thread", "FPS", 120],
      ["UI thread", "FPS", 30],
    ],
  );
});
