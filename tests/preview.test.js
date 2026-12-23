const test = require("node:test");
const assert = require("node:assert/strict");
const { preview, field } = require("./preview-fixture");
const { configureStore } = require("@reduxjs/toolkit");
const { createStore } = require("zustand/vanilla");

test("State follows full, unredacted trees independently of history", async (t) => {
  const { agent, history, read, versions } = preview(t, { stateValues: false });
  const redux = configureStore({
    reducer: (
      state = {
        cart: { color: "ruby", password: "do-not-send" },
        personal: "test-private",
        stock: 0,
      },
      action,
    ) => (action.type === "add" ? { ...state, stock: 1 } : state),
    middleware: (get) => get().concat(agent.redux),
  });
  const a = createStore(() => ({ mode: "compact" }));
  const b = createStore(() => ({ mode: "dense" }));
  const off = agent.scope("A").zustand(a);
  agent.scope("B").zustand(b);
  const cycle = {};
  cycle.self = cycle;
  let called = false;
  agent.inspectState("Local", () => ({
    cycle,
    get unsafe() {
      called = true;
      return "do-not-send";
    },
  }));
  const first = await read("state");
  assert.deepEqual([...versions], ["2"]);
  assert.deepEqual(
    first.stores.map((x) => x.name),
    ["Redux", "A / Zustand", "B / Zustand", "Local"],
  );
  assert.equal(field(first.stores[0], "cart", "color").value, "ruby");
  assert.equal(field(first.stores[0], "cart", "password").value, "do-not-send");
  assert.equal(field(first.stores[0], "personal").value, "test-private");
  assert.equal(field(first.stores[3], "unsafe").value, "[accessor]");
  assert.equal(called, false);
  redux.dispatch({ type: "add" });
  b.setState({ mode: "expanded" });
  off();
  const next = await read("state");
  const tree = JSON.stringify(next);
  assert.match(tree, /ruby/);
  assert.match(tree, /expanded/);
  assert.match(tree, /circular/);
  assert.doesNotMatch(tree, /compact/);
  assert.equal(
    next.stores[0].root.children.find((x) => x[0] === "stock")[1].value,
    1,
  );
  assert.doesNotMatch(
    history.join(""),
    /expanded|ruby|do-not-send|test-private/,
  );
});

test("State includes wide and deep branches, long strings and every connected store", async (t) => {
  const { agent, read } = preview(t, { mode: "profile" });
  const text = "Bearer " + "Ж".repeat(9000);
  const path = Array(20).fill("nested");
  const items = Array.from({ length: 800 }, (_, i) => ({ i }));
  let nested = text;
  for (const key of path) nested = { [key]: nested };
  agent.inspectState("App", () => ({ items, nested, plain: '{"ok":1}' }));
  for (let i = 0; i < 34; i++) agent.inspectState("Store" + i, () => i);
  const { stores, limited } = await read("state");
  assert.equal(stores.length, 35);
  assert.equal(field(stores[0], "items", "799", "i").value, 799);
  assert.equal(field(stores[0], "nested", ...path).value, text);
  assert.equal(field(stores[0], "plain").value, '{"ok":1}');
  assert.ok(!limited);
});

