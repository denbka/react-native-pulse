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
for (const connect of ["storage", "observeStorage", "persist"]) {
  test(`${connect} reads only the visible page and returns text verbatim without parsing`, async (t) => {
    const { agent, read, history } = preview(t);
    const keys = Array.from({ length: 3000 }, (_, i) => "persist:key." + i);
    const calls = [];
    const raw = '   {"name":"demo<1>", "nested":"[1, 2]", "flag":false}\r\n';
    const source = "Ordinary";
    agent[connect](
      {
        getAllKeys() {
          return keys;
        },
        getString(key) {
          calls.push(key);
          return raw;
        },
      },
      { name: source },
    );
    const original = JSON.parse;
    let parses = 0;
    JSON.parse = (value, ...args) => {
      if (value === raw) parses++;
      return original(value, ...args);
    };
    let first;
    try {
      first = (await read("storage")).stores[0];
    } finally {
      JSON.parse = original;
    }
    assert.equal(calls.length, 128);
    assert.equal(parses, 0);
    assert.equal(first.root.next, 128);
    assert.equal(first.root.size, keys.length);
    assert.equal(field(first, keys[0]).value, raw);
    assert.ok(first.formats.includes("json"));
    calls.length = 0;
    const page = (await read("storage", { source, path: [], offset: 128 }))
      .stores[0];
    assert.equal(page.root.next, 256);
    assert.deepEqual(calls.splice(0), keys.slice(128, 256));
    const result = (
      await read("storage", { source, path: [], keyFilter: "KEY.2999" })
    ).stores[0];
    assert.equal(field(result, keys[2999]).value, raw);
    assert.deepEqual(calls.splice(0), [keys[2999]]);
    const parsed = (
      await read("storage", {
        source,
        path: [keys[2999], "nested", "1"],
        format: "json",
      })
    ).stores[0];
    assert.equal(parsed.root.value, 2);
    assert.deepEqual(calls, [keys[2999]]);
    assert.doesNotMatch(history.join(""), /demo<1>|getString|persist:key/);
  });
}

