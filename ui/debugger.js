import {
  Hermes,
  breakpointLocation,
  sourceRank,
  valueText,
} from "./hermes.mjs";

const html = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const base = (s) => s.split(/[/\\]/).pop() || s;
const trim = (text, n = 180) =>
  text?.length > n ? text.slice(0, n) + "…" : text;
const glyphs = {
  play: "M6 4l13 8-13 8z",
  pause: "M8 5v14m8-14v14",
  over: "M4 13a8 8 0 0 1 16 0m-4-3 4 4 2-5M10 19h4",
  into: "M12 3v12m-5-5 5 5 5-5M10 20h4",
  out: "M12 16V4m-5 5 5-5 5 5M10 20h4",
  reload: "M20 11a8 8 0 1 0-2 6m2-13v7h-7",
  stop: "M5 5h14v14H5z",
  file: "M6 3h8l5 5v13H6zM14 3v6h5M9 13h7m-7 4h5",
};
const svg = (key) =>
  `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${glyphs[key]}"/></svg>`;
function layout() {
  const steps = [
    ["over", tr("Step over"), "F10"],
    ["into", tr("Step into"), "F11"],
    ["out", tr("Step out"), "⇧ F11"],
  ];
  return `
<div class="dbg-connect">
  <form id="dbg-discover"><label>Metro <input aria-label="${tr("Metro port")}" type="number" min="1024" max="65535" required value="8081"></label>
    <button class="outline" aria-label="${tr("Refresh targets")}" title="${tr("Refresh targets")}">${svg("reload")}</button></form>
  <select id="dbg-devices" aria-label="${tr("Device")}"></select>
  <button id="dbg-connect" class="primary" disabled>${tr("Attach")}</button>
</div>
<div class="dbg-alert" role="status" hidden></div>
<section class="dbg-start">
  <div class="dbg-symbol">${svg("play")}</div>
  <h1>${tr("Debug with Hermes")}</h1>
  <p>${tr("Start a development build with Metro, then select your device above. No Pulse agent required.")}</p>
  <div class="dbg-hints"><span><b>01</b>${tr("Open a source file")}</span><span><b>02</b>${tr("Click a line number")}</span><span><b>03</b>${tr("Inspect the paused app")}</span></div>
</section>
<section class="dbg-work" hidden>
  <div class="dbg-bar">
    <strong id="dbg-status" role="status"></strong>
    <button data-control="toggle"></button>
    ${steps.map(([action, label, key]) => `<button data-control="${action}" title="${label} (${key})" aria-label="${label}">${svg(action)} <span>${label}</span></button>`).join("")}
    <span class="space"></span>
    <select id="dbg-exceptions" aria-label="${tr("Pause on exceptions")}">
      <option value="none">${tr("Ignore exceptions")}</option><option value="uncaught">${tr("Pause on uncaught")}</option><option value="all">${tr("Pause on all throws")}</option>
    </select>
  </div>
  <div class="dbg-grid">
    <div class="dbg-files">
      <header>${tr("Sources")} <span id="dbg-count"></span></header>
      <input id="dbg-filter" type="search" aria-label="${tr("Filter sources")}" placeholder="${tr("Find file  ·  ⌘ / Ctrl P")}" autocomplete="off">
      <div id="dbg-tree"></div>
      <header>${tr("Breakpoints")}<button id="dbg-clear" title="${tr("Remove all breakpoints")}">${tr("Clear")}</button></header>
      <div id="dbg-breaks"></div>
    </div>
    <div class="dbg-center">
      <header><span id="dbg-path"></span><input id="dbg-goto" inputmode="numeric" placeholder="${tr("Line")}" aria-label="${tr("Go to line")}"></header>
      <div id="dbg-code" tabindex="0" aria-label="${tr("Source code")}"><div></div></div>
      <footer id="dbg-info">${tr("Click a line number to toggle a breakpoint")}</footer>
    </div>
    <div class="dbg-inspect">
      <header>${tr("Call stack")}</header><div id="dbg-stack"></div>
      <header>${tr("Variables")}</header><div id="dbg-scopes"></div>
      <form id="dbg-eval"><input aria-label="${tr("Evaluate in selected frame")}" placeholder="${tr("Evaluate in frame…")}" title="${tr("Runs JavaScript in the paused app. Expressions can change app state.")}" autocomplete="off" disabled>
        <button title="${tr("Evaluate in selected frame")}" disabled>↵</button></form>
      <div id="dbg-result"></div>
    </div>
  </div>
</section>`;
}

