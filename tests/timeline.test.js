const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const script = fs.readFileSync("src/ui/inspect.js", "utf8");

function storage() {
  const items = new Map();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, String(value)),
  };
}

function timeline(localStorage, copyText) {
  const changes = [];
  const fields = [];
  const inspector = vm.runInNewContext(script + "\ninspector", {
    localStorage,
    document: {
      addEventListener(type, handler) {
        if (type === "change") changes.push(handler);
      },
      querySelectorAll: () => fields,
    },
    $: () => ({ close() {} }),
    source: () => "rn",
    capturePanel: { canMock: () => false },
    toast() {},
    copyText,
    tr: (key) => key,
    esc: (text) => text,
    titles: {},
    view: "timeline",
    sessionId: "test",
    logFilters: new Map(),
    filter: "",
    exclude: "",
    refreshLog() {},
    load() {},
    navigate() {},
  });
  for (const [, eventKind] of inspector
    .kindControls()
    .matchAll(/data-event-kind="([^"]+)"/g))
    fields.push({ dataset: { eventKind } });
  return {
    inspector,
    params: () => new URLSearchParams(inspector.filterBy()),
    change(dataset, checked, id) {
      for (const handler of changes)
        handler({ target: { dataset, checked, id } });
    },
  };
}

test("Copy cURL includes recorded headers and leaves Content-Length to curl", async () => {
  let command;
  const { inspector } = timeline(storage(), (text) => (command = text));
  inspector.networkTools({
    method: "POST",
    url: "https://example.test?token=demo",
    request: {
      headers: {
        Authorization: "Bearer demo",
        Cookie: "id=123",
        "X-Api-Key": "abc",
        "Content-Length": "999",
      },
      body: { tokenBalance: 42 },
    },
  });
  await inspector.click({ inspect: "curl" });
  assert.match(command, /-H 'Authorization: Bearer demo'/);
  assert.match(command, /-H 'Cookie: id=123'/);
  assert.match(command, /-H 'X-Api-Key: abc'/);
  assert.doesNotMatch(command, /content-length/i);
});

test("Timeline remembers event types and error sources across reloads and sessions", async () => {
  const local = storage();
  const page = timeline(local);
  page.change({ eventKind: "sample" }, false);
  page.change({ errorSource: "Local JS" }, false);

  const { inspector, params } = timeline(local);
  inspector.reset();
  assert.match(inspector.kindControls(), /data-event-kind="sample"\s*>/);
  assert.match(inspector.kindControls(), /data-event-kind="network" checked/);
  assert.doesNotMatch(inspector.kindControls(), /id="allKinds"[^>]*checked/);
  assert.match(
    inspector.renderLogFilters("timeline"),
    /data-error-source="Local JS"\s*>/,
  );
  assert.ok(!params().get("kind").split(",").includes("sample"));
  assert.equal(params().get("hide"), "Local JS");

  await inspector.click({ jump: "2500" });
  assert.equal(params().has("kind"), false);
  assert.equal(params().has("hide"), false);
  assert.equal(timeline(local).params().get("hide"), "Local JS");
  inspector.restoreTimelineFilters();
  assert.equal(params().get("hide"), "Local JS");
  assert.ok(!params().get("kind").split(",").includes("sample"));
  await inspector.click({ inspect: "reset" });
  assert.equal(timeline(local).params().size, 0);
});

test("Timeline remembers both states of All events independently of error sources", () => {
  const local = storage();
  const page = timeline(local);
  page.change({ errorSource: "Console" }, false);
  page.change({}, false, "allKinds");
  const none = timeline(local);
  assert.equal(none.params().get("kind"), "none");
  none.change({}, true, "allKinds");
  const all = timeline(local);
  assert.match(all.inspector.kindControls(), /id="allKinds"[^>]*checked/);
  assert.equal(all.params().has("kind"), false);
  assert.equal(all.params().get("hide"), "Console");
});

test("Timeline ignores invalid preferences and works without persistent storage", () => {
  for (const value of ["{", '{"kinds":["obsolete"],"errors":"Console"}']) {
    const page = timeline({ getItem: () => value });
    assert.equal(page.params().size, 0);
    assert.match(page.inspector.kindControls(), /id="allKinds"[^>]*checked/);
  }
  const page = timeline();
  page.change({ errorSource: "Native" }, false);
  page.inspector.reset();
  assert.equal(page.params().get("hide"), "Native");
});
