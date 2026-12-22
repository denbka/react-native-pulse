// Run in the real system webview against a temporary in-memory inspector.
window.addEventListener("DOMContentLoaded", () => {
  const stage = (message) => {
    document.title = "Smoke: " + message;
  };
  stage("waiting for empty state");
  let sent = false;
  const wait = setInterval(async () => {
    const find = (selector) => document.querySelector(selector);
    if (!sent && find("#main .waiting [data-action=help]")) {
      sent = true;
      stage("posting first batch");
      if (!/^v\d+\.\d+\.\d+$/.test(find(".brand .appVersion")?.textContent))
        return;
      if (find("#plot") || find("#main [data-action=export]")) return;
      const response = await fetch("/api/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session: { id: "smoke", build: "Test", device: "Test", source: "rn" },
          events: [
            { type: "sample", at: 1, memory: 12, fps: 60 },
            { type: "sample", at: 1001, memory: 13, fps: 58 },
            ...Array.from({ length: 210 }, (_, i) => ({
              type: "network",
              at: 12 + i,
              method: "GET",
              url: "https://example.test/",
              status: 200,
              ms: 10,
              request: {},
              response: {},
            })),
          ],
        }),
      });
      stage("first batch HTTP " + response.status);
      if (!response.ok) return;
      // Background webviews can suspend the live polling timer on CI.
      find("#rail [data-nav=overview]").click();
    }
    if (!sent) return;
    if (!find("#main [data-action=export]") || !find("#plot svg")) return;
    clearInterval(wait);
    stage("checking private preview channel");
    const pending = window.__TAURI_INTERNALS__.invoke("preview", {
      id: "smoke",
      area: "state",
      expanded: [["Redux", "cart"]],
    });
    const headers = {
      "Content-Type": "application/json",
      "X-Pulse-Inspect": "1",
    };
    let request;
    for (let i = 0; i < 30 && !request; i++) {
      const response = await fetch("/api/v1/presence", {
        method: "POST",
        headers,
        body: JSON.stringify({
          id: "smoke",
          build: "Test",
          device: "Test",
          source: "rn",
        }),
      });
      request = (await response.json()).preview;
    }
    if (request?.area !== "state" || request.expanded[0][1] !== "cart") return;
    const delivery = await fetch("/api/v1/preview", {
      method: "POST",
      headers,
      body: JSON.stringify({
        id: "smoke",
        ticket: request.ticket,
        data: { sample: 42 },
      }),
    });
    if (!delivery.ok || (await pending).sample !== 42) return;
    stage("checking settings");
    find("#rail [data-action=settings]").click();
    const originalLanguage = find("#language").value;
    for (const [language, label] of [
      ["ru", "События"],
      ["de", "Zeitachse"],
      ["en", "Timeline"],
      [originalLanguage, null],
    ]) {
      const field = find("#language");
      field.value = language;
      field.dispatchEvent(new Event("change", { bubbles: true }));
      if (
        label &&
        !find("#rail [data-nav=timeline]").textContent.includes(label)
      )
        return;
    }
    const toggle = (key) => find(`[data-screen-toggle="${key}"]`);
    toggle("timeline").click();
    toggle("storage").click();
    toggle("debugger").click();
    if (
      find("#rail [data-nav=timeline]") ||
      find("#rail [data-nav=storage]") ||
      find("#rail [data-nav=debugger]") ||
      !toggle("keychain").disabled ||
      toggle("timeline").getAttribute("aria-checked") !== "false" ||
      !JSON.parse(localStorage.getItem("pulse.hiddenScreens.v1")).includes(
        "timeline",
      )
    )
      return;
    find("[data-action=show-all]").click();
    if (!find("#rail [data-nav=timeline]") || toggle("keystore").disabled)
      return;
    find("#dialog [data-action=close]").click();
    stage("checking connection help");
    find("#top [data-action=help]").click();
    const help = find("#dialog[open]");
    if (
      !help?.textContent.includes("npm install -D @madreir/react-native-pulse")
    )
      return;
    find("#dialog [data-install=standalone]").click();
    find("#dialog [data-mode=profile]").click();
    if (
      !help.textContent.includes(location.origin + "/pulse-rn.js") ||
      !help.textContent.includes("require('./pulse-rn')")
    )
      return;
    find("#dialog [data-install=npm]").click();
    if (
      !help.textContent.includes("require('@madreir/react-native-pulse')") ||
      !help.textContent.includes("mode: 'profile'")
    )
      return;
    find("#dialog [data-action=close]").click();
    find("#rail [data-nav=timeline]").click();
    stage("waiting for network events");
    let filtered = false;
    const network = setInterval(() => {
      if (!find("[data-inspect=har]") || !find("#rows tr")) return;
      if (!filtered) {
        if (
          find("#rail [data-nav=network], #rail [data-nav=errors]") ||
          !find("#rows [aria-rowcount='212']")
        )
          return;
        filtered = true;
        find("[data-event-kind=sample]").click();
        return;
      }
      const list = find("#rows");
      if (
        !find('#rows [aria-rowcount="210"]') ||
        list.querySelectorAll("tr").length > 40
      )
        return;
      if (!find('#rows [data-event="3"]')) {
        stage("jumping to oldest request");
        find("#rows tr").dispatchEvent(
          new KeyboardEvent("keydown", { key: "End", bubbles: true }),
        );
        return;
      }
      clearInterval(network);
      stage("hiding the current screen");
      find("#rail [data-action=settings]").click();
      toggle("timeline").click();
      if (location.hash !== "#overview" || !find("#dialog[open]")) return;
      find("[data-action=show-all]").click();
      find("#dialog [data-action=close]").click();
      find("#rail [data-nav=debugger]").click();
      stage("checking debugger");
      const debug = setInterval(async () => {
        if (!find("#dbg-connect")) return;
        clearInterval(debug);
        // Check the webview capability without attaching to a device.
        try {
          await window.__TAURI_INTERNALS__.invoke("hermes", {
            session: 0,
            request: { op: "targets", port: 1 },
          });
        } catch (error) {
          if (String(error).includes("Choose a Metro port")) {
            document.title = "Pulse RN smoke passed";
          }
        }
      }, 100);
    }, 100);
  }, 100);
});