test("secure stores follow successful app calls, never enumerate or record live data", async (t) => {
  const { agent, history, read } = preview(t, { mode: "inspect" });
  let scans = 0;
  const store = {
    getAllKeys() {
      scans++;
      return ["demo"];
    },
    async getItemAsync(key) {
      if (key === "missing") return null;
      return '  {"settings":{"colors":["ruby",false,null],"token":"demo-token"}}';
    },
    async setItemAsync(key, value) {
      if (value === "fail") throw Error("not saved");
    },
    async deleteItemAsync() {},
  };
  const off = agent.storage(store, {
    name: "Expo SecureStore",
    area: "keychain",
    values: true,
  });
  const android = agent.observeStorage(
    Object.freeze({
      getItemSync: () => "{invalid",
      setItemSync() {},
      deleteItemSync() {},
    }),
    { name: "Android", area: "keystore" },
  );
  await store.getItemAsync("secret");
  await store.setItemAsync("missing", "temporary");
  await store.getItemAsync("missing");
  await assert.rejects(store.setItemAsync("secret", "fail"));
  android.getItemSync("session");
  // A numeric marker can also occur in a recorded duration.
  android.setItemSync("key", '[{"pin":"test-pin-0012"}]');
  const ios = (await read("keychain")).stores;
  assert.equal(scans, 0);
  assert.deepEqual(
    ios.map((s) => s.name),
    ["Expo SecureStore"],
  );
  assert.equal(ios[0].root.children.length, 1);
  assert.equal(
    field(ios[0], "secret", "settings", "token").value,
    "demo-token",
  );
  assert.equal(
    field(ios[0], "secret", "settings", "colors", "0").value,
    "ruby",
  );
  assert.equal(field(ios[0], "secret", "settings", "colors", "1").value, false);
  assert.equal(field(ios[0], "secret", "settings", "colors", "2").value, null);
  const [androidTree] = (await read("keystore")).stores;
  assert.equal(field(androidTree, "session").value, "{invalid");
  assert.equal(field(androidTree, "key", "0", "pin").value, "test-pin-0012");
  android.deleteItemSync("key");
  await store.deleteItemAsync("secret");
  assert.equal((await read("keystore")).stores[0].root.children.length, 1);
  assert.equal((await read("keychain")).stores[0].root.children.length, 0);
  off();
  assert.deepEqual((await read("keychain")).stores, []);
  const operations = history
    .flatMap((body) => JSON.parse(body).events)
    .filter((event) => event.type === "storage");
  assert.equal(operations.length, 8);
  for (const event of operations) {
    assert.equal(event.key, null);
    assert.equal(event.value, null);
  }
  assert.doesNotMatch(
    history.join(""),
    /demo-token|temporary|ruby|invalid|test-pin-0012|secret/,
  );
});

test("Keychain service entries stay separate and follow resets", async (t) => {
  const { agent, history, read } = preview(t);
  const library = agent.observeStorage(
    {
      async setGenericPassword() {
        return true;
      },
      async getGenericPassword() {
        return {
          service: "app",
          username: "test-user",
          password: "test-value",
        };
      },
      async resetGenericPassword() {
        return true;
      },
      async hasGenericPassword() {
        return false;
      },
      async setInternetCredentials() {
        return true;
      },
      async resetInternetCredentials() {
        return true;
      },
    },
    { area: "keychain", name: "Keychain" },
  );
  await library.setGenericPassword("test-user", '{"color":"green"}', {
    service: "prefs",
  });
  await library.getGenericPassword();
  await library.hasGenericPassword();
  await library.setInternetCredentials("site", "test-user", "other-value");
  const [tree] = (await read("keychain")).stores;
  assert.equal(field(tree, "prefs", "password", "color").value, "green");
  assert.equal(field(tree, "app", "password").value, "test-value");
  assert.equal(field(tree, "site", "password").value, "other-value");
  await library.resetGenericPassword({ service: "prefs" });
  await library.resetInternetCredentials("site");
  assert.equal((await read("keychain")).stores[0].root.children.length, 1);
  await library.resetGenericPassword();
  assert.equal((await read("keychain")).stores[0].root.children.length, 0);
  assert.doesNotMatch(
    history.join(""),
    /prefs|test-user|green|test-value|other-value/,
  );
});

test("Storage follows ordinary and bulk operations without opting into recorded values", async (t) => {
  const { agent, history, read } = preview(t);
  const store = agent.observeStorage(
    {
      setItem() {},
      removeItem() {},
      clear() {},
      multiSet() {},
      multiGet: () => [
        ["token", '{"secret":"value-in-tree"}'],
        ["gone", null],
      ],
      multiRemove() {},
    },
    { name: "Preferences" },
  );
  const name = "long".repeat(70);
  store.setItem(name, { nested: '[{"a":1}]' });
  store.setItem("gone", "discard");
  store.multiSet([
    ["theme", "dark"],
    ["id", "123"],
    ["__proto__", "test-data"],
  ]);
  store.multiGet();
  store.multiRemove(["theme"]);
  const [first] = (await read("storage")).stores;
  assert.equal(first.root.children.length, 4);
  assert.equal(field(first, "id").value, "123");
  assert.equal(field(first, "token").value, '{"secret":"value-in-tree"}');
  assert.equal(field(first, "__proto__").value, "test-data");
  assert.equal(field(first, name, "nested").value, '[{"a":1}]');
  store.removeItem("token");
  assert.doesNotMatch(JSON.stringify(await read("storage")), /value-in-tree/);
  store.clear();
  assert.equal((await read("storage")).stores[0].root.children.length, 0);
  assert.doesNotMatch(history.join(""), /value-in-tree|test-data|discard|dark/);
});

