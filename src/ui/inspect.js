"use strict";
const inspector = (() => {
  let data = {},
    range = { from: 0, to: "" },
    rangeId;
  const views = new Set([
    "state",
    "storage",
    "profile",
    "keychain",
    "keystore",
    "insights",
    "health",
  ]);
  const routes = {
    profile: (id) => "profile/" + id,
    keychain: (id) => "vault/" + id + "/keychain",
    keystore: (id) => "vault/" + id + "/keystore",
    health: (id) => "health/" + id,
    insights: (id) => "analysis/" + id,
  };
  async function fetchView(key, id) {
    if (key === "plugins") return integrations.loadCatalog();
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
        return [e.name, e.area !== "storage" && e.area, e.operation, e.key]
          .filter(Boolean)
          .join(" · ");
      case "keychain":
      case "keystore":
        return (
          e.source +
          " · " +
          (e.available ? tr("{0} entries", e.count) : tr("Unavailable"))
        );
      case "socket":
        return tr(e.direction) + " · " + e.url;
      case "state":
        return e.plugin + " / " + e.name;
      case "metric":
        return e.plugin + " / " + e.name + " · " + fmt(e.value) + " " + e.unit;
      case "network":
        return [
          e.method,
          e.mocked && "Mock",
          e.operationName && "GraphQL · " + e.operationName,
          e.url,
        ]
          .filter(Boolean)
          .join(" · ");
      case "error":
        return [
          e.category !== e.name && tr(e.category || "error"),
          e.name,
          e.message !== e.name && e.message,
        ]
          .filter(Boolean)
          .join(" · ");
      case "startup":
        return e.kind;
      case "dropped":
        return e.count + " dropped";
      default:
        return e.name || e.type;
    }
  }
  const eventTypes = [
    "network",
    "error",
    "state",
    "storage",
    "render",
    "screen",
    "socket",
    "sample",
    "startup",
    "metric",
    "keychain",
    "keystore",
    "dropped",
  ];
  const errorSources = [
    "Network",
    "Local JS",
    "Redux",
    "Console",
    "Promise",
    "Native",
  ];
  const timelineKey = "pulse.timelineFilters.v1";
  let savedFilters;
  try {
    savedFilters = JSON.parse(localStorage.getItem(timelineKey));
  } catch {}
  let hiddenKinds, hiddenErrors;
  function restoreTimelineFilters() {
    const known = (values, options) =>
      new Set(
        Array.isArray(values) ? values.filter((k) => options.includes(k)) : [],
      );
    hiddenKinds = known(savedFilters?.kinds, eventTypes);
    hiddenErrors = known(savedFilters?.errors, errorSources);
  }
  restoreTimelineFilters();
  function saveTimelineFilters() {
    savedFilters = { kinds: [...hiddenKinds], errors: [...hiddenErrors] };
    try {
      localStorage.setItem(timelineKey, JSON.stringify(savedFilters));
    } catch {
      // Keep the selection in memory when the webview blocks storage.
    }
  }
  const kindName = (k) =>
    ({
      network: tr("Network"),
      error: tr("Errors"),
      state: titles.state,
      storage: titles.storage,
      socket: "WebSocket",
      keychain: "Keychain",
      keystore: "Keystore",
    })[k] || tr(k);
  function kindControls() {
    return `<div class="sources kinds" role="group" aria-label="${tr("Event type")}"><label><input id="allKinds" type="checkbox" ${!hiddenKinds.size ? "checked" : ""}>${tr("All events")}</label>${eventTypes.map((k) => `<label><input type="checkbox" data-event-kind="${k}" ${hiddenKinds.has(k) ? "" : "checked"}>${kindName(k)}</label>`).join("")}</div>`;
  }
  function rangeControls() {
    return `<form class="tools" id="range">
   <label>${tr("From")} <input id="from" type="number" min="0" max="1000000000" value="${range.from}"></label>
   <label>${tr("To")} <input id="to" type="number" min="0" max="1000000000" placeholder="${tr("End")}" value="${range.to}"> ${tr("ms")}</label>
   <button class="outline">${tr("Apply")}</button><button type="button" class="link" data-inspect="reset">${tr("Reset")}</button></form>`;
  }
  function stallActivity(activity) {
    const items = [];
    for (const [kind, label] of [
      ["render", tr("Renders")],
      ["state", tr("State")],
      ["screen", tr("Screen")],
      ["marker", tr("Marker")],
      ["storage", tr("Storage")],
      ["network", "HTTP"],
      ["error", tr("Errors")],
    ]) {
      const item = activity[kind];
      if (!item) continue;
      const count = item.count > 1 || !item.name ? ` × ${item.count}` : "";
      let detail = item.name;
      if (item.ms != null) {
        const time = fmt(item.ms) + " " + tr("ms");
        detail += " · " + (item.count > 1 ? tr("max {0}", time) : time);
      } else if (item.count > 1 && item.name) {
        detail = tr("latest · {0}", item.name);
      }
      items.push(
        `<span data-kind="${kind}"><span class="tag">${label}${count}</span> ${esc(detail)}</span>`,
      );
    }
    return items.length
      ? `<div class="stallActivity">${items.join("")}</div>`
      : `<span class="muted">${tr("No nearby events. Check a CPU profile.")}</span>`;
  }
  function stallHint({ render, state, storage, network, error }) {
    if (render?.ms != null)
      return tr(
        "The longest render was {0}, including its children.",
        render.name,
      );
    if (render)
      return tr("Check what triggered the render of {0}.", render.name);
    if (state) return tr("Check subscribers to {0}.", state.name);
    if (storage)
      return tr("Check whether {0} runs synchronously.", storage.name);
    if (error) return tr("Check the stack trace for {0}.", error.name);
    if (network) return tr("Check response processing on the JS thread.");
    return tr(
      "Check for synchronous JS work, app suspension or debugger pauses.",
    );
  }
  function delayTable(android) {
    const rows = android
      ? data.jank
          .slice(-100)
          .reverse()
          .map(([at, frames]) => ({ at, frames }))
      : data.recentStalls;
    if (!rows.length)
      return empty(tr("No samples of this type in the session."));
    const header = android
      ? ""
      : `<thead><tr><th>${tr("Time")}</th><th colspan="2">${tr("Delay")}</th><th colspan="2">${tr("Nearby activity")}</th></tr></thead>`;
    const body = rows.map(({ at, ms, frames, from, activity }) => {
      const value = android ? frames : ms;
      const cpu = android ? "" : cpuPanel.summary(at);
      const hint = android
        ? ""
        : ` data-from="${from}" title="${timestamp(from)} – ${timestamp(at)}&#10;${esc(stallHint(activity))}"`;
      return `<tr tabindex="0" data-jump="${at}"${hint}>
        <td class="mono">${timestamp(at)}</td>
        <td><span class="length" style="width:${Math.min(value, 180)}px"></span></td>
        <td>${fmt(value)} ${android ? "frames" : tr("ms")}</td>
        ${android ? "" : `<td class="stallContext">${cpu}${cpu && !Object.keys(activity).length ? "" : stallActivity(activity)}</td>`}
        <td>${icon("right", 14)}</td></tr>`;
    });
    return `<div class="overflow"><table${android ? "" : ' class="stalls"'}>${header}<tbody>${body.join("")}</tbody></table></div>`;
  }
  function health() {
    const android = source() === "android";
    const rn = source() === "rn";
    const list = android ? data.jank : data.stalls;
    const total = list.reduce((n, [, v]) => n + v, 0);
    const mem = data.samples.map((p) => p[1]).filter((x) => x != null);
    const js = data.samples.filter((p) => p[2] != null);
    const label = android ? "UI FPS" : rn ? "JS FPS" : "FPS";
    const values = js.map((p) => p[2]);
    const avg = values.length
      ? values.reduce((a, b) => a + b, 0) / values.length
      : null;
    const end = Math.max(js.at(-1)?.[0] ?? 0, data.ui.at(-1)?.[0] ?? 0);
    const interval =
      avg > 0 && Number.isFinite(1000 / avg)
        ? "≈ " + fmt(1000 / avg) + " " + tr("ms")
        : "—";
    const timer = rn ? capturePanel.offer("thread") : "";
    const sampleOffer = rn ? capturePanel.offer("samples") : "";
    const summary = (points) => {
      const row = points.at(-1);
      return row && end - row[0] < 4000 ? fmt(row[2]) : "—";
    };
    return (
      metrics([
        [label + " · " + tr("Latest sample"), summary(js)],
        ...(rn ? [["UI FPS · " + tr("Latest sample"), summary(data.ui)]] : []),
        [
          label + " · " + tr("Mean") + " / " + tr("Minimum"),
          fmt(avg) + " / " + fmt(values.length ? Math.min(...values) : null),
        ],
        [
          android ? tr("Process PSS") : rn ? tr("JS heap") : tr("Memory"),
          mem.length ? fmt(mem.at(-1)) + " MiB" : tr("Unavailable"),
        ],
      ]) +
      sampleOffer +
      (rn && !sampleOffer ? capturePanel.offer("memory") : "") +
      chartPanel() +
      `<p class="note">${rn ? tr("JS FPS counts requestAnimationFrame callbacks over about one second. UI FPS uses a separate Reanimated callback. The two threads can run at different rates.") + (data.ui.length ? "" : " " + tr("Mount PulseUIFrames in a development build to measure UI FPS.") + " " + integrations.link("frames")) : android ? tr("Frames are from Android gfxinfo. Deadlines require FrameDeadline in the device trace.") : ""} ${mem.length || sampleOffer || (rn && capturePanel.offer("memory")) ? "" : tr("Memory samples are unavailable from this runtime.")}</p>` +
      metrics([
        [
          rn
            ? tr("Estimated JS frame interval")
            : tr("Estimated frame interval"),
          interval,
        ],
        [
          android ? tr("Peak process PSS") : tr("Peak sampled memory"),
          mem.length ? fmt(Math.max(...mem)) + " MiB" : "—",
        ],
        [
          android ? tr("Missed deadlines") : tr("Delays ≥ 50 ms"),
          android
            ? list.length
              ? total
              : "—"
            : timer && !list.length
              ? "—"
              : list.length,
        ],
        [tr("Latest sample"), end ? timestamp(end) : "—"],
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
      `<section class="panel tableBox"><div class="panelHead"><h2>${android ? tr("HWUI missed deadlines") : tr("JS event loop delays")}</h2>${rn ? cpuPanel.status() : ""}</div>
      ${rn ? cpuPanel.message() : ""}
      ${timer}
      ${!android && list.length ? `<p class="note stallNote">${tr("Activity covers the last timer interval (100 ms plus the delay). Timing alone cannot establish the cause.")}</p>` : ""}
      ${!timer || list.length ? delayTable(android) : ""}</section>
      <p class="note">${android ? tr("Frames are from Android gfxinfo. Deadlines require FrameDeadline in the device trace.") : tr("A delayed timer may also reflect suspension or debugger activity. Rising checkpoints are a retention signal, not proof of a leak.")}</p>`
    );
  }
  let networkFilter = "",
    direction = "",
    activeRequest;
  const reset = ({ clearTimeline = false } = {}) => {
    networkFilter = "";
    direction = "";
    if (clearTimeline) {
      hiddenKinds.clear();
      hiddenErrors.clear();
    } else restoreTimelineFilters();
    providers.clear();
    zoom = null;
  };
  function eventName(e) {
    return view === "timeline" ? description(e) : e.url || e.message || e.name;
  }
  function renderLogFilters(mode) {
    if (mode === "timeline")
      return `<select id="httpFilter" aria-label="${tr("HTTP filter")}">${["", "failed", "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "CONNECT", "TRACE"].map((k) => `<option value="${esc(k)}" ${k === networkFilter ? "selected" : ""}>${esc(tr(k || "All responses"))}</option>`).join("")}</select>${rangeControls()}
    <div class="sources" role="group" aria-label="${tr("Visible error sources")}"><b>${tr("Errors")}</b>${errorSources.map((k) => `<label><input type="checkbox" data-error-source="${k}" ${hiddenErrors.has(k) ? "" : "checked"}>${tr(k)}</label>`).join("")}</div>`;
    if (mode === "socket")
      return `<select id="direction" aria-label="${tr("Direction")}">${["", "open", "in", "out", "close"].map((k) => `<option value="${k}" ${direction === k ? "selected" : ""}>${tr(k || "All directions")}</option>`).join("")}</select>`;
    return "";
  }
  function logTools(mode) {
    if (mode !== "timeline") return "";
    return `<div class="timelineTools"><button class="link" data-inspect="summary">${tr("Session summary")}</button><button class="link" data-inspect="har">${icon("export", 14)}${tr("HAR · all requests")}</button><button class="link" data-inspect="endpoints">${tr("Top endpoints")}</button>
      ${capturePanel.canMock(true) ? `<button class="link" data-inspect="clearMock">${tr("Remove mock")}</button>` : ""}</div>`;
  }
  async function sessionSummary() {
    const id = sessionId;
    const [stats, errors] = await Promise.all([
      get("/analysis/" + id),
      get(
        "/rows/" +
          id +
          "/error?hide=" +
          encodeURIComponent([...hiddenErrors].join(",")),
      ),
    ]);
    if (id !== sessionId || view !== "timeline") return;
    dialog(
      tr("Session summary"),
      `<h3>${tr("{0} distinct errors · grouped by message", errors.groups.length)}</h3>${errors.groups.map((e) => `<button class="edge" data-jump="${e.last}">${esc(e.name)} · ${esc(e.message)} <b>× ${e.count}</b></button>`).join("") || "—"}
    <h3>${tr("Operations by store")}</h3>${stats.storage.map((x) => `<p>${esc(x.store)} · ${esc(x.operation)} × ${x.count} · ${fmt(x.total)} ${tr("ms total")}</p>`).join("") || "—"}
    <h3>${tr("Action → subsequent component updates")}</h3><p>${tr("Closest preceding action within 150 ms. Timing suggests a relationship, not causation.")}</p>${stats.edges.map((e) => `<button class="edge" data-component="${esc(e.name)}"><span>${esc(e.action)}</span>${icon("arrow", 14)}<span>${esc(e.name)}</span><b>× ${e.count}</b></button>`).join("") || "—"}`,
      true,
    );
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
    ${capturePanel.canMock() ? `<button class="outline" data-inspect="mock">${tr("Mock fetch")}</button>` : ""}</div>`;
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
    if (!capturePanel.canMock(value === null))
      return toast(tr("Fetch mocking is unavailable for this session."));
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
      if (id === sessionId && view === "timeline")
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
        if (h.name.toLowerCase() !== "content-length")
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
    if (action === "mock" && capturePanel.canMock()) {
      return dialog(
        tr("Mock fetch"),
        `<p>${tr("Exact method and URL, one rule per session. Requires allowMocks: true. Status 0 simulates offline. Use test data only.")}</p>
      <p>${esc(e.method)} ${esc(e.url)}</p><form class="tools" id="mockForm"><label>${tr("Status")} <input required id="mockStatus" type="number" value="503" min="0" max="599"></label><label>${tr("Delay, ms")} <input id="mockDelay" type="number" value="0" min="0" max="30000"></label><label>JSON <textarea id="mockJson">{"error":"Unavailable"}</textarea></label><button class="primary">${tr("Set mock")}</button></form>`,
      );
    }
  }
  document.addEventListener("change", (e) => {
    if (e.target.id === "allKinds" || e.target.dataset.eventKind) {
      const kind = e.target.dataset.eventKind;
      for (const field of document.querySelectorAll("[data-event-kind]")) {
        const key = field.dataset.eventKind;
        if (kind && key !== kind) continue;
        field.checked = e.target.checked;
        if (field.checked) hiddenKinds.delete(key);
        else hiddenKinds.add(key);
      }
      $("#allKinds").checked = !hiddenKinds.size;
      saveTimelineFilters();
      refreshLog();
    }
    if (e.target.dataset.errorSource) {
      const key = e.target.dataset.errorSource;
      if (e.target.checked) hiddenErrors.delete(key);
      else hiddenErrors.add(key);
      saveTimelineFilters();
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
      render();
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
          `<button data-nav="${k}" class="${view === k ? "active" : ""}">${titles[k]}</button>`,
      )
      .join(
        "",
      )}</div>${view === "storage" ? "" : libraryFilter([...data.events.map((x) => x.source), ...data.operations.map((x) => x.name)])}</section>`;
  }
  function secure() {
    const snapshots = data.events.filter(
      (x) => !providers.get(view) || x.source === providers.get(view),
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
      `<section class="panel prose"><h2>${tr("Read-only metadata")}</h2><p>${tr("Latest snapshot per provider, up to 100 labels. Library labels identify observed calls, not historical ownership. Names hidden by default. No passwords, tokens or private key data.")}</p>${code(view === "keychain" ? "await pulse?.keychain(Keychain, {name: 'App services'})" : "await require('pulse-rn-secure-metadata').snapshot(pulse)")}</section>`
    );
  }
  let zoom = null;
  function profile() {
    const files = `<p>${tr("Import a Hermes or CDP CPU profile to replace this session’s graph.")}${visible("timeline") ? tr(" Native crash reports appear in Timeline at the specified time or at the end of the session.") : ""}</p>
      <div class="tools"><label class="outline">${tr("Import CPU profile")}<input type="file" id="cpu" hidden></label>${visible("timeline") ? `<label class="outline">${tr("Import crash report")}<input type="file" id="crash" hidden></label><label>${tr("Crash time, ms")} <input type="number" id="crashTime" min="0" placeholder="${tr("End")}"></label>` : ""}</div>`;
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
      await navigate(kind === "cpu" ? "profile" : "timeline");
    } catch (err) {
      toast(err.message);
    }
  });
  function renderView() {
    const fn = {
      state: () => '<div id="livePreview"></div>',
      storage: () => storeTabs() + '<div id="livePreview"></div>',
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
    if (d.inspect === "summary") return sessionSummary();
    if (d.zoom) {
      zoom = d.zoom;
      render();
      return;
    }
    if (d.jump) {
      reset({ clearTimeline: true });
      filter = exclude = "";
      logFilters.delete("timeline");
      rangeId = sessionId;
      range = {
        from: Math.max(0, Math.min(+d.jump - 1000, +(d.from ?? d.jump))),
        to: +d.jump + 500,
      };
      return navigate("timeline");
    }
    if (d.inspect === "reset") {
      reset({ clearTimeline: true });
      saveTimelineFilters();
      filter = exclude = "";
      range = { from: 0, to: "" };
      return load(true);
    }
  }
  document.addEventListener("submit", (e) => {
    if (e.target.id !== "range") return;
    e.preventDefault();
    const from = Number($("#from").value),
      to = $("#to").value;
    if (to !== "" && +to < from) return toast(tr("End must follow start"));
    range = { from, to };
    load(true).catch((e) => toast(e.message));
  });
  return {
    renderLogFilters,
    kindControls,
    catalog: () => data,
    filterBy: (id = sessionId) => {
      if (view === "timeline") {
        if (id !== rangeId) {
          rangeId = id;
          range = { from: 0, to: "" };
        }
        const parts = [];
        if (range.from) parts.push("from=" + range.from);
        if (range.to !== "") parts.push("to=" + range.to);
        if (hiddenKinds.size)
          parts.push(
            "kind=" +
              (eventTypes.filter((k) => !hiddenKinds.has(k)).join(",") ||
                "none"),
          );
        if (hiddenErrors.size)
          parts.push("hide=" + encodeURIComponent([...hiddenErrors].join(",")));
        if (networkFilter)
          parts.push("method=" + encodeURIComponent(networkFilter));
        return parts.join("&");
      }
      return direction && view === "socket" ? "direction=" + direction : "";
    },
    networkTools,
    logTools,
    eventName,
    reset,
    restoreTimelineFilters,
    views,
    fetchView,
    accept: (value) => {
      data = value;
    },
    renderView,
    click,
  };
})();
