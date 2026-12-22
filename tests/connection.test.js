"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function device(extra = {}) {
  return {
    key: "demo-key",
    id: "demo-run",
    source: "rn",
    device: "Phone",
    build: "Demo 1",
    revision: 0,
    active: true,
    capture: { app: "selected", mode: "light" },
    ...extra,
  };
}
const plan = { app: "selected" };
const read = (file) => fs.readFileSync("src/ui/" + file + ".js", "utf8");
const escape = (s) =>
  String(s).replaceAll("<", "&lt;").replaceAll('"', "&quot;");

function mount(language = "en") {
  const calls = [];
  const dialog = { open: true };
  const root = {
    writes: 0,
    set innerHTML(text) {
      this.writes++;
      this.text = text;
    },
  };
  let chosen = null;
  const context = {
    document: { documentElement: {} },
    navigator: { language },
    window: {},
    location: { port: "38217" },
    devices: [],
    online: true,
    deviceName: (d) => d.device,
    esc: escape,
    visible: () => true,
    homeScreen: () => "sessions",
    $: () => dialog,
    toast: (text) => calls.push(text),
    currentDevice: () => chosen,
    chooseDevice: async (key, to) => {
      chosen = context.devices.find((d) => d.key === key);
      dialog.open = false;
      calls.push(["choose", key, to]);
    },
    capturePanel: { open: () => calls.push(["record", chosen.id]) },
  };
  const panel = vm.runInNewContext(
    [read("i18n"), read("connection"), "connectionPanel"].join("\n"),
    context,
  );
  return {
    dialog,
    context,
    root,
    calls,
    render: (project = plan, optional = false) => {
      panel.sync(root, project, optional);
      return root.text;
    },
    follow: (connection = "record") =>
      panel.follow({ connection, device: "demo-key", session: "demo-run" }),
  };
}

test("only live events from the selected project confirm a recording in all three languages", () => {
  for (const [lang, receipt] of [
    ["en", "Events received"],
    ["ru", "События получены"],
    ["de", "Ereignisse empfangen"],
  ]) {
    const { context, render, root } = mount(lang);
    const wrong = device({
      device: "Other",
      capture: { app: "other", mode: "profile" },
      revision: 18,
    });
    context.devices = [wrong, device({ source: "android", revision: 25 })];
    const waiting = render();
    assert.match(waiting, /data-progress="waiting"/);
    assert.match(waiting, /__DEV__/);
    assert.match(waiting, /127.0.0.1:38217/);
    assert(!waiting.includes(receipt));
    const d = device();
    context.devices.push(d);
    const live = render();
    assert.match(live, /data-progress="connected"/);
    assert.match(live, /data-connection="record"/);
    assert.doesNotMatch(live, /data-connection="open"|Other/);
    assert(!live.includes(receipt));
    d.revision = 1;
    const confirmed = render();
    assert.match(confirmed, /data-progress="recorded"/);
    assert.match(confirmed, /data-connection="open"/);
    assert(confirmed.includes(receipt));
    assert(!confirmed.includes("Other"));
    d.revision = 990;
    assert.equal(render(), confirmed);
    assert.equal(root.writes, 3);
    d.active = false;
    const lost = render();
    assert.match(lost, /data-progress="disconnected"/);
    assert(!lost.includes(receipt));
    assert(!lost.includes("data-connection"));
    context.online = false;
    assert.match(render(), /data-progress="offline"/);
    context.online = true;
    d.active = true;
    d.id = "second";
    d.revision = 0;
    assert(!render().includes(receipt));
  }
});

test("existing projects and older agents show their own app and available actions", () => {
  const { context, render } = mount();
  assert.equal(render(null, true), "");
  context.devices = [
    device({
      device: "<sample>",
      build: '"old"',
      key: '"><img',
      capture: null,
      revision: 8,
    }),
  ];
  const old = render(null, true);
  assert.match(old, /Connected apps/);
  assert(!old.includes("<sample>"));
  assert(!old.includes("<img"));
  assert.match(old, /&quot;old&quot;/);
  assert.match(old, /compatible local development agent/);
  assert.match(old, /data-connection="open"/);
  assert(!old.includes('data-connection="record"'));
  context.devices.push(
    device({ capture: { app: "selected", mode: "inspect", pending: true } }),
  );
  const html = render(null);
  assert.match(html, /Waiting for the agent/);
  assert.match(html, /Inspect/);
  assert.equal(html.match(/data-connection="record"/g).length, 1);
});