test("Storage reads existing ordinary keys without adding inspector calls to history", async (t) => {
  const { agent, history, read } = preview(t);
  let keys = ["initial"];
  const store = {
    getAllKeys: async () => keys,
    multiGet: async (keys) => keys.map((k) => [k, '{"value":"stored"}']),
  };
  agent.storage(store, { name: "Preferences", values: true });
  agent.observeStorage(
    {
      getAllKeys: () => ["item", "count", "visible"],
      getString(key) {
        if (key === "item") return '["cached"]';
        throw Error("not a string");
      },
      getNumber: (key) => (key === "count" ? 0 : undefined),
      getBoolean: () => false,
    },
    { name: "MMKV" },
  );
  const { stores } = await read("storage");
  assert.equal(field(stores[0], "initial").value, '{"value":"stored"}');
  assert.equal(field(stores[1], "item").value, '["cached"]');
  assert.equal(field(stores[1], "count").value, 0);
  assert.equal(field(stores[1], "visible").value, false);
  keys = [];
  assert.equal((await read("storage")).stores[0].root.children.length, 0);
  assert.doesNotMatch(history.join(""), /multiGet|getString|stored|cached/);
});

test("An oversized branch leaves the rest of the snapshot usable", async (t) => {
  const { agent, read } = preview(t);
  const deep = Array.from({ length: 50 }).reduce((parent) => ({ parent }), {});
  agent.inspectState("App", () => ({
    deep,
    huge: "x".repeat(8 * 1024 * 1024),
    count: 3,
  }));
  const { stores, limited } = await read("state");
  assert.equal(limited, true);
  assert.equal(field(stores[0], "huge").value, "[limit]");
  assert.equal(field(stores[0], "count").value, 3);
});

test("non-loopback endpoints cannot request live entries", async (t) => {
  const { agent, read } = preview(t, { endpoint: "https://example.test" });
  let calls = 0;
  agent.storage({
    getAllKeys() {
      calls++;
      return [];
    },
    getItem() {},
  });
  agent.inspectState("Custom", () => {
    calls++;
  });
  assert.equal(await read("storage"), undefined);
  assert.equal(await read("state"), undefined);
  assert.equal(calls, 0);
});

test("Redux reserves room for later root labels before a large first branch fills the budget", async (t) => {
  const { agent, read } = preview(t);
  const large = Object.fromEntries(
    Array.from({ length: 95 }, (_, i) => ["field" + i, "x".repeat(90000)]),
  );
  const slices = { large, last: { active: true } };
  agent.redux({ getState: () => slices });
  const data = await read("state");
  assert.equal(data.limited, true);
  assert.deepEqual(
    data.stores[0].root.children.map(([k]) => k),
    ["large", "last"],
  );
  assert.ok(Buffer.byteLength(JSON.stringify(data)) < 8 * 1024 * 1024);
});

test("large lists share the Redux snapshot with later slices and sibling fields", async (t) => {
  const { agent, read } = preview(t);
  const rows = Array.from({ length: 3500 }, (_, i) => ({
    id: i,
    price: 0,
    ok: false,
    label: "demo-" + i,
  }));
  const slices = Object.fromEntries(
    Array.from({ length: 33 }, (_, i) => [
      "group-" + i,
      { rows, info: { label: "item-" + i } },
    ]),
  );
  agent.redux({ getState: () => slices });
  agent.inspectState("Query", () => ({ queries: [{ status: "ok" }] }));
  const data = await read("state");
  const [store, query] = data.stores;
  assert.equal(store.root.children.length, 33);
  const readable = store.root.children.filter(([, v]) =>
    JSON.stringify(v).includes("demo-0"),
  );
  assert.equal(readable.length, 33);
  assert.equal(field(query, "queries", "0", "status").value, "ok");
  for (let i = 0; i < 33; i++) {
    const k = "group-" + i;
    assert.equal(field(store, k, "rows", "0", "id").value, 0);
    assert.equal(field(store, k, "info", "label").value, "item-" + i);
    const part = field(store, k, "rows");
    assert.ok(part.next > 1 && part.next < 1024);
    assert.equal(part.next, part.children.length);
    for (const [index, row] of part.children) {
      assert.equal(row.deferred, undefined);
      assert.equal(row.next, undefined);
      assert.equal(row.children.length, 4);
      assert.equal(row.children[0][1].value, Number(index));
    }
  }
  const name = "group-32";
  const first = field(store, name, "rows");
  const [more] = (
    await read("state", {
      source: store.name,
      path: [name, "rows"],
      offset: first.next,
    })
  ).stores;
  assert.equal(more.root.children[0][0], String(first.next));
  assert.equal(field(more, String(first.next), "id").value, first.next);
  assert.ok(Buffer.byteLength(JSON.stringify(data)) < 8 * 1024 * 1024);
});

