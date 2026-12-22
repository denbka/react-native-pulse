// Run in the real system webview against a temporary in-memory inspector.
(() => {
  let phase = "loading assets";
  const stage = (message) => {
    phase = message;
    document.title = "Smoke: " + message;
  };
  const fail = (reason) => {
    document.title =
      "Smoke failed: " + phase + " - " + String(reason).slice(0, 200);
  };
  window.addEventListener("error", (event) => fail(event.message));
  window.addEventListener("unhandledrejection", (event) => fail(event.reason));
  const find = (selector) => document.querySelector(selector);
  // CI WebKit may throttle timers in a background window. Wait for the DOM
  // transition being tested and fail on an exception at the actual stage.
  const ready = (selector) =>
    new Promise((resolve) => {
      const observer = new MutationObserver(check);
      function check() {
        const node = find(selector);
        if (node) {
          observer.disconnect();
          resolve(node);
        }
      }
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
      });
      check();
    });
  async function run() {
    stage("waiting for empty state");
    await ready("#main .waiting [data-action=help]");
    stage("posting first batch");
    if (!/^v\d+\.\d+\.\d+$/.test(find(".brand .appVersion")?.textContent))
      throw Error("Unexpected inspector state");
    if (find("#plot") || find("#main [data-action=export]"))
      throw Error("Unexpected inspector state");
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
    if (!response.ok) throw Error("Unexpected inspector state");
    find("#rail [data-nav=overview]").click();
    await ready("#main [data-action=export]");
    await ready("#plot svg");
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
    if (request?.area !== "state" || request.expanded[0][1] !== "cart")
      throw Error("Unexpected inspector state");
    const delivery = await fetch("/api/v1/preview", {
      method: "POST",
      headers,
      body: JSON.stringify({
        id: "smoke",
        ticket: request.ticket,
        data: { sample: 42 },
      }),
    });
    if (!delivery.ok || (await pending).sample !== 42)
      throw Error("Unexpected inspector state");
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
        throw Error("Unexpected inspector state");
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
      throw Error("Visibility settings");
    find("[data-action=show-all]").click();
    if (!find("#rail [data-nav=timeline]") || toggle("keystore").disabled)
      throw Error("Restore screens");
    find("#dialog [data-action=close]").click();
    stage("checking connection help");
    find("#top [data-action=help]").click();
    const help = find("#dialog[open]");
    if (
      !help?.textContent.includes("npm install -D @madreir/react-native-pulse")
    )
      throw Error("Agent command");
    find("#dialog [data-install=standalone]").click();
    find("#dialog [data-mode=profile]").click();
    if (
      !help.textContent.includes(location.origin + "/pulse-rn.js") ||
      !help.textContent.includes("require('./pulse-rn')")
    )
      throw Error("Standalone example");
    find("#dialog [data-install=npm]").click();
    if (
      !help.textContent.includes("require('@madreir/react-native-pulse')") ||
      !help.textContent.includes("mode: 'profile'")
    )
      throw Error("npm example");
    find("#dialog [data-action=close]").click();
    find("#rail [data-nav=timeline]").click();
    stage("waiting for network events");
    await ready("#rows [aria-rowcount='212']");
    if (find("#rail [data-nav=network], #rail [data-nav=errors]"))
      throw Error("Obsolete page");
    stage("filtering timeline");
    find("[data-event-kind=sample]").click();
    await ready("#rows [aria-rowcount='210']");
    const first = await ready("#rows tr[data-event]");
    if (find("#rows").querySelectorAll("tr").length > 40)
      throw Error("Unbounded list");
    stage("jumping to oldest request");
    first.dispatchEvent(
      new KeyboardEvent("keydown", { key: "End", bubbles: true }),
    );
    await ready('#rows [data-event="3"]');
    stage("hiding the current screen");
    find("#rail [data-action=settings]").click();
    toggle("timeline").click();
    if (location.hash !== "#overview" || !find("#dialog[open]"))
      throw Error("Unexpected inspector state");
    find("[data-action=show-all]").click();
    find("#dialog [data-action=close]").click();
    find("#rail [data-nav=debugger]").click();
    stage("checking debugger");
    await ready("#dbg-connect");
    // Check the webview capability without attaching to a device.
    try {
      await window.__TAURI_INTERNALS__.invoke("hermes", {
        session: 0,
        request: { op: "targets", port: 1 },
      });
    } catch (error) {
      if (String(error).includes("Choose a Metro port")) {
        document.title = "Pulse RN smoke passed";
        return;
      }
      throw error;
    }
    throw Error("Invalid debugger target accepted");
  }
  if (document.readyState === "loading")
    window.addEventListener("DOMContentLoaded", () => run().catch(fail), {
      once: true,
    });
  else run().catch(fail);
})();
