"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { preview, field } = require("./preview-fixture");

class KV {
  constructor(id, values) {
    this.id = id;
    this.values = new Map(values);
  }
  getAllKeys() {
    return [...this.values.keys()];
  }
  getString(key) {
    const v = this.values.get(key);
    if (typeof v === "string") return v;
  }
  getNumber(key) {
    const v = this.values.get(key);
    if (typeof v === "number") return v;
    throw Error("wrong type");
  }
  getBoolean(key) {
    const v = this.values.get(key);
    if (typeof v === "boolean") return v;
  }
  getBuffer(key) {
    const v = this.values.get(key);
    if (v instanceof ArrayBuffer) return v;
  }
}
test("persist shows unmodified MMKV keys, nested Redux Persist values and typed data without history", async (t) => {
  const { agent, read, history } = preview(t, { mode: "inspect" });
  const values = Array.from({ length: 18 }, (_, i) => [
    "persist:slice-" + i,
    JSON.stringify({
      profile: JSON.stringify({ label: "demo-" + i }),
      enabled: "false",
      count: "0",
      text: '"abc"',
    }),
  ]);
  const main = new KV("mmkv.default", [
    ...values,
    ["tag-0.norm:€", "dynamic-value"],
    ["__proto__", "plain"],
    ["number", 0],
    ["bool", false],
    ["empty", ""],
    ["bytes", new Uint8Array([0, 2, 255]).buffer],
  ]);
  const second = new KV("Other", [["bool", true]]);
  const before = main.getString;
  const remove = agent.persist(main);
  agent.persist(second);
  const stores = (await read("storage")).stores;
  assert.equal(main.getString, before);
  assert.deepEqual(
    stores.map((s) => s.name),
    ["MMKV", "MMKV · Other"],
  );
  assert.ok(stores.every((s) => s.persist));
  const [a, b] = stores;
  assert.equal(a.root.children.length, 24);
  for (let i = 0; i < 18; i++) {
    const key = "persist:slice-" + i;
    assert.equal(field(a, key, "profile", "label").value, "demo-" + i);
    assert.equal(field(a, key, "enabled").value, false);
    assert.equal(field(a, key, "count").value, 0);
    assert.equal(field(a, key, "text").value, "abc");
  }
  assert.equal(field(a, "tag-0.norm:€").value, "dynamic-value");
  assert.equal(field(a, "__proto__").value, "plain");
  assert.equal(field(a, "number").value, 0);
  assert.equal(field(a, "bool").value, false);
  assert.equal(field(a, "empty").value, "");
  assert.equal(field(a, "bytes", "2").value, 255);
  assert.equal(field(b, "bool").value, true);
  main.values.clear();
  main.values.set("custom:✅", '{"nested":[1,"visible"]}');
  const next = (await read("storage")).stores[0];
  assert.equal(next.root.children.length, 1);
  assert.equal(field(next, "custom:✅", "nested", "1").value, "visible");
  remove();
  remove();
  assert.equal((await read("storage")).stores.length, 1);
  assert.doesNotMatch(
    history.join(""),
    /dynamic-value|demo-17|visible|tag-0|"type":"storage"/,
  );
});

test("persist supports Redux Persist configs, custom prefixes, Zustand, and dynamic adapters without enumeration", async (t) => {
  const { agent, read } = preview(t);
  const contents = new Map([
    ["persist:main", '{"items":"[1,2]","total":"0"}'],
    ["v3//custom", '{"language":"\\"de\\""}'],
    ["other", '{"version":1}'],
    ["prefs", { state: { color: "mint" } }],
  ]);
  const storage = Object.freeze({ getItem: async (k) => contents.get(k) });
  agent.persist({ storage, key: "main" });
  agent.persist({ storage, key: "custom", keyPrefix: "v3//" });
  agent.persist({ storage, key: "other", keyPrefix: "" });
  agent.persist({ storage, name: "prefs" });
  let keys = ["alpha", "alpha", "beta"];
  const db = {
    getValue: (k) =>
      k === "beta" ? Promise.reject(Error("reader error")) : k + "!",
  };
  agent.persist(db, {
    name: "Preferences",
    keys: () => Promise.resolve(keys),
    read: (key) => db.getValue(key),
  });
  agent.persist(storage, { name: "Preferences", keys: ["other"] });
  const first = (await read("storage")).stores;
  assert.equal(first.length, 6);
  assert.equal(new Set(first.map((s) => s.name)).size, 6);
  assert.equal(field(first[0], "persist:main", "items", "1").value, 2);
  assert.equal(field(first[0], "persist:main", "total").value, 0);
  assert.equal(field(first[1], "v3//custom", "language").value, "de");
  assert.equal(field(first[2], "other", "version").value, 1);
  assert.equal(field(first[3], "prefs", "state", "color").value, "mint");
  assert.equal(first[4].root.children.length, 2);
  assert.equal(field(first[4], "alpha").value, "alpha!");
  assert.equal(field(first[4], "beta").value, "[unavailable]");
  keys = ["latest"];
  contents.delete("persist:main");
  const second = (await read("storage")).stores;
  assert.deepEqual(second[0].root.children, []);
  assert.equal(second[4].root.children.length, 1);
  assert.equal(field(second[4], "latest").value, "latest!");
});

