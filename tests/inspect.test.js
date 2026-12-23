const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function healthPage(source = "rn", desktop = false) {
  const script = [
    "i18n",
    "virtual",
    "cpu",
    "inspect",
    "entries",
    "live",
    "capture",
    "integrations",
    "app",
  ]
    .map((file) => fs.readFileSync("src/ui/" + file + ".js", "utf8"))
    .join("\n");
  const context = vm.createContext({
    document: {
      documentElement: {},
      body: { classList: { remove() {} } },
      querySelector: () => ({ addEventListener() {}, close() {} }),
      addEventListener() {},
    },
    location: { hash: "#health" },
    window: {
      addEventListener() {},
      scrollTo() {},
      __TAURI_INTERNALS__: desktop ? { invoke() {} } : undefined,
    },
    navigator: { language: "ru" },
    sessionSource: source,
    ResizeObserver: class {
      observe() {}
    },
    fetch: () => new Promise(() => {}),
    setTimeout() {},
    clearTimeout() {},
  });
  vm.runInContext(script, context);
  return vm.runInContext(
    `
    sessionId = "test";
    deviceKey = "phone";
    devices = [{key:deviceKey, id:sessionId, source:sessionSource, active:true, revision:3}];
    report = { session: { source: sessionSource } };
    load = () => logUrl(sessionId);
    logFilters.set("timeline", ["old", "excluded"]);
    ({ click, inspector, cpuPanel, capturePanel, networkDetails, watchToken,
       deviceList: (entries) => {
         devices=entries;
         return deviceOptions();
       },
       setCapture: (options={})=>{currentDevice().capture={enabled:[],missing:[],locked:[],...options};},
       pin:()=>{autoSelect=false;} })
  `,
    context,
  );
}

test("the device picker distinguishes applications and installations with the same label", () => {
  const { deviceList } = healthPage();
  const row = {
    device: "Test <phone>",
    build: "Build",
    source: "rn",
    active: true,
  };
  const first = {
    ...row,
    key: "app:example.a:rn:id:first",
    capture: { app: "example.a" },
  };
  const second = {
    ...row,
    key: "app:example.b:rn:id:first",
    capture: { app: "example.b" },
  };
  const other = { ...first, key: "app:example.a:rn:id:other" };
  const names = deviceList([first, second, other]);
  assert(names.includes("Test &lt;phone&gt; · example.a · first"));
  assert(names.includes("Test &lt;phone&gt; · example.a · other"));
  assert(names.includes("Test &lt;phone&gt; · example.b</b>"));
  assert(!names.includes("<phone>"));
  assert(deviceList([first]).includes("Test &lt;phone&gt;</b>"));
});

test("CPU sampling is opt-in and only offered for live RN sessions on desktop", () => {
  const { cpuPanel, pin } = healthPage("rn", true);
  assert.match(cpuPanel.status(), /role="switch" aria-checked="false"/);
  pin();
  assert.equal(cpuPanel.status(), "");
  assert.equal(healthPage().cpuPanel.status(), "");
  assert.equal(healthPage("android", true).cpuPanel.status(), "");
});

test("pending changes watch the live agent even when there is no timeline", () => {
  const page = healthPage();
  assert.equal(page.watchToken(), null);
  page.setCapture({ pending: true, revision: 7 });
  assert.equal(page.watchToken(), "test/3/7");
  page.setCapture({ pending: false, revision: 7 });
  assert.equal(page.watchToken(), null);
  page.setCapture({ pending: true, revision: 8 });
  page.pin();
  assert.equal(page.watchToken(), null);
});

test("disabled sources offer recording setup only for a compatible live device", () => {
  const page = healthPage("rn", true);
  assert.equal(page.capturePanel.offer("renders"), "");
  page.setCapture();
  for (const key of [
    "renders",
    "bodies",
    "sockets",
    "thread",
    "liveState",
    "liveStorage",
  ]) {
    const html = page.capturePanel.offer(key);
    assert.match(html, /data-action="capture"/);
    assert(html.includes('data-enable="' + key + '"'));
  }
  assert.equal(page.cpuPanel.status(), "");
  page.setCapture({
    locked: ["bodies"],
    missing: ["renders"],
    enabled: ["thread"],
  });
  assert.match(page.cpuPanel.status(), /data-cpu="toggle"/);
  assert.equal(page.capturePanel.offer("thread"), "");
  for (const key of ["bodies", "renders"]) {
    assert(page.capturePanel.offer(key));
    assert.doesNotMatch(page.capturePanel.offer(key), /button/);
  }
  page.setCapture({ pending: true });
  assert.doesNotMatch(page.capturePanel.offer("sockets"), /button/);
  page.pin();
  assert.equal(page.capturePanel.offer("renders"), "");
  assert.equal(page.cpuPanel.status(), "");
});

