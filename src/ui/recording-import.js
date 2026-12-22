"use strict";

const recordingImport = (() => {
  function panel() {
    return `<details id="capturePeers" hidden>
      <summary>${tr("Copy from another device")}</summary>
      <p>${tr("Copy the mode, switches and Pulse filters into this draft. This device keeps its own access rules and Remember setting.")}</p>
      <div></div></details>`;
  }

  function peers(target) {
    const app = target.capture?.app;
    if (!app) return [];
    return devices.filter(
      (d) =>
        d.source === "rn" &&
        d.active &&
        d.capture?.app === app &&
        d.id !== target.id &&
        d.key !== target.key,
    );
  }

  async function fromDevice(target, source) {
    const current = () =>
      peers(target).some(
        (d) =>
          d.id === source.id &&
          d.key === source.key &&
          !d.capture.pending &&
          d.capture.revision === source.capture.revision,
      );
    if (!current()) throw Error();
    const { status, profile, revision } = await get("/capture/" + source.id);
    if (
      !current() ||
      status.app !== target.capture.app ||
      revision !== source.capture.revision ||
      status.applied !== revision
    )
      throw Error();
    // Only copy confirmed switches. A saved request can ask for more than
    // the source app allowed. App filters never leave the device.
    return {
      mode: status.mode,
      enabled: status.enabled,
      components: profile?.components ?? [],
      excludeUrls: profile?.excludeUrls ?? [],
      statePaths: profile?.statePaths ?? [],
    };
  }

  function mount(form, target, { blocked, snapshot, preview }) {
    const details = form.querySelector("#capturePeers");
    const rows = details.querySelector("div");
    let previous,
      readId = 0;
    async function read(load, error) {
      if (blocked()) return;
      const before = snapshot();
      const id = ++readId;
      const active = () =>
        id === readId && !blocked() && form.isConnected && $("#dialog").open;
      try {
        const profile = await load();
        if (!active()) return;
        if (snapshot() !== before) {
          toast(tr("The draft changed. Your edits were kept."));
          return;
        }
        preview(profile);
        details.open = false;
      } catch {
        if (active()) toast(error);
      }
    }

    function sync() {
      const list = peers(target);
      const disabled = blocked();
      const key = JSON.stringify([
        disabled,
        ...list.map((d) => [
          d.id,
          d.key,
          deviceName(d),
          d.build,
          d.capture.mode,
          d.capture.pending,
          d.capture.revision,
        ]),
      ]);
      if (previous === key) return;
      previous = key;
      details.hidden = !list.length;
      if (details.hidden) details.open = false;
      rows.innerHTML = list
        .map((d) => {
          const mode = d.capture.mode;
          const state = d.capture.pending
            ? tr("Waiting for the agent…")
            : mode[0].toUpperCase() + mode.slice(1);
          return `<button type="button" class="option" ${disabled || d.capture.pending ? "disabled" : ""}>
          <div><b>${esc(deviceName(d))}</b><small>${esc(d.build)}</small></div>
          <span>${esc(state)}</span>${icon("copy", 15)}</button>`;
        })
        .join("");
      rows.querySelectorAll("button").forEach((button, i) => {
        const source = list[i];
        button.onclick = () =>
          read(
            () => fromDevice(target, source),
            tr(
              "Could not copy settings. Check the source device and try again.",
            ),
          );
      });
    }
    return { read, sync };
  }
  return { panel, mount };
})();
