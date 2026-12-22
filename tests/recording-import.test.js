"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const vm = require("node:vm");
const fs = require("node:fs");
const capture = require("../agent/capture");

const source = (key = "one", app = "demo") => ({
  key,
  id: "session-" + key,
  device: "<phone>" + key,
  build: '"Test"',
  active: true,
  source: "rn",
  capture: { app, revision: 7, mode: "inspect", pending: false },
});
const response = () => ({
  revision: 7,
  remember: true,
  profile: {
    ...capture.preset("inspect"),
    components: ["App", "*Screen"],
    excludeUrls: ["/dev"],
    statePaths: ["Shop.count"],
  },
  status: {
    app: "demo",
    applied: 7,
    mode: "inspect",
    enabled: ["network", "renders"],
    mocks: true,
    locked: ["bodies"],
  },
});

function mount({
  language = "en",
  reply = response,
  target = source("self"),
} = {}) {
  const calls = [],
    toasts = [],
    drafts = [];
  const dialog = { open: true };
  const rows = {
    set innerHTML(text) {
      this.text = text;
      this.buttons = Array.from(text.matchAll(/<button /g), () => ({}));
    },
    querySelectorAll() {
      return this.buttons;
    },
  };
  const details = { open: false, querySelector: () => rows };
  const form = { isConnected: true, querySelector: () => details };
  const context = {
    devices: [target],
    blocked: false,
    draft: "first",
    navigator: { language },
    window: {},
    document: { documentElement: {} },
    $: () => dialog,
    deviceName: (d) => d.device,
    icon: () => "",
    esc: (s) => s.replaceAll("<", "&lt;").replaceAll('"', "&quot;"),
    toast: (msg) => toasts.push(msg),
    get: async (...args) => {
      calls.push(args);
      return reply();
    },
  };
  const panel = vm.runInNewContext(
    ["i18n", "recording-import"]
      .map((file) => fs.readFileSync("src/ui/" + file + ".js", "utf8"))
      .join("\n") + "\nrecordingImport",
    context,
  );
  const control = panel.mount(form, target, {
    snapshot: () => context.draft,
    blocked: () => context.blocked,
    preview: (profile) => {
      if (!capture.valid(profile)) throw Error();
      drafts.push(structuredClone(profile));
    },
  });
  const sync = (...list) => {
    context.devices = [target, ...list];
    control.sync();
  };
  return {
    calls,
    toasts,
    drafts,
    details,
    dialog,
    form,
    rows,
    context,
    control,
    sync,
    html: panel.panel(),
    click: (index = 0) => rows.buttons[index].onclick(),
  };
}

test("only other active agents for this project appear, with no background requests", () => {
  for (const target of [source("self"), source("self", null)]) {
    const { calls, details, rows, sync } = mount({ target });
    sync(
      source("one", "wrong"),
      { ...source("two"), active: false },
      { ...source("three"), source: "custom" },
      { ...source("four"), capture: null },
      { ...target, key: "other" },
      { ...target, id: "reloaded" },
    );
    assert.equal(details.hidden, true);
    assert.equal(rows.buttons.length, 0);
    sync(source("new", target.capture.app));
    assert.equal(details.hidden, !target.capture.app);
    assert.deepEqual(calls, []);
    sync();
    assert.equal(details.hidden, true);
  }
});

test("copies only confirmed switches and desktop filters to a draft in all three languages", async () => {
  for (const [language, label] of [
    ["en", "Copy from another device"],
    ["ru", "Скопировать с другого устройства"],
    ["de", "Von einem anderen Gerät kopieren"],
  ]) {
    const { calls, drafts, details, rows, sync, html, click } = mount({
      language,
    });
    assert(html.includes(label));
    sync(source("one"), source("two"));
    assert.equal(rows.buttons.length, 2);
    assert(rows.text.includes("&lt;phone>two"));
    assert(!rows.text.includes("<phone>"));
    details.open = true;
    await click(1);
    assert.deepEqual(calls, [["/capture/session-two"]]);
    assert.deepEqual(drafts, [
      {
        mode: "inspect",
        enabled: ["network", "renders"],
        components: ["App", "*Screen"],
        excludeUrls: ["/dev"],
        statePaths: ["Shop.count"],
      },
    ]);
    assert.equal(details.open, false);
  }
});

test("a device using local defaults supplies no desktop filters or extra permissions", async () => {
  const { sync, click, drafts } = mount({
    reply: () => ({ ...response(), profile: null }),
  });
  sync(source());
  await click();
  assert.deepEqual(drafts, [
    {
      mode: "inspect",
      enabled: ["network", "renders"],
      components: [],
      excludeUrls: [],
      statePaths: [],
    },
  ]);
});

test("pending, replaced or disconnected sources cannot replace a draft", async () => {
  for (const reason of [
    "pending",
    "replaced",
    "gone",
    "changed",
    "unconfirmed",
    "other app",
    "malformed",
    "failed",
  ]) {
    const answer = Promise.withResolvers();
    const { sync, click, drafts, rows, calls, toasts } = mount({
      reply: () => answer.promise,
    });
    const d = source();
    if (reason === "pending") d.capture.pending = true;
    sync(d);
    const action = click();
    const data = response();
    if (reason === "pending") {
      assert.match(rows.text, /disabled/);
      assert.equal(calls.length, 0);
    }
    if (reason === "replaced") sync({ ...d, id: "new-session" });
    if (reason === "gone") sync();
    if (reason === "changed") data.revision++;
    if (reason === "unconfirmed") data.status.applied--;
    if (reason === "other app") data.status.app = "different";
    if (reason === "malformed") data.profile.components = [""];
    if (reason === "failed") answer.reject(Error("private message"));
    else answer.resolve(data);
    await action;
    assert.deepEqual(drafts, [], reason);
    assert.match(toasts[0], /Could not copy/);
  }
});

test("a delayed copy respects newer edits, file imports, target changes and closed dialogs", async () => {
  for (const reason of ["edits", "file", "target", "closed", "unmounted"]) {
    const answer = Promise.withResolvers();
    const view = mount({ reply: () => answer.promise });
    view.sync(source());
    const action = view.click();
    if (reason === "edits") view.context.draft = "edited";
    if (reason === "target") view.context.blocked = true;
    if (reason === "file")
      await view.control.read(async () => capture.preset("light"), "error");
    if (reason === "closed") view.dialog.open = false;
    if (reason === "unmounted") view.form.isConnected = false;
    answer.resolve(response());
    await action;
    assert.deepEqual(
      view.drafts,
      reason === "file" ? [capture.preset("light")] : [],
    );
    if (reason === "edits") assert.match(view.toasts[0], /edits were kept/);
  }
});