test("persist filters keys before reads and fetches only a bounded page or selected value", async (t) => {
  const { agent, read } = preview(t);
  const keys = Array.from({ length: 3021 }, (_, i) => "key." + i);
  const calls = [];
  let other = 0;
  agent.persist(
    {
      getAllKeys: async () => keys,
      async multiGet(list) {
        calls.push(list);
        return list.map((k) => [k, '{"ok":true}']).reverse();
      },
    },
    { name: "Large" },
  );
  agent.persist(
    {
      getAllKeys: () => {
        other++;
        return ["second"];
      },
      getItem: () => "other",
    },
    { name: "Small" },
  );
  assert.equal(calls.length, 0);
  const first = (await read("storage")).stores[0];
  assert.equal(first.root.size, keys.length);
  assert.equal(first.root.next, 128);
  assert.deepEqual(calls.shift(), keys.slice(0, 128));
  assert.deepEqual(
    first.root.children.map(([k]) => k),
    keys.slice(0, 128),
  );
  const selected = async (offset, path = [], keyFilter) =>
    read("storage", { source: "Large", offset, path, keyFilter });
  const second = (await selected(first.root.next)).stores[0];
  assert.equal(second.root.next, 256);
  assert.equal(second.root.children[0][0], "key.128");
  assert.deepEqual(calls.shift(), keys.slice(128, 256));
  const filtered = (await selected(0, [], "KEY.302")).stores[0];
  assert.deepEqual(calls.shift(), ["key.302", "key.3020"]);
  assert.equal(filtered.root.size, 2);
  assert.equal(field(filtered, "key.3020", "ok").value, true);
  const chosen = (await selected(0, ["key.3000", "ok"])).stores[0];
  assert.equal(chosen.root.value, true);
  assert.deepEqual(calls.shift(), ["key.3000"]);
  assert.deepEqual((await selected(0, ["missing"])).stores, []);
  assert.equal(calls.length, 0);
  assert.equal(other, 1);
});

test("persist obeys app gates, detaches and never calls unavailable adapters on registration", async (t) => {
  const { agent, read } = preview(t, { liveStorage: false });
  let calls = 0;
  const off = agent.persist({
    getAllKeys() {
      calls++;
    },
    getItem() {
      calls++;
    },
  });
  assert.equal((await read("storage")).off, true);
  assert.equal(
    (await read("storage", { source: "Storage", path: ["k"] })).off,
    true,
  );
  off();
  assert.equal(calls, 0);
});

test("observer and persist can share an instance without recording inspector reads", async (t) => {
  const { agent, read, history } = preview(t);
  const instance = { getAllKeys: () => ["item"], getItem: () => "real-value" };
  agent.storage(instance, {
    name: "Operations",
    values: true,
    methods: ["getAllKeys", "getItem"],
  });
  agent.persist(instance, { name: "Entries" });
  const data = await read("storage", { source: "Entries", path: [] });
  assert.equal(field(data.stores[0], "item").value, "real-value");
  await agent.flush();
  assert.doesNotMatch(history.join(""), /real-value|getAllKeys|getItem/);
  instance.getItem("item");
  await agent.flush();
  assert.match(history.join(""), /getItem/);
});

test("filtered continuation preserves key order, rejected enumeration does not erase healthy stores", async (t) => {
  const { agent, read } = preview(t);
  const db = new Map(
    Array.from({ length: 826 }, (_, i) => [(i % 2 ? "no" : "yes") + i, i]),
  );
  agent.persist(db, { name: "Map" });
  agent.persist(
    {
      getAllKeys: async () => {
        throw Error("should stay local");
      },
      getItem: () => 42,
    },
    { name: "broken" },
  );
  const all = await read("storage");
  assert.equal(all.stores[1].unavailable, true);
  assert.doesNotMatch(JSON.stringify(all), /should stay local/);
  const records = [];
  let offset = 0;
  do {
    const page = await read("storage", {
      source: "Map",
      keyFilter: "YES",
      path: [],
      offset,
    });
    const { root } = page.stores[0];
    records.push(...root.children.map(([k, v]) => [k, v.value]));
    offset = root.next;
  } while (offset);
  assert.deepEqual(
    records,
    Array.from(db).filter(([k]) => k.startsWith("yes")),
  );
});

test("unregistering a pending persist reader prevents any follow-up reads", async (t) => {
  const { agent, read } = preview(t);
  let done,
    calls = 0;
  const off = agent.persist({
    getAllKeys: () =>
      new Promise((resolve) => {
        done = resolve;
      }),
    getItem: () => {
      calls++;
      return "late";
    },
  });
  const result = read("storage");
  await new Promise((resolve) => setImmediate(resolve));
  off();
  done(["x"]);
  await result;
  assert.equal(calls, 0);
  assert.deepEqual((await read("storage")).stores, []);
});
