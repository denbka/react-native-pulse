"use strict";

const androidPort = (() => {
  function panel() {
    const port = location.port;
    const manual = code(`adb reverse --no-rebind tcp:${port} tcp:${port}`);
    if (!nativeDebugger) return `<p>Android · ADB</p>${manual}`;
    return `<section id="androidPort">
      <div class="androidHeader">
        <button type="button" class="outline" data-android="list">${tr("Check Android devices")}</button>
        <span>ADB · TCP ${esc(port)}</span>
      </div>
      <div id="androidStatus" role="status" aria-live="polite"></div>
      <details class="projectTips"><summary>${tr("Manual ADB command")}</summary>
        ${manual}</details></section>`;
  }

  function hint(status, port) {
    switch (status) {
      case "free":
        return tr("Port {0} is free.", port);
      case "ready":
        return tr(
          "Port {0} is ready. Start the development app to connect its agent.",
          port,
        );
      case "conflict":
        return tr(
          "Port {0} leads elsewhere. Check adb reverse --list. Pulse kept the existing route.",
          port,
        );
      case "unverified":
        return tr("Could not verify the port. Refresh before trying again.");
      case "unsupported":
        return tr("Update Android SDK Platform-Tools to select this device.");
      case "unauthorized":
        return tr("Unlock the phone and allow USB debugging, then refresh.");
      case "offline":
        return tr(
          "Device offline. Reconnect it or wait for the emulator to start.",
        );
      case "missing":
        return tr(
          "ADB not found. Install Android SDK Platform-Tools and reopen Pulse.",
        );
      case "stale":
        return tr(
          "The device list changed. Refresh and choose a device again.",
        );
      case "timeout":
        return tr("ADB timed out. Check the USB connection and refresh.");
      case "busy":
        return tr("An Android check is in progress. Refresh in a moment.");
      default:
        return tr(
          "Could not read the port. Check adb devices -l and USB permissions.",
        );
    }
  }

  function rows({ devices, port, revision }) {
    if (!devices.length)
      return `<p>${tr("Start an emulator or connect a phone with USB debugging enabled, then refresh.")}</p>`;
    return devices
      .map(({ model, transport, status }) => {
        const label = esc(model) + (transport ? ` · #${esc(transport)}` : "");
        const connect =
          status === "free"
            ? `<button type="button" class="primary" data-android="connect" data-transport="${esc(transport)}" data-revision="${esc(revision)}" aria-label="${tr("Forward port")} · ${label}">${tr("Forward port")}</button>`
            : "";
        return `<div class="androidDevice" data-state="${esc(status)}">
        <div><strong>${label}</strong><p>${hint(status, esc(port))}</p></div>${connect}</div>`;
      })
      .join("");
  }

  async function click({ android, transport, revision }) {
    const root = $("#androidPort");
    if (!nativeDebugger || !root || root.getAttribute("aria-busy") === "true")
      return;
    const status = root.querySelector("#androidStatus");
    const button = root.querySelector("[data-android=list]");
    const request =
      android === "connect"
        ? {
            op: "connect",
            revision: Number(revision),
            transport: Number(transport),
          }
        : { op: "list" };
    root.setAttribute("aria-busy", "true");
    button.disabled = true;
    status.textContent = tr("Checking Android port…");
    try {
      const response = await nativeDebugger("android_port", { request });
      if (root.isConnected && $("#dialog").open)
        status.innerHTML = rows(response);
    } catch (reason) {
      if (root.isConnected && $("#dialog").open)
        status.textContent = hint(reason);
    } finally {
      button.disabled = false;
      button.textContent = tr("Refresh");
      button.setAttribute("aria-label", tr("Check Android devices"));
      root.setAttribute("aria-busy", "false");
    }
  }
  return { panel, click };
})();
