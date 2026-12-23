"use strict";
const $ = (selector) => document.querySelector(selector);
const paths = {
  health: "M2 12h5l4-9 4 18 3-9h4",
  timeline: "M4 4v16M4 6h6v4H4m5 3h7v4H9m8-11h4m-2-2v4",
  insights: "M9 18h6m-5 3h4m-5-6a7 7 0 1 1 6 0v1H9z",
  overview: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  sessions: "M3 11a9 9 0 1 1 2.5 7M3 4v7h6m3-4v5l3 2",
  renders: "m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5",
  screens: "M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2m3 17h2",
  state:
    "M4 6a8 3 0 1 1 16 0 8 3 0 1 1-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0",
  plugins:
    "M4 4h6a2.5 2.5 0 1 1 5 0h5v6a2.5 2.5 0 1 1 0 5v5h-6a2.5 2.5 0 1 0-5 0H4v-6a2.5 2.5 0 1 1 0-5z",
  plug: "m14 4 6 6M16 6l4-4m-2 6 4-4M7 10l7 7M6 11l-2 2a4 4 0 0 0 6 6l2-2m-7 2-3 3m7-10 3-3m0 6 3-3",
  export: "M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4",
  panel: "M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M9 4v16",
  down: "m6 9 6 6 6-6",
  right: "m9 6 6 6-6 6",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  up: "M12 20V4m-6 6 6-6 6 6",
  decrease: "M12 4v16m6-6-6 6-6-6",
  launch:
    "M12 22a8.5 8.5 0 1 1 0-17 8.5 8.5 0 0 1 0 17M10 2h4M12 5V2m6 5 2-2m-8 8 3-4",
  memory:
    "M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3",
  fps: "M2 12h5l4-9 4 18 3-9h4",
  bolt: "M13 2 4 14h7l-1 8 10-13h-8z",
  close: "m6 6 12 12M6 18 18 6",
  copy: "M9 9h12v12H9zM5 15H3V3h12v2",
  trash: "M4 6h16M9 6V3h6v3m3 0-1 15H7L6 6m4 4v7m4-7v7",
  search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5",
  code: "m7 7-5 5 5 5m10-10 5 5-5 5m-4-13-3 16",
  help: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 9a3 3 0 1 1 4 3l-1 1v1m0 3h.01",
  live: "M6 6a8.5 8.5 0 0 0 0 12m12 0a8.5 8.5 0 0 0 0-12M9 9a4 4 0 0 0 0 6m6 0a4 4 0 0 0 0-6m-2 3a1 1 0 1 1-2 0 1 1 0 1 1 2 0",
  branch:
    "M6 3v13m0 5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 1 0 0 5m12-13a2.5 2.5 0 1 0 0-5 2.5 2.5 0 1 0 0 5m0 0c0 8-12 3-12 8",
};
paths.profile = "M4 20h16M4 16h10m2 0h4M4 12h6m2 0h2M4 8h4M4 4h2";
paths.storage = paths.state;
paths.keychain = paths.keystore =
  "M6 10V7a6 6 0 0 1 12 0v3M5 10h14v11H5zM12 14v3";
paths.settings =
  "M3 6h3m4 0h11M3 12h11m4 0h3M3 18h3m4 0h11M10 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M18 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M10 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0";
paths.socket = paths.live;
paths.debugger =
  "M8 7h8a2 2 0 0 1 2 2v6a6 6 0 0 1-12 0V9a2 2 0 0 1 2-2M9 7V5a3 3 0 0 1 6 0v2M3 6l3 3m15-3-3 3M2 13h4m12 0h4M3 20l4-3m14 3-4-3m-5-5v9";
