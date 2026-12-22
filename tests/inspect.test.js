const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function healthPage(source = "rn", desktop = false) {
  const script = ["i18n", "virtual", "cpu", "inspect", "live", "capture", "app"]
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
    devices = [{key:deviceKey, id:sessionId, source:sessionSource, active:true}];
    report = { session: { source: sessionSource } };
    load = () => logUrl(sessionId);
    logFilters.set("timeline", ["old", "excluded"]);
    ({ click, inspector, cpuPanel, pin:()=>{autoSelect=false;} })
  `,
    context,
  );
}

test("CPU sampling is opt-in and only offered for live RN sessions on desktop", () => {
  const { cpuPanel, pin } = healthPage("rn", true);
  assert.match(cpuPanel.status(), /role="switch" aria-checked="false"/);
  pin();
  assert.equal(cpuPanel.status(), "");
  assert.equal(healthPage().cpuPanel.status(), "");
  assert.equal(healthPage("android", true).cpuPanel.status(), "");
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