test("ordinary storage opens large strings on the first page with lossless Unicode continuations", async (t) => {
  const { agent, read } = preview(t);
  const raw = "a".repeat(65535) + "🌊" + "b".repeat(65537);
  agent.storage(
    { getAllKeys: () => ["item"], getString: () => raw },
    { name: "Test" },
  );
  let part = field((await read("storage")).stores[0], "item");
  let text = "";
  for (;;) {
    assert.ok(
      !part.deferred && part.value.length && part.value.length <= 65536,
    );
    assert.doesNotMatch(part.value, /[\ud800-\udbff]$/);
    text += part.value;
    if (!part.next) break;
    assert.equal(part.next, text.length);
    assert.equal(part.size, raw.length);
    part = (
      await read("storage", {
        source: "Test",
        path: ["item"],
        offset: part.next,
      })
    ).stores[0].root;
  }
  assert.equal(text === raw, true);
});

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
  const [parsed] = (
    await read("storage", { source: a.name, path: [], format: "json" })
  ).stores;
  for (let i = 0; i < 18; i++) {
    const key = "persist:slice-" + i;
    assert.equal(field(a, key).value, values[i][1]);
    assert.equal(field(parsed, key, "profile", "label").value, "demo-" + i);
    assert.equal(field(parsed, key, "enabled").value, false);
    assert.equal(field(parsed, key, "count").value, 0);
    assert.equal(field(parsed, key, "text").value, "abc");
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
  assert.equal(field(next, "custom:✅").value, '{"nested":[1,"visible"]}');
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
  const parsed = [];
  for (const store of first.slice(0, 3)) {
    const [key, entry] = store.root.children[0];
    assert.equal(entry.value, contents.get(key));
    parsed.push(
      (await read("storage", { source: store.name, path: [], format: "json" }))
        .stores[0],
    );
  }
  assert.equal(field(parsed[0], "persist:main", "items", "1").value, 2);
  assert.equal(field(parsed[0], "persist:main", "total").value, 0);
  assert.equal(field(parsed[1], "v3//custom", "language").value, "de");
  assert.equal(field(parsed[2], "other", "version").value, 1);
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
    read("storage", {
      source: "Large",
      offset,
      path,
      keyFilter,
      format: "json",
    });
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

test("MMKV native readers can agree on the wrong representation. The inspector offers explicit types", async (t) => {
  const { agent, read } = preview(t);
  const calls = [];
  const data = {
    empty: ["", undefined, false],
    false: ["", undefined, false],
    true: [undefined, undefined, true],
    zero: ["", 0, false],
    quantity: ["", 42, false],
    json: ['{"count":0}', 6.97844e252, true],
    digits: ["1234567", 9.958e-43, true],
    bytes: [
      "\x00\ufffd\x01\x02",
      undefined,
      true,
      new Uint8Array([0, 255, 1, 2]).buffer,
    ],
  };
  const getter = (index) => (key) => {
    calls.push([index, key]);
    return data[key][index];
  };
  agent.persist({
    getAllKeys: () => Object.keys(data),
    getString: getter(0),
    getNumber: getter(1),
    getBoolean: getter(2),
    getBuffer: getter(3),
  });
  const [mmkv] = (await read("storage")).stores;
  assert.equal(field(mmkv, "quantity").value, 42);
  assert.equal(field(mmkv, "zero").value, 0);
  assert.equal(field(mmkv, "true").value, true);
  assert.equal(field(mmkv, "digits").value, "1234567");
  assert.equal(field(mmkv, "json").value, data.json[0]);
  for (const key of ["empty", "false"])
    assert.equal(field(mmkv, key).ambiguous, true);
  assert.deepEqual(mmkv.formats, [
    "string",
    "number",
    "boolean",
    "bytes",
    "json",
  ]);
  const view = async (key, format) =>
    (await read("storage", { source: "MMKV", path: [key], format })).stores[0];
  calls.length = 0;
  assert.equal((await view("empty", "string")).root.value, "");
  assert.equal((await view("false", "boolean")).root.value, false);
  assert.equal((await view("zero", "number")).root.value, 0);
  assert.equal((await view("json", "string")).root.value, data.json[0]);
  assert.equal(field(await view("bytes", "bytes"), "1").value, 255);
  assert.deepEqual(calls, [
    [0, "empty"],
    [2, "false"],
    [1, "zero"],
    [0, "json"],
    [3, "bytes"],
  ]);
  assert.equal(await view("json", "delete"), undefined);
  assert.equal(await view("json", "constructor"), undefined);
  assert.equal(await view("json", "raw"), undefined);
  assert.equal(calls.length, 5);
});

test("original storage text and its decoded Redux Persist fields are both accessible", async (t) => {
  const { agent, read } = preview(t);
  const text = JSON.stringify({ name: '"dark"', count: "3" });
  agent.persist(
    { storage: { getItem: async () => text }, key: "theme" },
    { name: "Preferences" },
  );
  const [s] = (await read("storage")).stores;
  assert.deepEqual(s.formats, ["raw", "json"]);
  assert.equal(field(s, "persist:theme").value, text);
  const [decoded] = (
    await read("storage", {
      source: s.name,
      path: ["persist:theme"],
      format: "json",
    })
  ).stores;
  assert.equal(field(decoded, "name").value, "dark");
  const raw = { source: "Preferences", path: ["persist:theme"], format: "raw" };
  assert.equal((await read("storage", raw)).stores[0].root.value, text);
  assert.deepEqual(
    (await read("storage", { ...raw, path: ["persist:theme", "count"] }))
      .stores,
    [],
  );
});

test("typed reads keep the chosen encoding while paging and after a key disappears", async (t) => {
  const { agent, read } = preview(t);
  const bytes = Uint8Array.from({ length: 2423 }, (_, i) => (i * 3) % 256);
  const raw = JSON.stringify({ text: "🌊".repeat(73000) });
  let active = true;
  let reads = 0;
  agent.persist({
    getAllKeys: () => (active ? ["key"] : []),
    getString: () => {
      reads++;
      return raw;
    },
    getBuffer: () => {
      reads++;
      return bytes.buffer;
    },
  });
  const page = async (format, offset) => {
    const { stores } = await read("storage", {
      source: "MMKV",
      path: ["key"],
      format,
      offset,
    });
    return stores[0]?.root;
  };
  let output = "",
    pos = 0;
  do {
    const node = await page("string", pos);
    assert.ok(!/[\ud800-\udbff]$/.test(node.value));
    output += node.value;
    pos = node.next;
  } while (pos);
  assert.equal(output, raw);
  const parts = [];
  do {
    const node = await page("bytes", pos || 0);
    assert.equal(node.kind, "Bytes");
    for (const [key, child] of node.children) {
      assert.equal(Number(key), parts.length);
      parts.push(child.value);
    }
    pos = node.next;
  } while (pos);
  assert.deepEqual(parts, [...bytes]);
  const count = reads;
  active = false;
  assert.equal(await page("bytes", 0), undefined);
  assert.equal(reads, count);
  assert.doesNotMatch(JSON.stringify((await read("storage")).stores), /🌊/);
});

test("mixed adapters keep their generic getter when typed methods have no value", async (t) => {
  const { agent, read } = preview(t);
  agent.persist({
    getAllKeys: () => ["text", "object"],
    getString: (key) => (key === "text" ? "example" : undefined),
    get: (key) => (key === "object" ? { count: 7 } : undefined),
  });
  const [store] = (await read("storage")).stores;
  assert.equal(field(store, "text").value, "example");
  assert.ok(field(store, "object").children);
  assert.equal(field(store, "object", "count").value, 7);
  assert.deepEqual(store.formats, ["string", "raw", "json"]);
});

test("typed searches read one page with one method, preserve neighbors and never probe excluded keys", async (t) => {
  const { agent, read, history } = preview(t);
  const keys = Array.from({ length: 3072 }, (_, i) => "price." + i);
  const calls = [];
  let probes = 0;
  agent.persist({
    getAllKeys: () => ["comment", ...keys, "unit"],
    getString: () => {
      probes++;
      return "#";
    },
    getBoolean: () => {
      probes++;
      return true;
    },
    getNumber: (key) => {
      calls.push(key);
      const n = Number(key.slice("price.".length));
      return -n * Math.PI;
    },
  });
  const result = [];
  let offset = 0,
    pages = 0;
  do {
    const before = calls.length;
    const {
      stores: [s],
    } = await read("storage", {
      source: "MMKV",
      path: [],
      offset,
      keyFilter: "Price.",
      format: "number",
    });
    assert.equal(s?.root.size, keys.length);
    assert.equal(calls.length - before, 128);
    ++pages;
    result.push(...s.root.children.map(([k, v]) => [k, v.value]));
    offset = s.root.next;
  } while (offset);
  assert.equal(pages, 24);
  assert.equal(probes, 0);
  assert.deepEqual(calls, keys);
  assert.deepEqual(
    result,
    keys.map((key, i) => [key, i ? -i * Math.PI : 0]),
  );
  assert.doesNotMatch(history.join(""), /price\.|error-specific/);
});

test("original value for a filtered group skips JSON decoding and isolates unreadable keys", async (t) => {
  const { agent, read } = preview(t);
  const raw = '{"data":"{\\"name\\":\\"sample\\"}"}';
  const all = [
    "persist:cart",
    "persist:unreadable",
    "persist:missing",
    "persist:other",
    "persist:empty",
  ];
  agent.persist(
    {
      getAllKeys: () => all,
      getItem: async (k) => {
        if (k === all[1]) throw Error("do not transmit this");
        if (k === all[2]) return undefined;
        if (k === all[3]) return false;
        if (k === all[4]) return "";
        return raw;
      },
    },
    { name: "Prefs" },
  );
  const [s] = (
    await read("storage", {
      source: "Prefs",
      path: [],
      format: "raw",
      offset: 0,
    })
  ).stores;
  assert.equal(s?.root.size, 5);
  assert.equal(field(s, all[0]).value, raw);
  for (const name of all.slice(1, 3))
    assert.equal(field(s, name).unavailable, true);
  assert.equal(field(s, all[3]).value, false);
  assert.equal(field(s, all[4]).value, "");
  assert.doesNotMatch(JSON.stringify(s), /do not transmit/);
  const [auto] = (await read("storage")).stores;
  assert.equal(field(auto, all[0]).value, raw);
  const [decoded] = (
    await read("storage", { source: "Prefs", path: [], format: "json" })
  ).stores;
  assert.equal(field(decoded, all[0], "data", "name").value, "sample");
});