const icon = (key, size = 18) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`;
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (x) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        x
      ],
  );

const fmt = (x, n = 1) =>
  x == null
    ? "—"
    : Number(x.toFixed(n)).toLocaleString(locale, {
        maximumFractionDigits: n,
      });
const clock = (ms) =>
  String(Math.floor(ms / 60000)).padStart(2, "0") +
  ":" +
  String(Math.floor(ms / 1000) % 60).padStart(2, "0");
const timestamp = (ms) => clock(ms) + "." + String(ms % 1000).padStart(3, "0");
const date = (ms) =>
  new Date(ms).toLocaleString(locale === "en" ? "en-GB" : locale, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
const translatedTitles = () => ({
  health: tr("Memory & FPS"),
  insights: tr("Insights"),
  timeline: tr("Timeline"),
  profile: tr("Profiler"),
  keychain: "Keychain",
  keystore: "Keystore",
  overview: tr("Overview"),
  sessions: tr("Sessions"),
  screens: tr("Screens"),
  renders: tr("Re-renders"),
  state: tr("State"),
  storage: tr("Storage"),
  socket: "WebSocket",
  plugins: tr("Integrations"),
});
const titles = translatedTitles();
const nativeDebugger = window.__TAURI_INTERNALS__?.invoke;
if (nativeDebugger) titles.debugger = tr("Debugger");
const sections = {
  Workspace: ["overview", "insights", "sessions"],
  Inspector: [
    "timeline",
    "health",
    "screens",
    "renders",
    "socket",
    "state",
    "storage",
  ],
  Developer: nativeDebugger
    ? ["debugger", "profile", "plugins"]
    : ["profile", "plugins"],
};
const storageTabs = ["keychain", "keystore"];
const pages = Object.values(sections).flat();
const preferenceKey = "pulse.hiddenScreens.v1";
function readHiddenScreens() {
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey));
    if (Array.isArray(saved) && pages.some((key) => !saved.includes(key)))
      return new Set(saved.filter((key) => Object.hasOwn(titles, key)));
  } catch {
    // Preferences are optional in a webview without persistent storage.
  }
  return new Set();
}
const hiddenScreens = readHiddenScreens();
const visible = (key) =>
  Object.hasOwn(titles, key) &&
  !hiddenScreens.has(key) &&
  !(storageTabs.includes(key) && hiddenScreens.has("storage"));
const homeScreen = () => pages.find(visible);
let leaveDebugger;
const kinds = { socket: "socket", timeline: "timeline" };
const api = "/api/v1";
let sessions = [],
  devices = [],
  deviceKey,
  explicitDevice = false,
  busy = false,
  sessionId,
  report,
  view = "overview",
  renderedView,
  chart = "memory",
  healthChart = "fps",
  logPage,
  searchTimer,
  searchRequest,
  pendingTable,
  filter = "",
  exclude = "",
  renderName,
  renderQuery;
const localFilters = new Map(),
  logFilters = new Map();
let generation = 0,
  timer,
  tick,
  polling = true,
  online = true,
  autoSelect = true;
const currentDevice = () => devices.find((d) => d.key === deviceKey);
const meta = () => report?.session;
const selected = () => report?.summary;
const source = () => meta()?.source;
const uri = (path) => api + path;
async function get(path, params) {
  const res = await fetch(uri(path), params);
  if (!res.ok)
    throw new Error((await res.json()).error || tr("Request failed"));
  return res.json();
}
function toast(message) {
  $("#toast").textContent = message;
  $("#toast").classList.add("visible");
  clearTimeout(timer);
  timer = setTimeout(() => $("#toast").classList.remove("visible"), 2700);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Some system webviews only allow the native selection copy command.
    const input = document.createElement("textarea");
    const focus = document.activeElement;
    input.value = text;
    input.style.position = "fixed";
    input.style.opacity = "0";
    ($("#dialog[open]") || document.body).append(input);
    try {
      input.select();
      if (!document.execCommand("copy")) throw new Error(tr("Copy failed"));
    } finally {
      input.remove();
      focus?.focus({ preventScroll: true });
    }
  }
}

function settings() {
  const toggle = (key) =>
    `<button type="button" class="screenSwitch" role="switch" aria-checked="${visible(key)}" data-screen-toggle="${key}">${icon(key, 16)}${titles[key]}<span aria-hidden="true"></span></button>`;
  const group = (name) =>
    `<section><h3>${tr(name)}</h3>${sections[name]
      .map(
        (key) =>
          toggle(key) +
          (key === "storage"
            ? `<div class="storageTabs">${storageTabs.map(toggle).join("")}</div>`
            : ""),
      )
      .join("")}</section>`;
  dialog(
    tr("Settings"),
    `<div class="screenSettings">
      <label class="localePicker">${tr("Language")} <select id="language">${Object.entries(
        languages,
      )
        .map(
          ([id, name]) =>
            `<option value="${id}" ${id === preference ? "selected" : ""}>${tr(name)}</option>`,
        )
        .join("")}</select></label>
      <div class="recordingSettings">
        ${capturePanel.button(true)}
        <button class="link" data-action="saved-recordings">${tr("Saved recording profiles")}${icon("right", 14)}</button>
      </div>
      <div class="settingsTitle"><h2>${tr("Visible screens")}</h2><button class="link" data-action="show-all">${tr("Show all")}</button></div>
      <p>${tr("Choose which screens to show on this device. Recording continues for hidden screens.")}</p>
      <div class="settingsGroups"><div>${group("Workspace")}${group("Developer")}</div>${group("Inspector")}</div>
      <div class="settingsFooter"><small role="status"></small><button class="primary" data-action="close">${tr("Done")}</button></div>
    </div>`,
    true,
  );
  syncSwitches();
}

document.addEventListener("change", (e) => {
  if (e.target.id !== "language") return;
  useLanguage(e.target.value);
  Object.assign(titles, translatedTitles());
  if (nativeDebugger) titles.debugger = tr("Debugger");
  Object.assign(waitingFor, translatedHints());
  try {
    localStorage.setItem(languageKey, preference);
  } catch {}
  if (view === "debugger") {
    shell();
    if ($(".dbg-work")?.hidden) {
      leaveDebugger?.();
      leaveDebugger = null;
      load(true).catch(failure);
    }
  } else if (renderedView === view) render();
  else shell();
  settings();
  $("#language").focus({ preventScroll: true });
});
function syncSwitches() {
  const count = pages.filter(visible).length;
  for (const button of document.querySelectorAll("[data-screen-toggle]")) {
    const key = button.dataset.screenToggle;
    button.setAttribute("aria-checked", String(visible(key)));
    button.disabled = storageTabs.includes(key)
      ? !visible("storage")
      : count === 1 && visible(key);
  }
  $(".screenSettings [data-action=show-all]").disabled = !hiddenScreens.size;
  $(".settingsFooter small").textContent =
    count === 1
      ? tr("Keep at least one screen visible.")
      : tr("{0} of {1} sidebar screens visible", count, pages.length);
}

function changeScreens(key) {
  if (!key) hiddenScreens.clear();
  else if (!hiddenScreens.delete(key)) hiddenScreens.add(key);
  if (!visible("health")) cpuPanel.reset();
  syncSwitches();
  try {
    localStorage.setItem(preferenceKey, JSON.stringify([...hiddenScreens]));
  } catch {
    $(".settingsFooter small").textContent = tr(
      "Changes will last until reload.",
    );
  }
  if (!visible(view)) return navigate(homeScreen(), true);
  if (view !== renderedView) shell();
  else render();
}

function shell() {
  const nav = (key) =>
    `<button data-nav="${key}" class="nav ${view === key || (key === "storage" && ["keychain", "keystore"].includes(view)) ? "on" : ""}">${icon(key)}${titles[key]}${key === "timeline" && selected()?.counts.error ? `<span class="count">${selected().counts.error}</span>` : ""}</button>`;
  $("#rail").innerHTML =
    `<div class="brand"><img src="/logo.svg" width="34" height="34" alt=""><div class="brandName">Pulse <b>RN</b><small class="appVersion">v${esc(document.documentElement.dataset.version)}</small></div><button class="icon" data-action="settings" title="${tr("Settings")}" aria-label="${tr("Settings")}">${icon("settings")}</button></div>
    ${Object.entries(sections)
      .map(([name, keys]) => {
        const links = keys.filter(visible).map(nav).join("");
        return links ? `<div class="navlabel">${tr(name)}</div>${links}` : "";
      })
      .join("")}
    <div class="below"><button class="nav" data-action="help">${icon("help")}${tr("Quick start")}</button>
    <button class="server" data-action="copyhost"><i class="light ${online ? "" : "off"}"></i><span>${online ? tr("Server online") : tr("Disconnected")}<small>${esc(location.host)}</small></span>${icon("copy", 14)}</button></div>`;
  $("#top").innerHTML =
    `<button class="icon" data-action="menu" aria-label="${tr("Toggle sidebar")}">${icon("panel")}</button>
    <span class="divider"></span><span class="crumb">${tr("Workspace")} ${icon("right", 13)}</span><strong>${titles[view]}</strong><span class="space"></span>
    ${deviceButton()}${connectionStatus()}${capturePanel.button()}
    ${report || view === "debugger" || view === "plugins" || (view === "sessions" && sessions.length) ? `<button class="primary" data-action="help">${icon("plug", 16)}${tr("Connect app")}</button>` : ""}`;
}

function connectionStatus() {
  const d = currentDevice();
  const live = online && d?.active;
  const state = !online
    ? tr("Server offline")
    : live
      ? tr("Connected")
      : tr("Disconnected");
  const indicator = `<span class="deviceState ${live ? "connected" : ""}" role="status" title="${live ? esc(d.build) : tr("No agent traffic from this device")}"><i></i>${state}</span>`;
  if (view === "debugger") return indicator;
  if (!autoSelect)
    return (
      indicator +
      `<button class="connection archived" data-action="follow" title="${tr("Return to the selected device")}">${tr("History · Follow live")}</button>`
    );
  return (
    indicator +
    (report && live
      ? `<button class="connection" data-action="pause" aria-label="${polling ? tr("Pause updates") : tr("Resume updates")}" title="${polling ? tr("Pause updates") : tr("Resume updates")}">${polling ? "Ⅱ" : tr("Paused · Resume")}</button>`
      : "")
  );
}

const translatedHints = () => ({
  overview: tr(
    "Your session will show startup, memory, frame rate and screen timings.",
  ),
  sessions: tr(
    "Your recordings will appear here when the first event arrives.",
  ),
  insights: tr("Pulse RN will look for performance issues in recorded events."),
  timeline: tr(
    "See requests, renders and state changes in the order they happen.",
  ),
  health: tr(
    "Keep the app in the foreground to collect frame rate and available memory samples.",
  ),
  screens: tr(
    "Add the agent’s screenListeners to your navigator and open a screen.",
  ),
  renders: tr(
    "Interact with a component to see updates. Check the component filter in Recording.",
  ),
  socket: tr("Open a new WebSocket connection after enabling recording."),
  state: tr(
    "No store connected. Add pulse.redux to your middleware or register a state adapter, then reload the app.",
  ),
  storage: tr("Connect MMKV or a persistence adapter to browse saved entries."),
  keychain: tr("Connect an app adapter to inspect Keychain entries."),
  keystore: tr("Connect an app adapter to inspect Keystore entries."),
  profile: tr("Select a recording to import a CPU profile."),
});
const waitingFor = translatedHints();

function guidance(key) {
  const setting = { renders: "renders", socket: "sockets", health: "samples" }[
    key
  ];
  if (setting) return capturePanel.offer(setting);
  const example = {
    screens: "navigation",
    state: "redux",
    storage: "storage",
    keychain: "keychain",
    keystore: "keychain",
  }[key];
  return example ? integrations.link(example) : "";
}
function waitingPage() {
  return (
    pageTitle(titles[view]) +
    `<section class="waiting">
    <div class="connectionArt" aria-hidden="true">${icon("screens", 30)}${icon("health", 38)}${icon("panel", 32)}</div>
    <h2>${currentDevice()?.active ? tr("Waiting for events") : tr("No app connected")}</h2>
    <p>${currentDevice()?.active ? tr("The agent is connected.") : currentDevice() ? tr("Waiting for {0}. Select another device above or reopen the app.", esc(currentDevice().device)) : tr("Start the Pulse RN agent in your development build.")} ${waitingFor[view]}</p>
    ${guidance(view)}
    <button class="primary" data-action="help">${icon("plug", 16)}${tr("Connect app")}</button>
    ${visible("sessions") ? `<button class="link" data-nav="sessions">${tr("Open saved sessions")} ${icon("arrow", 14)}</button>` : ""}
  </section>`
  );
}

function deviceButton() {
  const d = currentDevice();
  return `<button class="recording" data-action="pick" title="${tr("Select a device")}" aria-label="${tr("Select a device")}">${icon("screens", 16)}<span>${d ? esc(deviceName(d)) : tr("Devices")}</span>${icon("down", 14)}</button>`;
}
function deviceName(d) {
  const duplicates = devices.filter((item) => item.device === d.device);
  if (duplicates.length < 2) return d.device;
  const app = d.capture?.app;
  const sharedApp = duplicates.some(
    (other) => other !== d && other.capture?.app === app,
  );
  const labels = [d.device];
  if (app) labels.push(app);
  if (!app || sharedApp) {
    const alias = d.key.match(/:id:([\w-]+)$/)?.[1];
    labels.push(alias ? alias.slice(-5) : d.source);
  }
  return labels.join(" · ");
}
const pageTitle = (title, actions = "") =>
  `<div class="pageTitle"><h1>${title}</h1>${actions}</div>`;
const empty = (message) => `<div class="empty">${message}</div>`;

function kpis() {
  const native = source() === "android";
  const rn = source() === "rn";
  const metrics = [
    [
      "startup",
      selected().startup_kind === "Agent to first RAF"
        ? tr("First JS frame")
        : tr("Startup time"),
      "launch",
      "ms",
      0,
    ],
    [
      "memory",
      rn ? tr("JS heap") : native ? tr("Process PSS") : tr("Avg. memory"),
      "memory",
      "MiB",
      1,
    ],
    [
      "fps",
      native
        ? tr("Average UI FPS")
        : rn
          ? tr("Average JS FPS")
          : tr("Avg. FPS"),
      "fps",
      "FPS",
      1,
    ],
    ["screen", tr("Screen open"), "bolt", "ms", 0],
  ];
  return `<div class="kpis">${metrics
    .map(([key, title, ic, unit, digits]) => {
      return `<section class="kpi"><div class="khead">${icon(ic, 17)}${title}</div>
      <div class="value">${fmt(selected()[key], digits)} <span>${unit}</span></div></section>`;
    })
    .join("")}</div>`;
}
function chartKey() {
  if (view !== "health") return chart;
  return healthChart === "ui" && !inspector.catalog().ui.length
    ? "fps"
    : healthChart;
}
function chartPanel() {
  const health = view === "health";
  const keys = health
    ? ["fps", ...(inspector.catalog().ui.length ? ["ui"] : []), "memory"]
    : ["memory", "fps"];
  const label = {
    memory: tr("Memory"),
    fps:
      source() === "android" ? "UI FPS" : source() === "rn" ? "JS FPS" : "FPS",
    ui: "UI FPS",
  };
  return `<section class="chart panel">
    <div class="panelHead"><h2>${health ? tr("Last 60 seconds") : tr("Performance over time")}</h2><div class="seg">${keys.map((k) => `<button data-chart="${k}" class="${chartKey() === k ? "active" : ""}">${label[k]}</button>`).join("")}</div></div>
    <div id="plot"></div></section>`;
}
function draw() {
  const el = $("#plot");
  if (!el) return;
  const key = chartKey() === "memory" ? 1 : 2;
  const data = view === "health" ? inspector.catalog() : selected();
  const series = chartKey() === "ui" ? data.ui : data.samples;
  if (!series) return;
  const end = Math.max(1000, series.at(-1)?.[0] || 0);
  const start = view === "health" ? Math.max(0, end - 60000) : 0;
  const points = series.filter((p) => p[key] != null && p[0] >= start);
  if (!points.length) {
    el.innerHTML = empty(
      key === 1
        ? tr("No memory samples in this session")
        : tr("No FPS samples in this session"),
    );
    return;
  }
  const width = el.clientWidth,
    height = el.clientHeight;
  const left = key === 1 ? 64 : 46,
    right = 23,
    top = 12,
    bottom = 26;
  const w = width - left - right,
    h = height - top - bottom;
  const peak = Math.max(1, ...points.map((p) => p[key]));
  const step =
    key === 1
      ? Math.max(
          1,
          Math.ceil(peak / 4 / (peak > 100 ? 10 : 1)) * (peak > 100 ? 10 : 1),
        )
      : Math.ceil(peak / 4);
  const x = (t) => left + ((t - start) / (end - start)) * w,
    y = (v) => top + h - (v / (step * 4)) * h;
  const line = (arr) =>
    arr
      .map(
        (p, j) =>
          (j ? "L" : "M") + x(p[0]).toFixed(2) + " " + y(p[key]).toFixed(2),
      )
      .join("");
  const n = width > 720 ? 8 : width > 440 ? 6 : 3;
  const grid = Array.from(
    { length: 5 },
    (_, i) =>
      `<text x="0" y="${y(i * step) + 4}">${i * step}${key === 1 ? " MiB" : ""}</text><path d="M${left} ${y(i * step)}h${w}" stroke="var(--line)" stroke-dasharray="${i ? "3 4" : "0"}"/>`,
  ).join("");
  const ticks = Array.from(
    { length: n + 1 },
    (_, i) =>
      `<text x="${x(start + ((end - start) * i) / n)}" y="${height - 2}" text-anchor="middle">${end < 10000 ? fmt((start + ((end - start) * i) / n) / 1000) + "s" : clock(start + ((end - start) * i) / n)}</text>`,
  ).join("");
  const path = line(points);
  const last = points.at(-1);
  el.innerHTML = `<svg width="100%" height="100%">${grid}${ticks}
    <defs><linearGradient id="fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="var(--mint)" stop-opacity=".16"/><stop offset="100%" stop-color="var(--mint)" stop-opacity="0"/></linearGradient></defs>
    <path d="${path}L${x(last[0])} ${y(0)}H${x(points[0][0])}Z" fill="url(#fill)"/>
    <path d="${path}" stroke="var(--mint)" fill="none" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${x(last[0])}" cy="${y(last[key])}" r="3.3" fill="var(--mint)"/></svg><div id="marker"></div><div id="tip"></div>`;
  el.onpointermove = (e) => {
    const pos = Math.max(
      left,
      Math.min(width - right, e.clientX - el.getBoundingClientRect().left),
    );
    const t = start + ((pos - left) / w) * (end - start);
    const tip = $("#tip"),
      marker = $("#marker");
    marker.style.cssText = `left:${pos}px;height:${h}px;top:${top}px;display:block`;
    let lo = 0,
      hi = points.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (points[m][0] < t) lo = m + 1;
      else hi = m;
    }
    const point =
      lo && t - points[lo - 1][0] < points[lo][0] - t
        ? points[lo - 1]
        : points[lo];
    tip.innerHTML = `<small>${clock(point[0])}</small><div>${chartKey() === "memory" ? tr("Memory") : tr("Frame rate")} <b>${fmt(point[key])} ${key === 1 ? "MiB" : "FPS"}</b></div>`;
    tip.style.cssText = `display:block;left:${Math.max(0, Math.min(pos + 14 > width - 200 ? pos - 210 : pos + 14, width - 190))}px`;
  };
  el.onpointerleave = () => {
    $("#tip").style.display = $("#marker").style.display = "none";
  };
}

