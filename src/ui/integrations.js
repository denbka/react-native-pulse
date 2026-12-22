"use strict";
const integrations = (() => {
  let catalog,
    selectedId,
    search = "";
  const examples = () => catalog || [];
  async function loadCatalog() {
    if (!catalog) catalog = await get("/plugins");
    return catalog;
  }
  function link(id, label = tr("View example")) {
    if (!visible("plugins")) return "";
    return `<button type="button" class="link" data-nav="plugins" data-example="${esc(id)}">${label}${icon("arrow", 14)}</button>`;
  }
  function choose(id) {
    selectedId = id;
    search = "";
  }
  function matches() {
    const needle = search.toLocaleLowerCase(locale).trim();
    return examples().filter((p) =>
      [p.name, tr(p.name), p.id, tr(p.description)].some((value) =>
        value.toLocaleLowerCase(locale).includes(needle),
      ),
    );
  }
  function choices() {
    const items = matches();
    if (!items.some((p) => p.id === selectedId)) selectedId = items[0]?.id;
    return items
      .map(
        (p) =>
          `<button type="button" data-example="${esc(p.id)}" aria-pressed="${p.id === selectedId}">${esc(tr(p.name))}${icon("right", 14)}</button>`,
      )
      .join("");
  }
  function details() {
    const p = examples().find((item) => item.id === selectedId);
    if (!p) return empty(tr("No matches"));
    const target =
      p.target !== "plugins" && visible(p.target) && report
        ? `<button class="link" data-nav="${esc(p.target)}">${esc(titles[p.target])} ${icon("arrow", 14)}</button>`
        : "";
    return `<div class="adapterHeading"><h2>${esc(tr(p.name))}</h2>${target}</div>
            <p>${esc(tr(p.description))}</p>${code(p.example)}
            <small>${tr("Use the pulse instance returned by start(). Attach each adapter once.")}</small>`;
  }
  function picker() {
    return `<section class="panel adapterPicker">
      <div class="adapterBrowser">
        <label>${icon("search", 16)}<input type="search" id="integrationSearch" placeholder="${tr("Find an integration")}" aria-label="${tr("Find an integration")}" maxlength="100" value="${esc(search)}"></label>
        <div id="adapterChoices">${choices()}</div>
      </div>
      <div id="adapterDetails" class="prose" aria-live="polite">${details()}</div>
    </section>`;
  }
  function httpExample() {
    const base = location.origin + "/api/v1";
    const calls = ["curl " + base + "/sessions"];
    if (sessionId)
      calls.push(
        "curl " + base + "/summary/" + sessionId,
        "curl " + base + "/events/" + sessionId + "/render",
      );
    return `<section class="panel prose"><h2>${tr("Local HTTP API · v1")}</h2><p>${tr("Use the local API to read sessions or send events from another tool.")}</p>${code(calls.join("\n"))}</section>`;
  }
  function metrics() {
    const values = selected()?.metrics;
    if (!values?.length) return "";
    return `<section class="panel tableBox"><div class="panelHead"><h2>${tr("Plugin metrics")}</h2></div>${resultTable(
      values,
      (m) =>
        `<tr><td>${esc(m.plugin)}</td><td>${esc(m.name)}</td><td>${m.stats.count}</td><td>${fmt(m.stats.mean)} ${esc(m.unit)}</td><td>${fmt(m.stats.p95)} ${esc(m.unit)}</td></tr>`,
      `<th>${tr("Plugin")}</th><th>${tr("Metric")}</th><th>${tr("Samples")}</th><th>${tr("Mean")}</th><th>p95</th>`,
      ["22%", "auto", "100px", "130px", "130px"],
      tr("Plugin metrics"),
      (m) =>
        [
          m.plugin,
          m.name,
          m.stats.count,
          fmt(m.stats.mean),
          fmt(m.stats.p95),
          m.unit,
        ].join(" "),
    )}</section>`;
  }
  function render() {
    return pageTitle(titles.plugins) + picker() + metrics() + httpExample();
  }
  function select(id) {
    selectedId = id;
    for (const button of document.querySelectorAll(
      "#adapterChoices [data-example]",
    ))
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.example === id),
      );
    $("#adapterDetails").innerHTML = details();
  }
  function mount() {
    const input = $("#integrationSearch");
    const list = $("#adapterChoices");
    if (!input || !list) return;
    const active = list.querySelector('[aria-pressed="true"]');
    if (active && active.offsetTop + active.offsetHeight > list.clientHeight)
      list.scrollTop = active.offsetTop;
    input.oninput = () => {
      search = input.value;
      list.innerHTML = choices();
      list.scrollTop = 0;
      $("#adapterDetails").innerHTML = details();
    };
  }
  return { link, choose, render, mount, select, loadCatalog };
})();
