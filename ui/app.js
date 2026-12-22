"use strict";
const $ = (selector) => document.querySelector(selector);
const paths = {
  health: "M2 12h5l4-9 4 18 3-9h4",
  timeline: "M4 4v16M4 6h6v4H4m5 3h7v4H9m8-11h4m-2-2v4",
  insights: "M9 18h6m-5 3h4m-5-6a7 7 0 1 1 6 0v1H9z",
  compare: "M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4",
  sessions: "M3 11a9 9 0 1 1 2.5 7M3 4v7h6m3-4v5l3 2",
  renders: "m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5",
  screens: "M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2m3 17h2",
  network:
    "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M3 12h18m-9-9q-8 9 0 18 8-9 0-18",
  state:
    "M4 6a8 3 0 1 1 16 0 8 3 0 1 1-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0",
  errors: "M10.3 4q1.7-3 3.4 0l8 14q1.7 3-1.7 3H4q-3.4 0-1.7-3zM12 9v4m0 4h.01",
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
    : Number(x.toFixed(n)).toLocaleString("en-US", {
        maximumFractionDigits: n,
      });
const clock = (ms) =>
  String(Math.floor(ms / 60000)).padStart(2, "0") +
  ":" +
  String(Math.floor(ms / 1000) % 60).padStart(2, "0");
const timestamp = (ms) => clock(ms) + "." + String(ms % 1000).padStart(3, "0");
const date = (ms) =>
  new Date(ms).toLocaleString("en-GB", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
const titles = {
  health: "Memory & FPS",
  insights: "Insights",
  timeline: "Timeline",
  profile: "Profiler",
  keychain: "Keychain",
  keystore: "Keystore",
  compare: "Compare",
  sessions: "Sessions",
  screens: "Screens",
  renders: "Re-renders",
  network: "Network",
  state: "State",
  storage: "Storage",
  socket: "WebSocket",
  errors: "Errors",
  plugins: "Plugins",
};
const nativeDebugger = window.__TAURI_INTERNALS__?.invoke;
if (nativeDebugger) titles.debugger = "Debugger";
const sections = {
  Workspace: ["compare", "insights", "sessions"],
  Inspector: [
    "timeline",
    "health",
    "screens",
    "renders",
    "network",
    "socket",
    "state",
    "storage",
    "errors",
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
const kinds = {
  storage: "storage",
  socket: "socket",
  network: "network",
  state: "state",
  errors: "error",
};
const api = "/api/v1";
let sessions = [],
  ids = [],
  reports = [],
  view = "compare",
  renderedView,
  chart = "memory",
  side = 1,
  events = [],
  cursor,
  filter = "",
  renderEvents = [],
  renderName,
  renderCursor;
let generation = 0,
  timer,
  tick,
  polling = true,
  online = true,
  autoSelect = true;
const meta = (i) => sessions.find((s) => s.id === ids[i]);
const summary = (i) => reports[i]?.summary;
const selected = () => summary(side);
const source = (i) => meta(i)?.source;
const compatible = () => source(0) === source(1);
const same = () => ids[0] === ids[1];
const uri = (path) => api + path;
async function get(path, params) {
  const res = await fetch(uri(path), params);
  if (!res.ok) throw new Error((await res.json()).error || "Request failed");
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
      if (!document.execCommand("copy")) throw new Error("Copy failed");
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
    `<section><h3>${name}</h3>${sections[name]
      .map(
        (key) =>
          toggle(key) +
          (key === "storage"
            ? `<div class="storageTabs">${storageTabs.map(toggle).join("")}</div>`
            : ""),
      )
      .join("")}</section>`;
  dialog(
    "Settings",
    `<div class="screenSettings">
      <div class="settingsTitle"><h2>Visible screens</h2><button class="link" data-action="show-all">Show all</button></div>
      <p>Choose which screens to show on this device. Recording continues for hidden screens.</p>
      <div class="settingsGroups"><div>${group("Workspace")}${group("Developer")}</div>${group("Inspector")}</div>
      <div class="settingsFooter"><small role="status"></small><button class="primary" data-action="close">Done</button></div>
    </div>`,
    true,
  );
  syncSwitches();
}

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
      ? "Keep at least one screen visible."
      : `${count} of ${pages.length} sidebar screens visible`;
}

function changeScreens(key) {
  if (!key) hiddenScreens.clear();
  else if (!hiddenScreens.delete(key)) hiddenScreens.add(key);
  syncSwitches();
  try {
    localStorage.setItem(preferenceKey, JSON.stringify([...hiddenScreens]));
  } catch {
    $(".settingsFooter small").textContent = "Changes will last until reload.";
  }
  if (!visible(view)) return navigate(homeScreen(), true);
  if (view !== renderedView) shell();
  else render();
}

function shell() {
  const nav = (key) =>
    `<button data-nav="${key}" class="nav ${view === key || (key === "storage" && ["keychain", "keystore"].includes(view)) ? "on" : ""}">${icon(key)}${titles[key]}${key === "errors" && selected()?.counts.error ? `<span class="count">${selected().counts.error}</span>` : ""}</button>`;
  $("#rail").innerHTML =
    `<div class="brand"><img src="/logo.svg" width="34" height="34" alt="">Pulse <b>RN</b><button class="icon" data-action="settings" title="Settings" aria-label="Settings">${icon("settings")}</button></div>
    ${Object.entries(sections)
      .map(([name, keys]) => {
        const links = keys.filter(visible).map(nav).join("");
        return links ? `<div class="navlabel">${name}</div>${links}` : "";
      })
      .join("")}
    <div class="below"><button class="nav" data-action="help">${icon("help")}Quick start</button>
    <button class="server" data-action="copyhost"><i class="light ${online ? "" : "off"}"></i><span>${online ? "Server online" : "Disconnected"}<small>${esc(location.host)}</small></span>${icon("copy", 14)}</button></div>`;
  $("#top").innerHTML =
    `<button class="icon" data-action="menu" aria-label="Toggle sidebar">${icon("panel")}</button>
    <span class="divider"></span><span class="crumb">Workspace ${icon("right", 13)}</span><strong>${titles[view]}</strong><span class="space"></span>
    ${connectionStatus()}
    ${reports.length || view === "debugger" || (view === "sessions" && sessions.length) ? `<button class="primary" data-action="help">${icon("plug", 16)}Connect app</button>` : ""}`;
}

function connectionStatus() {
  if (view === "debugger") return '<span class="muted">Hermes · Metro</span>';
  if (!reports.length) return '<span class="muted">Waiting for app</span>';
  if (!autoSelect)
    return `<button class="connection" data-action="follow" title="Return to automatic session selection">${icon("live", 16)}Follow live</button>`;
  return `<button class="connection" data-action="pause">${icon("live", 16)}${polling ? "Live" : "Paused"}</button>`;
}

const waitingFor = {
  compare:
    "Record a run to see performance metrics. Connect a second build to compare them.",
  sessions: "Your recordings will appear here when the first event arrives.",
  insights: "Pulse RN will look for performance issues in recorded events.",
  timeline: "See requests, renders and state changes in the order they happen.",
  health:
    "Keep the app in the foreground to collect frame rate and available memory samples.",
  screens:
    "Add the agent’s screenListeners to your navigator and open a screen.",
  renders:
    "Use Inspect or Profile mode and interact with a component to see its updates.",
  network: "Make an HTTP request in the app to see its timing and status.",
  socket: "Enable sockets in the agent and open a WebSocket connection.",
  state: "Connect a state manager to the agent and trigger a state change.",
  storage:
    "Connect a storage library to the agent and perform a read or write.",
  keychain: "Observe Keychain operations or request a metadata snapshot.",
  keystore: "Observe Keystore operations or request a metadata snapshot.",
  errors: "Errors captured by the agent will appear here.",
  profile: "Select a recording to import a CPU profile.",
  plugins: "Connect the agent to start collecting plugin metrics.",
};

function waitingPage() {
  return (
    pageTitle(titles[view]) +
    `<section class="waiting">
    <div class="connectionArt" aria-hidden="true">${icon("screens", 30)}${icon("health", 38)}${icon("panel", 32)}</div>
    <h2>No app connected</h2>
    <p>Start the Pulse RN agent in your development build. ${waitingFor[view]}</p>
    <button class="primary" data-action="help">${icon("plug", 16)}Connect app</button>
    ${sessions.length && visible("sessions") ? `<button class="link" data-nav="sessions">Open saved sessions ${icon("arrow", 14)}</button>` : ""}
  </section>`
  );
}

function picker(i) {
  const s = meta(i);
  return `<button class="build ${i ? "b" : "a"}" data-pick="${i}"><span class="badge">${i ? "B" : "A"}</span><span class="buildtext"><small>${i ? "Candidate" : "Baseline"}</small><b>${esc(s.build)}</b></span>
    <span class="device">${icon("screens", 15)}${esc(s.device)}</span>${icon("down", 17)}</button>`;
}
const pair = () =>
  `<div class="pair">${picker(0)}<button class="swap" data-action="swap" title="Swap builds" aria-label="Swap builds">${icon("compare", 17)}</button>${picker(1)}</div>`;
function switcher() {
  return `<div class="switcher">${[0, 1].map((i) => `<button class="${i === side ? "active" : ""} ${i ? "b" : "a"}" data-side="${i}"><i></i>${esc(meta(i).build)}</button>`).join("")}</div>`;
}
const pageTitle = (title, actions = "") =>
  `<div class="pageTitle"><h1>${title}</h1>${actions}</div>`;
const empty = (message) => `<div class="empty">${message}</div>`;

function delta(a, b, higher = false, allow = true) {
  if (!allow || a == null || b == null || !a || same())
    return '<span class="muted">—</span>';
  const change = (b - a) / a;
  if (Math.abs(change) < 0.0005) return '<span class="delta neutral">0%</span>';
  return `<span class="delta ${change > 0 === higher ? "good" : "bad"}">${icon(change > 0 ? "up" : "decrease", 13)}${fmt(Math.abs(change) * 100)}%</span>`;
}
function kpis() {
  const native = source(1) === "android";
  const rn = source(1) === "rn";
  const metrics = [
    [
      "startup",
      summary(1).startup_kind === "Agent to first RAF"
        ? "First JS frame"
        : "Startup time",
      "launch",
      "ms",
      0,
    ],
    [
      "memory",
      rn ? "JS heap" : native ? "Process PSS" : "Avg. memory",
      "memory",
      "MiB",
      1,
    ],
    [
      "fps",
      native ? "UI frame rate" : rn ? "JS frame rate" : "Avg. FPS",
      "fps",
      "FPS",
      1,
    ],
    ["screen", "Screen open", "bolt", "ms", 0],
  ];
  return `<div class="kpis">${metrics
    .map(([key, title, ic, unit, digits]) => {
      const a = summary(0)[key],
        b = summary(1)[key];
      const valid =
        compatible() &&
        (key !== "startup" ||
          summary(0).startup_kind === summary(1).startup_kind);
      return `<section class="kpi"><div class="khead">${icon(ic, 17)}${title}</div>
      <div class="value">${fmt(b, digits)} <span>${unit}</span></div>
      <div class="base">${delta(a, b, key === "fps", valid)}<span>vs ${fmt(a, digits)} ${unit}</span></div></section>`;
    })
    .join("")}</div>`;
}
function chartPanel() {
  return `<section class="chart panel">
    <div class="panelHead"><h2>Performance over time</h2><div class="seg">${["memory", "fps"].map((k) => `<button data-chart="${k}" class="${chart === k ? "active" : ""}">${k === "memory" ? "Memory" : "FPS"}</button>`).join("")}</div></div>
    <div class="legend">${[0, 1].map((i) => `<span class="${i ? "b" : "a"}"><i></i>${esc(meta(i).build)}<small>${i ? "Candidate" : "Baseline"}</small></span>`).join("")}</div>
    <div id="plot"></div></section>`;
}

function draw() {
  const el = $("#plot");
  if (!el) return;
  const key = chart === "memory" ? 1 : 2;
  const series = reports.map(({ summary }) =>
    summary.samples.filter((p) => p[key] != null),
  );
  const points = series.flat();
  if (!points.length) {
    el.innerHTML = empty(
      "No " + (key === 1 ? "memory" : "FPS") + " samples in these sessions",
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
  const end = Math.max(1000, ...points.map((p) => p[0]));
  const peak = Math.max(1, ...points.map((p) => p[key]));
  const step =
    key === 1
      ? Math.max(
          1,
          Math.ceil(peak / 4 / (peak > 100 ? 10 : 1)) * (peak > 100 ? 10 : 1),
        )
      : Math.ceil(peak / 4);
  const x = (t) => left + (t / end) * w,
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
      `<text x="${x((end * i) / n)}" y="${height - 2}" text-anchor="middle">${end < 10000 ? fmt((end * i) / n / 1000) + "s" : clock((end * i) / n)}</text>`,
  ).join("");
  el.innerHTML = `<svg width="100%" height="100%">${grid}${ticks}${series
    .map((arr, i) => {
      if (!arr.length) return "";
      const path = line(arr),
        color = i ? "#5be7b4" : "#a18afb";
      const last = arr.at(-1);
      return `<defs><linearGradient id="fill${i}" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="${color}" stop-opacity=".16"/><stop offset="100%" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
      <path d="${path}L${x(last[0])} ${y(0)}H${x(arr[0][0])}Z" fill="url(#fill${i})"/>
      <path d="${path}" stroke="${color}" fill="none" stroke-width="2.1" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${x(last[0])}" cy="${y(last[key])}" r="3.3" fill="${color}"/>`;
    })
    .join("")}</svg><div id="marker"></div><div id="tip"></div>`;
  el.onpointermove = (e) => {
    const pos = Math.max(
      left,
      Math.min(width - right, e.clientX - el.getBoundingClientRect().left),
    );
    const t = ((pos - left) / w) * end;
    const tip = $("#tip"),
      marker = $("#marker");
    marker.style.cssText = `left:${pos}px;height:${h}px;top:${top}px;display:block`;
    tip.innerHTML =
      `<small>${clock(t)}</small>` +
      series
        .map((a, i) => {
          if (!a.length || t > a.at(-1)[0] + 1000 || t < a[0][0] - 1000)
            return "";
          const point = a.reduce((p, q) =>
            Math.abs(p[0] - t) < Math.abs(q[0] - t) ? p : q,
          );
          return `<div class="${i ? "b" : "a"}"><i></i>${esc(meta(i).build)} <b>${fmt(point[key])} ${key === 1 ? "MiB" : "FPS"}</b></div>`;
        })
        .join("");
    tip.style.cssText = `display:block;left:${Math.max(0, Math.min(pos + 14 > width - 200 ? pos - 210 : pos + 14, width - 190))}px`;
  };
  el.onpointerleave = () => {
    $("#tip").style.display = $("#marker").style.display = "none";
  };
}

function inspectTable(mode, brief = false) {
  const render = mode === "renders";
  const maps = reports.map((r) => r.summary[mode]);
  const all = [...new Set(maps.flatMap((m) => Object.keys(m)))];
  const val = (name, i) =>
    Object.hasOwn(maps[i], name)
      ? maps[i][name][render ? "updates" : "mean"]
      : null;
  all.sort((a, b) => (val(b, 1) ?? -1) - (val(a, 1) ?? -1));
  const names = brief
    ? all.slice(0, 5)
    : all.filter((name) => name.toLowerCase().includes(filter.toLowerCase()));
  const max = Math.max(
    1,
    ...names.flatMap((name) => [val(name, 0), val(name, 1)]),
  );
  const metric = (v, n = 0) =>
    v == null ? "—" : fmt(v, n) + (render ? "" : " ms");
  const rows = names
    .map((name) => {
      const a = val(name, 0),
        b = val(name, 1),
        item = Object.hasOwn(maps[1], name) ? maps[1][name] : null;
      const detail = brief
        ? ""
        : render
          ? `<td>${fmt(item?.mounts)}</td><td>${fmt(item?.timing.mean, 2)} ms</td><td>${fmt(item?.timing.total, 2)} ms</td>`
          : `<td>${fmt(item?.count)}</td><td>${fmt(item?.p95)} ms</td>`;
      return `<tr data-${render ? "component" : "screen"}="${esc(name)}" tabindex="0"><td><div class="rowname">${icon(render ? "code" : "screens", 15)}<strong>${esc(name)}</strong></div></td>
      <td class="bars"><span class="a" style="width:${(100 * a) / max}%"></span><span class="b" style="width:${(100 * b) / max}%"></span></td>
      <td>${metric(a)}</td><td class="bright">${metric(b)}</td><td>${delta(a, b, false, compatible())}</td>${detail}</tr>`;
    })
    .join("");
  return `<section class="panel tableBox"><div class="panelHead">${brief ? `<h2>${render ? "Component re-renders" : "Screen load times"}</h2>` : `<label class="search">${icon("search", 16)}<input type="search" id="search" autocomplete="off" placeholder="Find a ${render ? "component" : "screen"}…" value="${esc(filter)}"></label>`}
    ${brief ? `<button class="link" data-nav="${mode}">View all ${icon("arrow", 14)}</button>` : `<span class="muted">${all.length} ${render ? "components" : "screens"}</span>`}</div>
    <div class="results">${!rows ? empty(filter ? "No matches" : render ? "No component renders yet" : "No screen measurements yet") : `<div class="overflow"><table><thead><tr><th>${render ? "Component" : "Screen"}</th><th class="bars"></th><th class="a"><i></i>Base</th><th class="b"><i></i>New</th><th>Change</th>${brief ? "" : render ? "<th>B mounts</th><th>B avg.</th><th>B total</th>" : "<th>B opens</th><th>B p95</th>"}</tr></thead><tbody>${rows}</tbody></table></div>`}</div></section>`;
}

const code = (s) =>
  `<div class="code"><pre>${esc(s)}</pre><button class="icon" data-action="copy" aria-label="Copy snippet">${icon("copy", 16)}</button></div>`;
function plugins() {
  const examples = inspector
    .catalog()
    .map((p) => [p.name, p.description, p.example]);
  return (
    pageTitle("Plugins", switcher()) +
    `<section class="panel tableBox"><div class="panelHead"><h2>Plugin metrics</h2></div>
    ${
      selected().metrics.length
        ? `<div class="overflow"><table><thead><tr><th>Plugin</th><th>Metric</th><th>Samples</th><th>Mean</th><th>p95</th></tr></thead><tbody>${selected()
            .metrics.map(
              (m) =>
                `<tr><td>${esc(m.plugin)}</td><td>${esc(m.name)}</td><td>${m.stats.count}</td><td>${fmt(m.stats.mean)} ${esc(m.unit)}</td><td>${fmt(m.stats.p95)} ${esc(m.unit)}</td></tr>`,
            )
            .join("")}</tbody></table></div>`
        : empty("No custom metrics in this session.")
    }</section>
    <section class="panel prose"><h2>Local WebAssembly analyzer</h2><p>Runs in a temporary worker with four numeric metrics. No host imports. Select frame-ms.wasm to compute milliseconds per frame.</p><div class="chips"><label class="outline">Run .wasm<input type="file" id="wasm" accept=".wasm" hidden></label><span id="wasmResult"></span></div></section>
    <div class="two integrations">${examples.map(([name, desc, s]) => `<section class="panel prose"><h2>${name}</h2><p>${desc}</p>${code(s)}</section>`).join("")}</div>
    <section class="panel prose"><h2>Local HTTP API · v1</h2><p>External tools can read the same JSON as this inspector. Send batches to POST /api/v1/events using a unique session ID. See README.md for the event schema.</p>
    ${code(`curl ${location.origin}/api/v1/sessions\ncurl ${location.origin}/api/v1/summary/${ids[side]}\ncurl ${location.origin}/api/v1/events/${ids[side]}/render`)}</section>`
  );
}

function sessionsPage() {
  return (
    pageTitle(
      "Sessions",
      ids.length
        ? `<button class="outline" data-inspect="series">${icon("compare", 16)}Compare all runs</button>`
        : "",
    ) +
    `<section class="panel tableBox"><div class="overflow"><table class="sessiontable"><thead><tr><th>Build</th><th>Device</th><th>Source</th><th>Recorded</th><th>Set as</th><th></th></tr></thead><tbody>${sessions
      .map(
        (
          s,
        ) => `<tr><td><strong>${esc(s.build)}</strong>${s.active ? " · Live" : ""}</td><td>${esc(s.device)}</td><td>${s.source === "rn" ? "React Native" : s.source}</td><td>${date(s.created)}</td><td>
    ${[0, 1].map((i) => `<button class="assign ${ids[i] === s.id ? (i ? "selected b" : "selected a") : ""}" data-assign="${i}" data-id="${s.id}">${i ? "B" : "A"}</button>`).join("")}</td>
    <td><button class="icon" aria-label="Delete session" data-remove="${s.id}">${icon("trash", 15)}</button></td></tr>`,
      )
      .join("")}</tbody></table></div></section>
    <p class="note">Select a baseline (A) and a candidate (B). Choose the same recording twice to inspect a single session.</p>`
  );
}

function eventRows() {
  const minTime = Math.min(...events.map((e) => e.at - (e.ms || 0)));
  const windowSize = Math.max(
    1,
    Math.max(...events.map((e) => e.at)) - minTime,
  );
  const matches = events
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => inspector.matches(e))
    .filter(
      ({ e }) =>
        !filter ||
        JSON.stringify(e).toLowerCase().includes(filter.toLowerCase()),
    );
  const content = matches
    .map(({ e, i }) => {
      const badge =
        view === "socket"
          ? e.direction
          : view === "storage"
            ? e.operation
            : view === "network"
              ? e.method
              : view === "state"
                ? e.plugin
                : e.name;
      return `<tr tabindex="0" data-event="${i}"><td class="mono">${timestamp(e.at)}</td><td><span class="tag">${esc(badge)}</span></td>
      <td class="stretch"><strong>${esc(inspector.eventName(e))}</strong>${view === "network" ? `<div class="waterfall"><i style="left:${(100 * (e.at - e.ms - minTime)) / windowSize}%;width:${(100 * e.ms) / windowSize}%"></i></div>` : ""}</td>
      ${view === "network" ? `<td><span class="delta ${e.status >= 400 || !e.status ? "bad" : "good"}">${e.status || "Failed"}</span></td><td>${fmt(e.ms)} ms</td>` : ""}
      <td>${icon("right", 15)}</td></tr>`;
    })
    .join("");
  return (
    (content
      ? `<div class="overflow"><table class="logs"><tbody>${content}</tbody></table></div>`
      : empty(filter ? "No matches in loaded events" : waitingFor[view])) +
    (cursor
      ? '<button class="more" data-action="more">Load older events</button>'
      : "")
  );
}
function logs() {
  return (
    pageTitle(titles[view], switcher()) +
    inspector.logTools(view) +
    `<section class="panel tableBox">
    <div class="panelHead"><label class="search">${icon("search", 16)}<input type="search" id="search" autocomplete="off" placeholder="Filter loaded events…" value="${esc(filter)}"></label><span class="muted">${events.length} of ${selected().counts[kinds[view]] || 0}</span></div>
    <div id="rows">${eventRows()}</div></section>`
  );
}
function render() {
  renderedView = view;
  shell();
  if (!reports.length) {
    $("#main").innerHTML =
      view === "sessions" && sessions.length ? sessionsPage() : waitingPage();
    return;
  }
  const dropped = reports.some((r) => r.summary.dropped);
  const notices = [
    !compatible()
      ? "Different data sources. Percentage comparisons are disabled."
      : null,
    !same() && meta(0).device !== meta(1).device
      ? "These sessions used different devices."
      : null,
    compatible() &&
    summary(0).startup_kind &&
    summary(1).startup_kind &&
    summary(0).startup_kind !== summary(1).startup_kind
      ? "Different startup metrics. The startup delta is unavailable."
      : null,
    reports.some((r) => r.summary.evicted)
      ? "Older events have expired. Metrics reflect the retained history."
      : null,
    same()
      ? "Inspecting one session. Select another build to see changes."
      : null,
    dropped ? "The agent dropped events. This report is incomplete." : null,
  ].filter(Boolean);
  const warning = notices.length
    ? `<p class="notice">${notices.join(" ")}</p>`
    : "";
  let html;
  if (inspector.views.has(view)) html = inspector.renderView();
  else if (view === "sessions") html = sessionsPage();
  else if (view === "plugins") html = plugins();
  else if (kinds[view]) html = logs();
  else {
    html =
      pageTitle(
        view === "compare" ? "Build comparison" : titles[view],
        `<button class="outline" data-action="export">${icon("export", 16)}Export report</button>`,
      ) +
      pair() +
      warning;
    if (view === "compare")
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
        `<p class="note">${view === "renders" ? "Select a component to see individual commits and likely triggers. Times include children and exclude mounts." : "Times show mean opening duration. Select a screen for sample counts and p95."}</p>`;
  }
  $("#main").innerHTML = html;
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
  const el = $("#dialog");
  el.className = wide ? "wide" : "";
  el.innerHTML = `<div class="dhead"><h2>${esc(title)}</h2><button class="icon" data-action="close" aria-label="Close">${icon("close")}</button></div><div class="dcontent">${content}</div>`;
  if (!el.open) el.showModal();
  el.scrollTop = 0;
}
function showSessionList(i) {
  dialog(
    "Select " + (i ? "candidate" : "baseline"),
    sessions
      .map(
        (
          s,
        ) => `<button class="option ${ids[i] === s.id ? "chosen" : ""}" data-id="${s.id}" data-assign="${i}">
    <div><b>${esc(s.build)}</b><small>${esc(s.device)} · ${s.source}</small></div>${date(s.created)}</button>`,
      )
      .join(""),
  );
}
function showEvent(e) {
  if (view === "storage" || view === "socket")
    return dialog(e.name || e.url, code(JSON.stringify(e, null, 2)), true);
  const details =
    view === "network"
      ? `${inspector.networkTools(e)}<p>${esc(e.method)} · ${e.status || "Failed"} · ${fmt(e.ms)} ms</p>${code(e.url)}${["request", "response"].map((k) => `<h3>${k === "request" ? "Request" : "Response"} headers</h3>${code(JSON.stringify(e[k]?.headers ?? {}, null, 2))}<h3>Body</h3>${code(typeof e[k]?.body === "string" ? e[k].body : JSON.stringify(e[k]?.body ?? null, null, 2))}`).join("")}`
      : view === "state"
        ? `<h3>${esc(e.name)}</h3>${code(JSON.stringify(e.changes, null, 2))}`
        : `<p>${esc(e.message)}</p>${e.stack ? code(e.stack) : ""}`;
  dialog(
    (e.plugin || e.name || "Network request") + " · " + timestamp(e.at),
    details,
    true,
  );
}

function showScreen(name) {
  dialog(
    name,
    reports
      .map(({ summary: s }, i) => {
        const row = Object.hasOwn(s.screens, name) ? s.screens[name] : null;
        return `<h3 class="${i ? "b" : "a"}"><i></i>${esc(meta(i).build)}</h3><p>${row ? `${row.count} opens · Avg ${fmt(row.mean)} ms · p95 ${fmt(row.p95)} ms` : "No measurements"}</p>`;
      })
      .join(""),
  );
}

async function component(name, more = false) {
  renderName = name;
  const id = ids[side];
  const r = await get(
    `/events/${id}/render?name=${encodeURIComponent(name)}${more ? "&before=" + renderCursor : ""}`,
  );
  if (id !== ids[side] || renderName !== name) return;
  renderEvents = more ? renderEvents.concat(r.events) : r.events;
  renderCursor = r.before;
  const c = Object.hasOwn(selected().renders, name)
    ? selected().renders[name]
    : null;
  const previous = $(".dcontent")?.scrollTop;
  dialog(
    name,
    `<div class="componentHead">${switcher()}</div>${
      c
        ? `<p>${c.mounts} mount${c.mounts === 1 ? "" : "s"} · ${c.updates} update${c.updates === 1 ? "" : "s"} · ${fmt(c.timing.total, 2)} ms total · ${fmt(c.timing.p95, 2)} ms p95</p>
    <div class="chips">${Object.entries(c.reasons)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([k, v]) => `<span class="tag">${esc(k)} × ${v}</span>`)
      .join("")}</div>
    <p>Likely triggers from React DevTools. Select a row for preceding events. Timing alone does not establish cause.</p>
    <div class="overflow"><table><thead><tr><th>Time</th><th>Commit</th><th>Instance</th><th>Phase</th><th>Duration</th><th>Changes</th></tr></thead><tbody>${renderEvents.map((e) => `<tr tabindex="0" data-at="${e.at}"><td class="mono">${timestamp(e.at)}</td><td>#${e.commit}</td><td>#${e.instance}</td><td>${e.phase}</td><td>${fmt(e.ms, 2)} ms</td><td class="wrap">${e.reasons.map(esc).join("<br>") || "—"}${e.detail ? `<small>${e.detail.refs.map(esc).join(" · ")}<br>Parent ${esc(e.detail.parent || "—")} · Self ≈ ${fmt(e.detail.self_ms, 2)} ms</small>` : ""}</td></tr>`).join("")}</tbody></table></div>
    ${renderCursor ? '<button class="more" data-action="moreRenders">Load older renders</button>' : ""}`
        : empty("Component absent from this session")
    }`,
    true,
  );
  if (more) $(".dcontent").scrollTop = previous;
}
function help(mode = "light", install = "npm") {
  const local = install === "standalone";
  dialog(
    "Connect your app",
    `${visible("debugger") ? '<p>For breakpoints and stepping, open <button class="outline" data-nav="debugger">Debugger</button> with a Hermes development build running in Metro. You can skip the agent setup below.</p>' : ""}
    <div class="seg"><button data-install="npm" class="${local ? "" : "active"}">npm</button><button data-install="standalone" class="${local ? "active" : ""}">Standalone</button></div>
    <p>Run one setup command in your React Native project. Start the agent only once.</p>
    ${code(local ? "curl -fsS " + location.origin + "/pulse-rn.js -o pulse-rn.js && curl -fsS " + location.origin + "/pulse-rn.d.ts -o pulse-rn.d.ts" : "npm install -D @madreir/react-native-pulse")}
    <h3>1 · Connect the development device</h3>
    <p>iOS Simulator uses the local server directly. For Android, run</p>
    ${code("adb reverse tcp:" + location.port + " tcp:" + location.port)}
    <h3>2 · Select a capture mode</h3>
    <div class="seg">${["light", "inspect", "profile"].map((k) => `<button data-mode="${k}" class="${mode === k ? "active" : ""}">${k[0].toUpperCase() + k.slice(1)}</button>`).join("")}</div>
    <p>${mode === "light" ? "Startup, FPS, JS heap, errors and HTTP metadata. No render inspection or request bodies by default." : mode === "inspect" ? "Adds component renders, JS delays, request bodies and state values." : "Adds reference comparisons and estimated self time. Restrict profileComponent to your target."}</p>
    ${code(`const pulse = __DEV__\n  ? require('${local ? "./pulse-rn" : "@madreir/react-native-pulse"}').start({\n    mode: '${mode}', build: 'v1.0.0', device: 'Pixel 8'${mode === "profile" ? ",\n    profileComponent: name => name.startsWith('Product')" : ""}${location.port === "7391" ? "" : ",\n    endpoint: '" + location.origin + "'"}\n  })\n  : undefined`)}
    <p>Reload the app. Each launch creates a new session. Change the build name for your next recording. The server stores local development data in SQLite.</p>
    <h3>3 · Add screen timings</h3>
    <p>For React Navigation stacks, pass the returned agent's screenListeners to the navigator. Use startScreen(name) for custom timings.</p>
    ${code("<Stack.Navigator screenListeners={pulse?.screenListeners}>")}
    <p>Request bodies and state may contain private information. Use test data or disable capture with bodies: false and stateValues: false.</p>
    ${visible("plugins") ? `<button class="outline" data-nav="plugins">${icon("plugins", 16)}Explore plugins</button>` : ""}`,
    true,
  );
}

async function load(fresh = false) {
  const n = ++generation;
  if (view === "debugger") {
    if (leaveDebugger) return;
    shell();
    const root = $("#main");
    root.innerHTML = empty("Opening debugger…");
    const { mount } = await import("./debugger.js");
    if (n === generation) leaveDebugger = mount(root, nativeDebugger);
    return;
  }
  const list = await get("/sessions");
  if (n !== generation) return;
  if (!fresh && online && JSON.stringify(sessions) === JSON.stringify(list))
    return;
  if (!fresh && $("#dialog").open) return;
  const live = list.filter((s) => s.active);
  const pinned = ids.map((id) => list.find((s) => s.id === id)).filter(Boolean);
  if (!pinned.length) autoSelect = true;
  if (autoSelect && !live.length) {
    sessions = list;
    ids = [];
    reports = [];
    events = [];
    filter = "";
    inspector.reset();
    inspector.accept({});
    online = true;
    polling = true;
    render();
    return;
  }
  const next = autoSelect
    ? [live[1] || live[0], live[0]]
    : [pinned[0], pinned[1] || pinned[0]];
  const target = next[side].id;
  const changed = next.some(
    (s, i) => s.id !== ids[i] || s.revision !== meta(i)?.revision,
  );
  const cache = new Map();
  const fetchSummary = (id) => {
    if (!cache.has(id)) cache.set(id, get("/summary/" + id));
    return cache.get(id);
  };
  const results = await Promise.all([
    ...next.map((s, i) =>
      !fresh &&
      reports[i] &&
      s.id === ids[i] &&
      s.revision === meta(i)?.revision
        ? reports[i]
        : fetchSummary(s.id),
    ),
    kinds[view] && (fresh || changed)
      ? get(`/events/${target}/${kinds[view]}?${inspector.filterBy()}`)
      : null,
    inspector.fetchView(view, target),
  ]);
  if (
    n !== generation ||
    (!fresh &&
      ($("#dialog").open ||
        document.activeElement?.matches("input,select,textarea")))
  )
    return;
  sessions = list;
  ids = next.map((s) => s.id);
  reports = results.slice(0, 2);
  inspector.accept(results[3]);
  if (results[2]) {
    events = results[2].events;
    cursor = results[2].before;
  }
  online = true;
  render();
}
function failure(err) {
  if (online) toast(err.message);
  online = false;
  if (reports.length) shell();
  else $("#main").innerHTML = empty("Unable to connect. Retrying…");
}
function navigate(key, keepSettings = false) {
  if (!visible(key)) return;
  if (!keepSettings) $("#dialog").close();
  document.body.classList.remove("open");
  if (key !== "debugger") {
    leaveDebugger?.();
    leaveDebugger = null;
  }
  view = key;
  renderedView = undefined;
  inspector.reset();
  filter = "";
  events = [];
  if (keepSettings) {
    history.replaceState(null, "", "#" + key);
    shell();
  } else location.hash = key;
  window.scrollTo(0, 0);
  return load(true);
}
async function click(e) {
  const button = e.target.closest("button,tr[tabindex]");
  if (!button) return;
  const d = button.dataset;
  if (d.screenToggle) return changeScreens(d.screenToggle);
  if (d.inspect || d.jump || d.trace || d.zoom)
    return inspector.click(d, button);
  if (d.mode || d.install) {
    const top = $(".dcontent").scrollTop;
    help(
      d.mode || $("#dialog [data-mode].active")?.dataset.mode,
      d.install || $("#dialog [data-install].active")?.dataset.install,
    );
    $(".dcontent").scrollTop = top;
    return;
  }
  if (d.nav) return navigate(d.nav);
  if (d.pick) return showSessionList(+d.pick);
  if (d.component) return component(d.component);
  if (d.screen) return showScreen(d.screen);
  if (d.at) return nearby(button);
  if (d.event) return showEvent(events[d.event]);
  if (d.remove)
    return dialog(
      "Delete session?",
      `<p>Delete all events for ${esc(sessions.find((s) => s.id === d.remove).build)} from this database?</p><button class="outline" data-delete="${d.remove}">Delete session</button>`,
    );
  if (d.delete) {
    await get("/sessions/" + d.delete, { method: "DELETE" });
    $("#dialog").close();
    return load(true);
  }
  if (d.assign) {
    autoSelect = false;
    if (!ids.length) ids = [d.id, d.id];
    ids[+d.assign] = d.id;
    $("#dialog").close();
    return load(true);
  }
  if (d.side) {
    side = +d.side;
    inspector.reset();
    if ($("#dialog").open) return component(renderName);
    return load(true);
  }
  if (d.chart) {
    chart = d.chart;
    document
      .querySelectorAll("[data-chart]")
      .forEach((b) => b.classList.toggle("active", b.dataset.chart === chart));
    draw();
    return;
  }
  switch (d.action) {
    case "follow":
      autoSelect = true;
      polling = true;
      return load(true);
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
    case "swap":
      autoSelect = false;
      ids.reverse();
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
      toast("Copied to clipboard");
      break;
    case "more": {
      const current = view,
        id = ids[side];
      const page = await get(
        `/events/${id}/${kinds[view]}?before=${cursor}&${inspector.filterBy()}`,
      );
      if (view !== current || id !== ids[side]) return;
      events.push(...page.events);
      cursor = page.before;
      polling = false;
      render();
      break;
    }
    case "moreRenders":
      return component(renderName, true);
    case "export": {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob(
          [
            JSON.stringify(
              { version: 1, baseline: reports[0], candidate: reports[1] },
              null,
              2,
            ),
          ],
          { type: "application/json" },
        ),
      );
      a.download = "pulse-" + ids.join("-") + ".json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      break;
    }
  }
}
document.addEventListener("click", (e) =>
  click(e).catch((err) => toast(err.message)),
);
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    filter = e.target.value;
    if (kinds[view]) $("#rows").innerHTML = eventRows();
    else {
      const holder = document.createElement("template");
      holder.innerHTML = inspectTable(view);
      $(".results").replaceWith(holder.content.querySelector(".results"));
    }
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches("tr[tabindex]")) e.target.click();
});
$("#dialog").addEventListener("click", (e) => {
  if (e.target === $("#dialog")) $("#dialog").close();
});
$("#shade").onclick = () => document.body.classList.remove("open");
function fromHash() {
  const key = location.hash.slice(1);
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
async function poll() {
  try {
    if (
      view !== "debugger" &&
      polling &&
      !document.hidden &&
      !$("#dialog").open &&
      !document.activeElement?.matches("input,select,textarea")
    )
      await load();
  } catch (e) {
    failure(e);
  } finally {
    tick = setTimeout(poll, 1600);
  }
}
tick = setTimeout(poll, 1600);

async function nearby(row) {
  if (row.nextElementSibling?.classList.contains("activity")) {
    row.nextElementSibling.remove();
    row.classList.remove("expanded");
    return;
  }
  const at = Number(row.dataset.at);
  const items = await get(`/activity/${ids[side]}?at=${at}`);
  if (!row.isConnected) return;
  $("#dialog .activity")?.remove();
  $("#dialog .expanded")?.classList.remove("expanded");
  row.classList.add("expanded");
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
      return `<details><summary>${at - e.at} ms earlier · ${esc(e.type)} · ${esc(label)}</summary>${code(JSON.stringify(e.changes || e, null, 2))}</details>`;
    })
    .join("");
  row.insertAdjacentHTML(
    "afterend",
    `<tr class="activity"><td colspan="6"><strong>Previous 500 ms</strong>
    ${content || "<p>No recorded state, network, error or screen events.</p>"}</td></tr>`,
  );
}
