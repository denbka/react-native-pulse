"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function open(language, reply) {
  const calls = [],
    dialog = { open: true },
    button = {
      setAttribute(name, value) {
        this[name] = value;
      },
    },
    status = {};
  const root = {
    isConnected: true,
    querySelector: (q) => (q === "#androidStatus" ? status : button),
    getAttribute(name) {
      return this[name];
    },
    setAttribute(name, value) {
      this[name] = value;
    },
  };
  const ctx = {
    $: (q) => (q === "#dialog" ? dialog : root),
    location: { port: "42703" },
    document: { documentElement: {} },
    navigator: { language },
    window: {},
    code: (s) => s,
    esc: (s) => String(s).replaceAll("<", "&lt;").replaceAll('"', "&quot;"),
    nativeDebugger:
      reply &&
      (async (command, { request }) => {
        assert.equal(command, "android_port");
        calls.push({ ...request });
        return reply(request);
      }),
  };
  const ui = vm.runInNewContext(
    ["i18n", "android"]
      .map((name) => fs.readFileSync("src/ui/" + name + ".js", "utf8"))
      .join("\n") + "\nandroidPort",
    ctx,
  );
  return {
    calls,
    dialog,
    root,
    button,
    status,
    html: ui.panel(),
    list: () => ui.click({ android: "list" }),
    connect: () =>
      ui.click({
        android: "connect",
        revision: "11",
        transport: "6",
        serial: "ignored",
        port: "8081",
      }),
  };
}

const response = (...states) => ({
  port: 42703,
  revision: 11,
  devices: states.map((status, i) => ({
    model: 'Pixel <test>"',
    serial: "private",
    transport: 6 + i,
    status,
  })),
});

test("checking Android is opt-in and connects only the requested transport in every language", async () => {
  for (const [language, action] of [
    ["en", "Forward port"],
    ["ru", "Пробросить порт"],
    ["de", "Port weiterleiten"],
  ]) {
    const view = open(language, ({ op }) =>
      response(
        op === "list" ? "free" : "ready",
        "conflict",
        "offline",
        "unauthorized",
        "unsupported",
        "unverified",
        "unavailable",
      ),
    );
    assert(view.html.includes('data-android="list"'));
    assert(view.html.includes("adb reverse --no-rebind tcp:42703 tcp:42703"));
    assert.equal(view.calls.length, 0);
    await view.list();
    const first = view.status.innerHTML;
    assert.equal(first.match(/data-android="connect"/g)?.length, 1);
    assert(first.includes(action));
    assert(first.includes('data-transport="6" data-revision="11"'));
    assert(!first.includes("private"));
    assert(!first.includes("<test>"));
    assert(first.includes("&lt;test>&quot; · #6"));
    assert(first.includes("adb reverse --list"));
    await view.connect();
    assert.deepEqual(view.calls, [
      { op: "list" },
      { op: "connect", revision: 11, transport: 6 },
    ]);
    assert.match(view.status.innerHTML, /data-state="ready"/);
    assert.doesNotMatch(
      view.status.innerHTML,
      /data-android="connect"|data-device|undefined/,
    );
    assert.equal(view.button.disabled, false);
    assert.equal(view.root["aria-busy"], "false");
  }
});

test("a missing ADB installation, stale list or timeout offers a retry without exposing raw output", async () => {
  for (const [reason, advice] of [
    ["missing", "Platform-Tools"],
    ["stale", "list changed"],
    ["timeout", "timed out"],
    ["busy", "in progress"],
    ["unavailable", "adb devices -l"],
    ["<secret>", "USB permissions"],
  ]) {
    let error = true;
    const view = open("en", () => {
      if (error) throw reason;
      return response();
    });
    await view.list();
    assert(view.status.textContent.includes(advice));
    assert(!view.status.textContent.includes("<secret>"));
    assert.equal(view.button.disabled, false);
    error = false;
    await view.list();
    assert(view.status.innerHTML.includes("Start an emulator"));
    assert(!view.status.innerHTML.includes("data-android"));
  }
});

test("double clicks and replies after closing or replacing the dialog have no effect", async () => {
  for (const closed of [true, false]) {
    const answer = Promise.withResolvers();
    const view = open("en", () => answer.promise);
    const pending = view.list();
    await view.list();
    assert.equal(view.calls.length, 1);
    assert.equal(view.button.disabled, true);
    if (closed) view.dialog.open = false;
    else view.root.isConnected = false;
    answer.resolve(response("free"));
    await pending;
    assert.equal(view.status.innerHTML, undefined);
  }
});

test("the browser inspector keeps a copyable command and never requests native access", async () => {
  const view = open("en");
  assert.doesNotMatch(view.html, /data-android/);
  assert.match(view.html, /adb reverse --no-rebind tcp:42703 tcp:42703/);
  await view.list();
  assert.equal(view.calls.length, 0);
});