test("Recording follows the clicked session even when the overview is hidden", async () => {
  for (const [fallback, to] of [
    [false, "timeline"],
    [true, "sessions"],
  ]) {
    const { context, follow, calls } = mount();
    context.visible = (key) => !fallback && key === "timeline";
    context.devices = [device({ key: "unrelated", id: "wrong" }), device()];
    await follow();
    assert.deepEqual(calls, [
      ["choose", "demo-key", to],
      ["record", "demo-run"],
    ]);
    await follow("open");
    assert.deepEqual(calls.at(-1), ["choose", "demo-key", to]);
  }
});

test("a replacement session, navigation away or disconnection cannot open the wrong editor", async () => {
  for (const state of ["already gone", "changed", "offline", "modal"]) {
    const { context, dialog, calls, follow } = mount();
    const d = device();
    context.devices = [d];
    if (state === "already gone") d.id = "changed";
    const pending = follow();
    if (state === "changed") d.id = "reloaded";
    if (state === "offline") context.online = false;
    if (state === "modal") dialog.open = true;
    await pending;
    assert(!calls.some((call) => Array.isArray(call) && call[0] === "record"));
    if (state !== "modal") assert.match(calls.at(-1), /session changed/);
    if (state === "already gone") assert.equal(calls.length, 1);
  }
});

test("a delayed recording response never replaces a newer dialog", async () => {
  const modal = { firstElementChild: {}, open: false };
  const request = Promise.withResolvers();
  const context = {
    online: true,
    autoSelect: true,
    currentDevice: () => device(),
    get: () => request.promise,
    $: () => modal,
    dialog: () => assert.fail("Unexpected editor"),
    captureSchema: require("../agent/capture"),
  };
  const capture = vm.runInNewContext(
    read("capture") + "\ncapturePanel",
    context,
  );
  const open = capture.open();
  modal.firstElementChild = {};
  modal.open = true;
  request.resolve({});
  await open;
});

test("a loss marker still permits opening the live State tree without confirming a recording", async () => {
  for (const [lang, loss, label] of [
    ["en", "Only skipped events reported", "Open State"],
    ["ru", "Только отчёт о пропусках", "Открыть состояние"],
    ["de", "Nur ausgelassene Ereignisse gemeldet", "Zustand öffnen"],
  ]) {
    const { context, render, follow, calls } = mount(lang);
    const d = device({
      capture: { app: "selected", mode: "light", enabled: ["liveState"] },
      hasEvents: false,
    });
    context.devices = [d];
    context.nativeDebugger = () => {};
    assert.ok(render().includes(label));
    d.revision = 7;
    const html = render();
    assert.ok(html.includes(loss));
    assert.match(html, /data-progress="skipped"/);
    assert.match(html, /data-connection="state"/);
    assert.doesNotMatch(html, /data-connection="open"/);
    await follow("state");
    assert.deepEqual(calls.at(-1), ["choose", "demo-key", "state"]);
    d.hasEvents = true;
    assert.match(render(), /data-progress="recorded"/);
    assert.doesNotMatch(render(), /data-connection="state"/);
  }
});

test("opening State respects the selected session, active sources and desktop visibility", async () => {
  for (const reason of ["web", "hidden", "pending", "disabled", "replaced"]) {
    const { context, render, follow, calls } = mount();
    const d = device({
      capture: { app: "selected", mode: "light", enabled: ["liveState"] },
    });
    context.devices = [d];
    context.nativeDebugger = () => {};
    assert.match(render(), /data-connection="state"/);
    if (reason === "web") context.nativeDebugger = undefined;
    if (reason === "hidden") context.visible = (key) => key !== "state";
    if (reason === "pending") d.capture.pending = true;
    if (reason === "disabled") d.capture.enabled = [];
    if (reason === "replaced") d.id = "new";
    if (reason !== "replaced")
      assert.doesNotMatch(render(), /data-connection="state"/);
    await follow("state");
    assert.ok(!calls.some(Array.isArray));
  }
});
