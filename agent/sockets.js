"use strict";
const { body, text } = require("./serialize");
module.exports = function sockets(emit, options) {
  const WS = globalThis.WebSocket;
  if (!WS) return;
  let active = true;
  function ignored(url) {
    try {
      return options.ignoreURL?.(url);
    } catch {
      return true;
    }
  }
  class InspectedWebSocket extends WS {
    constructor(url, ...args) {
      super(url, ...args);
      const address = text(url).slice(0, 2048);
      if (
        ignored(String(url)) ||
        /\/(hot|message|inspector\/device)\?/.test(address)
      )
        return;
      this.pulseRecord = (direction, value) => {
        if (active && !ignored(address))
          emit({
            type: "socket",
            url: address,
            direction,
            body: options.bodies === false ? null : body(value),
          });
      };
      this.addEventListener("message", (e) => this.pulseRecord("in", e.data));
      this.addEventListener("close", (e) => this.pulseRecord("close", e.code));
      this.addEventListener("open", () => this.pulseRecord("open"));
    }
    send(data) {
      const result = super.send(data);
      this.pulseRecord?.("out", data);
      return result;
    }
  }
  globalThis.WebSocket = InspectedWebSocket;
  return () => {
    active = false;
    if (globalThis.WebSocket === InspectedWebSocket) globalThis.WebSocket = WS;
  };
};
