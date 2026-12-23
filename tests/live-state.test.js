"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { configureStore } = require("@reduxjs/toolkit");
const { mount, standalone, turn } = require("./live-fixture");

test("an empty live State names the adapter needed after project installation", async () => {
  for (const language of ["en", "ru", "de"]) {
    const panel = await mount(language, { stores: [] });
    assert.match(panel.html(), /pulse\.redux/);
    const filtered = await mount(language, { stores: [], filtered: true });
    assert.doesNotMatch(filtered.html(), /pulse\.redux/);
    assert.match(filtered.html(), /data-enable="statePaths"/);
  }
});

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
    assert.doesNotMatch(html(), /<b>quoted|data-enable="statePaths"/);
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
    assert.doesNotMatch(panel.html(), /data-sample|aria-expanded="false"/);
    assert.equal((panel.html().match(/>available</g) || []).length, 33);
    assert.equal((panel.html().match(/>false</g) || []).length, 33);
    panel.click({ slices: "0" });
    assert.equal((panel.html().match(/data-sample/g) || []).length, 33);
    assert.equal((panel.html().match(/field-\d+/g) || []).length, 33);
    assert.match(
      panel.html(),
      /id = 32 · rows\[0\]\.label = &quot;field-32&quot;/,
    );
    panel.click({ slices: "0" });
    assert.doesNotMatch(panel.html(), /data-sample/);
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

test("collapsed Redux summaries use only the permitted current fields and keep full values searchable", async () => {
  const text = "<demo>" + "🌊".repeat(90) + "tail";
  const slices = [
    [
      "cart",
      {
        kind: "Object",
        children: [
          [
            "meta",
            {
              kind: "Object",
              children: [
                ["price.total", { value: 0 }],
                ["available", { value: false }],
                ["later", { value: "after-two" }],
              ],
            },
          ],
        ],
      },
    ],
    [
      "theme",
      {
        kind: "Object",
        children: [
          ["label", { value: text }],
          ["blocked", { restricted: true, value: "hidden-secret" }],
          ["deferred", { value: "[limit]", deferred: true }],
          ["none", { value: null }],
        ],
      },
    ],
    ["empty", { kind: "Array", size: 1, children: [["0", { value: "" }]] }],
    [
      "blocked",
      {
        restricted: true,
        children: [["not-visible", { value: "hidden-secret" }]],
      },
    ],
    ...Array.from({ length: 10 }, (_, i) => [
      "item" + i,
      { kind: "Object", children: [["title", { value: "label-" + i }]] },
    ]),
  ];
  const data = {
    stores: [
      {
        name: "Redux",
        redux: true,
        root: { kind: "Object", children: slices },
      },
    ],
  };
  const panel = await mount("en", data);
  panel.click({ slices: "0" });
  assert.match(
    panel.html(),
    /meta\[&quot;price.total&quot;\] = 0 · meta.available = false/,
  );
  assert.match(panel.html(), /\[0\] = &quot;&quot;/);
  assert.match(panel.html(), /none = null/);
  assert.match(panel.html(), /&lt;demo/);
  assert.doesNotMatch(
    panel.html(),
    /hidden-secret|<demo>|after-two|tail|�|\[limit\]/,
  );
  panel.search("tail");
  assert.doesNotMatch(panel.html(), /data-sample|hidden-secret/);
  assert.match(panel.html(), /tail/);
  panel.search("");
  slices[0][1].children = [["updated", { value: "new-price" }]];
  panel.click({ live: "refresh" });
  await turn();
  assert.match(panel.html(), /updated = &quot;new-price/);
  assert.doesNotMatch(panel.html(), /meta.available/);
  const old = await mount("en", { ...data, legacy: true });
  assert.doesNotMatch(old.html(), /new-price|hidden-secret|data-sample/);
  const other = await mount("en", data, "storage");
  assert.match(other.html(), /new-price/);
  assert.doesNotMatch(other.html(), /hidden-secret|data-sample/);
});

for (const view of ["state", "storage"]) {
  test(
    view +
      " keeps the mounted tree on identical responses and updates changed fields",
    async () => {
      const children = Array.from({ length: 500 }, (_, i) => [
        "field" + i,
        { value: "demo-" + i },
      ]);
      const data = {
        stores: [{ name: "Large", root: { kind: "Object", children } }],
      };
      const panel = await mount("en", data, view);
      const before = panel.paints();
      await panel.click({ live: "refresh" });
      assert.equal(panel.paints(), before);
      children.at(-1)[1].value = "changed";
      await panel.click({ live: "refresh" });
      assert.equal(panel.paints(), before + 1);
      assert.match(panel.html(), /changed/);
      panel.search("changed");
      assert.doesNotMatch(panel.html(), /demo-0/);
      children.at(-1)[1].value = "new";
      await panel.click({ live: "refresh" });
      assert.doesNotMatch(panel.html(), />changed</);
      assert.match(panel.html(), /No matches/);
    },
  );
}
