"use strict";

const projectSetup = (() => {
  let active;
  const invoke = (request) => nativeDebugger("setup_project", { request });
  const release = (plan) => {
    if (plan?.revision)
      void invoke({ op: "cancel", revision: plan.revision }).catch(() => {});
  };

  function problem(reason) {
    switch (reason) {
      case "entry":
      case "unsupported":
        return tr(
          "Select an editable JS or TS entry file up to 1 MiB outside node_modules. Linked files are skipped.",
        );
      case "manifest":
        return tr(
          "Choose a file inside an app whose package.json has a name and a React Native or Expo dependency.",
        );
      case "existing":
        return tr(
          "Pulse is already referenced in this project. Keep the existing setup and start the dev build.",
        );
      case "modified":
        return tr(
          "The entry line or pulse-rn folder does not match the generated files. Review your changes before trying again.",
        );
      case "stale":
        return tr(
          "This preview expired or the project changed. Choose the file again to review it.",
        );
      case "recovery":
        return tr(
          "Setup stopped during a file change. Check the entry file, pulse-rn folder and any .pulse-rn-backup folders before continuing.",
        );
      default:
        return tr(
          "Could not access the project. Check file permissions or use manual setup.",
        );
    }
  }

  function button(action, label, kind = "outline") {
    return `<button type="button" class="${kind}" data-project="${action}">${label}</button>`;
  }
  function start(reason) {
    return `<div class="projectStart">
      <div class="projectIcon">${icon("code", 23)}</div>
      <div><h3>${tr("Connect a React Native project")}</h3>
      <p>${tr("Select the entry file Metro loads, usually index.js or index.ts. Review one new line and a local copy of the agent before saving.")}</p>
      ${reason ? `<p class="projectIssue" role="alert">${problem(reason)}</p>` : ""}
      ${button("pick", tr("Choose entry file…"), "primary")}
      <p class="note">${tr("Use the same file to update or remove the agent. Package files and lockfiles stay unchanged.")}</p></div>
    </div>`;
  }
  function details(p) {
    return `<div class="projectIdentity">${icon("plug", 18)}<strong>${esc(p.build)}</strong>
      <code>127.0.0.1:${p.port}</code></div>`;
  }
  function preview(p, remove = false) {
    const install = !p.installed;
    const sign = remove ? "−" : install ? "+" : "";
    const title = remove
      ? tr("Remove this agent?")
      : install
        ? tr("Review changes")
        : p.updatable
          ? tr("Agent update available")
          : tr("Agent already installed");
    const line =
      install || remove
        ? `<div class="projectDiff"><b>${sign}</b><code>${esc(p.line)}</code></div>`
        : "";
    const removeAction = p.referenced
      ? ""
      : button("confirm", tr("Remove agent"), "outline danger");
    return `${details(p)}<h3>${title}</h3>
      <div class="projectFiles${remove ? " removal" : ""}">
      <div>${icon("code", 15)}<code>${esc(p.entry)}</code></div>${line}
      <div><b>${sign}</b><code>pulse-rn/</code><span>${p.files.map(esc).join(" · ")}</span></div></div>
      <p>${remove ? tr("This removes the shown line and four files. Check other imports first. Saved sessions stay in Pulse.") : install ? tr("Only development builds start the agent. Use test data. Pulse does not mask tokens or passwords.") : p.updatable ? tr("The local agent or port differs. Update the generated files and keep the same project ID.") : tr("Run your development build to start recording.")}</p>
      ${p.referenced ? `<p class="note">${tr("Remove other Pulse imports from this entry file before uninstalling. You can still update the agent.")}</p>` : ""}
      <div class="projectActions">
        ${button(remove ? "keep" : "cancel", tr("Cancel"))}
        ${remove ? button("remove", tr("Remove agent"), "outline danger") : install ? button("install", tr("Install agent"), "primary") : removeAction + (p.updatable ? button("update", tr("Update agent"), "primary") : "")}
      </div>
      ${!remove && p.installed ? next(p) : ""}`;
  }
  function next(p) {
    return `<div id="projectStatus" role="status" aria-live="polite"></div>
      <details class="projectTips">
      <summary>Android · ADB</summary>
      <p>${tr("Forward the port on a connected Android device and reload the app.")}</p>
      ${code(`adb reverse tcp:${p.port} tcp:${p.port}`)}</details>
      <details class="projectTips"><summary>${tr("Use the agent in your code")}</summary>
      <p>${tr("Import the existing instance next to your entry file. Adjust the relative path in other files.")}</p>
      ${code("import { pulse } from './pulse-rn/index'")}</details>`;
  }
  function sync() {
    const status = active?.root.querySelector("#projectStatus");
    if (!status || !active.plan) return;
    const rows = online
      ? devices.filter((d) => d.active && d.capture?.app === active.plan.app)
      : [];
    const text = rows.length
      ? rows
          .map(
            (d) => `<button class="option" data-device="${esc(d.key)}">
      <b>${esc(d.device)}</b><span class="deviceState connected"><i></i>${tr("Connected")} · ${esc(d.capture.mode)}</span>${icon("right", 16)}</button>`,
          )
          .join("")
      : `<span class="deviceState"><i></i>${tr("Waiting for the app")}</span><p>${tr("Reload your development build once. Pulse will show the device here when it connects.")}</p>`;
    if (active.last !== text) {
      active.last = text;
      status.innerHTML = text;
    }
  }
  function dispose() {
    if (!active) return;
    const old = active;
    active = null;
    old.dialog.removeEventListener("close", old.close);
    old.root.onclick = null;
    release(old.plan);
  }
  function mount() {
    const root = $("#projectSetup");
    const dialog = $("#dialog");
    const session = {
      root,
      dialog,
      close: () => {
        if (!dialog.open) dispose();
      },
    };
    active = session;
    dialog.addEventListener("close", session.close);
    function show(html) {
      session.last = null;
      root.innerHTML = html;
      $(".dcontent").scrollTop = 0;
      sync();
    }
    show(start());
    root.onclick = async (e) => {
      const action = e.target.closest("[data-project]")?.dataset.project;
      if (!action || session.busy) return;
      const p = session.plan;
      if (action === "cancel") {
        release(p);
        session.plan = null;
        return show(start());
      }
      if (action === "confirm" || action === "keep")
        return show(preview(p, action === "confirm"));
      session.busy = true;
      for (const b of root.querySelectorAll("[data-project]"))
        b.disabled = true;
      try {
        if (action === "pick") {
          const result = await invoke({ op: "pick" });
          if (active !== session || !dialog.open) return release(result);
          session.plan = result;
          show(result ? preview(result) : start());
          return;
        }
        session.plan = null;
        const result = await invoke({
          op: "apply",
          action,
          revision: p.revision,
        });
        if (active !== session || !dialog.open) return;
        if (action === "remove") {
          show(
            `<p role="status">${tr("Agent removed. Reload the app to finish disconnecting.")}</p>${start()}`,
          );
        } else {
          session.plan = result;
          show(
            `${details(result)}<h3>${tr("Agent ready")}</h3>${next(result)}`,
          );
        }
      } catch (error) {
        if (active === session && dialog.open) show(start(error || "io"));
      } finally {
        session.busy = false;
      }
    };
  }
  return { mount, dispose, sync };
})();
