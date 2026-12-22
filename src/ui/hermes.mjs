// CDP transport for one explicitly selected Metro target. The invoker is
// supplied by the desktop window and never by the RN application.
export class Hermes {
  constructor(invoke, onEvent, onClose) {
    this.invoke = invoke;
    this.onEvent = onEvent;
    this.onClose = onClose;
    this.session = crypto.getRandomValues(new Uint32Array(1))[0];
    this.pending = new Map();
    this.maps = new Map();
    this.seq = 0;
    this.closed = false;
  }
  loadMap(script, url) {
    if (!this.maps.has(script)) {
      const request = this.native("map", { script, url });
      this.maps.set(script, request);
      request.catch(() => {
        if (this.maps.get(script) === request) this.maps.delete(script);
      });
    }
    return this.maps.get(script);
  }
  native(op, params = {}) {
    return this.invoke("hermes", {
      session: this.session,
      request: { op, ...params },
    });
  }
  async start(port, target) {
    await this.native("attach", { port, target });
    if (this.closed) {
      await this.native("detach");
      return;
    }
    this.read();
    await this.call("Runtime.enable");
    await this.call("Debugger.enable");
  }
  async read() {
    try {
      while (!this.closed) {
        const messages = await this.native("next");
        for (const m of messages) {
          if (this.closed) return;
          if (m.id != null) {
            const entry = this.pending.get(m.id);
            if (entry) entry.finish(m.error?.message, m.result);
          } else if (m.method === "Inspector.detached") {
            this.stop(m.params?.reason || "Debugger detached");
          } else {
            if (m.method === "Runtime.executionContextsCleared")
              this.maps.clear();
            this.onEvent(m.method, m.params || {});
          }
        }
      }
    } catch (error) {
      this.stop(String(error));
    }
  }
  call(method, params = {}) {
    if (this.closed) return Promise.reject(Error("Debugger disconnected"));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(method + " timed out"), 12000);
      const finish = (error, result) => {
        clearTimeout(timer);
        this.pending.delete(id);
        if (error) reject(Error(String(error)));
        else resolve(result);
      };
      this.pending.set(id, { finish });
      this.native("send", { id, method, params }).catch(finish);
    });
  }
  stop(message) {
    if (this.closed) return;
    this.closed = true;
    this.maps.clear();
    for (const entry of this.pending.values())
      entry.finish("Debugger disconnected");
    this.native("detach").catch(() => {});
    this.onClose(message);
  }
}

export function breakpointLocation(file, source, line) {
  const at = file.generated ? [line, 0] : source.lines[line];
  if (!at) return null;
  return { scriptId: file.script, lineNumber: at[0], columnNumber: at[1] };
}

export function valueText(v) {
  if (!v) return "(accessor)";
  if (v.type === "string") return JSON.stringify(v.value ?? v.description);
  if (v.unserializableValue != null) return v.unserializableValue;
  if (Object.hasOwn(v, "value")) return String(v.value);
  return v.description || v.className || v.type || "undefined";
}

export function sourceRank(file) {
  if (file.generated) return 3;
  if (/(^|[/\\])node_modules[/\\]|^__/.test(file.path)) return 2;
  return /(?:^|[/\\])(App|index)\.[jt]sx?$/.test(file.path) ? 0 : 1;
}