function inspectTable(mode, brief = false) {
  const render = mode === "renders";
  const items = Object.entries(selected()[mode]);
  const value = (row) => (render ? row.updates : row.mean);
  items.sort((a, b) => value(b[1]) - value(a[1]));
  const matches = brief ? items.slice(0, 5) : items;
  const renderRow = ([
    name,
    row,
  ]) => `<tr data-${render ? "component" : "screen"}="${esc(name)}" tabindex="0">
    <td><div class="rowname">${icon(render ? "code" : "screens", 15)}<strong>${esc(name)}</strong></div></td>
    <td>${render ? row.updates : row.count}</td>
    <td>${fmt(render ? row.timing.mean : row.mean, 2)} ${tr("ms")}</td>
    ${brief ? "" : `<td>${fmt(render ? row.timing.p95 : row.p95, 2)} ${tr("ms")}</td>${render ? `<td>${row.mounts}</td><td>${fmt(row.timing.total, 2)} ${tr("ms")}</td>` : ""}`}</tr>`;
  const header = `<th>${render ? tr("Component") : tr("Screen")}</th><th>${render ? tr("Updates") : tr("Opens")}</th><th>${tr("Mean")}</th>${brief ? "" : "<th>p95</th>" + (render ? `<th>${tr("Mounts")}</th><th>${tr("Total")}</th>` : "")}`;
  const rows = matches.length
    ? resultTable(
        matches,
        renderRow,
        header,
        render
          ? ["auto", "80px", "92px", "90px", "75px", "105px"]
          : ["auto", "80px", "110px", "110px"],
        titles[mode],
      )
    : empty(
        !brief && filter ? tr("No matches") : waitingFor[mode] + guidance(mode),
      );
  return `<section class="panel tableBox"><div class="panelHead">${brief ? `<h2>${titles[mode]}</h2><button class="link" data-nav="${mode}">${tr("View all")} ${icon("arrow", 14)}</button>` : `<h2>${titles[mode]}</h2><span class="muted">${tr(render ? "{0} components" : "{0} screens", items.length)}</span>`}</div>
  <div class="results">${rows}</div></section>`;
}

