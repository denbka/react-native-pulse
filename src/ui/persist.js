"use strict";

// Only ordinary adapters advertise read formats. Use the same choices on one
// key and in the search form, keeping the active filter in the navigation stack.
const persistView = (() => {
  function types(a, store) {
    if (
      a.view !== "storage" ||
      !store?.persist ||
      !Array.isArray(store.formats)
    )
      return [];
    return ["raw", "string", "number", "boolean", "bytes", "json"].filter(
      (type) => store.formats.includes(type),
    );
  }
  function select(a, store, key, focused = false) {
    const choices = types(a, store);
    if (!choices.length) return "";
    const labels = {
      raw: tr("Original value"),
      string: tr("Stored text"),
      number: tr("Number"),
      boolean: tr("Boolean"),
      bytes: tr("Bytes"),
      json: "JSON",
    };
    const source = store.name;
    const group = key === undefined;
    const attr = group
      ? "data-read-as"
      : `data-format="${a.formats.push({ source, key, types: choices, focused }) - 1}"`;
    const label = group
      ? tr("Read matching keys as") + " · " + esc(source)
      : tr("Read as") + " · " + esc(key);
    const selected = a.target?.source === source && a.target.format;
    return `<select ${attr} title="${label}" aria-label="${label}"><option value="">${tr("Auto")}</option>${choices.map((type) => `<option value="${type}" ${selected === type ? "selected" : ""}>${labels[type]}</option>`).join("")}</select>`;
  }
  function search(a, store) {
    const index = a.sources.indexOf(store.name);
    if (index < 0) return "";
    const label = tr("Search all keys");
    return `<form class="liveKeys" data-find="${index}"><input type="text" maxlength="256" placeholder="${label}" aria-label="${label} · ${esc(store.name)}" value="${esc(a.target?.keyFilter || "")}">${select(a, store)}<button type="submit" class="link">${tr("Filter")}</button></form>`;
  }
  function filter(a, form) {
    const source = a.sources[form.dataset.find];
    if (!source) return;
    const target = {
      source,
      path: [],
      offset: 0,
      keyFilter: form.querySelector("input").value,
    };
    const format = form.querySelector("[data-read-as]")?.value;
    if (format) {
      const store = a.data?.stores.find((s) => s.name === source);
      if (!types(a, store).includes(format)) return;
      target.format = format;
    }
    return target;
  }
  function change(a, field) {
    const choice = a.formats[field.dataset.format];
    const format = field.value;
    if (!choice || (format && !choice.types.includes(format))) return;
    const target = { source: choice.source, path: [choice.key], offset: 0 };
    if (format) target.format = format;
    return { target, replace: choice.focused };
  }
  function value(entry, original) {
    if (entry.unavailable) return tr("Unavailable");
    if (entry.ambiguous) return '"" / false';
    if (original && typeof entry.value === "string" && entry.value.length)
      return entry.value;
    return JSON.stringify(entry.value);
  }
  return { search, select, filter, change, value };
})();
