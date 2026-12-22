"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const { mkdtemp, readFile, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { configureStore } = require("@reduxjs/toolkit");
const { preset } = require("../agent/capture");
const serve = require("./serve");

const turn = () => new Promise((resolve) => setImmediate(resolve));

async function standalone(t, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), "pulse-slices-"));
  const server = await serve(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const module = { exports: {} };
  const source = await (await fetch(server.address + "/pulse-rn.js")).text();
  let command,
    ticket = 0,
    snapshot;
  vm.runInNewContext(source, {
    __DEV__: true,
    module,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    fetch: async (url, params) => {
      if (url.endsWith("/preview")) snapshot = JSON.parse(params.body);
      const reply = command;
      return { ok: true, json: async () => reply || {} };
    },
  });
  const agent = module.exports.start({
    network: false,
    errors: false,
    samples: false,
    ...options,
  });
  t.after(() => agent.stop());
  await turn();
  return {
    agent,
    read: async (paths = [], target) => {
      const profile = { ...preset("light"), statePaths: paths };
      command = {
        capture: { revision: ++ticket, profile },
        preview: { area: "state", ticket, target },
      };
      agent.mark("refresh");
      await agent.flush();
      await turn();
      assert.equal(snapshot.ticket, ticket);
      return snapshot.data;
    },
  };
}

async function mount(language, data) {
  const script = await Promise.all(
    ["i18n", "live"].map((file) => readFile("src/ui/" + file + ".js", "utf8")),
  );
  const tree = { scrollTop: 0 };
  const node = {
    querySelector: (s) => (s === ".liveTree" ? tree : null),
    replaceChildren() {},
  };
  const device = {
    id: "test",
    active: true,
    source: "rn",
    capture: { pending: false },
  };
  const panel = vm.runInNewContext([...script, "previewPanel"].join("\n"), {
    view: "state",
    autoSelect: true,
    online: true,
    document: {
      documentElement: {},
      addEventListener() {},
      createElement: () => node,
    },
    window: { addEventListener() {} },
    navigator: { language },
    nativeDebugger: async (action, options) =>
      typeof data === "function" ? data(options) : data,
    guidance: () => "",
    empty: (s) => s,
    currentDevice: () => device,
    $: (selector) => (selector === "#livePreview" ? node : null),
    esc: (value) =>
      String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll('"', "&quot;"),
    icon: () => "",
  });
  panel.mount();
  await turn();
  return {
    html: () => node.innerHTML,
    search: (value) => node.oninput({ target: { type: "search", value } }),
    click: (dataset) =>
      node.onclick({ target: { closest: () => ({ dataset }) } }),
  };
}

test("standalone Redux and State agree on available names, search and recording filters in all locales", async (t) => {
  const { agent, read } = await standalone(t, {
    statePaths: ["Redux.cart.count"],
    reduxSliceNames: true,
  });
  const state = {
    cart: { count: 73, contact: "not shared" },
    ...Object.fromEntries(
      Array.from({ length: 31 }, (_, i) => [
        "slice" + i,
        { secret: "not shared" },
      ]),
    ),
    "<b>quoted</b>": "not shared",
  };
  const store = configureStore({
    reducer: (s = state) => s,
    middleware: (get) => get().concat(agent.redux),
  });
  const all = await read();
  assert.equal(all.stores[0].root.children.length, 33);
  assert.doesNotMatch(JSON.stringify(all), /not shared/);
  const filtered = await read(["Redux.cart.count"]);
  const absent = await read(["Other.*"]);
  assert.deepEqual(absent, { stores: [], filtered: true });
  for (const [locale, hidden, edit] of [
    ["en", "Values hidden by the app", "Edit paths"],
    ["ru", "Значения скрыты приложением", "Изменить пути"],
    ["de", "Werte durch die App ausgeblendet", "Pfade bearbeiten"],
  ]) {
    const { html, search, click } = await mount(locale, all);
    assert.ok(html().includes(hidden));
    assert.equal((html().match(/data-restricted/g) || []).length, 32);
    assert.match(html(), /· 33</);
    assert.match(html(), /&lt;b>quoted/);
    assert.doesNotMatch(html(), /<b>quoted|>73<|data-enable="statePaths"/);
    click({ slices: "0" });
    assert.match(html(), />73</);
    click({ slices: "0" });
    search("73");
    assert.match(html(), /1 \/ 33/);
    assert.match(html(), />cart<.*>73</s);
    search("SLICE30");
    assert.match(html(), />slice30</);
    assert.doesNotMatch(html(), /data-branch=/);
    search("");
    assert.doesNotMatch(html(), />73</);
    for (const data of [filtered, absent]) {
      const narrowed = await mount(locale, data);
      assert.ok(narrowed.html().includes(edit));
      assert.match(narrowed.html(), /data-enable="statePaths"/);
      assert.doesNotMatch(narrowed.html(), /slice30|data-restricted|undefined/);
    }
  }
  store.replaceReducer(() => ({
    cart: { count: 4 },
    added: { private: "not shared" },
  }));
  const next = await read();
  assert.deepEqual(
    next.stores[0].root.children.map(([k]) => k),
    ["cart", "added"],
  );
  assert.doesNotMatch(JSON.stringify(next), /not shared/);
});

