"use strict";

const capturePanel = (() => {
  const format = "pulse-recording/v1";
  const filterKeys = ["components", "excludeUrls", "statePaths"];
  const maxBytes = 24 * 1024;
  const fits = (value) => new Blob([JSON.stringify(value)]).size <= maxBytes;
  const title = (mode) => mode[0].toUpperCase() + mode.slice(1);
  function device() {
    const d = currentDevice();
    return online && autoSelect && d?.active && d.source === "rn" ? d : null;
  }

  function button(long = false) {
    const d = device();
    if (!d || (!long && !d.capture)) return "";
    const label = tr("Recording");
    const mode = d.capture ? title(d.capture.mode) : "";
    const text = long
      ? label
      : `<span class="captureLabel">${label} · </span>${mode}`;
    const hint = d.capture?.pending ? tr("Waiting for the agent…") : label;
    return `<button data-action="capture" class="captureButton${d.capture?.pending ? " pending" : ""}" title="${hint}" aria-label="${label} ${mode}">${icon("settings", 15)}<span>${text}</span></button>`;
  }

  function groups() {
    return [
      [
        tr("Performance"),
        [
          ["samples", tr("Startup and FPS")],
          ["memory", tr("JS heap")],
          ["thread", tr("JS delays")],
          ["renders", tr("Re-renders")],
          ["errors", tr("Automatic errors")],
        ],
      ],
      [
        tr("Network"),
        [
          ["network", "Fetch / XHR"],
          ["httpOnly", tr("Only HTTP and HTTPS")],
          ["sockets", "WebSocket"],
          ["bodies", tr("HTTP and socket bodies")],
        ],
      ],
      [
        tr("State"),
        [
          ["stateHistory", tr("Actions in Timeline")],
          ["stateValues", tr("Values in Timeline")],
          ["liveState", tr("Live state tree")],
        ],
      ],
      [
        tr("Storage"),
        [
          ["storageHistory", tr("Operations in Timeline")],
          ["liveStorage", tr("Live storage tree")],
          ["secureStorage", tr("Live Keychain and Keystore")],
        ],
      ],
    ];
  }
  function filters(profile) {
    const field = (key, label, placeholder) =>
      `<label>${label}<input type="text" name="${key}" value="${esc(profile[key].join(", "))}" placeholder="${placeholder}" autocomplete="off"></label>`;
    return `<details class="captureFilters" ${profile.components.length || profile.excludeUrls.length || profile.statePaths.length ? "open" : ""}>
      <summary>${tr("Recording filters")}</summary>
      <p>${tr("Separate entries with commas. Empty fields allow everything the app permits.")}</p>
      ${field("components", tr("Component names"), "App, *Screen, Cart*")}
      ${field("excludeUrls", tr("Skip URLs containing"), "/analytics, /metrics")}
      ${field("statePaths", tr("Live state paths"), "Redux.ui.theme, Cart.items.#.name")}
      <small>${tr("Use * at either end of a name. Redux.cart.** selects a whole slice. In paths, * matches one segment and # a numeric index. Paths disable values in Timeline.")}</small>
    </details>`;
  }
  function message(info, status) {
    if (info.revision !== status.applied) return tr("Waiting for the agent…");
    return tr("Active · {0}", title(status.mode));
  }
  function required(key) {
    if (key === "bodies") return ["network", "bodies"];
    if (key === "memory") return ["samples", "memory"];
    return [key];
  }
  function offer(key) {
    const c = device()?.capture;
    if (!c || !key) return "";
    const needed = required(key);
    const unavailable = needed.find((k) => c.missing.includes(k));
    const disabled = needed.filter((k) => !c.enabled.includes(k));
    if (!unavailable && !disabled.length) return "";
    const labels = new Map(groups().flatMap(([, items]) => items));
    const blocked = disabled.find((k) => c.locked?.includes(k));
    const content = c.pending
      ? tr("Waiting for the agent…")
      : unavailable
        ? tr("Unavailable in this runtime · {0}", labels.get(unavailable))
        : blocked
          ? tr("Locked by the app · {0}", labels.get(blocked))
          : `${tr("Off · {0}", disabled.map((k) => labels.get(k)).join(", "))} <button type="button" class="link" data-action="capture" data-enable="${key}">${tr("Set up recording")}${icon("arrow", 14)}</button>`;
    return `<div class="captureOffer">${content}</div>`;
  }
  function canMock(clear = false) {
    const d = device();
    if (!d || d.id !== sessionId) return false;
    const c = d.capture;
    return (
      !c ||
      (c.mocks &&
        (clear ||
          (!c.pending &&
            c.enabled.includes("network") &&
            !c.missing.includes("network"))))
    );
  }
  function render(d, info, enable) {
    const { status } = info;
    const profile = info.profile || {
      ...captureSchema.preset(status.mode),
      enabled: status.enabled,
    };
    const labels = new Map(groups().flatMap(([, items]) => items));
    const locked = (key) => status.locked.includes(key);
    const item = ([key, label]) =>
      `<label class="captureToggle">${label}${locked(key) ? icon("keychain", 13) : ""}<input type="checkbox" role="switch" name="${key}" ${locked(key) ? "disabled" : ""}></label>`;
    dialog(
      tr("Recording"),
      `
      <form id="captureForm" data-session="${esc(d.id)}">
        <div class="captureTarget"><span>${esc(d.build)} · ${esc(deviceName(d))}</span>
          <div class="captureFiles">
            <input id="captureFile" type="file" accept=".json,application/json" hidden>
            <button type="button" class="link" data-import>${tr("Import JSON")}</button>
            <button type="button" class="link" data-export>${tr("Export JSON")}</button>
          </div>
        </div>
        ${recordingImport.panel()}
        <div class="captureModes">${captureSchema.modes
          .map(
            (mode) =>
              `<button type="button" data-preset="${mode}"><strong>${title(mode)}</strong><small>${
                {
                  light: tr("Requests and timing"),
                  inspect: tr("Bodies, renders and state"),
                  profile: tr("Render costs and references"),
                }[mode]
              }</small></button>`,
          )
          .join("")}</div>
        <div class="captureGroups">${groups()
          .map(
            ([name, items]) =>
              `<section><h3>${name}</h3>${items.map(item).join("")}</section>`,
          )
          .join("")}</div>
        ${status.locked.length ? `<small class="captureLocks">${icon("keychain", 13)} ${tr("Locked by the app. Its filters always apply.")}</small>` : ""}
        <small class="captureMissing"></small>
        ${filters(profile)}
        <p>${tr("Only new events change. Reopen sockets to capture them. Use test data. Values are not redacted.")}</p>
        ${status.app ? `<label class="captureRemember"><input type="checkbox" name="remember" ${info.remember ? "checked" : ""}>${tr("Remember for {0} on this device", esc(status.app))}</label>` : `<small>${tr("This session only. Set appId to remember settings across reloads.")}</small>`}
        <div class="captureActions">
          <small role="status">${message(info, status)}</small>
          <button type="button" class="link" data-reset>${tr("Use app defaults")}</button>
          <span class="space"></span>
          <button type="button" data-action="close" class="outline">${tr("Done")}</button>
          <button class="primary" type="submit">${tr("Apply")}</button>
        </div>
      </form>`,
      true,
    );
    const form = $("#captureForm");
    const field = (key) => form.elements.namedItem(key);
    const list = (key) =>
      field(key)
        .value.split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    const note = form.querySelector('[role="status"]');
    const close = form.querySelector('[data-action="close"]');
    const apply = form.querySelector('[type="submit"]');
    const reset = form.querySelector("[data-reset]");
    const missing = form.querySelector(".captureMissing");
    const file = form.querySelector("#captureFile");
    const importButton = form.querySelector("[data-import]");
    const exportButton = form.querySelector("[data-export]");
    let mode,
      initial,
      busy = false,
      stale = false;
    function draft() {
      return {
        mode,
        enabled: captureSchema.flags.filter((key) => field(key).checked),
        components: list("components"),
        excludeUrls: list("excludeUrls"),
        statePaths: list("statePaths"),
      };
    }
    const remember = () => !!field("remember")?.checked;
    const command = (profile) => ({
      revision: info.revision,
      remember: remember(),
      profile,
    });
    function validate(profile) {
      if (!captureSchema.valid(profile) || !fits(command(profile))) {
        toast(
          tr(
            "Use up to 32 entries of 160 characters per filter and 24 KiB in total.",
          ),
        );
        return false;
      }
      return true;
    }
    function updateActions() {
      const dirty =
        JSON.stringify(draft()) !== initial || remember() !== info.remember;
      close.textContent = dirty ? tr("Cancel") : tr("Done");
      apply.disabled = busy || stale || !dirty;
      reset.disabled = busy || stale || !info.profile;
      importButton.disabled = busy || stale;
      incoming.sync();
    }
    function limitations() {
      const paths = list("statePaths").length;
      field("stateValues").disabled =
        !!paths || locked("stateValues") || !field("stateHistory").checked;
      if (field("stateValues").disabled) field("stateValues").checked = false;
      updateActions();
    }
    function choose(next) {
      mode = next.mode;
      for (const b of form.querySelectorAll("[data-preset]"))
        b.setAttribute("aria-pressed", String(b.dataset.preset === mode));
      for (const key of captureSchema.flags)
        field(key).checked = (locked(key) ? status : next).enabled.includes(
          key,
        );
      limitations();
    }
    function showMissing(items) {
      missing.textContent = items.length
        ? tr(
            "Unavailable in this runtime · {0}",
            items.map((k) => labels.get(k)).join(", "),
          )
        : "";
    }
    const incoming = recordingImport.mount(form, d, {
      blocked: () => busy || stale || device()?.id !== d.id,
      snapshot: () => JSON.stringify(command(draft())),
      preview(next) {
        if (!captureSchema.valid(next) || !fits(command(next))) throw Error();
        for (const key of filterKeys) field(key).value = next[key].join(", ");
        form.querySelector(".captureFilters").open = filterKeys.some(
          (key) => next[key].length,
        );
        choose(next);
        toast(
          apply.disabled
            ? tr("These settings are already selected.")
            : tr("Profile loaded. Review it before applying."),
        );
      },
    });
    showMissing(status.missing);
    choose(profile);
    initial = JSON.stringify(draft());
    if (enable === "statePaths") {
      form.querySelector(".captureFilters").open = true;
      field("statePaths").focus();
    } else if (enable && captureSchema.flags.includes(enable)) {
      for (const key of required(enable)) {
        if (!field(key).disabled) field(key).checked = true;
      }
      field(enable).focus();
    }
    updateActions();
    form.oninput = limitations;
    importButton.onclick = () => file.click();
    file.onchange = async () => {
      const source = file.files[0];
      file.value = "";
      if (!source) return;
      await incoming.read(async () => {
        if (source.size > maxBytes) throw Error();
        const data = JSON.parse(await source.text());
        if (data?.format !== format || Object.keys(data).length !== 2)
          throw Error();
        return data.profile;
      }, tr("Choose a valid Pulse recording profile up to 24 KiB."));
    };
    exportButton.onclick = () => {
      const profile = draft();
      if (!validate(profile)) return;
      downloadJSON(
        "pulse-" + profile.mode + ".pulse.json",
        { format, profile },
        0,
      );
    };
    for (const b of form.querySelectorAll("[data-preset]"))
      b.onclick = () => choose(captureSchema.preset(b.dataset.preset));
    form.dataset.revision = String(info.revision);
    form.updateStatus = (next) => {
      incoming.sync();
      if (next.revision < info.revision) return;
      if (next.revision !== info.revision) {
        note.textContent = tr("Settings changed. Reopen Recording.");
        stale = true;
        updateActions();
        return;
      }
      note.textContent = next.pending
        ? tr("Waiting for the agent…")
        : tr("Active · {0}", title(next.mode));
      showMissing(next.missing);
    };
    async function save(useDefaults) {
      if (busy || stale || (!useDefaults && apply.disabled)) return;
      const next = draft();
      if (!useDefaults && !validate(next)) return;
      if (device()?.id !== d.id) return;
      busy = true;
      updateActions();
      const path = "/capture/" + d.id;
      try {
        const saved = await get(
          useDefaults ? path + "?revision=" + info.revision : path,
          useDefaults
            ? { method: "DELETE" }
            : {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(command(next)),
              },
        );
        if (device()?.id !== d.id) return;
        previewPanel.clear();
        if (form.isConnected && $("#dialog").open) {
          if (useDefaults) {
            $("#dialog").close();
            toast(tr("Waiting for the agent…"));
          } else {
            info = saved;
            stale = false;
            initial = JSON.stringify(next);
            form.dataset.revision = String(info.revision);
            note.textContent = message(saved, saved.status);
          }
        }
        await load(true);
      } catch {
        note.textContent = tr(
          "Could not save. Check the connection and reopen Recording.",
        );
      } finally {
        busy = false;
        updateActions();
      }
    }
    form.onsubmit = (e) => {
      e.preventDefault();
      void save(false);
    };
    reset.onclick = () => void save(true);
  }

  async function open(enable) {
    const d = device();
    if (!d?.capture) {
      dialog(
        tr("Recording"),
        `<p>${tr("Connect a compatible development agent on localhost and follow its live session.")}</p><button class="primary" data-action="help">${tr("Connect app")}</button>`,
      );
      return;
    }
    const modal = $("#dialog");
    const previous = modal.firstElementChild;
    const wasOpen = modal.open;
    const info = await get("/capture/" + d.id);
    if (
      device()?.id === d.id &&
      modal.firstElementChild === previous &&
      modal.open === wasOpen
    )
      render(d, info, enable);
  }

  function summary(item) {
    const name = [item.device, item.alias].filter(Boolean).join(" · ");
    const mode = captureSchema.modes.includes(item.mode)
      ? title(item.mode)
      : tr("Unavailable");
    return `<div><b>${esc(item.app)}</b><small>${esc(name)} · ${mode}</small></div>`;
  }

  function confirmReset(item) {
    dialog(
      tr("Reset saved profile?"),
      `<div class="savedRecording">${summary(item)}</div>
       <p id="resetNotice" role="status">${tr("Pulse will forget these settings and restore the app defaults on this device. Recordings will stay in Sessions.")}</p>
       <div class="settingsFooter">
         <button class="outline" data-action="saved-recordings">${tr("Cancel")}</button>
         <button class="primary" id="resetSaved">${tr("Reset")}</button>
       </div>`,
    );
    const button = $("#resetSaved");
    button.onclick = async () => {
      if (button.disabled) return;
      button.disabled = true;
      try {
        await get(`/capture-profiles/${item.id}?revision=${item.revision}`, {
          method: "DELETE",
        });
      } catch {
        if (button.isConnected) {
          $("#resetNotice").textContent = tr(
            "Could not reset. Refresh the list and check the profile.",
          );
          $('[data-action="saved-recordings"]').textContent = tr("Refresh");
        }
        return;
      }
      if (button.isConnected && $("#dialog").open) await saved();
      await load(true);
    };
  }

  async function saved() {
    dialog(
      tr("Saved recording profiles"),
      `<div id="savedRecordings" aria-live="polite">${tr("Loading…")}</div>
       <div class="settingsFooter">
         <button class="link" data-action="settings">${tr("Settings")}</button>
         <button class="primary" data-action="close">${tr("Done")}</button>
       </div>`,
    );
    const list = $("#savedRecordings");
    let rows;
    try {
      rows = await get("/capture-profiles");
    } catch {
      list.innerHTML = `<p>${tr("Request failed")}</p>
        <button class="link" data-action="saved-recordings">${tr("Refresh")}</button>`;
      return;
    }
    if (!list.isConnected || !$("#dialog").open) return;
    list.innerHTML = rows.length
      ? rows
          .map(
            (item) => `<div class="savedRecording">${summary(item)}
          <button class="outline" aria-label="${esc(tr("Reset profile for {0}", item.app + " · " + item.device))}">${tr("Reset")}</button>
        </div>`,
          )
          .join("")
      : `<p>${tr("No saved profiles. Choose Remember in Recording to reuse settings for an app and device.")}</p>`;
    list.querySelectorAll("button").forEach((button, index) => {
      button.onclick = () => confirmReset(rows[index]);
    });
  }

  function sync() {
    const form = $("#dialog[open] #captureForm");
    if (!form) return;
    const d = device();
    if (form.dataset.session !== d?.id || !d.capture) {
      $("#dialog").close();
      toast(tr("The live session changed. Reopen Recording."));
    } else form.updateStatus(d.capture);
  }
  return { button, open, saved, sync, device, offer, canMock };
})();
