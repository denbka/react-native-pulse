"use strict";

// Runs inside the RN Hermes shell. No app entry, native credentials, files or
// network requests are used. The timers and microtask queue belong to Hermes.
module.exports = async function exercise({ start }, platform) {
  function check(condition, message) {
    if (!condition) throw Error(message);
  }
  const turn = () => new Promise((resolve) => setImmediate(resolve));
  let ticket = 0,
    request,
    reply;
  const history = [];
  globalThis.fetch = async (url, options) => {
    if (url.endsWith("/preview")) reply = JSON.parse(options.body);
    if (url.endsWith("/events")) history.push(options.body);
    return { ok: true, json: async () => request || {} };
  };
  const pulse = start({ errors: false, network: false, samples: false });
  async function read(area, target, statePaths) {
    request = { preview: { ticket: ++ticket, area, target } };
    if (statePaths)
      request.capture = {
        revision: ticket,
        profile: {
          mode: "light",
          enabled: ["liveState", "liveStorage", "secureStorage"],
          components: [],
          excludeUrls: [],
          statePaths,
        },
      };
    pulse.mark("probe");
    await pulse.flush();
    await turn();
    request = null;
    check(reply?.ticket === ticket, "Missing reply for " + area);
    return reply.data.stores;
  }
  const state = {};
  const items = Array.from({ length: 3500 }, (_, i) => ({ id: i }));
  for (let i = 0; i < 33; i++)
    state["branch" + i] = {
      items,
      nested: { label: "demo-" + i, active: false },
    };
  pulse.redux({ getState: () => state });
  let probes = 0;
  pulse.persist({
    getAllKeys: () => [
      "persist:demo",
      ...Array.from({ length: 132 }, (_, i) => "price." + i),
    ],
    getString: (key) => {
      probes++;
      return key === "persist:demo" ? '{"cart":"{\\"count\\":2}"}' : "#";
    },
    getNumber: (key) => Number(key.slice(6)),
    getBuffer: () => new Uint8Array([0, 255, 1, 2]).buffer,
  });
  let reads = 0;
  pulse.storage(
    {
      getAllKeys: async () => ["fixture-key"],
      getItem: async () => {
        reads++;
        return "fixture-value";
      },
    },
    { area: "secure", name: "App", browse: true },
  );
  await turn();
  const [redux] = await read("state");
  check(redux.root.children.length === 33, "Incomplete state");
  for (const [index, [, node]] of redux.root.children.entries())
    check(
      node.children[0][1].children[0][1].children[0][1].value === 0 &&
        JSON.stringify(node).includes('"demo-' + index + '"'),
      "Missing slice value " + index,
    );
  const [next] = await read("state", {
    source: "Redux",
    path: ["branch0", "items"],
    offset: 3072,
  });
  check(
    next.root.children.at(-1)[1].children[0][1].value === 3499,
    "Array page",
  );
  const [one] = await read("state", undefined, ["Redux.branch17.**"]);
  check(
    one.root.children.length === 1 && JSON.stringify(one).includes("demo-17"),
    "Branch filter",
  );
  const [reset] = await read("state", undefined, []);
  check(reset.root.children.length === 33, "Clear branch filter");
  const [saved] = await read("storage");
  check(
    saved.root.children[0][1].value === '{"cart":"{\\"count\\":2}"}',
    "Original Redux Persist text",
  );
  const [decoded] = await read("storage", {
    source: "MMKV",
    path: ["persist:demo"],
    format: "json",
  });
  check(
    decoded.root.children[0][1].children[0][1].value === 2,
    "Redux Persist fields",
  );
  probes = 0;
  const [prices] = await read("storage", {
    source: "MMKV",
    path: [],
    offset: 128,
    keyFilter: "Price.",
    format: "number",
  });
  check(
    prices.root.children.length === 4 &&
      prices.root.children[3][1].value === 131 &&
      !probes,
    "Typed key page",
  );
  const [bytes] = await read("storage", {
    source: "MMKV",
    path: ["price.1"],
    format: "bytes",
  });
  check(bytes.root.children[1][1].value === 255, "Byte value");
  const area = platform === "ios" ? "keychain" : "keystore";
  const [list] = await read(area);
  check(list.listing > 0 && reads === 0, "Protected listing");
  const [item] = await read(area, {
    source: "App",
    path: ["fixture-key"],
    listing: list.listing,
  });
  check(
    item.root.value === "fixture-value" && reads === 1,
    "Protected selection",
  );
  await pulse.stop();
  check(
    !/fixture-key|fixture-value|demo-32|price\.131/.test(history.join("")),
    "Value in history",
  );
};