const code = (s) =>
  `<div class="code"><pre>${esc(s)}</pre><button class="icon" data-action="copy" aria-label="${tr("Copy snippet")}">${icon("copy", 16)}</button></div>`;
function resultTable(items, row, header, columns, label, searchText) {
  if (items.length <= 50)
    return `<div class="overflow"><table><thead><tr>${header}</tr></thead><tbody>${items.map(row).join("")}</tbody></table></div>`;
  pendingTable = { items, row, columns, label, searchText };
  return `<table class="windowHead"><colgroup>${columns.map((width) => `<col style="width:${width}">`).join("")}</colgroup><thead><tr>${header}</tr></thead></table><div id="longList"></div>`;
}

function filterBar(label, include = "", omit = "", primary = false) {
  return `<label>${icon("search", 14)}<input type="search" ${primary ? 'id="search"' : ""} data-filter="include" aria-label="${tr("Filter")} ${esc(label)}" maxlength="256" placeholder="${tr("Filter")} ${esc(label)}…" value="${esc(include)}"></label>
 <label>${icon("close", 14)}<input type="search" ${primary ? 'id="exclude"' : ""} data-filter="exclude" aria-label="${tr("Hide matching")} ${esc(label)}" maxlength="256" placeholder="${tr("Hide matching…")}" value="${esc(omit)}"></label>`;
}
function mountTable() {
  virtualTable.dispose();
  const backing = pendingTable;
  pendingTable = null;
  const tables = document.querySelectorAll("#main table:not(.windowRows)");
  tables.forEach((table, i) => {
    const long = table.classList.contains("windowHead");
    const container = long
      ? $("#longList")
      : table.closest(".overflow") || table;
    const name =
      table
        .closest("section")
        ?.querySelector("h2")
        ?.textContent?.split(" · ")[0] || titles[view];
    const key = view + "/" + name + "/" + i;
    const prefs = localFilters.get(key) || { include: "", exclude: "" };
    const footer = document.createElement("div");
    footer.className = "tableFilters";
    footer.innerHTML =
      filterBar(
        name,
        prefs.include,
        prefs.exclude,
        !["overview"].includes(view) && !kinds[view] && i === 0,
      ) + "<small></small>";
    container.after(footer);
    const rows = long ? backing.items : [...table.tBodies[0].rows];
    const matches = (text) =>
      text.includes(prefs.include.toLowerCase()) &&
      (!prefs.exclude || !text.includes(prefs.exclude.toLowerCase()));
    function applyFilter() {
      let count = 0;
      if (long) {
        const items =
          prefs.include || prefs.exclude
            ? rows.filter((item) =>
                matches(
                  (backing.searchText
                    ? backing.searchText(item)
                    : Array.isArray(item)
                      ? item[0]
                      : [
                          item.build,
                          item.device,
                          item.source,
                          date(item.created),
                          item.active ? "live" : "",
                        ].join(" ")
                  ).toLowerCase(),
                ),
              )
            : rows;
        count = items.length;
        if (count)
          virtualTable.mount(container, { ...backing, items, total: count });
        else {
          virtualTable.dispose();
          container.innerHTML = empty(tr("No matches"));
        }
      } else {
        for (const row of rows) {
          row.hidden =
            prefs.include || prefs.exclude
              ? !matches(
                  [...row.cells]
                    .map((c) => c.textContent)
                    .join(" ")
                    .toLowerCase(),
                )
              : false;
          if (!row.hidden) count++;
        }
      }
      footer.querySelector("small").textContent = `${count} / ${rows.length}`;
    }
    footer.oninput = (event) => {
      prefs[event.target.dataset.filter] = event.target.value;
      localFilters.set(key, prefs);
      applyFilter();
    };
    applyFilter();
  });
}

function sessionsPage() {
  const row = (s) => `<tr>
  <td><button class="link" data-select="${s.id}">${esc(s.build)} ${s.active ? tr("· Live") : ""} ${icon("right", 14)}</button></td><td>${esc(s.device)}</td><td>${s.source === "rn" ? "React Native" : s.source}</td><td>${date(s.created)}</td><td><button class="icon" aria-label="${tr("Delete session")}" data-remove="${s.id}">${icon("trash", 15)}</button></td></tr>`;
  const header = `<th>${tr("Build")}</th><th>${tr("Device")}</th><th>${tr("Source")}</th><th>${tr("Recorded")}</th><th></th>`;
  return (
    pageTitle(tr("Sessions")) +
    `<section class="panel tableBox sessiontable">${resultTable(sessions, row, header, ["auto", "24%", "130px", "180px", "64px"], tr("Sessions"))}</section>`
  );
}

function logUrl(id) {
  return `/rows/${id}/${kinds[view]}?q=${encodeURIComponent(filter)}&exclude=${encodeURIComponent(exclude)}&${inspector.filterBy(id)}`;
}
function cancelSearch() {
  clearTimeout(searchTimer);
  searchRequest?.abort();
  searchRequest = null;
}
function refreshLog(delay = 0) {
  cancelSearch();
  const url = logUrl(sessionId);
  const request = new AbortController();
  searchRequest = request;
  searchTimer = setTimeout(async () => {
    try {
      const page = await get(url, { signal: request.signal });
      if (request.signal.aborted || url !== logUrl(sessionId)) return;
      logPage = { ...page, url };
      mountLogs();
    } catch (e) {
      if (!request.signal.aborted) toast(e.message);
    } finally {
      if (searchRequest === request) searchRequest = null;
    }
  }, delay);
}