test("Redux names cannot bypass a custom predicate or grant access to a primitive prefix", async (t) => {
  let checks = 0;
  const { agent, read } = preview(t, {
    statePaths: ["Redux.hidden.theme", "Redux.visible.child"],
    reduxSliceNames: true,
    allowStatePath: (path) => path[1] !== "hidden" || ++checks > 1,
  });
  agent.redux({
    getState: () => ({ hidden: { theme: "excluded" }, visible: "excluded" }),
  });
  const data = await read("state");
  assert.equal(checks, 1);
  const { children } = data.stores[0].root;
  assert.deepEqual(
    children.map(([k]) => k),
    ["visible"],
  );
  assert.equal(children[0][1].restricted, true);
  assert.doesNotMatch(JSON.stringify(data), /hidden|excluded/);
});

test("paged trees leave other slices and stores readable and preserve every row", async (t) => {
  const { agent, read, history } = preview(t);
  const items = Array.from({ length: 6400 }, (_, i) => ({
    number: i,
    ok: false,
  }));
  let calls = 0;
  agent.redux({
    getState: () => ({ "a.b": items, tail: { label: "end-marker" } }),
  });
  agent.inspectState("Query", () => {
    calls++;
    return { status: "ok" };
  });
  const first = await read("state");
  assert.equal(first.limited, true);
  assert.equal(field(first.stores[0], "tail", "label").value, "end-marker");
  assert.equal(field(first.stores[1], "status").value, "ok");
  let page = field(first.stores[0], "a.b"),
    count = 0;
  assert.ok(page.next > 0);
  for (;;) {
    for (const [k, v] of page.children) {
      assert.equal(k, String(count));
      assert.equal(v.children[0][1].value, count++);
    }
    if (!page.next) break;
    assert.equal(page.next, count);
    const data = await read("state", {
      source: "Redux",
      path: ["a.b"],
      offset: page.next,
    });
    assert.equal(data.targeted, true);
    assert.equal(data.stores.length, 1);
    assert.equal(data.stores[0].redux, undefined);
    assert.ok(Buffer.byteLength(JSON.stringify(data)) < 8 * 1024 * 1024);
    page = data.stores[0].root;
  }
  assert.equal(count, items.length);
  assert.equal(calls, 1);
  assert.doesNotMatch(history.join(""), /end-marker/);
});

test("the first State page of a large dense array avoids a full key scan and never invokes getters", async (t) => {
  const { agent, read } = preview(t);
  const list = Array.from({ length: 71000 }, (_, i) => i);
  let scans = 0,
    calls = 0;
  Object.defineProperty(list, 7, {
    enumerable: true,
    get() {
      calls++;
      return 7;
    },
  });
  const rows = new Proxy(list, {
    ownKeys(target) {
      scans++;
      return Reflect.ownKeys(target);
    },
  });
  agent.redux({ getState: () => ({ rows, tail: "visible" }) });
  const [store] = (await read("state")).stores;
  const branch = field(store, "rows");
  assert.equal(scans, 0);
  assert.equal(calls, 0);
  assert.equal(field(store, "rows", "7").value, "[accessor]");
  assert.equal(field(store, "tail").value, "visible");
  assert.equal(branch.next, 1024);
  assert.equal(branch.size, 71000);
  assert.equal(branch.children.length, 1024);
  const [last] = (
    await read("state", { source: "Redux", path: ["rows", "70999"] })
  ).stores;
  assert.equal(last.root.value, 70999);
  assert.equal(scans, 0);
});

test("State pages preserve sparse arrays, own extra properties and hidden indexes", async (t) => {
  const { agent, read } = preview(t);
  const rows = Array.from({ length: 4200 }, (_, i) => i);
  delete rows[1];
  delete rows[2048];
  Object.defineProperty(rows, "13", { enumerable: false });
  rows.label = "extra";
  agent.redux({ getState: () => ({ rows }) });
  let branch = field((await read("state")).stores[0], "rows");
  const got = [];
  for (;;) {
    got.push(...branch.children.map(([k]) => k));
    if (branch.next == null) break;
    const response = await read("state", {
      source: "Redux",
      path: ["rows"],
      offset: branch.next,
    });
    branch = response.stores[0].root;
  }
  assert.deepEqual(got, Object.keys(rows));
});

