"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { mount, standalone, turn } = require("./live-fixture");

test("ordinary storage opens with the original text, without quotes, parsing or masks", async (t) => {
  const { agent, read } = await standalone(t, {}, "storage");
  const text = '  {"message":"<test> & original","n":1}\n';
  agent.storage(
    { getAllKeys: () => ["item"], getString: () => text },
    { name: "Store" },
  );
  agent.inspectStorage("Snapshot", () => ({
    key: "verbatim",
    empty: "",
    flag: false,
  }));
  const first = await read();
  const decoded = await read([], {
    source: "Store",
    path: ["item"],
    format: "json",
  });
  const ui = await mount(
    "en",
    ({ target }) => (target?.format === "json" ? decoded : first),
    "storage",
  );
  assert.doesNotMatch(ui.html(), /\*{8}|<test>|data-branch/);
  assert.match(
    ui.html(),
    /  \{&quot;message&quot;:&quot;&lt;test> &amp; original&quot;,&quot;n&quot;:1\}\n<\/code>/,
  );
  assert.match(ui.html(), />verbatim<\/code>/);
  assert.match(ui.html(), /value="json"/);
  assert.doesNotMatch(ui.html(), /data-live="mask"|data-leaf/);
  assert.match(ui.html(), />empty<\/span><code><\/code>/);
  ui.blur();
  ui.click({ live: "refresh" });
  await turn();
  assert.match(ui.html(), />verbatim<\/code>/);
  ui.change({ format: "0" }, "json");
  await turn();
  assert.match(ui.html(), />message<\/span>/);
  assert.match(ui.html(), />1<\/code>/);
  ui.click({ live: "back" });
  await turn();
  assert.match(ui.html(), />verbatim<\/code>/);
});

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
  agent.inspectStorage("Snapshot", () => ({ key: "snapshot-value" }));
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
    assert.match(panel.html(), /snapshot-value/);
    assert.doesNotMatch(panel.html(), /value-152|<v2>|\*{8}/);
    assert.match(panel.html(), /data-live-store/);
    assert.doesNotMatch(panel.html(), /data-live="mask"|data-leaf/);
    panel.blur();
    assert.match(panel.html(), /second-library/);
    panel.search("sample-theme");
    assert.match(panel.html(), /persist:settings/);
    assert.doesNotMatch(panel.html(), /second-library/);
    panel.search("");
    panel.submit({ find: "0" }, "ID.152");
    await turn();
    assert.deepEqual(JSON.parse(JSON.stringify(requests.at(-1))), target);
    assert.match(panel.html(), /value-152/);
    assert.doesNotMatch(
      panel.html(),
      /sample-theme|second-library|snapshot-value/,
    );
    panel.change({ liveStore: "" }, "1");
    await turn();
    assert.equal(requests.at(-1).source, 'Cache "<v2>"');
    assert.match(panel.html(), /second-library/);
    assert.doesNotMatch(panel.html(), /value-152|snapshot-value/);
    panel.change({ liveStore: "" }, "");
    await turn();
    assert.match(panel.html(), /sample-theme/);
    assert.match(panel.html(), /snapshot-value/);
  }
});

for (const area of ["keychain", "keystore"])
  test(
    area + " keeps observed strings verbatim behind an explicit action",
    async (t) => {
      const { agent, read } = await standalone(t, {}, area);
      const value = '  {"demo":true,"text":"<sample>"}  ';
      const lib = agent.observeStorage(
        { getItem: () => value, setItem() {} },
        { area, name: "Demo" },
      );
      lib.getItem("test");
      const initial = await read();
      assert.equal(initial.stores[0].root.children[0][1].value, value);
      lib.setItem("test", "replacement");
      const updated = await read();
      for (const lang of ["en", "ru", "de"]) {
        let data = initial;
        const ui = await mount(lang, () => data, area);
        assert.doesNotMatch(ui.html(), /\*{8}|data-live="mask"|&lt;sample/);
        assert.match(ui.html(), /data-leaf="0" aria-pressed="false"/);
        ui.click({ leaf: "0" });
        assert.match(
          ui.html(),
          /<code>  \{&quot;demo&quot;:true,&quot;text&quot;:&quot;&lt;sample>&quot;\}  <\/code>/,
        );
        ui.blur();
        assert.doesNotMatch(ui.html(), /\*{8}|&lt;sample/);
        ui.click({ leaf: "0" });
        data = updated;
        ui.click({ live: "refresh" });
        await turn();
        assert.doesNotMatch(ui.html(), /replacement|&lt;sample|\*{8}/);
      }
    },
  );