function mountLogs() {
  const root = $("#rows"),
    page = logPage;
  if (!root || !page) return;
  $("#matches").textContent = tr(
    page.total === 1 ? "{0} event" : "{0} events",
    page.total.toLocaleString(locale),
  );
  if (!page.total) {
    virtualTable.dispose();
    root.classList.remove("virtual");
    root.innerHTML = empty(
      filter || exclude || inspector.filterBy()
        ? tr("No matches")
        : waitingFor[view] + guidance(view),
    );
    return;
  }
  virtualTable.mount(root, {
    total: page.total,
    label: titles[view],
    columns:
      view === "timeline"
        ? ["112px", "130px", "auto", "83px", "93px", "50px"]
        : ["110px", "110px", "auto", "50px"],
    first: page.events,
    loadPage: (offset, signal) =>
      get(`${page.url}&anchor=${page.anchor}&offset=${offset}`, { signal }),
    row(e) {
      const timeline = view === "timeline";
      const badge = timeline ? e.type : e.direction;
      const status =
        e.type === "network"
          ? e.status || tr("Failed")
          : e.type === "storage"
            ? e.ok
              ? "OK"
              : tr("Failed")
            : "";
      const bad = e.type === "network" ? !e.status || e.status >= 400 : !e.ok;
      return `<tr tabindex="0" data-event="${e.seq}" data-kind="${e.type}"><td class="mono">${timestamp(e.at)}</td><td><span class="tag">${esc(tr(badge))}</span></td>
      <td class="stretch"><strong>${esc(inspector.eventName(e))}</strong></td>
      ${timeline ? `<td><span class="delta ${bad ? "bad" : "good"}">${status}</span></td><td>${e.ms == null ? "" : fmt(e.ms, 2) + " " + tr("ms")}</td>` : ""}<td>${icon("right", 15)}</td></tr>`;
    },
  });
}
function logs() {
  return (
    pageTitle(titles[view], inspector.logTools(view)) +
    `<section class="panel tableBox">
    ${view === "timeline" ? inspector.kindControls() : ""}
    <div id="rows"></div>
    <div class="tableFilters">${filterBar(titles[view], filter, exclude, true)}${inspector.renderLogFilters(view)}<small id="matches"></small></div></section>`
  );
}
function render() {
  renderedView = view;
  pendingTable = null;
  shell();
  if (!report) {
    const device = currentDevice();
    const live =
      autoSelect &&
      device?.active &&
      device.source === "rn" &&
      ["state", "storage", "keychain", "keystore"].includes(view);
    if (live) {
      // A live tree is usable before the agent writes any history.
      inspector.accept({ events: [], operations: [] });
      $("#main").innerHTML = inspector.renderView();
    } else if (view === "plugins") {
      $("#main").innerHTML = integrations.render();
      integrations.mount();
    } else {
      $("#main").innerHTML =
        view === "sessions" && sessions.length ? sessionsPage() : waitingPage();
    }
    mountTable();
    previewPanel.mount();
    return;
  }
  const notices = [
    selected().evicted
      ? tr("Older events have expired. Metrics reflect the retained history.")
      : null,
    selected().dropped
      ? tr("The agent dropped events. This report is incomplete.")
      : null,
  ].filter(Boolean);
  const warning = notices.length
    ? `<p class="notice">${notices.join(" ")}</p>`
    : "";
  let html;
  if (inspector.views.has(view)) html = inspector.renderView();
  else if (view === "sessions") html = sessionsPage();
  else if (view === "plugins") html = integrations.render();
  else if (kinds[view]) html = logs();
  else {
    html =
      pageTitle(
        titles[view],
        `<button class="outline" data-action="export">${icon("export", 16)}${tr("Export report")}</button>`,
      ) + warning;
    if (view === "overview")
      html +=
        kpis() +
        chartPanel() +
        `<div class="two">${["screens", "renders"]
          .filter(visible)
          .map((key) => inspectTable(key, true))
          .join("")}</div>`;
    else
      html +=
        inspectTable(view) +
        `<p class="note">${view === "renders" ? tr("Select a component to see individual commits and likely triggers. Times include children and exclude mounts.") : tr("Times show mean opening duration. Select a screen for sample counts and p95.")}</p>`;
  }
  $("#main").innerHTML = html;
  if (view === "plugins") integrations.mount();
  mountTable();
  if (kinds[view]) mountLogs();
  previewPanel.mount();
  if (!visible("timeline")) {
    for (const jump of document.querySelectorAll("#main [data-jump]")) {
      jump.removeAttribute("data-jump");
      jump.removeAttribute("tabindex");
      if (jump.tagName === "BUTTON") jump.disabled = true;
    }
  }
  draw();
}

function dialog(title, content, wide = false) {
  projectSetup.dispose();
  const el = $("#dialog");
  el.className = wide ? "wide" : "";
  el.innerHTML = `<div class="dhead"><h2>${esc(title)}</h2><button class="icon" data-action="close" aria-label="${tr("Close")}">${icon("close")}</button></div><div class="dcontent">${content}</div>`;
  if (!el.open) el.showModal();
  el.scrollTop = 0;
}
function deviceOptions() {
  return (
    devices
      .map(
        (
          d,
          i,
        ) => `<button class="option ${d.key === deviceKey ? "chosen" : ""}" data-device="${esc(d.key)}">
 <div><b>${esc(deviceName(d))}</b><small>${esc(d.build)}</small></div>
 <span class="deviceState ${d.active ? "connected" : ""}"><i></i>${d.active ? tr("Connected") : tr("Disconnected")}</span></button>`,
      )
      .join("") ||
    empty(
      tr(
        "No devices detected. Start your development app with the Pulse agent.",
      ),
    )
  );
}
function showDevices() {
  dialog(
    tr("Select a device"),
    `<div id="devices">${deviceOptions()}</div>${visible("sessions") ? `<button class="link" data-nav="sessions">${tr("Open saved sessions")}</button>` : ""}`,
  );
}
function chooseDevice(key, destination) {
  cpuPanel.reset();
  deviceKey = key;
  explicitDevice = true;
  autoSelect = true;
  polling = true;
  if (view === "debugger") {
    leaveDebugger?.();
    leaveDebugger = null;
  }
  report = undefined;
  sessionId = undefined;
  $("#main").innerHTML = empty(tr("Connecting…"));
  return navigate(destination ?? (view === "sessions" ? homeScreen() : view));
}

