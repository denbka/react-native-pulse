"use strict";
const inspector = (() => {
  let data = {},
    range = { from: 0, to: "", kind: "" },
    rangeId;
  const views = new Set([
    "profile",
    "keychain",
    "keystore",
    "timeline",
    "insights",
    "health",
  ]);
  const routes = {
    plugins: () => "plugins",
    profile: (id) => "profile/" + id,
    keychain: (id) => "vault/" + id + "/keychain",
    keystore: (id) => "vault/" + id + "/keystore",
    timeline: () =>
      "timeline/" +
      rangeId +
      "?from=" +
      range.from +
      (range.to !== "" ? "&to=" + range.to : "") +
      "&kind=" +
      range.kind,
    state: (id) => "analysis/" + id,
    storage: (id) => "analysis/" + id,
    errors: (id) => "analysis/" + id,
    health: (id) => "analysis/" + id,
    insights: (id) => "analysis/" + id,
  };
  async function fetchView(key, id) {
    if (key === "timeline" && id !== rangeId) {
      rangeId = id;
      range = { from: 0, to: "", kind: "" };
    }
    const route = routes[key]?.(id);
    return route ? get("/" + route) : {};
  }
  const metrics = (items) =>
    `<div class="readouts">${items.map(([name, value]) => `<section><small>${esc(name)}</small><b>${esc(value)}</b></section>`).join("")}</div>`;
  function insights() {
    const items = data.findings;
    return (
      metrics([
        ["High priority", items.filter((x) => x.level === "high").length],
        ["Review", items.filter((x) => x.level === "medium").length],
        ["Distinct errors", data.errors.length],
      ]) +
      `<section class="panel tableBox"><div class="panelHead"><h2>Automatic findings</h2><small>Current session</small></div>${items.map((x, i) => `<article class="finding"><span class="delta ${x.level === "high" ? "bad" : "amber"}">${esc(x.level)}</span><div><strong>${esc(x.title)}</strong><p>${esc(x.evidence)}</p><small>${esc(x.action)}</small></div><div>${visible(x.view) ? `<button class="link" data-nav="${x.view}">${titles[x.view]} ${icon("right", 13)}</button>` : ""}${x.at == null || !visible("timeline") ? "" : `<button class="link mono" data-jump="${x.at}">${timestamp(x.at)}</button>`}</div></article>`).join("") || empty("No thresholds exceeded in retained events.")}</section><p class="note">These checks highlight patterns worth investigating. The report uses only retained events.</p>`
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
        return e.name + " / " + e.operation + " · " + (e.ok ? "OK" : "Failed");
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
  function trace() {
    const rows = data.events,
      max = Math.max(1, ...rows.map((e) => e.ms || 0));
    return `<section class="panel tableBox">
      <form class="tools" id="range"><select aria-label="Event type" id="kind">${["", ...Object.keys(selected().counts)].map((kind) => `<option value="${kind}" ${range.kind === kind ? "selected" : ""}>${kind || "All events"}</option>`).join("")}</select>
      <label>From <input id="from" type="number" min="0" max="1000000000" value="${range.from}"></label>
      <label>To <input id="to" type="number" min="0" max="1000000000" placeholder="End" value="${range.to}"> ms</label>
      <button class="outline">Apply</button><button type="button" class="link" data-inspect="reset">Reset</button></form>
      ${rows.length ? `<div class="overflow"><table class="trace"><thead><tr><th>Session time</th><th>Event</th><th>Details</th><th>Duration</th></tr></thead><tbody>${rows.map((e, i) => `<tr tabindex="0" data-trace="${i}"><td class="mono">${timestamp(e.at)}</td><td><span class="tag ${e.type}">${esc(e.type)}</span></td><td class="stretch"><strong>${esc(description(e))}</strong></td><td>${e.ms == null ? "—" : `<span class="length" style="width:${(e.ms / max) * 75}px"></span> ${fmt(e.ms, 2)} ms`}</td></tr>`).join("")}</tbody></table></div>` : empty("No events in this range.")}
      ${data.after ? '<button class="more" data-inspect="next">Next events</button>' : ""}</section>`;
  }
  function health() {
    const mem = selected()
      .samples.map((row) => row[1])
      .filter((x) => x != null);
    const android = source(side) === "android";
    const list = android ? data.jank : data.stalls;
    const total = list.reduce((n, [, v]) => n + v, 0);
    return (
      metrics([
        [
          android ? "Peak process PSS" : "Peak sampled memory",
          mem.length ? fmt(Math.max(...mem)) + " MiB" : "—",
        ],
        [android ? "UI frames/s" : "JS frames/s", fmt(selected().fps)],
        [
          android ? "Missed deadlines" : "Delays ≥ 50 ms",
          android ? (list.length ? total : "—") : list.length,
        ],
      ]) +
      `<section class="panel tableBox"><div class="panelHead"><h2>Memory & resource checkpoints</h2></div>${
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
          "Use pulse.checkpoint('After close') on each pass through a flow.",
        )
      }</section>` +
      `<section class="panel tableBox"><div class="panelHead"><h2>${android ? "HWUI missed deadlines" : "JS event loop delays"}</h2></div>${
        list.length
          ? `<div class="overflow"><table><tbody>${list
              .slice(-100)
              .reverse()
              .map(
                ([time, value]) =>
                  `<tr tabindex="0" data-jump="${time}"><td class="mono">${timestamp(time)}</td><td><span class="length" style="width:${Math.min(value, 180)}px"></span></td><td>${fmt(value)} ${android ? "frames" : "ms"}</td><td>${icon("right", 14)}</td></tr>`,
              )
              .join("")}</tbody></table></div>`
          : empty("No samples of this type in the session.")
      }</section>
      <p class="note">${android ? "Frames are from Android gfxinfo. Deadlines require FrameDeadline in the device trace." : "A delayed timer may also reflect suspension or debugger activity. Rising checkpoints are a retention signal, not proof of a leak."}</p>`
    );
  }
  let networkFilter = "",
    activeRequest;
  const reset = () => {
    networkFilter = "";
    providerFilter = "";
    zoom = null;
  };
  function matches(e) {
    if (providerFilter && e.type === "storage")
      return e.name === providerFilter;
    if (providerFilter && e.type === "state")
      return e.plugin === providerFilter;
    if (e.type !== "network" || !networkFilter) return true;
    if (networkFilter === "failed") return !e.status || e.status >= 400;
    return e.method === networkFilter;
  }
  function eventName(e) {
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
        (e.ok ? "" : " · failed")
      );
    if (e.type === "network") {
      const b = e.request?.body;
      const op =
        b?.operationName ||
        b?.query?.match?.(/(?:query|mutation|subscription)\s+(\w+)/)?.[1];
      return (
        (e.response?.mocked ? "Mock · " : "") +
        (op ? "GraphQL · " + op + " · " : "") +
        e.url
      );
    }
    return e.url || e.message || e.name;
  }
  function logTools(mode) {
    if (mode === "network") {
      const endpoints = new Map();
      for (const e of events) {
        const key = e.method + " " + e.url.split("?")[0];
        const stats = endpoints.get(key) || { count: 0, total: 0 };
        stats.count++;
        stats.total += e.ms;
        endpoints.set(key, stats);
      }
      return `<section class="panel"><div class="tools"><select id="httpFilter" aria-label="HTTP filter">${["", "failed", ...new Set(events.map((e) => e.method))].map((k) => `<option value="${esc(k)}" ${k === networkFilter ? "selected" : ""}>${esc(k || "All responses")}</option>`).join("")}</select><button class="link" data-inspect="har">${icon("export", 14)}HAR · loaded requests</button>
      ${source(side) === "rn" ? '<button class="link" data-inspect="clearMock">Remove mock</button>' : ""}</div>
      <details class="fold"><summary>${endpoints.size} endpoints · loaded requests</summary>${Array.from(endpoints, ([key, x]) => `<p>${esc(key)} · ${x.count} calls · ${fmt(x.total / x.count)} ms avg</p>`).join("")}</details></section>`;
    }
    if (mode === "state")
      return (
        `<section class="panel tools">${libraryFilter(data.libraries)}</section>` +
        `<section class="panel"><details class="fold" open><summary>Action → subsequent component updates</summary><p>Closest preceding action within 150 ms. Timing suggests a relationship, not causation.</p>
    ${
      data.edges
        .filter(
          (e) => !providerFilter || e.action.startsWith(providerFilter + " / "),
        )
        .map(
          (e) =>
            `<button class="edge" data-component="${esc(e.name)}"><span>${esc(e.action)}</span>${icon("arrow", 14)}<span>${esc(e.name)}</span><b>× ${e.count}</b></button>`,
        )
        .join("") || empty("No updates in the correlation window.")
    }</details></section>`
      );
    if (mode === "errors")
      return `<section class="panel"><details class="fold"><summary>${data.errors.length} distinct errors · grouped by message</summary>${data.errors.map((e) => `<button class="edge" data-jump="${e.last}">${esc(e.name)} · ${esc(e.message)} <b>× ${e.count}</b></button>`).join("")}</details></section>`;
    if (mode === "storage")
      return (
        storeTabs() +
        `<section class="panel"><details class="fold" open><summary>Operations by store</summary>${
          data.storage
            .filter((x) => !providerFilter || x.store === providerFilter)
            .map(
              (x) =>
                `<p>${esc(x.store)} · ${esc(x.operation)} × ${x.count} · ${fmt(x.total)} ms total</p>`,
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
    return `<div class="chips"><button class="outline" data-inspect="curl">Copy cURL</button>
    <button class="outline" data-inspect="diff">Compare response</button>${source(side) === "rn" ? '<button class="outline" data-inspect="mock">Mock fetch</button>' : ""}</div>`;
  }
  const quote = (s) => "'" + String(s).replaceAll("'", "'\\''") + "'";
  function har() {
    const entries = events.map((e) => {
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
        startedDateTime: new Date(
          meta(side).created + e.at - e.ms,
        ).toISOString(),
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
    const blob = new Blob(
      [
        JSON.stringify({
          log: {
            version: "1.2",
            creator: { name: "Pulse RN", version: "0.5" },
            entries,
          },
        }),
      ],
      { type: "application/json" },
    );
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "pulse-" + ids[side] + ".har";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  function diff(a, b, path = "$", out = []) {
    if (Object.is(a, b) || out.length >= 200) return out;
    if (a && b && typeof a === "object" && typeof b === "object") {
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
        diff(
          Object.hasOwn(a, key) ? a[key] : undefined,
          Object.hasOwn(b, key) ? b[key] : undefined,
          path + "." + key,
          out,
        );
    } else out.push({ path, from: a, to: b });
    return out;
  }
  async function setRule(value) {
    await get("/mock/" + ids[side], {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value),
    });
    $("#dialog").close();
    toast("Rule queued · requires allowMocks and a new batch");
  }
  async function networkAction(action) {
    const e = activeRequest;
    if (action === "har") return har();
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
      toast("Copied · review before replaying");
      return;
    }
    if (action === "diff") {
      const other = 1 - side;
      let page, match;
      do {
        page = await get(
          "/events/" +
            ids[other] +
            "/network" +
            (page ? "?before=" + page.before : ""),
        );
        match = page.events.find(
          (x) =>
            x.method === e.method &&
            x.url === e.url &&
            eventName(x) === eventName(e) &&
            (!same() || x.seq !== e.seq),
        );
      } while (!match && page.before);
      if (!match)
        return dialog(
          "Response comparison",
          empty("No matching method and URL in the other session."),
        );
      const changes = diff(match.response, e.response);
      return dialog(
        "Response comparison",
        `<p>${esc(meta(other).build)} → ${esc(meta(side).build)} · most recent matching request · up to 200 changes</p>` +
          code(JSON.stringify(changes, null, 2)),
        true,
      );
    }
    if (action === "clearMock") return setRule(null);
    if (action === "mock") {
      return dialog(
        "Mock fetch",
        `<p>Exact method and URL, one rule per session. Requires allowMocks: true. Status 0 simulates offline. Use test data only.</p>
      <p>${esc(e.method)} ${esc(e.url)}</p><form class="tools" id="mockForm"><label>Status <input required id="mockStatus" type="number" value="503" min="0" max="599"></label><label>Delay, ms <input id="mockDelay" type="number" value="0" min="0" max="30000"></label><label>JSON <textarea id="mockJson">{"error":"Unavailable"}</textarea></label><button class="primary">Set mock</button></form>`,
      );
    }
  }
  document.addEventListener("change", (e) => {
    if (e.target.id === "httpFilter") {
      networkFilter = e.target.value;
      $("#rows").innerHTML = eventRows();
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
      $("#mockJson").setCustomValidity("Invalid JSON");
      $("#mockJson").reportValidity();
    }
  });
  document.addEventListener("input", (e) => {
    if (e.target.id === "mockJson") e.target.setCustomValidity("");
  });
  let providerFilter = "";
  function libraryFilter(names) {
    const labels = [...new Set(names)];
    return `<select id="library" aria-label="Library"><option value="">All libraries</option>${labels.map((name) => `<option value="${esc(name)}" ${name === providerFilter ? "selected" : ""}>${esc(name)}</option>`).join("")}</select>`;
  }
  document.addEventListener("change", (e) => {
    if (e.target.id === "library") {
      providerFilter = e.target.value;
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
          `<button data-nav="${k}" class="${view === k ? "active" : ""}">${k === "storage" ? "Operations" : titles[k]}</button>`,
      )
      .join(
        "",
      )}</div>${libraryFilter(view === "storage" ? data.storage.map((x) => x.store) : [...data.events.map((x) => x.source), ...data.operations.map((x) => x.name)])}</section>`;
  }
  function secure() {
    const labels = [...new Set(data.operations.map((x) => x.name))].sort();
    const hues = new Map(
      labels.map((label, index) => [label, (204 + 137 * index) % 360]),
    );
    const provider = (name) =>
      `<span class="provider"><i style="background:hsl(${hues.get(name)} 70% 69%)"></i>${esc(name)}</span>`;
    const snapshots = data.events.filter(
      (x) => !providerFilter || x.source === providerFilter,
    );
    const operations = data.operations.filter(
      (x) => !providerFilter || x.name === providerFilter,
    );
    const latest = new Map();
    for (const event of snapshots)
      if (!latest.has(event.source)) latest.set(event.source, event);
    return (
      storeTabs() +
      [...latest.values()]
        .map(
          (
            s,
          ) => `<section class="panel tableBox"><div class="panelHead"><h2>${esc(s.source)} · ${s.available ? s.count + (s.count === 1 ? " entry" : " entries") : "Unavailable"}</h2><small>${timestamp(s.at)}</small></div>
      ${s.rows.length ? `<div class="overflow"><table><thead><tr><th>Label</th><th>Kind</th><th>Protection</th><th>Algorithm</th><th>Bits</th><th>User auth</th></tr></thead><tbody>${s.rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.kind)}</td><td>${esc(r.protection || "—")}</td><td>${esc(r.algorithm || "—")}</td><td>${r.bits ?? "—"}</td><td>${r.auth == null ? "—" : r.auth ? "Required" : "No"}</td></tr>`).join("")}</tbody></table></div>` : empty(s.available ? "No visible entries" : "Metadata provider unavailable or locked")}</section>`,
        )
        .join("") +
      `<section class="panel tableBox"><div class="panelHead"><h2>Library activity</h2><small>${operations.length} operations</small></div>
        ${operations.length ? `<div class="overflow"><table><thead><tr><th>Completed</th><th>Library</th><th>Operation</th><th>Result</th><th>Duration</th></tr></thead><tbody>${operations.map((op) => `<tr tabindex="0" data-jump="${op.at}"><td class="mono">${timestamp(op.at)}</td><td>${provider(op.name)}</td><td>${esc(op.operation)}</td><td><span class="delta ${op.ok ? "good" : "bad"}">${op.ok ? "OK" : "Failed"}</span></td><td>${fmt(op.ms, 2)} ms</td></tr>`).join("")}</tbody></table></div>` : empty("Use pulse.observeStorage with this area to see library operations.")}</section>` +
      `<section class="panel prose"><h2>Read-only metadata</h2><p>Latest snapshot per provider, up to 100 labels. Library labels identify observed calls, not historical ownership. Names hidden by default. No passwords, tokens or private key data.</p>${code(view === "keychain" ? "await pulse?.keychain(Keychain, {name: 'App services'})" : "await require('pulse-rn-secure-metadata').snapshot(pulse)")}</section>`
    );
  }
  async function compareRuns() {
    if (meta(0).build === meta(1).build)
      return toast("Select two distinct build labels");
    const group = (i) =>
      sessions
        .filter(
          (s) =>
            s.build === meta(i).build &&
            s.device === meta(i).device &&
            s.source === source(i),
        )
        .slice(0, 100)
        .map((s) => s.id)
        .join(",");
    const result = await get("/series?a=" + group(0) + "&b=" + group(1));
    const cell = (x) =>
      x
        ? `${fmt(x.median, 2)} / ${fmt(x.p95, 2)} <small>n=${x.n} · ${fmt(x.min)}–${fmt(x.max)}</small>`
        : "—";
    dialog(
      "Build distributions",
      `<p>Up to 100 latest sessions per build on this device. Median / p95 and range. Use identical scenarios.</p><div class="chips"><button class="outline" data-inspect="runs" data-group="0">Download baseline</button><button class="outline" data-inspect="runs" data-group="1">Download candidate</button></div><br>${result.incomplete ? '<p class="notice">Some runs have missing or expired events.</p>' : ""}
      <div class="overflow"><table><thead><tr><th>Metric</th><th>${esc(result.baseline)}</th><th>${esc(result.candidate)}</th><th>Median Δ</th></tr></thead><tbody>${Object.entries(
        result.metrics,
      )
        .map(
          ([key, v]) =>
            `<tr><td>${esc(key)}</td><td>${cell(v.baseline)}</td><td>${cell(v.candidate)}</td><td>${v.change == null ? "—" : fmt(v.change) + "%"}</td></tr>`,
        )
        .join("")}</tbody></table></div>`,
      true,
    );
  }
  let zoom = null;
  function profile() {
    const files = demo(side)
      ? "<p>Example profile. Choose a recorded session to import your own files.</p>"
      : `<p>Import a Hermes or CDP CPU profile to replace this session’s graph.${visible("errors") ? " Native crash reports appear in Errors at the specified time or at the end of the session." : ""}</p>
      <div class="tools"><label class="outline">Import CPU profile<input type="file" id="cpu" hidden></label>${visible("errors") ? '<label class="outline">Import crash report<input type="file" id="crash" hidden></label><label>Crash time, ms <input type="number" id="crashTime" min="0" placeholder="End"></label>' : ""}</div>`;
    const controls = `<section class="panel prose"><h2>Hermes & native reports</h2>${files}</section>`;
    if (!data.frames)
      return (
        controls +
        empty(
          "Upload .cpuprofile or a Hermes sampling JSON. Maximum size 16 MiB.",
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
        { name: "All samples", id: null, samples: data.samples, own: 0 },
        0,
        0,
        100,
      );
    const top = [...data.frames].sort((a, b) => b.own - a.own).slice(0, 40);
    return (
      controls +
      `<section class="panel tableBox"><div class="panelHead"><h2>Flamegraph · ${fmt(data.samples)} samples</h2><button class="link" data-zoom="null">Reset zoom</button></div><div class="flame"><div style="height:${(max + 1) * 32}px">${html}</div></div><p class="note">Select a frame to zoom. Width represents sample count. Percentages refer to the full profile.</p></section>
    <section class="panel tableBox"><div class="panelHead"><h2>Hot frames</h2></div><div class="overflow"><table><thead><tr><th>Frame</th><th>Inclusive</th><th>Self</th><th>Self %</th></tr></thead><tbody>${top.map((f) => `<tr tabindex="0" data-zoom="${f.id}"><td>${esc(f.name)}</td><td>${f.samples}</td><td>${f.own}</td><td>${fmt((f.own / data.samples) * 100)}%</td></tr>`).join("")}</tbody></table></div></section>`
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
          ids[side] +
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
      out.textContent = "Maximum module size 64 KiB";
      return;
    }
    const worker = new Worker("/worker.js");
    const finish = (value) => {
      clearTimeout(timer);
      worker.terminate();
      out.textContent = value;
    };
    const timer = setTimeout(() => finish("Execution timed out"), 1500);
    worker.onmessage = (e) =>
      finish(e.data.error || "Result · " + fmt(e.data.result, 3));
    worker.onerror = () => finish("Analyzer failed");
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
      timeline: trace,
    }[view];
    return pageTitle(titles[view], switcher()) + fn();
  }
  async function click(d, button) {
    if (["curl", "har", "mock", "clearMock", "diff"].includes(d.inspect))
      return networkAction(d.inspect);
    if (d.inspect === "runs") {
      const list = sessions
        .filter(
          (s) =>
            s.build === meta(+d.group).build &&
            s.source === source(+d.group) &&
            s.device === meta(+d.group).device,
        )
        .slice(0, 100);
      const blob = new Blob(
        [
          JSON.stringify(
            await get("/runs?ids=" + list.map((s) => s.id).join(",")),
          ),
        ],
        { type: "application/json" },
      );
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = +d.group ? "candidate.json" : "baseline.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      return;
    }
    if (d.inspect === "series") return compareRuns();
    if (d.zoom) {
      zoom = d.zoom;
      render();
      return;
    }
    if (d.jump) {
      rangeId = ids[side];
      range = {
        kind: "",
        from: Math.max(0, +d.jump - 1000),
        to: +d.jump + 500,
      };
      return navigate("timeline");
    }
    if (d.trace) {
      const e = data.events[d.trace];
      if (e.type === "render") return component(e.name);
      return dialog(
        e.type + " · " + timestamp(e.at),
        code(JSON.stringify(e, null, 2)),
        true,
      );
    }
    if (d.inspect === "next") {
      const old = data;
      const more = await get("/" + routes.timeline() + "&after=" + data.after);
      if (old !== data) return;
      polling = false;
      data = { events: data.events.concat(more.events), after: more.after };
      render();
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
    if (to !== "" && +to < from) return toast("End must follow start");
    range = { from, to, kind: $("#kind").value };
    load(true).catch((e) => toast(e.message));
  });
  return {
    catalog: () => data,
    filterBy: () =>
      providerFilter && (view === "storage" || view === "state")
        ? "name=" + encodeURIComponent(providerFilter)
        : "",
    networkTools,
    logTools,
    matches,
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
