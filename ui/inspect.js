"use strict";
const inspector = (() => {
  let data = {},
    range = { from: 0, to: "", kind: "" },
    rangeId;
  const views = new Set([
    "profile",
    "keychain",
    "keystore",
    "insights",
    "health",
  ]);
  const routes = {
    plugins: () => "plugins",
    profile: (id) => "profile/" + id,
    keychain: (id) => "vault/" + id + "/keychain",
    keystore: (id) => "vault/" + id + "/keystore",
    state: (id) => "analysis/" + id,
    storage: (id) => "analysis/" + id,
    health: (id) => "analysis/" + id,
    insights: (id) => "analysis/" + id,
  };
  async function fetchView(key, id) {
    const route = routes[key]?.(id);
    return route ? get("/" + route) : {};
  }
  const metrics = (items) =>
    `<div class="readouts">${items.map(([name, value]) => `<section><small>${esc(name)}</small><b>${esc(value)}</b></section>`).join("")}</div>`;
  function insights() {
    const items = data.findings;
    return (
      metrics([
        [tr("High priority"), items.filter((x) => x.level === "high").length],
        [tr("Review"), items.filter((x) => x.level === "medium").length],
        [tr("Distinct errors"), data.errors.length],
      ]) +
      `<section class="panel tableBox"><div class="panelHead"><h2>${tr("Automatic findings")}</h2><small>${tr("Current session")}</small></div>${items.map((x, i) => `<article class="finding"><span class="delta ${x.level === "high" ? "bad" : "amber"}">${esc(tr(x.level))}</span><div><strong>${esc(findingText(x.title))}</strong><p>${esc(findingText(x.evidence))}</p><small>${esc(tr(x.action))}</small></div><div>${visible(x.view) ? `<button class="link" data-nav="${x.view}">${titles[x.view]} ${icon("right", 13)}</button>` : ""}${x.at == null || !visible("timeline") ? "" : `<button class="link mono" data-jump="${x.at}">${timestamp(x.at)}</button>`}</div></article>`).join("") || empty(tr("No thresholds exceeded in retained events."))}</section><p class="note">${tr("These checks highlight patterns worth investigating. The report uses only retained events.")}</p>`
    );
  }
  function description(e) {
    switch (e.type) {
      case "render":
        return (
          e.name +
          " · " +
          e.phase +
          " #" +
          e.commit +
          " · " +
          (e.reasons.join(", ") || "mounted")
        );
      case "sample":
        return fmt(e.fps) + " FPS · " + fmt(e.memory) + " MiB";
      case "storage":
        return (
          e.name + " / " + e.operation + " · " + (e.ok ? "OK" : tr("Failed"))
        );
      case "state":
        return e.plugin + " / " + e.name;
      case "metric":
        return e.plugin + " / " + e.name + " · " + fmt(e.value) + " " + e.unit;
      case "network":
        return e.status + " " + e.method + " " + e.url;
      case "error":
        return e.name + " · " + e.message;
      case "startup":
        return e.kind;
      case "dropped":
        return e.count + " dropped";
      default:
        return e.name || e.type;
    }
  }
  function rangeControls() {
    return `<form class="tools" id="range"><select aria-label="${tr("Event type")}" id="kind">${["", "startup", "sample", "render", "screen", "network", "state", "storage", "socket", "error", "keychain", "keystore", "metric", "dropped"].map((kind) => `<option value="${kind}" ${range.kind === kind ? "selected" : ""}>${tr(kind || "All events")}</option>`).join("")}</select>
   <label>${tr("From")} <input id="from" type="number" min="0" max="1000000000" value="${range.from}"></label>
   <label>${tr("To")} <input id="to" type="number" min="0" max="1000000000" placeholder="${tr("End")}" value="${range.to}"> ${tr("ms")}</label>
   <button class="outline">${tr("Apply")}</button><button type="button" class="link" data-inspect="reset">${tr("Reset")}</button></form>`;
  }
  function health() {
    const mem = selected()
      .samples.map((row) => row[1])
      .filter((x) => x != null);
    const android = source() === "android";
    const list = android ? data.jank : data.stalls;
    const total = list.reduce((n, [, v]) => n + v, 0);
    return (
      metrics([
        [
          android ? tr("Peak process PSS") : tr("Peak sampled memory"),
          mem.length ? fmt(Math.max(...mem)) + " MiB" : "—",
        ],
        [android ? tr("UI frames/s") : tr("JS frames/s"), fmt(selected().fps)],
        [
          android ? tr("Missed deadlines") : tr("Delays ≥ 50 ms"),
          android ? (list.length ? total : "—") : list.length,
        ],
      ]) +
      `<section class="panel tableBox"><div class="panelHead"><h2>${tr("Memory & resource checkpoints")}</h2></div>${
        data.trends
          .map(
            (
              t,
            ) => `<article class="trend"><div><strong>${esc(t.name)}</strong> <span class="delta ${t.growing ? "amber" : "neutral"}">${t.delta > 0 ? "+" : ""}${fmt(t.delta)} ${t.unit}</span></div>
        <div class="barsRow">${t.points
          .slice(-24)
          .map(
            ([time, value]) =>
              `<button data-jump="${time}" title="${timestamp(time)}" style="--h:${Math.max(3, (60 * value) / Math.max(1, ...t.points.map((p) => p[1])))}px">${fmt(value)}</button>`,
          )
          .join("")}</div></article>`,
          )
          .join("") ||
        empty(
          tr(
            "Use pulse.checkpoint('After close') on each pass through a flow.",
          ),
        )
      }</section>` +
      `<section class="panel tableBox"><div class="panelHead"><h2>${android ? tr("HWUI missed deadlines") : tr("JS event loop delays")}</h2></div>${
        list.length
          ? `<div class="overflow"><table><tbody>${list
              .slice(-100)
              .reverse()
              .map(
                ([time, value]) =>
                  `<tr tabindex="0" data-jump="${time}"><td class="mono">${timestamp(time)}</td><td><span class="length" style="width:${Math.min(value, 180)}px"></span></td><td>${fmt(value)} ${android ? "frames" : "ms"}</td><td>${icon("right", 14)}</td></tr>`,
              )
              .join("")}</tbody></table></div>`
          : empty(tr("No samples of this type in the session."))
      }</section>
      <p class="note">${android ? tr("Frames are from Android gfxinfo. Deadlines require FrameDeadline in the device trace.") : tr("A delayed timer may also reflect suspension or debugger activity. Rising checkpoints are a retention signal, not proof of a leak.")}</p>`
    );
  }
  let networkFilter = "",
    direction = "",
    hiddenErrors = new Set(),
    activeRequest;
  const reset = () => {
    networkFilter = "";
    direction = "";
    hiddenErrors.clear();
    providers.clear();
    zoom = null;
  };
  function eventName(e) {
    if (view === "timeline") return description(e);
    if (e.type === "error")
      return e.message && e.message !== e.name
        ? e.name + " · " + e.message
        : e.name;
    if (e.type === "storage")
      return (
        e.name +
        " · " +
        (e.area || "storage") +
        " · " +
        (e.key || "—") +
        " · " +
        fmt(e.ms, 2) +
        " ms" +
        (e.ok ? "" : " · " + tr("failed"))
      );
    if (e.type === "network") {
      const b = e.request?.body || e;
      const op =
        b?.operationName ||
        b?.query?.match?.(/(?:query|mutation|subscription)\s+(\w+)/)?.[1];
      return (
        (e.mocked || e.response?.mocked ? "Mock · " : "") +
        (op ? "GraphQL · " + op + " · " : "") +
        e.url
      );
    }
    return e.url || e.message || e.name;
  }
  function logFilters(mode) {
    if (mode === "network")
      return `<select id="httpFilter" aria-label="${tr("HTTP filter")}">${["", "failed", "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "CONNECT", "TRACE"].map((k) => `<option value="${esc(k)}" ${k === networkFilter ? "selected" : ""}>${esc(tr(k || "All responses"))}</option>`).join("")}</select>`;
    if (mode === "state") return libraryFilter(data.libraries);
    if (mode === "storage")
      return libraryFilter(data.storage.map((x) => x.store));
    if (mode === "timeline") return rangeControls();
    if (mode === "errors")
      return `<div class="sources" aria-label="${tr("Visible error sources")}">${["Network", "Local JS", "Redux", "Console", "Promise", "Native"].map((k) => `<label><input type="checkbox" data-error-source="${k}" ${hiddenErrors.has(k) ? "" : "checked"}>${tr(k)}</label>`).join("")}</div>`;
    if (mode === "socket")
      return `<select id="direction" aria-label="${tr("Direction")}">${["", "open", "in", "out", "close"].map((k) => `<option value="${k}" ${direction === k ? "selected" : ""}>${tr(k || "All directions")}</option>`).join("")}</select>`;
    return "";
  }
  function logTools(mode) {
    if (mode === "network") {
      return `<section class="panel"><div class="tools"><button class="link" data-inspect="har">${icon("export", 14)}${tr("HAR · all requests")}</button><button class="link" data-inspect="endpoints">${tr("Top endpoints")}</button>
      ${source() === "rn" ? `<button class="link" data-inspect="clearMock">${tr("Remove mock")}</button>` : ""}</div>
</section>`;
    }
    if (mode === "state")
      return `<div id="livePreview"></div><section class="panel"><details class="fold"><summary>${tr("Action → subsequent component updates")}</summary><p>${tr("Closest preceding action within 150 ms. Timing suggests a relationship, not causation.")}</p>
    ${
      data.edges
        .filter(
          (e) =>
            !providers.get(view) ||
            e.action.startsWith(providers.get(view) + " / "),
        )
        .map(
          (e) =>
            `<button class="edge" data-component="${esc(e.name)}"><span>${esc(e.action)}</span>${icon("arrow", 14)}<span>${esc(e.name)}</span><b>× ${e.count}</b></button>`,
        )
        .join("") || empty(tr("No updates in the correlation window."))
    }</details></section>`;
    if (mode === "errors")
      return '<section class="panel"><details class="fold" id="groups"><summary></summary><div></div></details></section>';
    if (mode === "storage")
      return (
        storeTabs() +
        '<div id="livePreview"></div>' +
        `<section class="panel"><details class="fold" open><summary>${tr("Operations by store")}</summary>${
          data.storage
            .filter(
              (x) => !providers.get(view) || x.store === providers.get(view),
            )
            .map(
              (x) =>
                `<p>${esc(x.store)} · ${esc(x.operation)} × ${x.count} · ${fmt(x.total)} ${tr("ms total")}</p>`,
            )
            .join("") ||
          code("pulse?.storage(AsyncStorage, {name: 'AsyncStorage'})")
        }</details></section>`
      );
    return "";
  }
  const headerList = (obj) =>
    Object.entries(obj || {}).map(([name, value]) => ({
      name,
      value: String(value),
    }));
  const encode = (v) => (typeof v === "string" ? v : JSON.stringify(v ?? null));
  function networkTools(e) {
    activeRequest = e;
    return `<div class="chips"><button class="outline" data-inspect="curl">${tr("Copy cURL")}</button>
    ${source() === "rn" ? `<button class="outline" data-inspect="mock">${tr("Mock fetch")}</button>` : ""}</div>`;
  }
  const quote = (s) => "'" + String(s).replaceAll("'", "'\\''") + "'";
  async function har() {
    const id = sessionId,
      created = meta().created;
    const parts = [
      `{"log":{"version":"1.2","creator":{"name":"Pulse RN","version":"${document.documentElement.dataset.version}"},"entries":[`,
    ];
    let before,
      first = true;
    do {
      const page = await get(
        `/events/${id}/network` + (before ? "?before=" + before : ""),
      );
      const entries = page.events.map((e) => {
        const content = {
          size: -1,
          mimeType:
            e.response?.headers?.["content-type"] || "application/octet-stream",
          text: encode(e.response?.body),
        };
        const request = {
          url: e.url,
          method: e.method,
          httpVersion: "",
          headers: headerList(e.request?.headers),
          queryString: [],
          cookies: [],
          headersSize: -1,
          bodySize: -1,
        };
        if (e.request?.body != null)
          request.postData = {
            mimeType: e.request.headers?.["content-type"] || "application/json",
            text: encode(e.request.body),
          };
        return {
          startedDateTime: new Date(created + e.at - e.ms).toISOString(),
          time: e.ms,
          request,
          response: {
            status: e.status,
            statusText: "",
            httpVersion: "",
            headers: headerList(e.response?.headers),
            cookies: [],
            content,
            redirectURL: "",
            headersSize: -1,
            bodySize: -1,
          },
          cache: {},
          timings: { send: 0, wait: e.ms, receive: 0 },
        };
      });
      if (entries.length) {
        if (!first) parts.push(",");
        parts.push(new Blob([JSON.stringify(entries).slice(1, -1)]));
        first = false;
      }
      before = page.before;
    } while (before);
    parts.push("]}}");
    const blob = new Blob(parts, { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "pulse-" + id + ".har";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  async function setRule(value) {
    await get("/mock/" + sessionId, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value),
    });
    $("#dialog").close();
    toast(tr("Rule queued · requires allowMocks and a new batch"));
  }
  async function networkAction(action) {
    const e = activeRequest;
    if (action === "har") return har();
    if (action === "endpoints") {
      const id = sessionId;
      const endpoints = await get("/endpoints/" + id);
      if (id === sessionId && view === "network")
        dialog(
          tr("Top endpoints"),
          endpoints
            .map(
              (x) =>
                `<p class="wrap">${esc(x.method)} ${esc(x.url)} · ${x.count} calls · ${fmt(x.mean)} ${tr("ms avg")}</p>`,
            )
            .join("") || empty(tr("No requests yet.")),
          true,
        );
      return;
    }
    if (action === "curl") {
      const args = ["curl", "--globoff", "-X", quote(e.method)];
      for (const h of headerList(e.request?.headers))
        if (!/authorization|cookie|content-length|token|key/i.test(h.name))
          args.push("-H", quote(h.name + ": " + h.value));
      if (e.request?.body != null)
        args.push("--data-raw", quote(encode(e.request.body)));
      args.push("--", quote(e.url));
      await copyText(args.join(" "));
      $("#dialog").close();
      toast(tr("Copied · review before replaying"));
      return;
    }
    if (action === "clearMock") return setRule(null);
    if (action === "mock") {
      return dialog(
        tr("Mock fetch"),
        `<p>${tr("Exact method and URL, one rule per session. Requires allowMocks: true. Status 0 simulates offline. Use test data only.")}</p>
      <p>${esc(e.method)} ${esc(e.url)}</p><form class="tools" id="mockForm"><label>${tr("Status")} <input required id="mockStatus" type="number" value="503" min="0" max="599"></label><label>${tr("Delay, ms")} <input id="mockDelay" type="number" value="0" min="0" max="30000"></label><label>JSON <textarea id="mockJson">{"error":"Unavailable"}</textarea></label><button class="primary">${tr("Set mock")}</button></form>`,
      );
    }
  }
  document.addEventListener("change", (e) => {
    if (e.target.dataset.errorSource) {
      const key = e.target.dataset.errorSource;
      if (e.target.checked) hiddenErrors.delete(key);
      else hiddenErrors.add(key);
      refreshLog();
    }
    if (e.target.id === "direction") {
      direction = e.target.value;
      refreshLog();
    }
    if (e.target.id === "httpFilter") {
      networkFilter = e.target.value;
      refreshLog();
    }
  });
  document.addEventListener("submit", (e) => {
    if (e.target.id !== "mockForm") return;
    e.preventDefault();
    try {
      const { url, method } = activeRequest;
      setRule({
        url,
        method,
        status: +$("#mockStatus").value,
        delay: +$("#mockDelay").value,
        body: JSON.parse($("#mockJson").value),
      }).catch((e) => $("#mockJson").setCustomValidity(e.message));
    } catch {
      $("#mockJson").setCustomValidity(tr("Invalid JSON"));
      $("#mockJson").reportValidity();
    }
  });
  document.addEventListener("input", (e) => {
    if (e.target.id === "mockJson") e.target.setCustomValidity("");
  });
  const providers = new Map();
  function libraryFilter(names) {
    const labels = [
      ...new Set([...names, providers.get(view)].filter(Boolean)),
    ];
    return `<select id="library" aria-label="${tr("Library")}"><option value="">${tr("All libraries")}</option>${labels.map((name) => `<option value="${esc(name)}" ${name === providers.get(view) ? "selected" : ""}>${esc(name)}</option>`).join("")}</select>`;
  }
  document.addEventListener("change", (e) => {
    if (e.target.id === "library") {
      providers.set(view, e.target.value);
      if (view === "storage" || view === "state") load(true).catch(failure);
      else render();
    }
  });
  function storeTabs() {
    return `<section class="panel tools"><div class="seg">${[
      "storage",
      ...storageTabs,
    ]
      .filter(visible)
      .map(
        (k) =>
          `<button data-nav="${k}" class="${view === k ? "active" : ""}">${k === "storage" ? tr("Operations") : titles[k]}</button>`,
      )
      .join(
        "",
      )}</div>${view === "storage" ? "" : libraryFilter([...data.events.map((x) => x.source), ...data.operations.map((x) => x.name)])}</section>`;
  }
  function secure() {
    const labels = [...new Set(data.operations.map((x) => x.name))].sort();
    const hues = new Map(
      labels.map((label, index) => [label, (204 + 137 * index) % 360]),
    );
    const provider = (name) =>
      `<span class="provider"><i style="background:hsl(${hues.get(name)} 70% 69%)"></i>${esc(name)}</span>`;
    const snapshots = data.events.filter(
      (x) => !providers.get(view) || x.source === providers.get(view),
    );
    const operations = data.operations.filter(
      (x) => !providers.get(view) || x.name === providers.get(view),
    );
    const latest = new Map();
    for (const event of snapshots)
      if (!latest.has(event.source)) latest.set(event.source, event);
    return (
      storeTabs() +
      '<div id="livePreview"></div>' +
      [...latest.values()]
        .map(
          (
            s,
          ) => `<section class="panel tableBox"><div class="panelHead"><h2>${esc(s.source)} · ${s.available ? tr("{0} entries", s.count) : tr("Unavailable")}</h2><small>${timestamp(s.at)}</small></div>
      ${s.rows.length ? `<div class="overflow"><table><thead><tr><th>${tr("Label")}</th><th>${tr("Kind")}</th><th>${tr("Protection")}</th><th>${tr("Algorithm")}</th><th>${tr("Bits")}</th><th>${tr("User auth")}</th></tr></thead><tbody>${s.rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.kind)}</td><td>${esc(r.protection || "—")}</td><td>${esc(r.algorithm || "—")}</td><td>${r.bits ?? "—"}</td><td>${r.auth == null ? "—" : r.auth ? tr("Required") : tr("No")}</td></tr>`).join("")}</tbody></table></div>` : empty(s.available ? tr("No visible entries") : tr("Metadata provider unavailable or locked"))}</section>`,
        )
        .join("") +
      `<section class="panel tableBox"><div class="panelHead"><h2>${tr("Library activity")}</h2><small>${operations.length} ${tr("operations")}</small></div>
        ${
          operations.length
            ? resultTable(
                operations,
                (op) =>
                  `<tr ${visible("timeline") ? `tabindex="0" data-jump="${op.at}"` : ""}><td class="mono">${timestamp(op.at)}</td><td>${provider(op.name)}</td><td>${esc(op.operation)}</td><td><span class="delta ${op.ok ? "good" : "bad"}">${op.ok ? "OK" : tr("Failed")}</span></td><td>${fmt(op.ms, 2)} ${tr("ms")}</td></tr>`,
                `<th>${tr("Completed")}</th><th>${tr("Library")}</th><th>${tr("Operation")}</th><th>${tr("Result")}</th><th>${tr("Duration")}</th>`,
                ["120px", "auto", "22%", "90px", "104px"],
                tr("Library activity"),
                (op) =>
                  [
                    timestamp(op.at),
                    op.name,
                    op.operation,
                    op.ok ? "OK" : tr("Failed"),
                    fmt(op.ms, 2),
                  ].join(" "),
              )
            : empty(
                tr(
                  "Use pulse.observeStorage with this area to see library operations.",
                ),
              )
        }</section>` +
      `<section class="panel prose"><h2>${tr("Read-only metadata")}</h2><p>${tr("Latest snapshot per provider, up to 100 labels. Library labels identify observed calls, not historical ownership. Names hidden by default. No passwords, tokens or private key data.")}</p>${code(view === "keychain" ? "await pulse?.keychain(Keychain, {name: 'App services'})" : "await require('pulse-rn-secure-metadata').snapshot(pulse)")}</section>`
    );
  }
  let zoom = null;
  function profile() {
    const files = `<p>${tr("Import a Hermes or CDP CPU profile to replace this session’s graph.")}${visible("errors") ? tr(" Native crash reports appear in Errors at the specified time or at the end of the session.") : ""}</p>
      <div class="tools"><label class="outline">${tr("Import CPU profile")}<input type="file" id="cpu" hidden></label>${visible("errors") ? `<label class="outline">${tr("Import crash report")}<input type="file" id="crash" hidden></label><label>${tr("Crash time, ms")} <input type="number" id="crashTime" min="0" placeholder="${tr("End")}"></label>` : ""}</div>`;
    const controls = `<section class="panel prose"><h2>${tr("Hermes & native reports")}</h2>${files}</section>`;
    if (!data.frames)
      return (
        controls +
        empty(
          tr(
            "Upload .cpuprofile or a Hermes sampling JSON. Maximum size 16 MiB.",
          ),
        )
      );
    const children = new Map();
    for (const frame of data.frames) {
      if (!children.has(frame.parent)) children.set(frame.parent, []);
      children.get(frame.parent).push(frame);
    }
    const root = data.frames.find((f) => f.id === zoom);
    let html = "",
      max = 0;
    const drawNode = (f, x, y, width) => {
      if (width < 0.08) return;
      max = Math.max(max, y);
      html += `<button data-zoom="${f.id}" style="top:${y * 32}px;left:${x}%;width:${width}%;--color:${(y * 51 + 162) % 360}" title="${esc(f.name)} · ${f.samples} samples · ${f.own} self"><span>${esc(f.name)} · ${fmt((f.samples / data.samples) * 100)}%</span></button>`;
      for (const child of children.get(f.id) || []) {
        const size = (width * child.samples) / f.samples;
        drawNode(child, x, y + 1, size);
        x += size;
      }
    };
    if (root) drawNode(root, 0, 0, 100);
    else
      drawNode(
        { name: tr("All samples"), id: null, samples: data.samples, own: 0 },
        0,
        0,
        100,
      );
    const top = [...data.frames].sort((a, b) => b.own - a.own).slice(0, 40);
    return (
      controls +
      `<section class="panel tableBox"><div class="panelHead"><h2>${tr("Flamegraph ·")} ${fmt(data.samples)} ${tr("samples")}</h2><button class="link" data-zoom="null">${tr("Reset zoom")}</button></div><div class="flame"><div style="height:${(max + 1) * 32}px">${html}</div></div><p class="note">${tr("Select a frame to zoom. Width represents sample count. Percentages refer to the full profile.")}</p></section>
    <section class="panel tableBox"><div class="panelHead"><h2>${tr("Hot frames")}</h2></div><div class="overflow"><table><thead><tr><th>${tr("Frame")}</th><th>${tr("Inclusive")}</th><th>${tr("Self")}</th><th>${tr("Self %")}</th></tr></thead><tbody>${top.map((f) => `<tr tabindex="0" data-zoom="${f.id}"><td>${esc(f.name)}</td><td>${f.samples}</td><td>${f.own}</td><td>${fmt((f.own / data.samples) * 100)}%</td></tr>`).join("")}</tbody></table></div></section>`
    );
  }
  document.addEventListener("change", async (e) => {
    const file = e.target.files?.[0],
      kind = e.target.id;
    if (!file || !["crash", "cpu"].includes(kind)) return;
    if (file.size > 16777216) return toast("Maximum size 16 MiB");
    const at = $("#crashTime")?.value;
    try {
      await get(
        "/import/" +
          sessionId +
          "/" +
          kind +
          (at ? "?at=" + encodeURIComponent(at) : ""),
        {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream" },
          body: file,
        },
      );
      zoom = null;
      await navigate(kind === "cpu" ? "profile" : "errors");
    } catch (err) {
      toast(err.message);
    }
  });
  document.addEventListener("change", async (e) => {
    if (e.target.id !== "wasm") return;
    const file = e.target.files[0],
      out = $("#wasmResult");
    if (!file) return;
    if (file.size > 65536) {
      out.textContent = tr("Maximum module size 64 KiB");
      return;
    }
    const worker = new Worker("/worker.js");
    const finish = (value) => {
      clearTimeout(timer);
      worker.terminate();
      out.textContent = value;
    };
    const timer = setTimeout(() => finish(tr("Execution timed out")), 1500);
    worker.onmessage = (e) =>
      finish(e.data.error || tr("Result") + " · " + fmt(e.data.result, 3));
    worker.onerror = () => finish(tr("Analyzer failed"));
    const s = selected();
    worker.postMessage({
      bytes: await file.arrayBuffer(),
      metrics: [s.startup, s.memory, s.fps, s.screen].map((x) => x ?? NaN),
    });
  });
  function renderView() {
    const fn = {
      profile,
      keychain: secure,
      keystore: secure,
      insights,
      health,
    }[view];
    return pageTitle(titles[view]) + fn();
  }
  async function click(d, button) {
    if (["curl", "har", "mock", "clearMock", "endpoints"].includes(d.inspect))
      return networkAction(d.inspect);
    if (d.zoom) {
      zoom = d.zoom;
      render();
      return;
    }
    if (d.jump) {
      rangeId = sessionId;
      range = {
        kind: "",
        from: Math.max(0, +d.jump - 1000),
        to: +d.jump + 500,
      };
      return navigate("timeline");
    }
    if (d.inspect === "reset") {
      range = { from: 0, to: "", kind: "" };
      return load(true);
    }
  }
  document.addEventListener("submit", (e) => {
    if (e.target.id !== "range") return;
    e.preventDefault();
    const from = Number($("#from").value),
      to = $("#to").value;
    if (to !== "" && +to < from) return toast(tr("End must follow start"));
    range = { from, to, kind: $("#kind").value };
    load(true).catch((e) => toast(e.message));
  });
  return {
    logFilters,
    catalog: () => data,
    filterBy: (id = sessionId) => {
      if (view === "timeline") {
        if (id !== rangeId) {
          rangeId = id;
          range = { from: 0, to: "", kind: "" };
        }
        if (!range.from && range.to === "" && !range.kind) return "";
        return (
          "from=" +
          range.from +
          (range.to !== "" ? "&to=" + range.to : "") +
          "&kind=" +
          range.kind
        );
      }
      if (view === "errors")
        return hiddenErrors.size
          ? "hide=" + encodeURIComponent([...hiddenErrors].join(","))
          : "";
      if (view === "socket") return direction ? "direction=" + direction : "";
      return networkFilter && view === "network"
        ? "method=" + encodeURIComponent(networkFilter)
        : providers.get(view) && (view === "storage" || view === "state")
          ? "name=" + encodeURIComponent(providers.get(view))
          : "";
    },
    networkTools,
    logTools,
    eventName,
    reset,
    views,
    fetchView,
    accept: (value) => {
      data = value;
    },
    renderView,
    click,
  };
})();
