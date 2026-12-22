const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

test("all integration snippets parse as TSX and remain available in each locale before startup", async () => {
  const ts = require("typescript");
  const catalog = require("../plugins/catalog.json");
  for (const p of catalog) {
    const source =
      p.id === "redux" ? "configureStore({" + p.example + "})" : p.example;
    const parsed = ts.createSourceFile(
      "example.tsx",
      source,
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );
    assert.deepEqual(parsed.parseDiagnostics, [], p.id);
  }
  const script =
    fs.readFileSync("src/ui/i18n.js", "utf8") +
    "\n" +
    fs.readFileSync("src/ui/integrations.js", "utf8") +
    "\nintegrations";
  for (const language of ["en", "ru", "de"]) {
    const panel = vm.runInNewContext(script, {
      document: { documentElement: {} },
      navigator: { language },
      window: {},
      get: () => catalog,
      visible: () => true,
      icon: () => "",
      esc: (s) => s,
      code: (s) => s,
      selected: () => undefined,
      titles: { plugins: "catalog" },
      pageTitle: (s) => s,
      location: { origin: "local" },
      sessionId: undefined,
      report: undefined,
    });
    await panel.loadCatalog();
    for (const p of catalog) {
      panel.choose(p.id);
      const html = panel.render();
      assert(html.includes(p.example), p.id);
      assert(!html.includes("undefined"));
      if (language !== "en") assert(!html.includes(p.description));
    }
  }
});

test("All translations keep their placeholders. Unknown locales and saved preferences fall back safely", () => {
  const script = fs.readFileSync("src/ui/i18n.js", "utf8");
  const { tr, translations, useLanguage } = vm.runInNewContext(
    script + ";({tr,translations,useLanguage})",
    {
      navigator: { language: "ru-RU" },
      window: {},
      document: { documentElement: {} },
      localStorage: { getItem: () => "other" },
    },
  );
  assert.equal(tr("Network"), "Сеть");
  assert.doesNotThrow(() =>
    vm.runInNewContext(script, {
      navigator: {},
      window: {},
      document: { documentElement: {} },
    }),
  );
  assert.equal(tr("Unexpected payload"), "Unexpected payload");
  useLanguage("de");
  assert.equal(tr("Network"), "Netzwerk");
  useLanguage("en");
  assert.equal(tr("Network"), "Network");
  const slots = (s) => s.match(/\{\d+\}/g)?.sort() || [];
  for (const [en, locales] of Object.entries(translations)) {
    assert.equal(locales.length, 2);
    for (const label of locales) {
      assert.ok(label.trim());
      assert.deepEqual(slots(label), slots(en), en);
    }
  }
  const examples = require("../plugins/catalog.json");
  assert.equal(new Set(examples.map((p) => p.id)).size, examples.length);
  for (const example of examples) {
    assert.ok(Object.hasOwn(translations, example.description), example.id);
    assert.match(
      example.target,
      /^(screens|state|health|storage|keychain|plugins)$/,
    );
    assert(example.example.trim());
  }
  for (const name of [
    "app",
    "inspect",
    "cpu",
    "virtual",
    "debugger",
    "live",
    "capture",
    "integrations",
  ]) {
    const source = fs.readFileSync("src/ui/" + name + ".js", "utf8");
    for (const [, key] of source.matchAll(/\btr\(\s*"([^"]+)"/g))
      assert.ok(Object.hasOwn(translations, key), key);
  }
});
