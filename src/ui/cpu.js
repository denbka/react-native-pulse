"use strict";

// Profiles belong to a live runtime. Keep source locations and sampled stacks
// in the desktop window, separate from the session's imported CPU profile.
const cpuPanel = (() => {
  let profiler,
    port = 8081,
    reveal;
  const hasTimer = (device) =>
    !device?.capture ||
    (device.capture.enabled.includes("thread") &&
      !device.capture.missing.includes("thread"));
  const live = () =>
    nativeDebugger &&
    autoSelect &&
    currentDevice()?.active &&
    currentDevice().id === sessionId &&
    currentDevice().source === "rn" &&
    hasTimer(currentDevice());
  const active = () => profiler?.client && !profiler.client.closed;
  const enabled = () => active() && !profiler.sourceOnly;
  function reset() {
    const old = profiler;
    profiler = reveal = undefined;
    old?.stop();
  }
  window.addEventListener("pagehide", reset);
  function checkSession(device) {
    if (
      profiler &&
      (!autoSelect ||
        device?.id !== profiler.id ||
        (!device?.capture?.pending &&
          !hasTimer(device) &&
          !profiler.sourceOnly) ||
        (!device.active && !profiler.debugger))
    )
      reset();
  }
  function status() {
    if (!live()) return "";
    const on = enabled();
    return `<button class="cpuToggle" role="switch" aria-checked="${!!on}" data-cpu="toggle">${profiler?.connecting ? tr("Connecting…") : tr("Auto CPU profiling")}<span></span></button>`;
  }
  function message() {
    const error = profiler?.error;
    if (!error) return "";
    const text =
      error === "target"
        ? tr("Select the Metro target running this Pulse session.")
        : error === "agent"
          ? tr(
              "No timer signal. Update the Pulse agent and enable thread monitoring.",
            )
          : error === "reload"
            ? tr("The app reloaded. Start profiling again.")
            : error === "paused"
              ? tr("Profiling stopped at a debugger pause.")
              : tr("CPU profiling unavailable. {0}", error);
    return `<p class="cpuError" role="alert">${esc(text)}</p>`;
  }
  function update() {
    document.body.classList.toggle("profiling", !!enabled());
    if (view === "health" && report && !$("#dialog").open) render();
  }
  async function discover() {
    const select = $("#cpuTarget"),
      button = $("#cpuStart");
    const input = $("#cpuPort");
    if (!input.reportValidity()) return;
    const requestedPort = (port = input.valueAsNumber);
    button.disabled = true;
    select.innerHTML = `<option value="">${tr("Looking for devices…")}</option>`;
    try {
      const targets = await nativeDebugger("hermes", {
        session: 0,
        request: { op: "targets", port },
      });
      if (!select.isConnected || input.valueAsNumber !== requestedPort) return;
      select.innerHTML =
        targets
          .map(
            (t) =>
              `<option value="${esc(t.id)}">${esc([t.device, t.app || t.title].filter(Boolean).join(" · ") || t.id)}</option>`,
          )
          .join("") || `<option value="">${tr("No devices")}</option>`;
      const match = targets.find((t) => t.device === currentDevice()?.device);
      if (match) select.value = match.id;
      button.disabled = !select.value;
    } catch {
      if (input.valueAsNumber !== requestedPort) return;
      select.innerHTML = `<option value="">${tr("No connection")}</option>`;
    }
  }
  function setup() {
    dialog(
      tr("Auto CPU profiling"),
      `
      <p>${tr("Select the Hermes app running this session. Sampling adds overhead. Captures stay in this window until you change sessions.")}</p>
      <form class="tools" id="cpuSetup"><label>Metro <input id="cpuPort" aria-label="${tr("Metro port")}" type="number" required min="1024" max="65535" value="${port}"></label>
      <button class="outline">${tr("Refresh targets")}</button></form>
      <div class="tools"><select id="cpuTarget" aria-label="${tr("Device")}"></select>
      <button class="primary" data-cpu="start" id="cpuStart" disabled>${tr("Start profiling")}</button></div>`,
    );
    $("#cpuSetup").onsubmit = (e) => {
      e.preventDefault();
      discover();
    };
    $("#cpuPort").oninput = () => {
      $("#cpuStart").disabled = true;
      $("#cpuTarget").replaceChildren();
    };
    return discover();
  }
  function functionLink(frame, key) {
    const label = esc(frame.name);
    if (!frame.location || !visible("debugger")) return `<span>${label}</span>`;
    const path = frame.path.split(/[/\\]/).pop();
    return `<button class="link cpuFunction" data-cpu="source" data-frame-key="${key}" title="${esc(frame.path)}:${frame.line + 1}"><b>${label}</b><span>${esc(path)}:${frame.line + 1}</span></button>`;
  }
  const share = (entry, result) =>
    fmt((100 * entry.count) / result.total) + "%";
  function summary(at) {
    const result = profiler?.results.get(at);
    if (!result) return "";
    const first = result.top[0];
    if (!first)
      return `<small>${tr("No active CPU samples in this interval.")}</small>`;
    const caller = first.stack.findIndex((f) => f.location);
    return `<div class="cpuSummary"><button class="link" data-cpu="details" data-delay="${at}">CPU · ${share(first, result)} ${icon("right", 12)}</button>
    ${functionLink(first.frame, at + "-0-0")}${caller > 0 ? " ← " + functionLink(first.stack[caller], at + "-0-" + caller) : ""}</div>`;
  }
  function details(at) {
    const result = profiler.results.get(at);
    if (!result) return;
    const rows = result.top.map(
      (
        entry,
        i,
      ) => `<div class="cpuEntry"><div>${functionLink(entry.frame, at + "-" + i + "-0")}<strong>${share(entry, result)}</strong></div>
      ${
        entry.stack.length > 1
          ? `<details ${i === 0 ? "open" : ""}><summary>${tr("Call stack")}</summary>${entry.stack
              .map((f, j) => functionLink(f, at + "-" + i + "-" + j))
              .reverse()
              .join("")}</details>`
          : ""
      }</div>`,
    );
    dialog(
      "CPU · " + timestamp(at),
      `<p>${tr("Top functions by share of {0} samples during the delay. Each stack shows the most frequent call path.", result.total)}</p>${rows.join("")}`,
      true,
    );
  }
  async function click(d) {
    if (d.cpu === "details") return details(+d.delay);
    if (!live()) return;
    if (d.cpu === "toggle") {
      if (!enabled()) return setup();
      profiler.stop();
      return;
    }
    if (d.cpu === "start") {
      const target = $("#cpuTarget").value,
        id = sessionId;
      if (!target || $("#cpuPort").valueAsNumber !== port) return;
      $("#dialog").close();
      const { AutoProfiler } = await import("./autoprofile.mjs");
      if (sessionId !== id || !live() || view !== "health" || active()) return;
      if (!profiler || profiler.port !== port || profiler.target !== target)
        profiler = new AutoProfiler(nativeDebugger, id, port, target, update);
      return profiler.connect();
    }
    if (d.cpu === "source" && !profiler?.connecting) {
      const [at, i, j] = d.frameKey.split("-").map(Number);
      const p = profiler;
      const frame = p?.results.get(at)?.top[i]?.stack[j];
      if (!frame?.location) return;
      $("#dialog").close();
      if (!active()) await p.connect(true);
      if (p !== profiler || !active() || view !== "health") {
        if (p.sourceOnly && !p.debugger) p.stop();
        return;
      }
      const script = p.scripts.get(frame.location.scriptId);
      if (script?.url !== frame.url) {
        if (p.sourceOnly) p.stop();
        return toast(tr("This source is no longer available."));
      }
      reveal = frame.location;
      return navigate("debugger");
    }
  }
  function debuggerLink() {
    if (!active() || profiler.connecting) return;
    const link = { profiler, location: reveal };
    reveal = undefined;
    return link;
  }
  return { status, message, summary, click, debuggerLink, checkSession, reset };
})();
