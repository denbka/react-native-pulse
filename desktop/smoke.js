// Run in the real system webview against a temporary in-memory inspector.
window.addEventListener("DOMContentLoaded", () => {
  const wait = setInterval(() => {
    const find = (selector) => document.querySelector(selector);
    if (!find("#main [data-action=export]") || !find("#plot svg")) return;
    clearInterval(wait);
    find("#rail [data-action=settings]").click();
    const toggle = (key) => find(`[data-screen-toggle="${key}"]`);
    toggle("network").click();
    toggle("storage").click();
    toggle("debugger").click();
    if (
      find("#rail [data-nav=network]") ||
      find("#rail [data-nav=storage]") ||
      find("#rail [data-nav=debugger]") ||
      !toggle("keychain").disabled ||
      toggle("network").getAttribute("aria-checked") !== "false" ||
      !JSON.parse(localStorage.getItem("pulse.hiddenScreens.v1")).includes(
        "network",
      )
    )
      return;
    find("[data-action=show-all]").click();
    if (!find("#rail [data-nav=network]") || toggle("keystore").disabled)
      return;
    find("#dialog [data-action=close]").click();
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
    find("#rail [data-nav=network]").click();
    const network = setInterval(() => {
      if (!find("[data-inspect=har]") || !find("#rows tr")) return;
      clearInterval(network);
      find("#rail [data-action=settings]").click();
      toggle("network").click();
      if (location.hash !== "#compare" || !find("#dialog[open]")) return;
      find("[data-action=show-all]").click();
      find("#dialog [data-action=close]").click();
      find("#rail [data-nav=debugger]").click();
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
