const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function healthPage() {
  const script = ["i18n", "virtual", "inspect", "live", "app"]
    .map((file) => fs.readFileSync("ui/" + file + ".js", "utf8"))
    .join("\n");
  const context = vm.createContext({
    document: {
      documentElement: {},
      body: { classList: { remove() {} } },
      querySelector: () => ({ addEventListener() {}, close() {} }),
      addEventListener() {},
    },
    location: { hash: "#health" },
    window: { addEventListener() {}, scrollTo() {} },
    navigator: {},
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
    load = () => logUrl(sessionId);
    logFilters.set("timeline", ["old", "excluded"]);
    ({ click, inspector })
  `,
    context,
  );
}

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
