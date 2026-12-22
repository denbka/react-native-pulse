"use strict";

const connectionPanel = (() => {
  const renders = new WeakMap();
  const panel = () =>
    '<section id="projectStatus" role="status" aria-live="polite"></section>';

  function waiting(state, title, detail) {
    return `<div class="connectionHelp" data-progress="${state}">
      <span class="deviceState"><i></i>${title}</span>
      <p>${detail}</p>
      <details class="projectTips"><summary>${tr("Still waiting?")}</summary>
        <ol>
          <li>${tr("Check that Metro loads the selected entry file and __DEV__ is true.")}</li>
          <li>${tr("The agent must reach 127.0.0.1:{0}. If the port changed, update the agent or the manual endpoint.", esc(location.port))}</li>
          <li>${tr("Check the Android port with ADB. A physical iPhone needs a tunnel to this computer.")}</li>
        </ol>
      </details></div>`;
  }

  function canInspect(d) {
    return (
      d.capture?.enabled?.includes("liveState") &&
      !d.capture.pending &&
      nativeDebugger &&
      visible("state")
    );
  }

  function row(d, selected) {
    // Older servers only expose a revision, which may count loss reports.
    const recorded = d.hasEvents ?? d.revision > 0;
    const skipped = !recorded && d.revision > 0;
    const c = d.capture;
    const name = esc(deviceName(d));
    const build = selected ? "" : `<span>${esc(d.build)}</span>`;
    const action = (id, label) =>
      `<button type="button" class="outline" data-connection="${id}" data-device="${esc(d.key)}" data-session="${esc(d.id)}" aria-label="${label} · ${name}">${label}</button>`;
    const mode = c
      ? ` · ${esc(c.mode[0].toUpperCase() + c.mode.slice(1))}`
      : "";
    const receipt = recorded
      ? tr("Events received")
      : skipped
        ? tr("Only skipped events reported")
        : tr("Waiting for the first event");
    const prompt = !c
      ? tr("Recording controls need a compatible local development agent.")
      : c.pending
        ? tr("Waiting for the agent…")
        : recorded
          ? ""
          : tr("Try an action in the app or choose a source in Recording.");
    return `<div class="connectionRow" data-progress="${recorded ? "recorded" : skipped ? "skipped" : "connected"}">
        <div class="connectionName"><strong>${name}</strong>${build}</div>
        <div class="connectionState">
          <span class="deviceState connected"><i></i>${tr("Connected")}${mode}</span>
          <span>${receipt}</span>
        </div>
        ${prompt ? `<p>${prompt}</p>` : ""}
        <div class="connectionActions">
        ${recorded ? action("open", tr("Open session")) : canInspect(d) ? action("state", tr("Open State")) : ""}
        ${c ? action("record", tr("Recording")) : ""}
        </div></div>`;
  }

  function content(plan, optional) {
    if (!online)
      return `<p data-progress="offline">${tr("Inspector offline. Retrying…")}</p>`;
    const matches = devices.filter(
      (d) => d.source === "rn" && (!plan || d.capture?.app === plan.app),
    );
    const live = matches.filter((d) => d.active);
    if (live.length)
      return `${plan ? "" : `<h3>${tr("Connected apps")}</h3>`}${live.map((d) => row(d, !!plan)).join("")}`;
    if (optional) return "";
    if (plan && matches.length)
      return waiting(
        "disconnected",
        tr("Disconnected"),
        tr(
          "Reopen the development app to resume the live connection. Saved sessions are still available.",
        ),
      );
    return waiting(
      "waiting",
      tr("Waiting for the app"),
      tr(
        "Reload your development build once. Pulse will show the device here when it connects.",
      ),
    );
  }

  function sync(root, plan, optional = false) {
    if (!root) return;
    const text = content(plan, optional);
    if (renders.get(root) === text) return;
    renders.set(root, text);
    root.innerHTML = text;
  }

  async function follow({ device, session, connection }) {
    const current = () =>
      online &&
      devices.some(
        (d) =>
          d.key === device &&
          d.id === session &&
          d.active &&
          d.source === "rn" &&
          (connection !== "state" || canInspect(d)),
      );
    const stale = () =>
      toast(tr("The live session changed. Select the app again."));
    if (!current()) return stale();
    const destination =
      connection === "state"
        ? "state"
        : ["overview", "timeline", "health"].find(visible) || homeScreen();
    await chooseDevice(device, destination);
    if ($("#dialog").open) return;
    if (!current() || currentDevice()?.id !== session) return stale();
    if (connection === "record") await capturePanel.open();
  }
  return { panel, sync, follow };
})();