const rowHeight = 22;
export function mount(root, invoke, preferredDevice, link) {
  if (!document.getElementById("debugger-theme")) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "/debugger.css";
    link.id = "debugger-theme";
    document.head.append(link);
  }
  root.classList.add("debugging");
  root.innerHTML = layout();
  const $ = (s) => root.querySelector(s),
    port = $("#dbg-discover input"),
    devices = $("#dbg-devices"),
    attach = $("#dbg-connect"),
    code = $("#dbg-code"),
    filter = $("#dbg-filter"),
    stack = $("#dbg-stack"),
    scopes = $("#dbg-scopes"),
    result = $("#dbg-result");
  const controller = new AbortController();
  const on = (el, event, handler) =>
    el.addEventListener(event, handler, { signal: controller.signal });
  let alive = true,
    client,
    connected = false,
    paused = false,
    ready = false,
    version = 0,
    discovery = 0,
    frameEpoch = 0,
    readEpoch = 0;
  let files = [],
    current,
    source,
    rows = [],
    cursor = 0,
    frames = [],
    selected = 0,
    reason = "",
    lastPort;
  const scripts = new Map(),
    points = new Map();
  const profiler = link?.profiler;
  let reveal = link?.location;
  const active = (h, v = version) =>
    alive && client === h && !h.closed && v === version;
  const message = (text = "") => {
    if (!alive) return;
    const alert = $(".dbg-alert");
    alert.hidden = !text;
    alert.textContent = trim(String(text), 400);
  };
  function run(p) {
    const h = client;
    Promise.resolve(p).catch((e) => {
      if (alive && client === h) message(e.message || e);
    });
  }
  const muted = (text) => `<div class="dbg-muted">${html(text)}</div>`;
  function connection(busy) {
    const attached = Boolean(client);
    port.disabled =
      devices.disabled =
      $("#dbg-discover button").disabled =
        busy || attached;
    attach.disabled = busy || (!attached && !devices.value);
    attach.textContent = busy
      ? tr("Connecting…")
      : attached
        ? tr("Detach")
        : tr("Attach");
    attach.className = attached ? "outline" : "primary";
    $(".dbg-start").hidden = attached;
    $(".dbg-work").hidden = !attached;
  }
  async function discover() {
    if (client || !port.checkValidity()) return;
    const n = ++discovery;
    const p = port.valueAsNumber;
    message();
    devices.innerHTML = `<option value=''>${tr("Looking for devices…")}</option>`;
    attach.disabled = true;
    try {
      const list = await invoke("hermes", {
        session: 0,
        request: { op: "targets", port: p },
      });
      if (n !== discovery || !alive) return;
      lastPort = p;
      devices.innerHTML =
        list
          .map(
            (t) =>
              `<option value="${html(t.id)}">${html([t.device, t.app || t.title].filter(Boolean).join(" · ") || t.id)}</option>`,
          )
          .join("") || `<option value=''>${tr("No devices")}</option>`;
      const preferred = list.find((t) => t.device === preferredDevice);
      if (preferred) devices.value = preferred.id;
      if (!list.length)
        message(
          tr(
            "Metro is running. Open a Hermes development build, then refresh.",
          ),
        );
    } catch (error) {
      if (n !== discovery || !alive) return;
      devices.innerHTML = `<option value=''>${tr("No connection")}</option>`;
      message(
        tr(
          "No Metro targets on port {0}. Check the port, start Metro and refresh.",
          p,
        ) +
          " " +
          error,
      );
    }
    connection(false);
  }

  function reset() {
    version++;
    readEpoch++;
    frameEpoch++;
    files = [];
    scripts.clear();
    current = source = null;
    rows = [];
    cursor = 0;
    filter.value = "";
    code.firstElementChild.replaceChildren();
    code.firstElementChild.style.height = "0";
    $("#dbg-path").textContent = tr("Waiting for scripts…");
    $("#dbg-info").textContent = tr(
      "Click a line number to toggle a breakpoint",
    );
    for (const point of points.values()) point.id = null;
    clearPause();
    showFiles();
    showBreaks();
  }
  function detach(info) {
    if (profiler?.client === client) profiler.debugger = null;
    reveal = null;
    client = null;
    connected = ready = false;
    points.clear();
    if (!alive) return;
    reset();
    $("#dbg-exceptions").value = "none";
    $("#dbg-eval input").value = "";
    connection(false);
    message(info || "");
  }
  async function connect() {
    if (client) {
      client.stop();
      return;
    }
    if (!devices.value || lastPort !== port.valueAsNumber) return;
    message();
    const h = (client = new Hermes(invoke, event, detach));
    reset();
    connection(true);
    try {
      await h.start(lastPort, devices.value);
      if (!active(h)) return;
      connected = ready = true;
      connection(false);
      controls();
    } catch (e) {
      if (active(h)) h.stop(e.message || String(e));
    }
  }
  function event(name, data) {
    if (name === "Debugger.scriptParsed") register(data);
    if (name === "Runtime.executionContextsCleared") {
      reset();
      run(client.native("clearMaps"));
    }
    if (name === "Debugger.resumed") clearPause();
    if (name === "Debugger.paused") {
      paused = true;
      reason = data.data?.description || data.reason;
      frames = (data.callFrames || []).slice(0, 100);
      $("#dbg-eval input").value = "";
      controls();
      run(selectFrame(0));
    }
  }
  function controls() {
    const toggle = $('[data-control="toggle"]');
    toggle.innerHTML =
      svg(paused ? "play" : "pause") + (paused ? tr("Resume") : tr("Pause"));
    toggle.title = (paused ? tr("Resume") : tr("Pause")) + " (F8)";
    $("#dbg-status").className = paused ? "paused" : "";
    $("#dbg-status").textContent = paused
      ? tr("Paused")
      : connected
        ? tr("Running")
        : tr("Attaching…");
    $("#dbg-status").title = reason;
    for (const b of root.querySelectorAll("[data-control]"))
      b.disabled = !ready || (!paused && b !== toggle);
    for (const b of root.querySelectorAll("#dbg-eval input,#dbg-eval button"))
      b.disabled = !paused || !frames.length;
    $("#dbg-exceptions").disabled = !connected;
  }
  function clearPause() {
    frameEpoch++;
    frames = [];
    selected = 0;
    reason = "";
    paused = false;
    stack.innerHTML = muted(tr("Running"));
    scopes.innerHTML = muted(tr("Pause to inspect variables."));
    result.replaceChildren();
    controls();
    paint();
  }
  async function control(key) {
    if (!ready || (!paused && key !== "toggle")) return;
    const method = {
      toggle: paused ? "resume" : "pause",
      over: "stepOver",
      into: "stepInto",
      out: "stepOut",
    }[key];
    const h = client;
    message();
    ready = false;
    controls();
    try {
      await h.call("Debugger." + method);
    } finally {
      if (active(h)) {
        ready = true;
        controls();
      }
    }
  }

  function register({ scriptId: script, url, sourceMapURL }) {
    if (!script || !url || scripts.has(script)) return;
    const file = {
      script,
      path: url.split(/[?#]/)[0].replace(/\/\/&.*/, ""),
      generated: true,
    };
    scripts.set(script, file);
    files.push(file);
    if (sourceMapURL && /\.map(?:\?|$)/i.test(sourceMapURL)) {
      file.pending = true;
      run(loadMap(file, sourceMapURL));
    } else if (reveal?.scriptId === script || url.includes(".bundle")) {
      if (reveal?.scriptId === script) run(revealSource(file));
      else if (!reveal && !current) run(openFile(file));
      run(restorePoints(file));
    }
    queueFiles();
  }
  async function revealSource(file) {
    const h = client,
      v = version,
      location = reveal;
    const [mapped] = file.items
      ? await h.native("resolve", { locations: [location] })
      : [];
    if (!active(h, v) || location !== reveal) return;
    reveal = null;
    const original = file.items?.get(mapped?.index);
    await openFile(
      original || file,
      original ? mapped.line : location.lineNumber,
    );
  }
  let redraw = false;
  function queueFiles() {
    if (redraw) return;
    redraw = true;
    requestAnimationFrame(() => {
      redraw = false;
      if (alive) showFiles();
    });
  }
  async function loadMap(file, url) {
    const h = client,
      v = version;
    try {
      const list = await h.loadMap(file.script, url);
      if (!active(h, v)) return;
      file.items = new Map();
      for (const { path, index } of list) {
        const item = { script: file.script, path, index };
        file.items.set(index, item);
        files.push(item);
      }
    } catch (e) {
      if (!active(h, v)) return;
      message(`Original sources unavailable. Using generated code. ${e}`);
    }
    file.pending = false;
    files.sort(
      (a, b) => sourceRank(a) - sourceRank(b) || a.path.localeCompare(b.path),
    );
    showFiles();
    if (reveal?.scriptId === file.script) await revealSource(file);
    else if (paused) await selectFrame(selected);
    else if (!reveal && (!current || current === file))
      await openFile(file.items ? files[0] : file);
    if (active(h, v)) await restorePoints(file);
  }
  function showFiles() {
    const term = filter.value.trim().toLowerCase();
    const matches = files.filter(
      (f) => !term || f.path.toLowerCase().includes(term),
    );
    $("#dbg-count").textContent = matches.length;
    const visible = matches.slice(0, 200);
    if (matches.includes(current) && !visible.includes(current))
      visible.unshift(current);
    $("#dbg-tree").innerHTML =
      visible
        .map((f) => {
          const path = f.path.replaceAll("\\", "/");
          const parts = path.split("/");
          const name = parts.pop();
          const folder = parts.slice(-2).join("/");
          return `<button data-file="${files.indexOf(f)}" class="${current === f ? "chosen" : ""}" title="${html(f.path)}">${svg("file")}<span>${html(name || path)}<small>${html(f.generated ? tr("Generated") : folder || tr("Project"))}</small></span></button>`;
        })
        .join("") +
        (matches.length > visible.length
          ? muted(tr("Filter for more files"))
          : "") ||
      muted(
        files.length ? tr("No matching sources") : tr("Waiting for scripts…"),
      );
  }
  async function readSource(f) {
    if (f.generated) {
      const { scriptSource } = await client.call("Debugger.getScriptSource", {
        scriptId: f.script,
      });
      if (!scriptSource)
        throw Error(tr("Hermes did not return this script’s source."));
      return { text: scriptSource };
    }
    return client.native("source", { script: f.script, index: f.index });
  }
  async function openFile(f, line = 0) {
    if (!f) return;
    const epoch = ++readEpoch;
    if (f !== current || !source) {
      current = f;
      source = null;
      rows = [];
      $("#dbg-path").textContent = base(f.path);
      $("#dbg-path").title = f.path;
      showFiles();
      code.firstElementChild.innerHTML = muted(tr("Loading source…"));
      code.firstElementChild.style.height = "auto";
      try {
        const data = await readSource(f);
        if (!alive || epoch !== readEpoch) return;
        source = data;
        rows = data.text.split(/\r?\n/);
        code.firstElementChild.style.height = `${rowHeight * rows.length}px`;
      } catch (e) {
        if (!alive || epoch !== readEpoch) return;
        code.firstElementChild.innerHTML = muted(String(e));
        return;
      }
    }
    jump(line);
  }
  function jump(line) {
    if (!rows.length) return;
    cursor = Math.max(0, Math.min(rows.length - 1, Number(line) || 0));
    code.scrollTop = Math.max(0, cursor * rowHeight - code.clientHeight / 3);
    code.scrollLeft = 0;
    paint();
  }
  // Keep the DOM bounded even for a generated multi-megabyte bundle.
  function paint() {
    if (!rows.length || !current || !alive) return;
    const start = Math.max(0, Math.floor(code.scrollTop / rowHeight) - 8);
    const end = Math.min(
      rows.length,
      start + Math.ceil(code.clientHeight / rowHeight) + 16,
    );
    const frame = frames[selected];
    const activeLine = frame?.file === current ? frame.line : -1;
    let markup = "";
    for (let i = start; i < end; i++) {
      const point = points.get(keyFor(current, i));
      const cl = [
        point?.id ? "set" : point ? "pending" : "",
        i === activeLine ? "executing" : i === cursor ? "cursor" : "",
      ].join(" ");
      const canSet = !!breakpointLocation(current, source, i);
      markup += `<div class="dbg-line ${cl}" style="top:${i * rowHeight}px"><button data-break="${i}" aria-label="${point ? tr("Remove") : tr("Set")} ${tr("breakpoint on line")} ${i + 1}" aria-pressed="${!!point}" ${canSet ? "" : "disabled"}>${i + 1}</button><span data-line="${i}">${highlight(rows[i])}</span></div>`;
    }
    code.firstElementChild.innerHTML = markup;
    $("#dbg-info").textContent =
      `Ln ${cursor + 1} / ${rows.length}  ·  ${current.generated ? tr("Generated") : tr("Original")}  ·  ${tr("F9 toggle breakpoint")}`;
  }
  function highlight(line) {
    const parts = trim(line, 3000).split(
      /(\/\/.*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:const|let|var|function|return|if|else|throw|new|await|async|export|import|from|class|type|interface|true|false|null|undefined|this|[0-9]+)\b)/g,
    );
    return parts
      .map((p, i) =>
        i % 2
          ? `<span class="${p.startsWith("//") ? "comment" : /^["']/.test(p) ? "string" : "keyword"}">${html(p)}</span>`
          : html(p),
      )
      .join("");
  }
  function keyFor(f, line) {
    return JSON.stringify([!!f.generated, f.path, line]);
  }
  function showBreaks() {
    $("#dbg-clear").disabled = !points.size;
    $("#dbg-breaks").innerHTML =
      [...points.values()]
        .map(
          ({ file, line, id }, i) =>
            `<div><button data-locate="${i}" class="${id ? "bound" : ""}" title="${html(file.path)}">${html(base(file.path))}:${line + 1}</button><button data-remove-point="${i}" aria-label="${tr("Remove breakpoint")}">×</button></div>`,
        )
        .join("") || muted(tr("Click a line number"));
    paint();
  }
  async function bind(point, data) {
    const { file, line } = point,
      h = client,
      v = version;
    const location = breakpointLocation(file, data, line);
    if (!location)
      throw Error(
        tr(
          "No mapped statement on this line. Choose a line with executable code.",
        ),
      );
    const { breakpointId, actualLocation } = await h.call(
      "Debugger.setBreakpoint",
      { location },
    );
    if (!active(h, v)) return;
    if (points.get(keyFor(file, line)) !== point) {
      await h.call("Debugger.removeBreakpoint", { breakpointId });
      return;
    }
    point.id = breakpointId;
    if (actualLocation && actualLocation.lineNumber !== location.lineNumber) {
      const [mapped] = file.generated
        ? []
        : await h.native("resolve", { locations: [actualLocation] });
      if (active(h, v))
        message(
          `${tr("Hermes moved this breakpoint to")} ${mapped ? tr("source line") + " " + (mapped.line + 1) : tr("generated line") + " " + (actualLocation.lineNumber + 1)}.`,
        );
    }
    if (active(h, v)) showBreaks();
  }
  async function remove(point) {
    if (!point || point.removing) return;
    point.removing = true;
    const key = keyFor(point.file, point.line);
    try {
      if (point.id)
        await client.call("Debugger.removeBreakpoint", {
          breakpointId: point.id,
        });
      if (points.get(key) === point) points.delete(key);
    } finally {
      point.removing = false;
      if (alive) showBreaks();
    }
  }
  async function toggle(line) {
    if (!source || line < 0 || line >= rows.length) return;
    cursor = line;
    message();
    const key = keyFor(current, line);
    if (points.has(key)) return remove(points.get(key));
    const point = { file: current, line };
    points.set(key, point);
    showBreaks();
    try {
      await bind(point, source);
    } catch (e) {
      if (points.get(key) === point) {
        points.delete(key);
        showBreaks();
      }
      throw e;
    }
  }
  async function restorePoints(script) {
    const v = version;
    for (const point of points.values()) {
      if (point.id || point.binding || point.removing) continue;
      const match = files.find(
        (f) =>
          f.script === script.script &&
          f.path === point.file.path &&
          f.generated === point.file.generated,
      );
      if (!match || match === point.file) continue;
      point.binding = true;
      try {
        point.file = match;
        const data = await readSource(match);
        if (!alive || version !== v) return;
        await bind(point, data);
      } finally {
        point.binding = false;
      }
    }
  }

  async function selectFrame(i) {
    const epoch = ++frameEpoch,
      h = client;
    selected = i;
    const frame = frames[i];
    scopes.replaceChildren();
    result.replaceChildren();
    if (!frame) {
      stack.innerHTML = muted(reason || tr("No JavaScript frames"));
      return;
    }
    const text =
      reason && !["other", "step"].includes(reason) ? muted(trim(reason)) : "";
    stack.innerHTML =
      text +
      frames
        .map(
          (f, index) =>
            `<button data-frame="${index}" class="${index === i ? "chosen" : ""}"><span>${html(f.functionName || "(anonymous)")}<small>${html(base(f.file?.path || scripts.get(f.location?.scriptId)?.path || "native"))}:${(f.line ?? f.location?.lineNumber ?? 0) + 1}</small></span></button>`,
        )
        .join("");
    for (const scope of frame.scopeChain || []) {
      const el = variable(scope.name || scope.type, scope.object, epoch, true);
      scopes.append(el);
      if (scope.type === "local") el.open = true;
    }
    if (frame.this) scopes.append(variable("this", frame.this, epoch));
    const locations = frames.map(
      (f) => f.location || { scriptId: "", lineNumber: 0 },
    );
    const mapped = await h.native("resolve", { locations });
    if (!active(h) || epoch !== frameEpoch) return;
    for (const [index, f] of frames.entries()) {
      const script = scripts.get(f.location?.scriptId);
      const item = script?.items?.get(mapped[index]?.index);
      f.file = item || script;
      f.line = item ? mapped[index].line : f.location?.lineNumber;
      const label = stack.querySelector(`[data-frame="${index}"] small`);
      if (label && f.file)
        label.textContent = base(f.file.path) + ":" + (f.line + 1);
    }
    if (frame.file && !frame.file.pending)
      await openFile(frame.file, frame.line);
    else paint();
  }

  function variable(name, v, epoch, scope = false) {
    const expandable = !!v?.objectId;
    const el = document.createElement(expandable ? "details" : "div");
    el.className = scope ? "dbg-scope" : "dbg-var";
    const line = document.createElement(expandable ? "summary" : "div");
    const text = valueText(v);
    line.textContent = scope ? name : trim(name, 100) + "  ";
    if (!scope) {
      const value = document.createElement("span");
      value.textContent = trim(text, 350);
      value.className = v?.type === "string" ? "string" : "keyword";
      line.title = trim(text, 3000);
      line.append(value);
    }
    el.append(line);
    if (expandable) {
      el.addEventListener("toggle", async () => {
        if (
          !el.open ||
          el.children.length > 1 ||
          epoch !== frameEpoch ||
          !alive
        )
          return;
        const content = document.createElement("div");
        content.textContent = tr("Loading…");
        el.append(content);
        try {
          const reply = await client.call("Runtime.getProperties", {
            objectId: v.objectId,
            ownProperties: true,
          });
          if (!alive || epoch !== frameEpoch || !el.isConnected) return;
          content.replaceChildren();
          const props = reply.result || [];
          if (!props.length) content.textContent = tr("No own properties");
          let pos = 0;
          const page = () => {
            for (const p of props.slice(pos, pos + 100))
              content.append(variable(p.name, p.value, epoch));
            pos += 100;
            if (pos < props.length) {
              const more = document.createElement("button");
              more.textContent = `${tr("Show more")} (${props.length - pos})`;
              more.onclick = () => {
                more.remove();
                page();
              };
              content.append(more);
            }
          };
          page();
        } catch (e) {
          content.textContent = String(e);
        }
      });
    }
    return el;
  }
  async function evaluate() {
    const input = $("#dbg-eval input"),
      expression = input.value.trim(),
      epoch = frameEpoch;
    if (!expression || !frames[selected]) return;
    const reply = await client.call("Debugger.evaluateOnCallFrame", {
      callFrameId: frames[selected].callFrameId,
      expression,
      silent: true,
      objectGroup: "pulse-frame",
    });
    if (epoch !== frameEpoch || !alive) return;
    result.replaceChildren(
      variable(
        reply.exceptionDetails ? tr("Error") : "→",
        reply.result || reply.exceptionDetails?.exception,
        epoch,
      ),
    );
  }
  on($("#dbg-discover"), "submit", (e) => {
    e.preventDefault();
    run(discover());
  });
  on(port, "input", () => {
    discovery++;
    devices.replaceChildren();
    attach.disabled = true;
  });
  on(attach, "click", () => run(connect()));
  on(filter, "input", showFiles);
  on(filter, "keydown", (e) => {
    if (e.key === "Enter") $("#dbg-tree button")?.click();
  });
  on($("#dbg-goto"), "keydown", (e) => {
    if (e.key === "Enter" && /^\d+$/.test(e.target.value)) {
      jump(Number(e.target.value) - 1);
      e.target.value = "";
      code.focus();
    }
  });
  on($("#dbg-eval"), "submit", (e) => {
    e.preventDefault();
    run(evaluate());
  });
  on($("#dbg-exceptions"), "change", (e) =>
    run(
      client.call("Debugger.setPauseOnExceptions", { state: e.target.value }),
    ),
  );
  on($("#dbg-clear"), "click", () =>
    run(
      (async () => {
        for (const p of [...points.values()]) await remove(p);
      })(),
    ),
  );
  on(code, "scroll", () => {
    if (cursor >= 0) paint();
  });
  const observer = new ResizeObserver(paint);
  observer.observe(code);
  on(root, "click", (e) => {
    const d = e.target.closest(
      "[data-control],[data-file],[data-break],[data-line],[data-frame],[data-locate],[data-remove-point]",
    )?.dataset;
    if (!d) return;
    if (d.control) run(control(d.control));
    if (d.file != null) {
      run(openFile(files[+d.file]));
      code.focus();
    }
    if (d.break != null) run(toggle(+d.break));
    if (d.line != null) {
      cursor = +d.line;
      paint();
    }
    if (d.frame != null) run(selectFrame(+d.frame));
    if (d.locate != null) {
      const p = [...points.values()][+d.locate];
      if (p) run(openFile(p.file, p.line));
    }
    if (d.removePoint != null)
      run(remove([...points.values()][+d.removePoint]));
  });
  on(document, "keydown", (e) => {
    if (!connected || document.querySelector("dialog[open]")) return;
    const key = e.key.toLowerCase();
    if ((e.metaKey || e.ctrlKey) && ["g", "p"].includes(key)) {
      e.preventDefault();
      (key === "p" ? filter : $("#dbg-goto")).select();
      return;
    }
    if (e.repeat || e.target.matches("input,textarea,select")) return;
    const action = {
      f8: "toggle",
      f9: "break",
      f10: "over",
      f11: e.shiftKey ? "out" : "into",
    }[key];
    if (!action) return;
    e.preventDefault();
    run(action === "break" ? toggle(cursor) : control(action));
  });
  function dispose() {
    alive = false;
    discovery++;
    frameEpoch++;
    version++;
    controller.abort();
    observer.disconnect();
    if (client && profiler?.client === client && !profiler.sourceOnly) {
      // The profiler keeps its connection when leaving the source view.
      // Do not leave an invisible breakpoint or a paused app behind.
      profiler.debugger = null;
      const clear = (method, params) =>
        client.call(method, params).catch(() => client?.stop());
      for (const point of points.values())
        if (point.id)
          clear("Debugger.removeBreakpoint", { breakpointId: point.id });
      if ($("#dbg-exceptions").value !== "none")
        clear("Debugger.setPauseOnExceptions", { state: "none" });
      if (paused) clear("Debugger.resume");
    } else client?.stop();
    root.classList.remove("debugging");
    root.replaceChildren();
  }
  on(window, "pagehide", dispose);
  if (profiler) {
    client = profiler.client;
    profiler.debugger = { event, detach };
    port.value = lastPort = profiler.port;
    devices.innerHTML = `<option value="${html(profiler.target)}">${html(preferredDevice || profiler.target)}</option>`;
    connected = ready = true;
    reset();
    connection(false);
    for (const script of profiler.scripts.values()) register(script);
  } else run(discover());
  return dispose;
}
