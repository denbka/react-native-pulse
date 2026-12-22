"use strict";
const { copyValue, text } = require("./serialize");

exports.capture = function capture(emit, error, source) {
  try {
    const message =
      error?.message ??
      (typeof error === "object"
        ? JSON.stringify(copyValue(error))
        : String(error));
    emit({
      type: "error",
      name: String(source || error?.name || "Error")
        .replace(/[\x00-\x1f\x7f]/g, " ")
        .slice(0, 60),
      message: text(
        error?.cause?.message
          ? message + "\nCaused by: " + error.cause.message
          : message,
      ),
      stack: error?.stack ? text(error.stack) : null,
    });
  } catch {}
};

// RN does not return an unsubscribe function. Register once and release the session on stop.
let listenerInstalled = false,
  activeListener;
function onException(event) {
  activeListener?.(event);
}

exports.observe = function observe(capture) {
  const utils = globalThis.ErrorUtils;
  const previous = utils?.getGlobalHandler?.();
  let handling = false;
  if (!listenerInstalled && globalThis.RN$registerExceptionListener) {
    globalThis.RN$registerExceptionListener(onException);
    listenerInstalled = true;
  }
  activeListener = (e) => {
    if (handling) return;
    capture(
      {
        message: e.message,
        stack: e.extraData?.rawStack || JSON.stringify(copyValue(e.stack)),
      },
      e.isFatal ? "Fatal JS error" : e.name || "React Native",
    );
  };
  const handler = (err, fatal) => {
    capture(err, fatal ? "Fatal JS error" : "Uncaught error");
    handling = true;
    try {
      return previous.call(utils, err, fatal);
    } finally {
      handling = false;
    }
  };
  if (previous && utils.setGlobalHandler) utils.setGlobalHandler(handler);
  const onReject = (event) => capture(event.reason, "Unhandled rejection");
  const onError = (event) =>
    capture(event.error ?? event.message, "Uncaught error");
  globalThis.addEventListener?.("unhandledrejection", onReject);
  globalThis.addEventListener?.("error", onError);
  const original = console.error;
  function wrapped(...args) {
    if (handling || (listenerInstalled && globalThis.RN$inExceptionHandler?.()))
      return original.apply(this, args);
    try {
      const error = args.find((x) => x instanceof Error);
      const message = args
        .map((x) =>
          x instanceof Error
            ? x.message
            : typeof x === "string"
              ? x
              : JSON.stringify(copyValue(x)),
        )
        .join(" ");
      capture(
        { message, stack: error?.stack || new Error().stack },
        "console.error",
      );
    } catch {}
    handling = true;
    try {
      return original.apply(this, args);
    } finally {
      handling = false;
    }
  }
  console.error = wrapped;
  return () => {
    activeListener = null;
    if (console.error === wrapped) console.error = original;
    if (utils?.getGlobalHandler?.() === handler)
      utils.setGlobalHandler(previous);
    globalThis.removeEventListener?.("unhandledrejection", onReject);
    globalThis.removeEventListener?.("error", onError);
  };
};
