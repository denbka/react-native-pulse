"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { preview } = require("./preview-fixture");

for (const area of ["keychain", "keystore"])
  test(
    area + " reads only the selected app entry, without observation or history",
    async (t) => {
      const { agent, read, history } = preview(t, { mode: "inspect" });
      const calls = [];
      const data = new Map([
        ["demo.key-λ", "demo-one"],
        ["other", "demo-two"],
        ["empty", ""],
      ]);
      const store = {
        async getAllKeys() {
          calls.push("list");
          return [...data.keys()];
        },
        async getItem(key) {
          calls.push(key);
          return data.get(key);
        },
        async setItem(key, value) {
          data.set(key, value);
        },
      };
      const get = store.getItem;
      const off = agent.storage(store, {
        area,
        browse: true,
        name: "Demo",
        values: true,
      });
      const select = (key, listing) =>
        read(area, { source: "Demo", path: [key], offset: 0, listing });
      assert.deepEqual((await select("other", 1)).stores, []);
      assert.deepEqual(calls, []);
      const list = await read(area);
      const [source] = list.stores;
      assert.equal(source.browse, true);
      assert.ok(Number.isSafeInteger(source.listing));
      assert.deepEqual(
        source.root.children.map(([k]) => k),
        [...data.keys()],
      );
      assert.doesNotMatch(JSON.stringify(list), /demo-one|demo-two/);
      assert.deepEqual(calls, ["list"]);
      const { listing } = source;
      assert.deepEqual((await select("other", undefined)).stores, []);
      assert.deepEqual((await select("unlisted", listing)).stores, []);
      assert.deepEqual(
        (await read(area, { source: "Demo", path: ["other", "x"], listing }))
          .stores,
        [],
      );
      assert.deepEqual(calls, ["list"]);
      const first = await select("demo.key-λ", listing);
      assert.equal(first.stores[0].root.value, "demo-one");
      assert.doesNotMatch(JSON.stringify(first), /demo-two/);
      assert.deepEqual(calls, ["list", "list", "demo.key-λ"]);
      assert.equal((await select("empty", listing)).stores[0].root.value, "");
      data.delete("other");
      assert.deepEqual((await select("other", listing)).stores, []);
      assert.equal(calls.filter((k) => k === "other").length, 0);
      const newList = await read(area);
      assert.notEqual(newList.stores[0].listing, listing);
      assert.deepEqual((await select("demo.key-λ", listing)).stores, []);
      assert.equal(calls.filter((k) => k === "demo.key-λ").length, 1);
      await store.setItem("demo.key-λ", "changed-by-app");
      assert.equal(await store.getItem("demo.key-λ"), "changed-by-app");
      assert.doesNotMatch(JSON.stringify(await read(area)), /changed-by-app/);
      await agent.flush();
      const events = history
        .flatMap((s) => JSON.parse(s).events)
        .filter((e) => e.type === "storage");
      assert.deepEqual(
        events.map((e) => e.operation),
        ["setItem", "getItem"],
      );
      for (const event of events) {
        assert.equal(event.key, null);
        assert.equal(event.value, null);
      }
      assert.doesNotMatch(
        history.join(""),
        /demo\.key|changed-by-app|demo-one|demo-two|other/,
      );
      off();
      assert.equal(store.getItem, get);
      assert.deepEqual((await read(area)).stores, []);
    },
  );

test("secure filters limit the active page and locked stores fail without value reads", async (t) => {
  const { agent, read } = preview(t);
  let locked = false,
    calls = 0;
  const keys = Array.from({ length: 400 }, (_, i) => "Item-" + i);
  const store = Object.freeze({
    async getAllKeys() {
      if (locked) throw Error("lock-private-message");
      return keys;
    },
    async getItemAsync(key) {
      calls++;
      if (key === "Item-39") throw Error("app-private-error");
      return "chosen";
    },
  });
  agent.observeStorage(store, {
    name: "Settings",
    area: "keychain",
    browse: true,
  });
  const list = (await read("keychain")).stores[0];
  assert.equal(list.root.next, 128);
  const get = (entry, key) =>
    read("keychain", {
      source: "Settings",
      path: [key],
      listing: entry.listing,
    });
  assert.deepEqual((await get(list, "Item-399")).stores, []);
  const filtered = (
    await read("keychain", {
      source: "Settings",
      keyFilter: "item-39",
      path: [],
    })
  ).stores[0];
  assert.equal(filtered.root.size, 11);
  assert.deepEqual((await get(filtered, "Item-5")).stores, []);
  assert.equal(calls, 0);
  assert.equal(
    (await get(filtered, "Item-399")).stores[0].root.value,
    "chosen",
  );
  const failed = await get(filtered, "Item-39");
  assert.equal(failed.stores[0].unavailable, true);
  assert.doesNotMatch(JSON.stringify(failed), /app-private-error|chosen/);
  locked = true;
  const denied = await get(filtered, "Item-399");
  assert.equal(denied.stores[0].unavailable, true);
  assert.doesNotMatch(JSON.stringify(denied), /lock-private-message|chosen/);
  assert.equal(calls, 2);
  assert.deepEqual((await read("keystore")).stores, []);
});

for (const flags of [
  { dangerAccess: false },
  { secureStorage: false },
  { endpoint: "https://example.test" },
])
  test("secure browse respects " + Object.keys(flags)[0], async (t) => {
    const { agent, read } = preview(t, flags);
    let calls = 0;
    agent.storage(
      {
        getAllKeys: () => {
          calls++;
          return ["test"];
        },
        getItem: () => calls++,
      },
      { name: "Test", area: "keystore", browse: true },
    );
    await read("keystore");
    await read("keystore", { source: "Test", listing: 1, path: ["test"] });
    assert.equal(calls, 0);
  });

test("removing a secure adapter during a pending availability check cancels the value read", async (t) => {
  const { agent, read } = preview(t);
  let resolve,
    calls = 0,
    n = 0;
  const off = agent.storage(
    {
      getAllKeys: () =>
        n++
          ? new Promise((r) => {
              resolve = r;
            })
          : ["selected"],
      getItem: () => {
        calls++;
        return "must not run";
      },
    },
    { area: "secure", name: "App", browse: true },
  );
  const list = (await read("keystore")).stores[0];
  const pending = read("keystore", {
    source: "App",
    path: ["selected"],
    listing: list.listing,
  });
  await new Promise((r) => setImmediate(r));
  off();
  resolve(["selected"]);
  await pending;
  assert.equal(calls, 0);
});