test("request actions account for app permissions, missing bodies and archived sessions", () => {
  const page = healthPage("rn", true);
  const response = { bodyState: "disabled", body: null };
  const render = () =>
    page.networkDetails({
      url: "https://example.test",
      method: "POST",
      ms: 5,
      status: 200,
      request: response,
      response,
    });
  page.setCapture({ enabled: ["network"] });
  assert.equal(render().match(/data-enable="bodies"/g)?.length, 1);
  assert.doesNotMatch(render(), /data-inspect="mock"/);
  page.setCapture({ enabled: ["network", "bodies"], mocks: true });
  assert.doesNotMatch(render(), /data-enable="bodies"/);
  assert.match(render(), /data-inspect="mock"/);
  page.setCapture({ enabled: [], mocks: true });
  assert.doesNotMatch(render(), /data-inspect="mock"/);
  assert.match(page.inspector.logTools("timeline"), /clearMock/);
  page.pin();
  assert.doesNotMatch(render(), /data-inspect="mock"|data-enable/);
  assert.doesNotMatch(page.inspector.logTools("timeline"), /clearMock/);
});

test("frame interval is estimated from sampled mean FPS and unavailable at zero or without samples", () => {
  const { inspector, setCapture } = healthPage();
  setCapture();
  const render = (samples) => {
    inspector.accept({
      samples,
      ui: [],
      trends: [],
      stalls: [],
      recentStalls: [],
    });
    return inspector.renderView();
  };
  const html = render([
    [0, null, 50],
    [1000, 3, 70],
  ]);
  assert.match(html, /≈ 16,7 мс/);
  assert.match(html, /data-enable="thread"/);
  assert.match(html, /data-example="frames"/);
  for (const samples of [[], [[1000, null, 0]], [[1, 1, null]]]) {
    assert.doesNotMatch(render(samples), /Infinity|NaN|≈/);
  }
});

test("jumping from a delay clears saved timeline filters and opens the surrounding range", async () => {
  const { click } = healthPage();
  const url = await click({
    target: { closest: () => ({ dataset: { jump: "2500" } }) },
  });
  const [path, query] = url.split("?");
  assert.equal(path, "/rows/test/timeline");
  const params = new URLSearchParams(query);
  assert.equal(params.get("from"), "1500");
  assert.equal(params.get("to"), "3000");
  assert.equal(params.get("q"), "");
  assert.equal(params.get("exclude"), "");
});

test("delay rows show escaped context and include the full timer interval on click", async () => {
  const { click, inspector } = healthPage();
  inspector.accept({
    samples: [],
    ui: [],
    trends: [],
    stalls: [
      [500, 60],
      [5000, 1200.5],
    ],
    recentStalls: [
      {
        at: 5000,
        ms: 1200.5,
        from: 3699,
        activity: {
          render: { count: 3, name: '<Cart "item">', ms: 47 },
          state: { count: 2, name: "Redux / cart/loaded" },
          network: { count: 1 },
        },
      },
      { at: 500, ms: 60, from: 340, activity: {} },
    ],
  });
  const html = inspector.renderView();
  assert.match(html, /События рядом/);
  assert.match(
    html,
    /title="00:03\.699 – 00:05\.000&#10;Дольше всего рендерился/,
  );
  assert.match(html, /Рендеры × 3/);
  assert.match(html, /&lt;Cart &quot;item&quot;&gt;/);
  assert.doesNotMatch(html, /<Cart/);
  assert.match(html, /макс\. 47 мс/);
  assert.match(html, /последнее · Redux \/ cart\/loaded/);
  assert.match(html, /HTTP × 1/);
  assert.match(html, /Нет событий рядом/);
  const [, jump, from] = html.match(/data-jump="(\d+)" data-from="(\d+)"/);
  const url = await click({
    target: { closest: () => ({ dataset: { jump, from } }) },
  });
  assert.match(url, /from=3699&to=5500/);
});

test("Android frame rows stay separate from JS delays", () => {
  const { inspector } = healthPage("android");
  inspector.accept({ samples: [], ui: [], trends: [], jank: [[500, 3]] });
  const html = inspector.renderView();
  assert.match(html, /data-jump="500"/);
  assert.match(html, /3 frames/);
  assert.doesNotMatch(html, /События рядом|data-from=/);
});
