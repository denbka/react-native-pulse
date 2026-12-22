"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { mount, standalone, turn } = require("./live-fixture");

test("the installed inspector reads ordinary values and filters across a complete store in every language", async (t) => {
  const { agent, read } = await standalone(t, {}, "storage");
  const values = Array.from({ length: 153 }, (_, i) => [
    "id." + i,
    "value-" + i,
  ]);
  const mmkv = new Map([
    ["persist:settings", '{"theme":"{\\"name\\":\\"sample-theme\\"}"}'],
    ...values,
  ]);
  const calls = [];
  agent.persist({
    getAllKeys: () => [...mmkv.keys()],
    getString: (key) => {
      calls.push(key);
      return mmkv.get(key);
    },
  });
  agent.persist(new Map([["key", "second-library"]]), { name: 'Cache "<v2>"' });
  agent.inspectStorage("Snapshot", () => ({ key: "legacy-hidden" }));
  const first = await read();
  assert.equal(first.stores.length, 3);
  assert.equal(first.stores[0].root.next, 128);
  const target = { source: "MMKV", offset: 0, path: [], keyFilter: "ID.152" };
  calls.length = 0;
  const filtered = await read([], target);
  assert.deepEqual(calls, ["id.152"]);
  const second = await read([], {
    source: 'Cache "<v2>"',
    offset: 0,
    path: [],
  });
  for (const language of ["en", "ru", "de"]) {
    const requests = [];
    const panel = await mount(
      language,
      ({ target }) => {
        if (!target) return first;
        requests.push(target);
        return target.keyFilter ? filtered : second;
      },
      "storage",
    );
    assert.match(panel.html(), /sample-theme/);
    assert.match(panel.html(), /second-library/);
    assert.doesNotMatch(panel.html(), /legacy-hidden|value-152|<v2>/);
    assert.match(panel.html(), /data-live-store/);
    panel.click({ live: "mask" });
    assert.doesNotMatch(panel.html(), /sample-theme|second-library/);
    panel.click({ live: "mask" });
    panel.search("sample-theme");
    assert.match(panel.html(), /persist:settings/);
    assert.doesNotMatch(panel.html(), /second-library/);
    panel.search("");
    panel.submit({ find: "0" }, "ID.152");
    await turn();
    assert.deepEqual(JSON.parse(JSON.stringify(requests.at(-1))), target);
    assert.match(panel.html(), /value-152/);
    assert.doesNotMatch(panel.html(), /sample-theme|second-library/);
    panel.change({ liveStore: "" }, "1");
    await turn();
    assert.equal(requests.at(-1).source, 'Cache "<v2>"');
    assert.match(panel.html(), /second-library/);
    assert.doesNotMatch(panel.html(), /value-152|legacy-hidden/);
    panel.change({ liveStore: "" }, "");
    await turn();
    assert.match(panel.html(), /sample-theme/);
    assert.doesNotMatch(panel.html(), /legacy-hidden/);
  }
});
