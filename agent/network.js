"use strict";
const { copyValue, body, text } = require("./serialize");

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
  return copyValue(obj);
}

const textual = /json|text|xml|form-urlencoded|javascript/i;
const omitted = "[binary or oversized body]";
const unreadable = "[unreadable]";

// Clone only when body capture is enabled. Never consume a stream owned by the app.
async function readCopy(input) {
  try {
    const type = input.headers?.get?.("content-type");
    const size = input.headers?.get?.("content-length");
    if ((type && !textual.test(type)) || Number(size) > 16384) return omitted;
    const clone = input.clone();
    if (!clone.body?.getReader || !globalThis.TextDecoder)
      return body(await clone.text());
    const reader = clone.body.getReader(),
      decoder = new TextDecoder();
    let bytes = 0,
      value = "";
    while (true) {
      const part = await reader.read();
      if (part.done) return body(value + decoder.decode());
      bytes += part.value.byteLength;
      if (bytes > 16384) {
        reader.cancel().catch(() => {});
        return "[omitted: over 16 KiB]";
      }
      value += decoder.decode(part.value, { stream: true });
    }
  } catch {
    return unreadable;
  }
}

function requestBody(input, init) {
  if (init?.body != null) return body(init.body);
  if (!input || typeof input !== "object") return null;
  if (input._bodyInit != null) return body(input._bodyInit);
  return input.body && input.clone ? readCopy(input) : null;
}

function payload(headers, value, capture) {
  return {
    headers,
    body: value,
    ...(!capture && value == null ? { bodyState: "disabled" } : {}),
  };
}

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
  done(omitted);
}

module.exports = function observeNetwork(emit, now, options) {
  const restore = [];
  function stop() {
    active = false;
    for (const undo of restore.reverse()) {
      try {
        undo();
      } catch {}
    }
  }
  function patch(target, key, make) {
    try {
      const original = target[key],
        wrapper = make(original);
      target[key] = wrapper;
      restore.push(() => {
        if (target[key] === wrapper) target[key] = original;
      });
    } catch (error) {
      // A frozen runtime API can reject a later hook. Undo the earlier ones.
      stop();
      throw error;
    }
  }
  let active = true;
  const enabled = (url) =>
    active &&
    !url.startsWith(options.endpoint + "/") &&
    (!options.httpOnly || /^https?:\/\//i.test(url)) &&
    !options.ignoreURL?.(url);
  function report(event, at) {
    if (!active || !enabled(event.url)) return;
    if (!options.bodies) {
      for (const part of [event.request, event.response]) {
        part.body = null;
        part.bodyState = "disabled";
      }
    }
    emit(event, at);
  }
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
          const started = now(),
            capture = options.bodies;
          let ended = false,
            failure;
          const failed = (event) => {
            failure = event.type;
          };
          const finish = (err) => {
            if (ended) return;
            ended = true;
            try {
              this.removeEventListener("loadend", complete);
              for (const type of ["abort", "error", "timeout"])
                this.removeEventListener(type, failed);
              if (!active) return;
              const finished = now(),
                ms = finished - started;
              const status = this.status || 0;
              let h = {};
              try {
                h = headers(
                  this.getAllResponseHeaders?.() || this.responseHeaders,
                );
              } catch {}
              const send = (value) =>
                report(
                  {
                    type: "network",
                    method: req.method,
                    url: req.url,
                    status,
                    ms,
                    request: payload(
                      headers(req.headers),
                      capture && options.bodies ? body(data) : null,
                      capture,
                    ),
                    response: {
                      ...payload(h, value, capture),
                      ...(err || failure
                        ? { failure: err ? text(err) : failure }
                        : {}),
                    },
                  },
                  finished,
                );
              if (err) send(text(err));
              else if (!capture || !options.bodies) send(null);
              else
                try {
                  readXHR(this, send);
                } catch {
                  send("[unreadable]");
                }
            } catch {}
          };
          const complete = () => finish();
          for (const type of ["abort", "error", "timeout"])
            this.addEventListener(type, failed);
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
          const started = now(),
            capture = options.bodies;
          const rule = options.getMock();
          const mocked =
            rule &&
            rule.url === url &&
            rule.method ===
              (init?.method || input?.method || "GET").toUpperCase();
          let sentBody = null;
          if (capture) {
            try {
              sentBody = requestBody(input, init);
            } catch {
              sentBody = unreadable;
            }
          }
          const finish = (response, error) => {
            try {
              if (!active) return;
              const finished = now(),
                ms = finished - started,
                status = response?.status || 0;
              const h = headers(response?.headers);
              const send = (requestValue, responseValue) =>
                report(
                  {
                    type: "network",
                    method: init?.method || input?.method || "GET",
                    url: text(url).slice(0, 2048),
                    status,
                    ms,
                    request: payload(
                      headers(init?.headers ?? input?.headers),
                      requestValue,
                      capture,
                    ),
                    response: {
                      ...payload(h, responseValue, capture),
                      mocked: !!mocked,
                      ...(error ? { failure: text(error) } : {}),
                    },
                  },
                  finished,
                );
              const responseValue = error
                ? text(error)
                : !capture ||
                    !options.bodies ||
                    status === 204 ||
                    status === 304 ||
                    (init?.method || input?.method) === "HEAD"
                  ? null
                  : readCopy(response);
              if (
                sentBody instanceof Promise ||
                responseValue instanceof Promise
              )
                Promise.all([sentBody, responseValue])
                  .then(([req, res]) => send(req, res))
                  .catch(() => {});
              else send(sentBody, responseValue);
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
  if (restore.length) return stop;
};