for (const area of ["keychain", "keystore"])
  test(
    area +
      " live view reveals only the selected entry and drops replies after blur or a refresh",
    async (t) => {
      const { agent, read } = await standalone(t, {}, area);
      const keys = ["app.key-α", "item2"];
      let calls = 0;
      agent.storage(
        {
          getAllKeys: () => keys,
          getItem: (key) => {
            calls++;
            return key === "item2" ? "second-demo" : "<first-demo>";
          },
        },
        { name: "Settings", area, browse: true },
      );
      const first = await read();
      const { listing } = first.stores[0];
      const entry = (k) =>
        read([], { source: "Settings", listing, path: [k], offset: 0 });
      assert.equal(calls, 0);
      const firstValue = await entry(keys[0]);
      const second = await entry(keys[1]);
      assert.equal(calls, 2);
      for (const locale of ["en", "ru", "de"]) {
        let late;
        const requested = [];
        const ui = await mount(
          locale,
          ({ target }) => {
            if (!target) return first;
            requested.push(target);
            if (requested.length === 1)
              return new Promise((r) => {
                late = r;
              });
            return target.path[0] === keys[0] ? firstValue : second;
          },
          area,
        );
        assert.match(ui.html(), /app.key-α/);
        assert.match(ui.html(), /data-entry="1"/);
        assert.doesNotMatch(
          ui.html(),
          /first-demo|second-demo|data-leaf|data-live="mask"|data-read-as|data-format/,
        );
        ui.click({ entry: "0" });
        assert.equal(requested[0].listing, listing);
        assert.equal(requested[0].path[0], keys[0]);
        ui.blur();
        late(firstValue);
        await turn();
        assert.doesNotMatch(ui.html(), /first-demo/);
        ui.click({ entry: "0" });
        await turn();
        assert.match(ui.html(), /&lt;first-demo/);
        assert.doesNotMatch(ui.html(), /<first-demo>|second-demo/);
        ui.click({ entry: "1" });
        await turn();
        assert.match(ui.html(), /second-demo/);
        assert.doesNotMatch(ui.html(), /first-demo/);
        ui.blur();
        assert.doesNotMatch(ui.html(), /first-demo|second-demo/);
        ui.click({ entry: "1" });
        await turn();
        ui.click({ entry: "1" });
        assert.doesNotMatch(ui.html(), /second-demo/);
        const count = requested.length;
        ui.click({ entry: "0" });
        await turn();
        ui.click({ live: "refresh" });
        await turn();
        assert.doesNotMatch(ui.html(), /first-demo|second-demo/);
        assert.equal(requested.length, count + 1);
      }
    },
  );

test("MMKV read formats apply to one key, preserve paging and restore the filtered list", async (t) => {
  const { agent, read } = await standalone(t, {}, "storage");
  const key = 'flag.<"1">';
  const raw = '{"test":"<demo>"}';
  const text = raw + " ".repeat(66000);
  agent.persist({
    getAllKeys: () => [key, "other"],
    getString: (name) => (name === key ? "" : text),
    getBoolean: () => false,
    getNumber: () => undefined,
  });
  const first = await read();
  const data = {};
  for (const [mode, name, offset = 0] of [
    ["boolean", key],
    ["number", key],
    ["string", "other"],
    ["string", "other", 65536],
  ]) {
    data[mode + offset] = await read([], {
      source: "MMKV",
      path: [name],
      format: mode,
      offset,
    });
  }
  for (const locale of ["en", "ru", "de"]) {
    const requests = [];
    const ui = await mount(
      locale,
      ({ target }) => {
        if (!target) return first;
        requests.push(JSON.parse(JSON.stringify(target)));
        return data[target.format + target.offset];
      },
      "storage",
    );
    assert.match(ui.html(), /data-format="0"/);
    assert.match(ui.html(), /&quot;&quot; .*false/);
    assert.doesNotMatch(ui.html(), /<"1">|<demo>/);
    assert.doesNotMatch(ui.html(), /data-live="mask"|data-leaf/);
    ui.search("flag");
    ui.change({ format: "0" }, "number");
    await turn();
    assert.deepEqual(requests.at(-1), {
      source: "MMKV",
      path: [key],
      format: "number",
      offset: 0,
    });
    assert.match(ui.html(), /data-format="0"/);
    ui.change({ format: "0" }, "boolean");
    await turn();
    assert.match(ui.html(), /<code>false<\/code>/);
    ui.click({ live: "back" });
    await turn();
    assert.match(ui.html(), /value="flag"/);
    assert.doesNotMatch(ui.html(), /&lt;demo/);
    ui.search("");
    ui.change({ format: "1" }, "string");
    await turn();
    assert.match(ui.html(), /&lt;demo/);
    assert.doesNotMatch(ui.html(), /<demo>|\\&quot;test/);
    ui.click({ page: "0" });
    await turn();
    assert.deepEqual(requests.at(-1), {
      source: "MMKV",
      path: ["other"],
      format: "string",
      offset: 65536,
    });
    assert.doesNotMatch(ui.html(), /demo/);
  }
});

