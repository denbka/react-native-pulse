import { Hermes } from "./hermes.mjs";

const binding = "__pulseRNCPU";

// Metro can rewrite the Android emulator's host in Debugger.scriptParsed.
const bundleKey = (url) =>
  url.replace(
    /^http:\/\/(?:10\.0\.2\.2|127\.0\.0\.1|\[::1\])(?=[:/])/,
    "http://localhost",
  );

// Hermes' CDP serializer uses a [root] node, one-based source positions and
// sometimes "0" for every scriptId. Match the exact bundle before using a map.
function frameFor(frame, scripts, urls, hermes) {
  const name = (frame.functionName || "(anonymous)").slice(0, 180);
  let script = scripts.get(String(frame.scriptId));
  if (frame.url && script?.url !== frame.url)
    script = urls.get(bundleKey(frame.url));
  const lineNumber = frame.lineNumber - Number(hermes);
  if (!script || !Number.isInteger(lineNumber) || lineNumber < 0)
    return { name };
  const columnNumber = Math.max(0, (frame.columnNumber || 0) - Number(hermes));
  return {
    name,
    location: { scriptId: script.scriptId, lineNumber, columnNumber },
    url: script.url,
    path: script.url.split(/[?#]/)[0],
    line: lineNumber,
  };
}

// A slow callback can span a rotation. Keep the trailing samples until the
// agent's next delay signal arrives, including samples from the previous chunk.
export class SampleWindow {
  samples = [];
  append(profile, scripts, clock) {
    const { nodes, samples, timeDeltas, startTime, endTime } = profile;
    if (
      !Array.isArray(samples) ||
      !Array.isArray(timeDeltas) ||
      samples.length !== timeDeltas.length ||
      !Array.isArray(nodes) ||
      !Number.isFinite(startTime) ||
      !Number.isFinite(endTime)
    )
      throw Error("Missing CPU sample timestamps");
    if (!samples.length) return;
    // The device timer is in ms, Hermes samples are in µs. Some platforms
    // use different monotonic epochs. Check both ends before applying a shift.
    // A busy VM can finish the stop command late, anywhere before its reply.
    const earliest = clock.end - endTime / 1000;
    const latest = (clock.received ?? clock.end) - endTime / 1000;
    const delta = Math.min(
      latest,
      Math.max(earliest, clock.start - startTime / 1000),
    );
    const offset = Math.abs(delta) < 80 ? 0 : delta;
    if (Math.abs(clock.start - startTime / 1000 - offset) > 150)
      throw Error("CPU profile clock mismatch");
    const hermes = nodes[0]?.callFrame?.functionName === "[root]";
    const urls = new Map();
    for (const script of scripts.values()) {
      const key = bundleKey(script.url);
      urls.set(key, urls.has(key) ? null : script);
    }
    const frames = new Map(),
      parents = new Map();
    for (const { id, callFrame, children } of nodes) {
      frames.set(id, frameFor(callFrame, scripts, urls, hermes));
      for (const child of children || []) parents.set(child, id);
    }
    const stacks = new Map();
    let time = startTime;
    for (const [i, id] of samples.entries()) {
      if (!Number.isFinite(timeDeltas[i]))
        throw Error("Invalid CPU sample time");
      time += timeDeltas[i];
      if (!stacks.has(id)) {
        const stack = [];
        for (
          let p = id, depth = 0;
          frames.has(p) && depth < 64;
          p = parents.get(p), depth++
        ) {
          const frame = frames.get(p);
          if (!["[root]", "(root)", "(idle)", "(program)"].includes(frame.name))
            stack.push(frame);
        }
        stacks.set(id, stack);
      }
      this.samples.push({ time: time / 1000 + offset, stack: stacks.get(id) });
    }
  }

  delay({ now, ms }) {
    const groups = new Map(),
      paths = new Map();
    let total = 0;
    for (const sample of this.samples) {
      if (sample.time < now - ms || sample.time > now) continue;
      total++;
      const stack = sample.stack;
      if (!stack.length) continue;
      // Preserve native work and its JS caller instead of reporting the
      // caller's own time as though it included a native operation.
      paths.set(stack, (paths.get(stack) || 0) + 1);
    }
    // The same call path can appear in both chunks of a rotation.
    for (const [stack, count] of paths) {
      const keys = stack.map((f) => JSON.stringify([f.name, f.location]));
      const key = keys[0];
      if (!groups.has(key)) groups.set(key, { count: 0, stacks: new Map() });
      const group = groups.get(key);
      group.count += count;
      const id = keys.join("\n");
      if (!group.stacks.has(id)) group.stacks.set(id, { stack, count: 0 });
      group.stacks.get(id).count += count;
    }
    const top = [...groups.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)
      .map(({ count, stacks }) => {
        const stack = [...stacks.values()]
          .sort((a, b) => b.count - a.count)[0]
          .stack.slice(0, 16);
        return { frame: stack[0], count, stack };
      });
    return { total, top };
  }
}

export class AutoProfiler {
  constructor(invoke, id, port, target, update) {
    this.id = id;
    this.port = port;
    this.target = target;
    this.update = update;
    this.results = new Map();
    this.scripts = new Map();
    this.invoke = invoke;
  }

  async connect(sourceOnly = false) {
    const h = (this.client = new Hermes(
      this.invoke,
      (name, data) => this.event(name, data),
      (error) => {
        clearTimeout(this.timer);
        this.recording = false;
        this.window = null;
        this.pending = [];
        this.scripts.clear();
        this.error = error;
        this.rejectReady?.(Error(error || "Disconnected"));
        this.debugger?.detach(error);
        this.update();
      },
    ));
    this.error = null;
    this.scripts.clear();
    this.window = new SampleWindow();
    this.pending = [];
    this.rotating = false;
    this.sourceOnly = sourceOnly;
    this.connecting = true;
    this.update();
    try {
      await h.start(this.port, this.target);
      if (h.closed) return;
      await new Promise((resolve, reject) => {
        this.ready = resolve;
        this.rejectReady = reject;
        this.timer = setTimeout(() => reject(Error("agent")), 5000);
        h.call("Runtime.addBinding", { name: binding }).catch(reject);
      });
      clearTimeout(this.timer);
      if (!sourceOnly) await this.start(h);
    } catch (e) {
      h.stop(e.message || String(e));
    } finally {
      if (this.client === h) {
        this.ready = this.rejectReady = null;
        this.connecting = false;
        this.update();
      }
    }
  }

  event(name, data) {
    if (name === "Debugger.scriptParsed" && data.url)
      this.scripts.set(data.scriptId, data);
    if (name === "Runtime.executionContextsCleared") return this.stop("reload");
    if (name === "Debugger.paused" && !this.debugger)
      return this.stop("paused");
    this.debugger?.event(name, data);
    if (name !== "Runtime.bindingCalled" || data.name !== binding) return;
    let signal;
    try {
      signal = JSON.parse(data.payload);
    } catch {
      return;
    }
    if (!Number.isFinite(signal?.now)) return;
    if (signal.id !== this.id) return this.stop("target");
    this.anchor = { device: signal.now, local: performance.now() };
    this.ready?.();
    if (
      this.recording &&
      Number.isInteger(signal.at) &&
      Number.isFinite(signal.ms) &&
      signal.ms >= 50 &&
      signal.ms < 5000
    ) {
      this.pending.push(signal);
      if (!this.rotating && this.pending.length === 1) this.schedule(50);
    }
  }

  now() {
    return this.anchor.device + (performance.now() - this.anchor.local);
  }

  async start(h) {
    this.started = this.now();
    await h.call("Profiler.start");
    if (h.closed) return;
    this.recording = true;
    this.schedule(10000);
  }

  schedule(ms) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.rotate(), ms);
  }

  async rotate() {
    const h = this.client;
    if (!this.recording || h.closed || this.rotating) return;
    clearTimeout(this.timer);
    this.rotating = true;
    try {
      const clock = { start: this.started, end: this.now() };
      const { profile } = await h.call("Profiler.stop");
      if (h.closed) return;
      clock.received = this.now();
      const delays = this.pending.splice(0);
      await this.start(h);
      if (h.closed) return;
      this.window.append(profile, this.scripts, clock);
      for (const signal of delays) {
        const result = this.window.delay(signal);
        this.results.set(signal.at, result);
        if (this.results.size > 100)
          this.results.delete(this.results.keys().next().value);
        this.resolve(h, result).catch(() => {}); // Generated coordinates remain usable.
      }
      this.window.samples = this.window.samples.filter(
        (s) => s.time >= clock.end - 5200,
      );
      if (delays.length) this.update();
    } catch (error) {
      h.stop(error.message || String(error));
    } finally {
      if (this.client === h) {
        this.rotating = false;
        if (this.pending.length && !h.closed) this.schedule(50);
      }
    }
  }

  async resolve(h, result) {
    const frames = [...new Set(result.top.flatMap((f) => f.stack))].filter(
      (f) => f.location,
    );
    if (!frames.length) return;
    const maps = new Map();
    await Promise.all(
      [...new Set(frames.map((f) => f.location.scriptId))].map(async (id) => {
        const url = this.scripts.get(id)?.sourceMapURL;
        if (!url || !/\.map(?:\?|$)/i.test(url)) return;
        const files = await h.loadMap(id, url).catch(() => []);
        maps.set(id, new Map(files.map((f) => [f.index, f.path])));
      }),
    );
    if (h.closed || !maps.size) return;
    const mapped = await h.native("resolve", {
      locations: frames.map((f) => f.location),
    });
    if (h.closed) return;
    frames.forEach((frame, i) => {
      const item = mapped[i];
      const path = item && maps.get(frame.location.scriptId)?.get(item.index);
      if (path) Object.assign(frame, { path, line: item.line, original: true });
    });
    this.update();
  }

  stop(error) {
    // Native detach also stops sampling when the window closes mid-command.
    this.client?.stop(error);
  }
}
