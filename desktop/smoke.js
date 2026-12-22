// Run in the real system webview against a temporary in-memory inspector.
window.addEventListener("DOMContentLoaded", () => {
  const wait = setInterval(() => {
    const find = (selector) => document.querySelector(selector);
    if (!find("#main [data-action=export]") || !find("#plot svg")) return;
    clearInterval(wait);
    find("#top [data-action=help]").click();
    if (!find("#dialog[open]")?.textContent.includes(location.origin)) return;
    find("#dialog [data-action=close]").click();
    find("#rail [data-nav=network]").click();
    const network = setInterval(() => {
      if (!find("[data-inspect=har]") || !find("#rows tr")) return;
      clearInterval(network);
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
