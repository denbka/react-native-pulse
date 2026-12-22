const test = require("node:test");
const assert = require("node:assert/strict");
const { start } = require("../agent");
const { configureStore } = require("@reduxjs/toolkit");
const { createStore } = require("zustand/vanilla");

function preview(t, options = {}) {
  const previous = global.fetch,
    dev = global.__DEV__;
  global.__DEV__ = true;
  let request,
    ticket = 0;
  const history = [],
    responses = [];
  global.fetch = async (url, params) => {
    if (url.endsWith("/preview")) {
      responses.push(JSON.parse(params.body));
      return { ok: true };
    }
    if (params.body) history.push(params.body);
    return { ok: true, json: async () => ({ preview: request }) };
  };
  const agent = start({
    mode: "light",
    samples: false,
    errors: false,
    network: false,
    ...options,
  });
  t.after(async () => {
    await agent.stop();
    global.fetch = previous;
    if (dev === undefined) delete global.__DEV__;
    else global.__DEV__ = dev;
  });
  return {
    agent,
    history,
    responses,
    read: async (area, expanded = []) => {
      request = { area, ticket: ++ticket, expanded };
      agent.mark("refresh");
      await agent.flush();
      await new Promise((resolve) => setImmediate(resolve));
      return responses.find((x) => x.ticket === ticket)?.data;
    },
  };
}

test("A live tree reads only selected branches, follows stores and preserves privacy", async (t) => {
  const { agent, history, read } = preview(t, {
    allowStatePath: (parts) => !parts.includes("personal"),
  });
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
  assert.deepEqual(
    first.stores.map((x) => x.name),
    ["Redux", "A / Zustand", "B / Zustand", "Local"],
  );
  assert.doesNotMatch(JSON.stringify(first), /test-private|ruby|do-not-send/);
  assert.equal(called, false);
  redux.dispatch({ type: "add" });
  b.setState({ mode: "expanded" });
  off();
  const next = await read("state", [
    ["Redux", "cart"],
    ["Local", "cycle"],
  ]);
  const tree = JSON.stringify(next);
  assert.match(tree, /ruby/);
  assert.match(tree, /expanded/);
  assert.match(tree, /circular/);
  assert.doesNotMatch(tree, /compact|test-private|do-not-send/);
  assert.equal(
    next.stores[0].root.children.find((x) => x[0] === "stock")[1].value,
    1,
  );
  assert.doesNotMatch(
    history.join(""),
    /expanded|ruby|do-not-send|test-private/,
  );
});

test("secure library previews require explicit dev opt-in and never join history", async (t) => {
  const { agent, history, read } = preview(t, { dangerAccess: true });
  let theme = "dark",
    calls = 0;
  const off = agent.storage(
    {},
    {
      area: "keychain",
      name: "One",
      previewEntries() {
        calls++;
        return { theme, authToken: "private-value" };
      },
    },
  );
  agent.observeStorage(
    {},
    {
      area: "keychain",
      name: "Two",
      previewEntries: async () => ({ tutorial: true }),
    },
  );
  agent.storage(
    {},
    {
      area: "keystore",
      name: "Android",
      previewEntries: () => {
        throw Error("do-not-send");
      },
    },
  );
  await read("state");
  assert.equal(calls, 0);
  const first = await read("keychain");
  assert.deepEqual(
    first.stores.map((x) => x.name),
    ["One", "Two"],
  );
  assert.match(JSON.stringify(first), /dark/);
  assert.doesNotMatch(JSON.stringify(first), /private-value/);
  theme = "light";
  assert.match(JSON.stringify(await read("keychain")), /light/);
  off();
  assert.equal((await read("keychain")).stores.length, 1);
  const result = await read("keystore");
  assert.deepEqual(result.stores, [{ name: "Android", unavailable: true }]);
  assert.doesNotMatch(
    history.join(""),
    /dark|theme|private-value|tutorial|do-not-send/,
  );
});

test("disabled state and secure entries invoke no providers", async (t) => {
  const { agent, read } = preview(t, { stateValues: false });
  let calls = 0;
  agent.storage(
    {},
    {
      area: "keychain",
      name: "One",
      previewEntries() {
        calls++;
      },
    },
  );
  agent.inspectState("Custom", () => {
    calls++;
  });
  assert.equal((await read("keychain")).off, true);
  assert.equal((await read("state")).off, true);
  assert.equal(calls, 0);
});
test("non-loopback endpoints cannot request live entries", async (t) => {
  const { agent, read } = preview(t, {
    endpoint: "https://example.test",
    dangerAccess: true,
  });
  let calls = 0;
  agent.storage(
    {},
    {
      area: "keychain",
      name: "One",
      previewEntries() {
        calls++;
      },
    },
  );
  agent.inspectState("Custom", () => {
    calls++;
  });
  assert.equal(await read("keychain"), undefined);
  assert.equal(await read("state"), undefined);
  assert.equal(calls, 0);
});

test("ordinary storage tracks successful calls and clears deleted keys without scanning", async (t) => {
  const { agent, read } = preview(t);
  const store = agent.observeStorage(
    { setItem() {}, removeItem() {}, clear() {} },
    { name: "Preferences", values: true },
  );
  const masked = agent.observeStorage({ setItem() {} }, { name: "Masked" });
  store.setItem("theme", "light");
  masked.setItem("theme", "invisible");
  const values = JSON.stringify(await read("storage"));
  assert.match(values, /light/);
  assert.doesNotMatch(values, /invisible/);
  store.removeItem("theme");
  assert.doesNotMatch(JSON.stringify(await read("storage")), /light/);
  store.setItem("theme", "dark");
  store.clear();
  assert.doesNotMatch(JSON.stringify(await read("storage")), /dark/);
});
