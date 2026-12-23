"use strict";

const assert = require("node:assert/strict");
const vm = require("node:vm");
const { mkdtemp, readFile, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { preset } = require("../agent/capture");
const serve = require("./serve");

const turn = () => new Promise((resolve) => setImmediate(resolve));

async function standalone(t, options = {}, area = "state") {
  const dir = await mkdtemp(join(tmpdir(), "pulse-slices-"));
  const server = await serve(dir);
  t.after(async () => {
    await server.stop();
    await rm(dir, { recursive: true, force: true });
  });
  const module = { exports: {} };
  const source = await (await fetch(server.address + "/pulse-rn.js")).text();
  let command,
    ticket = 0,
    snapshot;
  vm.runInNewContext(source, {
    __DEV__: true,
    module,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    fetch: async (url, params) => {
      if (url.endsWith("/preview")) snapshot = JSON.parse(params.body);
      const reply = command;
      return { ok: true, json: async () => reply || {} };
    },
  });
  const agent = module.exports.start({
    network: false,
    errors: false,
    samples: false,
    ...options,
  });
  t.after(() => agent.stop());
  await turn();
  return {
    agent,
    read: async (paths = [], target) => {
      const profile = { ...preset("light"), statePaths: paths };
      command = {
        capture: { revision: ++ticket, profile },
        preview: { area, ticket, target },
      };
      agent.mark("refresh");
      await agent.flush();
      await turn();
      assert.equal(snapshot.ticket, ticket);
      return snapshot.data;
    },
  };
}

async function mount(language, data, view = "state") {
  const script = await Promise.all(
    ["i18n", "entries", "persist", "live-window", "live"].map((file) =>
      readFile("src/ui/" + file + ".js", "utf8"),
    ),
  );
  const events = {};
  const tree = { scrollTop: 0 };
  let html,
    paints = 0;
  const node = {
    get innerHTML() {
      return html;
    },
    set innerHTML(next) {
      paints++;
      html = next;
    },
    querySelector: (s) => (s === ".liveTree" ? tree : null),
    replaceChildren() {},
  };
  const device = {
    id: "test",
    active: true,
    source: "rn",
    capture: { pending: false },
  };
  const panel = vm.runInNewContext([...script, "previewPanel"].join("\n"), {
    view,
    autoSelect: true,
    online: true,
    document: {
      documentElement: {},
      addEventListener() {},
      createElement: () => node,
    },
    window: {
      addEventListener(key, handler) {
        events[key] = handler;
      },
    },
    navigator: { language },
    nativeDebugger: async (action, options) =>
      structuredClone(typeof data === "function" ? await data(options) : data),
    guidance: () => "",
    empty: (s) => s,
    currentDevice: () => device,
    $: (selector) => (selector === "#livePreview" ? node : null),
    esc: (value) =>
      String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll('"', "&quot;"),
    icon: () => "",
  });
  panel.mount();
  await turn();
  return {
    html: () => node.innerHTML,
    paints: () => paints,
    blur: () => events.blur(),
    focus: () => events.focus(),
    change: (dataset, value) => node.onchange({ target: { dataset, value } }),
    submit: (dataset, value, format = "") =>
      node.onsubmit({
        preventDefault() {},
        target: {
          dataset,
          querySelector: (selector) =>
            selector === "[data-read-as]"
              ? { value: format }
              : {
                  value,
                  checkValidity: () => true,
                  valueAsNumber: Number(value),
                },
        },
      }),
    search: (value) => node.oninput({ target: { type: "search", value } }),
    click: (dataset) =>
      node.onclick({ target: { closest: () => ({ dataset }) } }),
  };
}

module.exports = { mount, standalone, turn };