test("every unrestricted Redux slice has content and a desktop branch filter follows nested changes", async (t) => {
  const { agent, read } = await standalone(t);
  const state = Object.fromEntries(
    Array.from({ length: 33 }, (_, i) => [
      "item" + i,
      {
        id: i,
        rows: [{ label: "field-" + i, price: 0, available: false }],
        extra: null,
      },
    ]),
  );
  const store = configureStore({
    reducer: (s = state) => s,
    middleware: (get) => get().concat(agent.redux),
  });
  const result = await read();
  const entries = result.stores[0].root.children;
  assert.equal(entries.length, 33);
  for (const [i, [, node]] of entries.entries()) {
    assert.equal(node.restricted, undefined);
    assert.equal(node.children[0][1].value, i);
    assert.match(JSON.stringify(node), new RegExp("field-" + i + '"'));
  }
  for (const locale of ["en", "ru", "de"]) {
    const panel = await mount(locale, result);
    panel.click({ slices: "0" });
    assert.equal((panel.html().match(/field-\d+/g) || []).length, 33);
    assert.doesNotMatch(panel.html(), /data-restricted/);
  }
  const exact = await read(["Redux.item32.rows.#.label"]);
  const branch = async () =>
    (await read(["Redux.item32.**"])).stores[0].root.children;
  assert.match(JSON.stringify(exact), /field-32/);
  assert.doesNotMatch(JSON.stringify(exact), /price|available|item31/);
  assert.deepEqual(await branch(), [entries[32]]);
  const rows = await read(["Redux.item32.rows.#.**"]);
  assert.match(JSON.stringify(rows), /price/);
  assert.doesNotMatch(JSON.stringify(rows), /extra|item31/);
  store.replaceReducer(() => ({
    ...state,
    item32: { rows: [{ label: "next", info: { ok: true } }] },
    dynamic: { test: 4 },
  }));
  assert.match(JSON.stringify(await branch()), /next.*info.*true/);
  const reset = await read([]);
  assert.equal(reset.stores[0].root.children.length, 34);
  assert.equal(reset.stores[0].root.children.at(-1)[1].children[0][1].value, 4);
});

test("live inspector pages into an escaped path, returns to search and drops late replies", async (t) => {
  const { agent, read } = await standalone(t);
  const items = Array.from({ length: 1030 }, (_, i) => ({
    label: "line-" + i,
  }));
  const key = 'rows.<x>"';
  agent.redux({ getState: () => ({ [key]: items }) });
  const first = await read();
  const next = await read([], { source: "Redux", path: [key], offset: 1024 });
  const calls = [];
  let late;
  const panel = await mount("en", ({ target }) => {
    if (!target) return first;
    calls.push(target);
    if (calls.length === 1)
      return new Promise((resolve) => {
        late = resolve;
      });
    return next;
  });
  assert.match(panel.html(), /data-page="0"/);
  panel.search("rows.");
  assert.match(panel.html(), /line-1023/);
  panel.click({ page: "0" });
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0])), {
    source: "Redux",
    path: [key],
    offset: 1024,
  });
  panel.click({ live: "back" });
  late(next);
  await turn();
  assert.match(panel.html(), /value="rows\."/);
  assert.doesNotMatch(panel.html(), /line-1029/);
  panel.click({ page: "0" });
  await turn();
  assert.match(panel.html(), /line-1029/);
  assert.match(panel.html(), /rows\.&lt;x/);
  assert.doesNotMatch(panel.html(), /line-1023|<x>|data-page=/);
  panel.click({ live: "back" });
  await turn();
  assert.match(panel.html(), /line-1023/);
  assert.match(panel.html(), /value="rows\."/);
});
