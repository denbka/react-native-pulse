const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");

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
  for (const name of [
    "app",
    "inspect",
    "cpu",
    "virtual",
    "debugger",
    "live",
    "capture",
  ]) {
    const source = fs.readFileSync("src/ui/" + name + ".js", "utf8");
    for (const [, key] of source.matchAll(/\btr\(\s*"([^"]+)"/g))
      assert.ok(Object.hasOwn(translations, key), key);
  }
});
