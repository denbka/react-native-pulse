"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function mount(language, answer) {
  const calls = [],
    status = {};
  const root = {
    querySelectorAll: () => [],
    querySelector: () =>
      root.innerHTML?.includes('id="projectStatus"') ? status : null,
  };
  const dialog = {
    open: true,
    addEventListener(_, fn) {
      this.close = fn;
    },
    removeEventListener() {},
  };
  const context = {
    $: (s) => (s === "#dialog" ? dialog : s === "#projectSetup" ? root : {}),
    navigator: { language },
    document: { documentElement: {} },
    window: {},
    devices: [],
    online: true,
    location: { port: "4890" },
    deviceName: (d) => d.device,
    code: (s) => s,
    icon: () => "",
    esc: (s) => String(s).replaceAll("<", "&lt;").replaceAll('"', "&quot;"),
    nativeDebugger: async (name, { request }) => {
      assert.equal(name, "setup_project");
      calls.push({ ...request });
      return answer(request);
    },
  };
  const panel = vm.runInNewContext(
    ["i18n", "connection", "setup"]
      .map((name) => fs.readFileSync("src/ui/" + name + ".js", "utf8"))
      .join("\n") + "\nprojectSetup",
    context,
  );
  panel.mount();
  return {
    context,
    calls,
    status,
    root,
    dialog,
    panel,
    click: (project) =>
      root.onclick({ target: { closest: () => ({ dataset: { project } }) } }),
  };
}

const plan = {
  entry: "src/<index>.js",
  app: "project.demo",
  build: "<Demo>",
  port: 4890,
  files: ["index.js", "agent.js"],
  line: "if (__DEV__) require('./pulse-rn/index'); // Pulse RN",
  revision: 9,
};

test("preview requires an explicit action, passes only a revision and follows the right device in all three languages", async () => {
  for (const language of ["en", "ru", "de"]) {
    const labels = {
      en: "Install agent",
      ru: "Установить агент",
      de: "Agent installieren",
    };
    const { calls, root, click, context, panel, status } = mount(
      language,
      (request) =>
        request.op === "pick" ? plan : { ...plan, revision: undefined },
    );
    await click("pick");
    assert(root.innerHTML.includes(labels[language]));
    assert(root.innerHTML.includes("src/&lt;index>.js"));
    assert(!root.innerHTML.includes("<Demo>"));
    assert.deepEqual(calls, [{ op: "pick" }]);
    await click("install");
    assert.deepEqual(calls.at(-1), {
      op: "apply",
      revision: 9,
      action: "install",
    });
    const d = {
      active: true,
      key: "other",
      id: "session-a",
      source: "rn",
      device: "Phone",
      capture: { mode: "light", app: "different" },
    };
    context.devices.push(d);
    panel.sync();
    assert(!status.innerHTML.includes("data-device"));
    context.devices.push({
      ...d,
      key: "<selected>",
      capture: { mode: "light", app: plan.app },
    });
    panel.sync();
    assert(status.innerHTML.includes('data-device="&lt;selected>"'));
    assert(!status.innerHTML.includes("other"));
    context.online = false;
    panel.sync();
    assert(!status.innerHTML.includes("data-device"));
    panel.dispose();
  }
});

test("cancel, preview after navigation and double click never write a file", async () => {
  const ready = Promise.withResolvers();
  const { root, click, panel, calls } = mount("en", () => ready.promise);
  const action = click("pick");
  await click("pick");
  panel.dispose();
  ready.resolve(plan);
  await action;
  assert.equal(root.onclick, null);
  assert.deepEqual(calls, [{ op: "pick" }, { op: "cancel", revision: 9 }]);
  panel.mount();
  await click("pick");
  await click("cancel");
  assert.deepEqual(calls.at(-1), { op: "cancel", revision: 9 });
});

test("an existing project has a removal confirmation and a stale plan cannot be retried", async () => {
  const { root, calls, click } = mount("en", (request) => {
    if (request.op === "pick")
      return { ...plan, installed: true, updatable: true };
    throw "stale";
  });
  await click("pick");
  assert(!root.innerHTML.includes('data-project="install"'));
  assert(root.innerHTML.includes('data-project="update"'));
  await click("confirm");
  await click("keep");
  assert.deepEqual(calls, [{ op: "pick" }]);
  await click("confirm");
  await click("remove");
  assert.deepEqual(calls.at(-1), {
    op: "apply",
    revision: 9,
    action: "remove",
  });
  assert(root.innerHTML.includes("preview expired"));
  assert(!root.innerHTML.includes('data-project="remove"'));
});
test("an entry that imports the agent can update but has no uninstall action", async () => {
  const { root, click, calls } = mount("en", () => ({
    ...plan,
    installed: true,
    updatable: true,
    referenced: true,
  }));
  await click("pick");
  assert(root.innerHTML.includes("Remove other Pulse imports"));
  assert(!root.innerHTML.includes('data-project="confirm"'));
  await click("update");
  assert.deepEqual(calls.at(-1), {
    op: "apply",
    revision: 9,
    action: "update",
  });
});