test("a State filter can select an array element outside the initial page", async (t) => {
  const { agent, read } = preview(t, { statePaths: ["Redux.rows.2500.label"] });
  const rows = Array.from({ length: 3500 }, (_, i) => ({
    label: "demo-" + i,
    other: "excluded",
  }));
  agent.redux({ getState: () => ({ rows }) });
  const [store] = (await read("state")).stores;
  assert.equal(field(store, "rows").children.length, 1);
  assert.equal(field(store, "rows", "2500", "label").value, "demo-2500");
  assert.doesNotMatch(JSON.stringify(store), /excluded/);
});

test("targeted reads recheck ancestors and leaves without touching getters or prototypes", async (t) => {
  let getters = 0,
    denied = 0;
  const { agent, read } = preview(t, {
    statePaths: [
      "Redux.safe.*.name",
      "Redux.private.*",
      "Redux.prefix.field",
      "Redux.blocked.field",
    ],
    reduxSliceNames: true,
    allowStatePath: (path) => {
      if (path.at(-1) === "private") {
        denied++;
        return false;
      }
      if (path.includes("private"))
        throw new Error("should have stopped at parent");
      return true;
    },
  });
  const safe = Object.create({ inherited: { name: "forbidden" } });
  safe.good = { name: "yes", other: "forbidden" };
  Object.defineProperty(safe, "internal", { value: { name: "forbidden" } });
  Object.defineProperty(safe, "getter", {
    enumerable: true,
    get() {
      getters++;
      return { name: "forbidden" };
    },
  });
  const state = {
    safe,
    private: { bad: "forbidden" },
    prefix: "forbidden",
    other: { value: "forbidden" },
  };
  const get = (path, offset = 0) =>
    read("state", { source: "Redux", path, offset });
  agent.redux({ getState: () => state });
  assert.equal(
    (await get(["safe", "good", "name"])).stores[0].root.value,
    "yes",
  );
  assert.doesNotMatch(JSON.stringify(await get(["safe", "good"])), /forbidden/);
  for (const path of [
    ["safe", "inherited"],
    ["safe", "getter"],
    ["safe", "internal"],
    ["safe", "good", "other"],
    ["private", "bad"],
    ["prefix"],
    ["other"],
    ["__proto__"],
    ["constructor"],
    ["blocked", "field"],
    [0],
    ["toString"],
    Array(129).fill("a"),
  ]) {
    assert.deepEqual((await get(path)).stores, []);
  }
  assert.equal(getters, 0);
  assert.equal(denied, 1);
  assert.deepEqual((await get([], -1)).stores, []);
});

test("deep branches and long strings reopen in bounded, Unicode-safe pages", async (t) => {
  const { agent, read } = preview(t);
  const text = "a".repeat(65535) + "🪐" + "Ж".repeat(135000) + "✨";
  let deep = { text };
  for (let i = 0; i < 62; i++) deep = { deeper: deep };
  agent.inspectState("Settings", () => ({ deep, text }));
  const root = (await read("state")).stores[0];
  const get = async (path, offset = 0) =>
    (await read("state", { source: "Settings", path, offset })).stores[0].root;
  assert.equal(field(root, "text").deferred, true);
  let page = field(root, "deep");
  const path = ["deep"];
  while (page.children) {
    path.push("deeper");
    page = page.children[0][1];
  }
  assert.equal(page.deferred, true);
  page = await get(path);
  while (page.children) {
    path.push(page.children[0][0]);
    page = page.children[0][1];
  }
  assert.equal(path.length, 64);
  let full = "";
  do {
    page = await get(path, full.length);
    assert.ok(page.value.length > 0);
    assert.doesNotMatch(page.value, /[\uD800-\uDBFF]$/);
    full += page.value;
    if (page.next) assert.equal(page.next, full.length);
  } while (page.next);
  assert.equal(full === text, true);
});

test("synchronous readers send their snapshot with strict Hermes timer handles", async (t) => {
  const clear = global.clearTimeout;
  global.clearTimeout = (timer) => {
    if (timer == null)
      throw TypeError("Argument to clearTimeout must be a number");
    return clear(timer);
  };
  t.after(() => {
    global.clearTimeout = clear;
  });
  const { agent, read } = preview(t);
  agent.redux({ getState: () => ({ ready: { value: false } }) });
  agent.inspectStorage("Snapshot", () => ({ key: "stored" }));
  assert.equal(
    field((await read("state")).stores[0], "ready", "value").value,
    false,
  );
  assert.equal(field((await read("storage")).stores[0], "key").value, "stored");
});
