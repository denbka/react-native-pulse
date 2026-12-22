"use strict";

const { start } = require("../agent");

function preview(t, options = {}) {
  const previous = global.fetch,
    dev = global.__DEV__;
  global.__DEV__ = true;
  let request,
    ticket = 0;
  const history = [],
    responses = [],
    versions = new Set();
  global.fetch = async (url, params) => {
    versions.add(params.headers["X-Pulse-Inspect"]);
    if (url.includes("/presence")) return { ok: true };
    if (url.endsWith("/preview")) {
      responses.push(JSON.parse(params.body));
      return { ok: true };
    }
    if (params.body) history.push(params.body);
    return { ok: true, json: async () => ({ preview: request }) };
  };
  const agent = start({
    mode: "light",
    samples: false,
    errors: false,
    network: false,
    ...options,
  });
  t.after(async () => {
    await agent.stop();
    global.fetch = previous;
    if (dev === undefined) delete global.__DEV__;
    else global.__DEV__ = dev;
  });
  return {
    agent,
    history,
    versions,
    read: async (area, target) => {
      request = { area, ticket: ++ticket, target };
      agent.mark("refresh");
      await agent.flush();
      await new Promise((resolve) => setImmediate(resolve));
      return responses.find((x) => x.ticket === ticket)?.data;
    },
  };
}

function field(store, ...path) {
  return path.reduce(
    (node, key) => node.children.find(([name]) => name === key)[1],
    store.root,
  );
}

module.exports = { preview, field };