function networkPart(e, key) {
  const request = key === "request";

  const part = e[key] || {};
  const headers =
    part.headers && Object.keys(part.headers).length
      ? code(JSON.stringify(part.headers, null, 2))
      : `<p>${!request && !e.status ? tr("No HTTP response received.") : tr("No headers recorded.")}</p>`;
  let content;
  if (part.bodyState === "disabled")
    content = `<p>${tr("Body recording was off for this request.")}</p>`;
  else if (part.body != null && part.body !== "")
    content = code(
      typeof part.body === "string"
        ? part.body
        : JSON.stringify(part.body, null, 2),
    );
  else if (!request && !e.status)
    content = `<p>${tr("The transport failed before receiving a response.")}</p>`;
  else if (
    !request &&
    (e.method === "HEAD" || [204, 205, 304].includes(e.status))
  )
    content = `<p>${tr("This response has no body.")}</p>`;
  else
    content = `<p>${request ? tr("No request body recorded.") : tr("No response body recorded.")}</p>`;
  return `<h3>${request ? tr("Request headers") : tr("Response headers")}</h3>${headers}<h3>${request ? tr("Request body") : tr("Response body")}</h3>${content}`;
}
function networkDetails(e, linked = false) {
  const disabled = [e.request, e.response].some(
    (part) => part?.bodyState === "disabled",
  );
  const offer = disabled ? capturePanel.offer("bodies") : "";
  return `${inspector.networkTools(e)}${offer}${disabled && capturePanel.device() && !offer ? `<p>${tr("Repeat the request to capture a new body.")}</p>` : ""}<p>${esc(e.method)} · ${e.status || tr("Failed")} · ${fmt(e.ms, 2)} ${tr("ms")}</p>${code(e.url)}${!linked && e.response?.failure ? `<h3>${tr("Transport error")}</h3>${code(e.response.failure)}` : ""}${(linked ? ["response", "request"] : ["request", "response"]).map((key) => networkPart(e, key)).join("")}`;
}
function failureDescription(request) {
  const response = request.response;
  const body = response?.body;
  const reason = [
    body?.message,
    body?.error?.message,
    body?.detail,
    body?.error,
    body?.errors?.[0]?.message,
    body?.reason,
    body?.title,
    body,
    response?.failure,
  ].find(
    (x) =>
      typeof x === "string" &&
      x.trim() &&
      !x.startsWith("[") &&
      !x.startsWith("<"),
  );
  if (reason) return reason.slice(0, 2048);
  return request.status
    ? tr("The server returned HTTP {0}.", request.status)
    : tr("The request failed before an HTTP response arrived.");
}
function errorDetails(e) {
  const description = e.network ? failureDescription(e.network) : e.message;
  const message =
    description && description !== e.name
      ? code(description)
      : `<p>${tr("The agent did not record a separate message for this event.")}</p>`;
  const stack = e.stack
    ? `<h3>${tr("Stack trace")}</h3>${code(e.stack)}`
    : e.network
      ? ""
      : `<p>${tr("No stack trace recorded.")}</p>`;
  const linked = e.network
    ? `<h3>${tr("Related request")}</h3>${networkDetails(e.network, true)}`
    : "";
  return `<h3>${tr("Message")}</h3>${message}${stack}${linked}`;
}
function showEvent(e) {
  if (e.type === "storage" || e.type === "socket")
    return dialog(e.name || e.url, code(JSON.stringify(e, null, 2)), true);
  const details =
    e.type === "network"
      ? networkDetails(e)
      : e.type === "state"
        ? `<h3>${esc(e.name)}</h3>${code(JSON.stringify(e.changes, null, 2))}`
        : errorDetails(e);
  dialog(
    (e.plugin || e.name || tr("Network request")) + " · " + timestamp(e.at),
    details,
    true,
  );
}

function showScreen(name) {
  const row = selected().screens[name];
  dialog(
    name,
    `<p>${tr("Opens")} ${row.count} · ${tr("Mean")} ${fmt(row.mean)} ${tr("ms")} · p95 ${fmt(row.p95)} ${tr("ms")}</p>`,
  );
}

async function component(name) {
  renderName = name;
  const id = sessionId;
  const summary = selected()?.renders
    ? selected()
    : (await get("/summary/" + id)).summary;
  if (id !== sessionId || renderName !== name) return;
  const c = Object.hasOwn(summary.renders, name) ? summary.renders[name] : null;
  dialog(
    name,
    `${
      c
        ? `<p>${tr("Mounts")} ${c.mounts} · ${tr("Updates")} ${c.updates} · ${fmt(c.timing.total, 2)} ${tr("ms total")} · ${fmt(c.timing.p95, 2)} ${tr("ms")} p95</p>
    <div class="chips">${Object.entries(c.reasons)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([k, v]) => `<span class="tag">${esc(k)} × ${v}</span>`)
      .join("")}</div>
    <p>${tr("Likely triggers from React DevTools. Select a row for preceding events. Timing alone does not establish cause.")}</p>
    <div id="commits"></div>
    <div class="tableFilters" id="commitFilters">${filterBar("commits")}<select aria-label="${tr("Render phase")}"><option value="">${tr("All phases")}</option><option value="mount">${tr("mount")}</option><option value="update">${tr("update")}</option></select><small></small></div>
    <div id="changes"></div>`
        : empty(tr("Component absent from this session"))
    }`,
    true,
  );
  $(".dcontent").scrollTop = 0;
  if (!c) return;
  const root = $("#commits"),
    tools = $("#commitFilters");
  let timer;
  async function populate() {
    renderQuery?.abort();
    const controller = new AbortController();
    renderQuery = controller;
    const search = encodeURIComponent(
      tools.querySelector("[data-filter=include]").value,
    );
    const omit = encodeURIComponent(
      tools.querySelector("[data-filter=exclude]").value,
    );
    const phase = tools.querySelector("select").value;
    const url = `/rows/${id}/render?name=${encodeURIComponent(name)}&phase=${phase}&q=${search}&exclude=${omit}`;
    try {
      const page = await get(url, { signal: controller.signal });
      if (
        !root.isConnected ||
        id !== sessionId ||
        !$("#dialog").open ||
        controller.signal.aborted
      )
        return;
      $("#changes").replaceChildren();
      tools.querySelector("small").textContent = tr("{0} renders", page.total);
      if (!page.total) {
        renderTable.dispose();
        root.innerHTML = empty(tr("No matches"));
        return;
      }
      renderTable.mount(root, {
        label: tr("Render commits"),
        total: page.total,
        columns: ["109px", "115px", "121px", "78px", "89px", "auto"],
        first: page.events,
        loadPage: (offset, signal) =>
          get(`${url}&anchor=${page.anchor}&offset=${offset}`, { signal }),
        row: (e) =>
          `<tr tabindex="0" data-at="${e.at}" data-commit-id="${e.seq}"><td class="mono">${timestamp(e.at)}</td><td>${tr("Commit #")}${e.commit}</td><td>${tr("Instance #")}${e.instance}</td><td>${esc(tr(e.phase))}</td><td>${fmt(e.ms, 2)} ${tr("ms")}</td><td>${esc(e.reasons.join(", ") || "—")}</td></tr>`,
      });
    } catch (error) {
      if (!controller.signal.aborted) toast(error.message);
    }
  }
  tools.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(populate, 140);
  };
  $("#dialog").addEventListener(
    "close",
    () => {
      clearTimeout(timer);
      renderQuery?.abort();
      renderTable.dispose();
    },
    { once: true },
  );
  await populate();
}
function help(install = nativeDebugger ? "project" : "npm") {
  const local = install === "standalone";
  const project = nativeDebugger && install === "project";
  const tab = (id, label) =>
    `<button data-install="${id}" aria-pressed="${install === id}" class="${install === id ? "active" : ""}">${label}</button>`;
  const tabs = `<div class="seg connectTabs">${nativeDebugger ? tab("project", tr("Project")) : ""}${tab("npm", "npm")}${tab("standalone", tr("Standalone"))}</div>`;
  if (project) {
    dialog(
      tr("Connect your app"),
      `${tabs}<section id="projectSetup"></section>
      ${androidPort.panel()}
      <div class="projectLinks">
      ${visible("plugins") ? `<button class="link" data-nav="plugins">${icon("plugins", 15)}${tr("Browse integrations")}</button>` : ""}
      ${visible("debugger") ? `<button class="link" data-nav="debugger">${icon("debugger", 16)}${tr("Debug Hermes without the agent")}</button>` : ""}
      </div>`,
      true,
    );
    projectSetup.mount();
    return;
  }
  dialog(
    tr("Connect your app"),
    `${visible("debugger") ? `<p>${tr("For breakpoints and stepping, open")} <button class="outline" data-nav="debugger">${tr("Debugger")}</button> ${tr("with a Hermes development build running in Metro. You can skip the agent setup below.")}</p>` : ""}
    ${tabs}
    <p>${tr("Run one setup command in your React Native project. Start the agent only once.")}</p>
    ${!local ? `<p class="note">${tr("Standalone matches this inspector. Older npm agents may start in Inspect and require code changes to switch modes.")}</p>` : ""}
    ${code(local ? "curl -fsS " + location.origin + "/pulse-rn.js -o pulse-rn.js && curl -fsS " + location.origin + "/pulse-rn.d.ts -o pulse-rn.d.ts" : "npm install -D @madreir/react-native-pulse")}
    <h3>${tr("1 · Connect the development device")}</h3>
    <p>${tr("iOS Simulator connects directly to the local server.")}</p>
    ${androidPort.panel()}
    <h3>${tr("2 · Start once in the entry file")}</h3>
    ${code(`const pulse = __DEV__ ? require('${local ? "./pulse-rn" : "@madreir/react-native-pulse"}').start(${location.port === "7391" ? "" : "{ endpoint: '" + location.origin + "' }"}) : undefined`)}
    <p>${tr("Reload once and select your device. Open Recording to switch from Light to Inspect or Profile without a reload.")}</p>
    ${connectionPanel.panel()}
    <h3>${tr("Optional · Screen timings")}</h3>
    <p>${tr("For React Navigation stacks, pass the returned agent's screenListeners to the navigator. Use startScreen(name) for custom timings.")}</p>
    ${code("<Stack.Navigator screenListeners={pulse?.screenListeners}>")}
    <p>${tr("Use test data only. Pulse RN does not mask tokens or passwords. Even in light mode, URLs, headers and errors can expose credentials in recordings and exports.")}</p>
    ${visible("plugins") ? `<button class="outline" data-nav="plugins">${icon("plugins", 16)}${tr("Browse integrations")}</button>` : ""}`,
    true,
  );
  projectSetup.sync();
}