test("choose one method for all matching keys, change one row and go back to that group", async (t) => {
  const { agent, read } = await standalone(t, {}, "storage");
  const keys = Array.from({ length: 132 }, (_, i) => "price." + i);
  agent.persist({
    getAllKeys: () => ["comment", ...keys],
    getString: (key) => (key === "comment" ? "no match" : "#"),
    getNumber: (key) =>
      key === "price.130" ? undefined : 1000 + Number(key.slice(6)),
  });
  const first = await read();
  const base = {
    source: "MMKV",
    path: [],
    offset: 0,
    format: "number",
    keyFilter: "PRICE.",
  };
  const page = await read([], base);
  const next = await read([], { ...base, offset: 128 });
  const change = {
    source: "MMKV",
    path: ["price.128"],
    offset: 0,
    format: "string",
  };
  const item = await read([], change);
  for (const locale of ["en", "ru", "de"]) {
    const requests = [];
    const ui = await mount(
      locale,
      ({ target }) => {
        if (!target) return first;
        requests.push(JSON.parse(JSON.stringify(target)));
        if (target.path.length) return item;
        return target.offset ? next : page;
      },
      "storage",
    );
    assert.match(ui.html(), /data-read-as/);
    ui.submit({ find: "0" }, "PRICE.", "number");
    await turn();
    assert.deepEqual(requests.at(-1), base);
    assert.match(ui.html(), /<code>1127<\/code>/);
    assert.doesNotMatch(ui.html(), /no match/);
    ui.click({ page: "0" });
    await turn();
    assert.deepEqual(requests.at(-1), { ...base, offset: 128 });
    assert.match(ui.html(), /<code>1128<\/code>/);
    assert.match(ui.html(), /<code>1131<\/code>/);
    assert.doesNotMatch(ui.html(), /\[unavailable\]/);
    assert.match(ui.html(), /value="number" selected/);
    ui.change({ format: "0" }, "string");
    await turn();
    assert.deepEqual(requests.at(-1), change);
    assert.match(ui.html(), /<code>#<\/code>/);
    ui.click({ live: "back" });
    await turn();
    assert.deepEqual(requests.at(-1), { ...base, offset: 128 });
    assert.match(ui.html(), /value="PRICE\."/);
    ui.click({ live: "root" });
    await turn();
    assert.match(ui.html(), /no match/);
    assert.doesNotMatch(ui.html(), /value="number" selected/);
  }
});

test("explicit JSON mode follows nested lists, continuations and index jumps", async (t) => {
  const { agent, read } = await standalone(t, {}, "storage");
  const values = Array.from({ length: 1100 }, (_, i) => "entry-" + i);
  const raw = JSON.stringify({ entries: values });
  agent.storage(
    { getAllKeys: () => ["item"], getString: () => raw },
    { name: "MMKV" },
  );
  const initial = await read();
  const key = { source: "MMKV", path: ["item"], format: "json", offset: 0 };
  const parsed = await read([], key);
  const continuation = { ...key, path: ["item", "entries"], offset: 1024 };
  const tail = await read([], continuation);
  const jump = { ...key, path: ["item", "entries", "1099"] };
  const chosen = await read([], jump);
  const calls = [];
  const ui = await mount(
    "en",
    ({ target }) => {
      if (!target) return initial;
      calls.push(JSON.parse(JSON.stringify(target)));
      return target.path.length === 1 ? parsed : target.offset ? tail : chosen;
    },
    "storage",
  );
  ui.change({ format: "0" }, "json");
  await turn();
  assert.deepEqual(calls.at(-1), key);
  assert.match(ui.html(), /data-index="0"/);
  ui.click({ page: "0" });
  await turn();
  assert.deepEqual(calls.at(-1), continuation);
  assert.match(ui.html(), /entry-1099/);
  ui.click({ live: "back" });
  await turn();
  ui.submit({ index: "0" }, "1099");
  await turn();
  assert.deepEqual(calls.at(-1), jump);
  assert.match(ui.html(), /entry-1099/);
});
