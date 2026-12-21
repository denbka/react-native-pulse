"use strict";
const { clean, body, text } = require("./privacy");

function headers(input) {
  const obj = Object.create(null);
  if (typeof input === "string") {
    for (const line of input.split(/\r?\n/)) {
      const colon = line.indexOf(":");
      if (colon > 0)
        obj[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
    }
  } else if (Array.isArray(input)) {
    for (const [k, v] of input) obj[k] = v;
  } else if (input?.forEach)
    input.forEach((v, k) => {
      obj[k] = v;
    });
  else Object.assign(obj, input);
  return clean(obj);
}

const textual = /json|text|xml|form-urlencoded|javascript/i;
function readXHR(xhr, done) {
  const type = xhr.responseType;
  if (!type || type === "text" || type === "json")
    return done(body(xhr.response));
  if (
    type === "blob" &&
    xhr.response &&
    xhr.response.size <= 16384 &&
    textual.test(xhr.response.type || xhr.getResponseHeader("content-type")) &&
    globalThis.FileReader
  ) {
    const reader = new FileReader();
    reader.onloadend = () =>
      done(reader.error ? "[unreadable]" : body(reader.result));
    reader.readAsText(xhr.response);
    return;
  }
  done("[binary or oversized body]");
}

module.exports = function observeNetwork(emit, now, options) {
  const restore = [];
  function patch(target, key, make) {
    const original = target[key],
      wrapper = make(original);
    target[key] = wrapper;
    restore.push(() => {
      if (target[key] === wrapper) target[key] = original;
    });
  }
  const enabled = (url) =>
    !url.startsWith(options.endpoint + "/") && !options.ignoreURL?.(url);
  const capture = options.bodies !== false;
  let inFetch = false;
  const proto = globalThis.XMLHttpRequest?.prototype;
  if (proto) {
    const requests = new WeakMap();
    patch(
      proto,
      "open",
      (original) =>
        function (method, url, ...rest) {
          const result = original.call(this, method, url, ...rest);
          requests.delete(this);
          try {
            if (!inFetch && enabled(String(url)))
              requests.set(this, {
                method: String(method),
                url: text(url).slice(0, 2048),
                headers: Object.create(null),
              });
          } catch {}
          return result;
        },
    );
    patch(
      proto,
      "setRequestHeader",
      (original) =>
        function (k, v) {
          const result = original.call(this, k, v);
          const req = requests.get(this);
          if (req) req.headers[k] = v;
          return result;
        },
    );
    patch(
      proto,
      "send",
      (original) =>
        function (data) {
          const req = requests.get(this);
          if (!req) return original.apply(this, arguments);
          const started = now();
          let ended = false;
          const finish = (err) => {
            if (ended) return;
            ended = true;
            try {
              this.removeEventListener("loadend", complete);
              const finished = now(),
                ms = finished - started;
              const status = this.status || 0;
              const h = headers(this.getAllResponseHeaders?.());
              const send = (value) =>
                emit(
                  {
                    type: "network",
                    method: req.method,
                    url: req.url,
                    status,
                    ms,
                    request: {
                      headers: headers(req.headers),
                      body: capture ? body(data) : null,
                    },
                    response: { headers: h, body: value },
                  },
                  finished,
                );
              if (err) send(text(err));
              else if (!capture) send(null);
              else
                try {
                  readXHR(this, send);
                } catch {
                  send("[unreadable]");
                }
            } catch {}
          };
          const complete = () => finish();
          this.addEventListener("loadend", complete);
          try {
            return original.apply(this, arguments);
          } catch (e) {
            finish(e);
            throw e;
          }
        },
    );
  }
  // RN's whatwg-fetch exposes polyfill=true and delegates to XHR, including Blob responses.
  if (
    globalThis.fetch &&
    (options.allowMocks ||
      options.mock ||
      !(proto && globalThis.fetch.polyfill))
  ) {
    patch(
      globalThis,
      "fetch",
      (original) =>
        function (input, init) {
          const url = String(input?.url ?? input);
          let watch = false;
          try {
            watch = enabled(url);
          } catch {}
          if (!watch) return original.apply(this, arguments);
          const started = now();
          const rule = options.getMock();
          const mocked =
            rule &&
            rule.url === url &&
            rule.method ===
              (init?.method || input?.method || "GET").toUpperCase();
          const finish = (response, error) => {
            try {
              const finished = now(),
                ms = finished - started,
                status = response?.status || 0;
              const h = headers(response?.headers);
              const send = (value) =>
                emit(
                  {
                    type: "network",
                    method: init?.method || input?.method || "GET",
                    url: text(url).slice(0, 2048),
                    status,
                    ms,
                    request: {
                      headers: headers(init?.headers ?? input?.headers),
                      body: capture ? body(init?.body) : null,
                    },
                    response: { headers: h, body: value, mocked: !!mocked },
                  },
                  finished,
                );
              if (error) return send(text(error));
              if (!capture) return send(null);
              const type = response.headers.get("content-type") || "";
              const size = response.headers.get("content-length");
              if ((type && !textual.test(type)) || Number(size) > 16384)
                return send("[binary or oversized body]");
              let clone;
              try {
                clone = response.clone();
              } catch {
                return send("[unreadable]");
              }
              if (clone.body?.getReader && globalThis.TextDecoder) {
                const reader = clone.body.getReader();
                const decoder = new TextDecoder();
                let bytes = 0,
                  value = "";
                (async () => {
                  while (true) {
                    const part = await reader.read();
                    if (part.done) return send(body(value + decoder.decode()));
                    bytes += part.value.byteLength;
                    if (bytes > 16384) {
                      reader.cancel().catch(() => {});
                      return send("[omitted: over 16 KiB]");
                    }
                    value += decoder.decode(part.value, { stream: true });
                  }
                })().catch(() => send("[unreadable]"));
              } else
                clone.text().then(
                  (x) => send(body(x)),
                  () => send("[unreadable]"),
                );
            } catch {}
          };
          inFetch = true;
          try {
            const promise = mocked
              ? new Promise((resolve, reject) => {
                  setTimeout(
                    () => {
                      try {
                        if ((init?.signal || input?.signal)?.aborted)
                          throw new Error("Aborted");
                        if (!rule.status)
                          throw new TypeError("Simulated network failure");
                        resolve(
                          new Response(
                            [204, 205, 304].includes(rule.status)
                              ? null
                              : JSON.stringify(rule.body ?? {}),
                            {
                              status: rule.status,
                              headers: { "Content-Type": "application/json" },
                            },
                          ),
                        );
                      } catch (e) {
                        reject(e);
                      }
                    },
                    Math.min(rule.delay || 0, 30000),
                  );
                })
              : original.apply(this, arguments);
            return promise.then(
              (r) => {
                finish(r);
                return r;
              },
              (e) => {
                finish(null, e);
                throw e;
              },
            );
          } catch (e) {
            finish(null, e);
            throw e;
          } finally {
            inFetch = false;
          }
        },
    );
  }
  return () => restore.reverse().forEach((fn) => fn());
};