async function load(fresh = false) {
  if (!fresh && busy) return;
  const n = ++generation;
  busy = true;
  try {
    const history = view === "sessions" || !autoSelect;
    const watch = !fresh && watchToken();
    const [list, recordings] = await Promise.all([
      get(
        "/devices",
        watch ? { headers: { "X-Pulse-Watch": watch } } : undefined,
      ),
      history ? get("/sessions") : null,
    ]);
    if (n !== generation) return;
    const signature = (items) =>
      JSON.stringify(
        items.map((d) => [d.key, d.id, d.active, d.build, d.capture]),
      );
    const last = signature(devices),
      previousKey = deviceKey;
    const previousCapture = currentDevice()?.capture;
    devices = list;
    if (
      !currentDevice() ||
      (!explicitDevice && !currentDevice().active && !leaveDebugger)
    ) {
      deviceKey = (
        devices.find((d) => d.active) ||
        currentDevice() ||
        devices[0]
      )?.key;
    }
    const statusChanged =
      !online || last !== signature(devices) || deviceKey !== previousKey;
    online = true;
    if ($("#dialog").open) projectSetup.sync();
    cpuPanel.checkSession(currentDevice());
    if (statusChanged) {
      shell();
      capturePanel.sync();
      const capture = currentDevice()?.capture;
      if (capture?.pending) schedulePoll();
      if (
        previousCapture?.revision !== capture?.revision ||
        previousCapture?.pending !== capture?.pending
      ) {
        previewPanel.clear();
        previewPanel.mount();
      }
      if ($("#devices")) $("#devices").innerHTML = deviceOptions();
    }
    if (view === "debugger") {
      if (leaveDebugger) return;
      shell();
      const root = $("#main");
      root.innerHTML = empty(tr("Opening debugger…"));
      const { mount } = await import("./debugger.js");
      if (n === generation)
        leaveDebugger = mount(
          root,
          nativeDebugger,
          currentDevice()?.device,
          cpuPanel.debuggerLink(),
        );
      return;
    }
    const recordingsChanged =
      recordings && JSON.stringify(recordings) !== JSON.stringify(sessions);
    if (recordings) sessions = recordings;
    const pinned = autoSelect ? null : sessions.find((s) => s.id === sessionId);
    if (!pinned) autoSelect = true;
    const live = currentDevice();
    const next = pinned || (live?.active && live.revision ? live : null);
    const changed = next?.id !== report?.session.id;
    if (changed) {
      previewPanel.clear();
      cancelSearch();
      if (
        $("#dialog[open]") &&
        !$("#devices") &&
        !$(".screenSettings") &&
        !$("#captureForm") &&
        !$("#savedRecordings") &&
        !$("#resetSaved") &&
        !$("#dialog [data-install]")
      )
        $("#dialog").close();
      inspector.reset();
      filter = exclude = "";
      localFilters.clear();
      logFilters.clear();
      polling = true;
      logPage = undefined;
      sessionId = undefined;
      report = undefined;
      virtualTable.dispose();
      if (next) $("#main").innerHTML = empty(tr("Loading device…"));
    }
    if (!next) {
      if (
        fresh ||
        changed ||
        statusChanged ||
        recordingsChanged ||
        renderedView !== view
      ) {
        if (view === "plugins") await integrations.loadCatalog();
        if (n !== generation) return;
        inspector.accept({});
        render();
      }
      return;
    }
    const reading = () =>
      !fresh &&
      !changed &&
      (!polling ||
        $("#dialog").open ||
        $(".virtual")?.scrollTop > 0 ||
        searchRequest ||
        document.activeElement?.matches(
          "textarea, #crashTime, #integrationSearch",
        ));
    if (reading()) {
      if (
        !fresh &&
        !changed &&
        live?.active &&
        polling &&
        autoSelect &&
        next.revision !== meta()?.revision &&
        $(".virtual")?.scrollTop > 0 &&
        !$("#jumpLive")
      ) {
        $("#top").insertAdjacentHTML(
          "beforeend",
          `<button class="link" id="jumpLive" data-action="latest">${tr("Latest ↓")}</button>`,
        );
      }
      return;
    }
    if (
      !fresh &&
      !changed &&
      !statusChanged &&
      next.revision === meta()?.revision &&
      (view !== "sessions" || !recordingsChanged)
    )
      return;
    const target = next.id;
    const url = kinds[view] ? logUrl(target) : null;
    const [summary, page, details] = await Promise.all([
      url ||
      [
        "health",
        "sessions",
        "state",
        "storage",
        "keychain",
        "keystore",
      ].includes(view)
        ? null
        : get("/summary/" + target),
      url ? get(url) : null,
      inspector.fetchView(view, target),
    ]);
    if (n !== generation || reading() || (url && url !== logUrl(target)))
      return;
    sessionId = target;
    report = {
      session: next,
      summary: summary?.summary || page?.summary || { counts: {} },
    };
    inspector.accept(details);
    logPage = page && { ...page, url };
    if (!fresh && !changed && !statusChanged && renderedView === view) {
      if (url && $("#rows")) {
        const errors = page.summary.counts.error;
        const badge = $("#rail [data-nav=timeline] .count");
        if ((Number(badge?.textContent) || 0) !== errors) shell();
        mountLogs();
        return;
      }
      if (view === "state" || view === "storage") return;
    }
    const focus = document.activeElement;
    const controls = "#main .tableFilters :is(input, select)";
    const index =
      fresh || changed
        ? -1
        : [...document.querySelectorAll(controls)].indexOf(focus);
    const selection =
      index >= 0 && focus.type === "search"
        ? [focus.selectionStart, focus.selectionEnd]
        : null;
    const draft = !fresh &&
      !changed &&
      $("#range") && [$("#from").value, $("#to").value];
    render();
    if (draft && $("#range")) [$("#from").value, $("#to").value] = draft;
    if (index >= 0) {
      const field = document.querySelectorAll(controls)[index];
      if (field && field.type === focus.type) {
        field.focus({ preventScroll: true });
        if (selection) field.setSelectionRange(...selection);
      }
    }
  } finally {
    if (n === generation) {
      busy = false;
      if (fresh) schedulePoll();
    }
  }
}
function failure(err) {
  cpuPanel.reset();
  previewPanel.clear();
  if (online) toast(err.message);
  online = false;
  projectSetup.sync();
  if (autoSelect && view !== "debugger") {
    report = undefined;
    sessionId = undefined;
    logPage = undefined;
    cancelSearch();
    virtualTable.dispose();
    $("#main").innerHTML = empty(tr("Inspector offline. Retrying…"));
  }
  shell();
}
function navigate(key, keepSettings = false) {
  if (!visible(key)) return;
  previewPanel.clear();
  if (!keepSettings) $("#dialog").close();
  document.body.classList.remove("open");
  if (key !== "debugger") {
    leaveDebugger?.();
    leaveDebugger = null;
  }
  cancelSearch();
  virtualTable.dispose();
  if (kinds[view]) logFilters.set(view, [filter, exclude]);
  if (view === "timeline" && key !== view) inspector.restoreTimelineFilters();
  view = key;
  renderedView = undefined;
  [filter, exclude] = logFilters.get(key) || ["", ""];
  logPage = undefined;
  if (keepSettings) {
    history.replaceState(null, "", "#" + key);
    shell();
  } else location.hash = key;
  window.scrollTo(0, 0);
  return load(true);
}
function downloadJSON(name, value, indent = 2) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, indent)], {
      type: "application/json",
    }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function click(e) {
  const button = e.target.closest("button,tr[tabindex]");
  if (!button) return;
  const d = button.dataset;
  if (d.cpu) return cpuPanel.click(d);
  if (d.screenToggle) return changeScreens(d.screenToggle);
  if (d.inspect || d.jump || d.trace || d.zoom)
    return inspector.click(d, button);
  if (d.connection) return connectionPanel.follow(d);
  if (d.android) return androidPort.click(d);
  if (d.install) {
    help(d.install);
    return;
  }
  if (d.example) {
    if (!d.nav) return integrations.select(d.example);
    integrations.choose(d.example);
  }
  if (d.nav) return navigate(d.nav);
  if (d.action === "pick") return showDevices();
  if (d.device) return chooseDevice(d.device);
  if (d.component) return component(d.component);
  if (d.screen) return showScreen(d.screen);
  if (d.at) return nearby(button);
  if (d.event) {
    const id = sessionId,
      previous = view;
    const event = await get(`/event/${id}/${d.event}`);
    if (id !== sessionId || previous !== view) return;
    if (event.type === "render") return nearby(null, event);
    if (["network", "error", "state", "storage", "socket"].includes(event.type))
      return showEvent(event);
    return dialog(
      event.type + " · " + timestamp(event.at),
      code(JSON.stringify(event, null, 2)),
      true,
    );
  }
  if (d.remove)
    return dialog(
      tr("Delete session?"),
      `<p>${tr("Delete all events for {0} from this database?", esc(sessions.find((s) => s.id === d.remove).build))}</p><button class="outline" data-delete="${d.remove}">${tr("Delete session")}</button>`,
    );
  if (d.delete) {
    await get("/sessions/" + d.delete, { method: "DELETE" });
    $("#dialog").close();
    return load(true);
  }
  if (d.select) {
    sessionId = d.select;
    autoSelect = false;
    polling = true;
    return navigate(view === "sessions" ? homeScreen() : view);
  }
  if (d.chart) {
    if (view === "health") healthChart = d.chart;
    else chart = d.chart;
    document
      .querySelectorAll("[data-chart]")
      .forEach((b) =>
        b.classList.toggle("active", b.dataset.chart === chartKey()),
      );
    draw();
    return;
  }
  switch (d.action) {
    case "follow":
      autoSelect = true;
      polling = true;
      return load(true);
    case "capture":
      return capturePanel.open(d.enable);
    case "saved-recordings":
      return capturePanel.saved();
    case "settings":
      document.body.classList.remove("open");
      settings();
      break;
    case "show-all":
      return changeScreens();
    case "menu":
      document.body.classList.toggle(innerWidth <= 920 ? "open" : "collapsed");
      break;
    case "help":
      document.body.classList.remove("open");
      help();
      break;
    case "close":
      $("#dialog").close();
      break;
    case "latest":
      return load(true);
    case "pause":
      polling = !polling;
      shell();
      if (polling) return load(true);
      break;
    case "copy":
    case "copyhost":
      await copyText(
        d.action === "copyhost"
          ? location.origin
          : button.previousElementSibling.textContent,
      );
      toast(tr("Copied to clipboard"));
      break;
    case "export": {
      downloadJSON("pulse-" + sessionId + ".json", { version: 2, ...report });
      break;
    }
  }
}
document.addEventListener("click", (e) =>
  click(e).catch((err) => toast(err.message)),
);
document.addEventListener("input", (e) => {
  if (!kinds[view] || !["search", "exclude"].includes(e.target.id)) return;
  if (e.target.id === "search") filter = e.target.value;
  else exclude = e.target.value;
  refreshLog(160);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches("tr[tabindex]")) e.target.click();
});
$("#dialog").addEventListener("close", () => {
  if (followTimeline()) schedulePoll();
});
$("#dialog").addEventListener("click", (e) => {
  if (e.target === $("#dialog")) $("#dialog").close();
});
$("#shade").onclick = () => document.body.classList.remove("open");
function fromHash() {
  const key = location.hash.slice(1);
  if ((key === "network" || key === "errors") && visible("timeline")) {
    history.replaceState(null, "", "#timeline");
    return "timeline";
  }
  if (visible(key)) return key;
  const fallback = homeScreen();
  if (key) history.replaceState(null, "", "#" + fallback);
  return fallback;
}
window.onhashchange = () => {
  const key = fromHash();
  if (key !== view) navigate(key).catch(failure);
};
new ResizeObserver(draw).observe($("#main"));
view = fromHash();
load(true).catch(failure);
function followTimeline() {
  return (
    view === "timeline" &&
    online &&
    polling &&
    autoSelect &&
    currentDevice()?.active &&
    meta()?.id === currentDevice().id &&
    !$("#dialog").open &&
    !$(".virtual")?.scrollTop &&
    !document.hidden
  );
}
function watchToken() {
  const d = capturePanel.device();
  if (!document.hidden && d?.capture?.pending)
    return `${d.id}/${d.revision}/${d.capture.revision}`;
  return followTimeline() ? sessionId + "/" + meta().revision : null;
}
function schedulePoll() {
  clearTimeout(tick);
  tick = setTimeout(poll, watchToken() ? 40 : 1000);
}
async function poll() {
  try {
    if (!document.hidden) {
      await load();
      previewPanel.tick();
    }
  } catch (e) {
    failure(e);
  } finally {
    schedulePoll();
  }
}
schedulePoll();

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) load().catch(failure);
});
async function nearby(row, selectedEvent) {
  const at = selectedEvent?.at ?? Number(row.dataset.at),
    id = sessionId;
  const [event, items] = await Promise.all([
    selectedEvent || get(`/event/${id}/${row.dataset.commitId}`),
    get(`/activity/${id}?at=${at}`),
  ]);
  if (
    (row && !row.isConnected) ||
    (!row && view !== "timeline") ||
    id !== sessionId
  )
    return;
  $("#commits .expanded")?.classList.remove("expanded");
  row?.classList.add("expanded");
  const content = items
    .map((e) => {
      const label =
        e.type === "network"
          ? e.method + " " + e.url
          : e.type === "state"
            ? e.plugin + " / " + e.name
            : e.type === "error"
              ? e.message
              : e.name + " · " + fmt(e.ms) + " ms";
      return `<details><summary>${tr("Earlier")} ${at - e.at} ${tr("ms")} · ${esc(e.type)} · ${esc(label)}</summary>${code(JSON.stringify(e.changes || e, null, 2))}</details>`;
    })
    .join("");
  const detail = `<h3>${tr("Commit #")}${event.commit} · ${tr("Instance #")}${event.instance}</h3>
  ${code(event.reasons.join("\n") || event.phase)}
  ${event.detail ? code(JSON.stringify(event.detail, null, 2)) : ""}
  <h3>${tr("Previous 500 ms")}</h3>${content || `<p>${tr("No recorded state, network, error or screen events.")}</p>`}`;
  if (!row)
    return dialog(
      event.name + " · " + timestamp(at),
      detail +
        `<button class="link" data-component="${esc(event.name)}">${tr("Re-renders")}</button>`,
      true,
    );
  const target = $("#changes");
  target.innerHTML = detail;
  target.scrollIntoView({ block: "nearest" });
}
