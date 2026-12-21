"use strict";
onmessage = async ({ data }) => {
  try {
    const module = await WebAssembly.compile(data.bytes);
    if (WebAssembly.Module.imports(module).length)
      throw Error("Imports are disabled");
    const instance = await WebAssembly.instantiate(module, {});
    const result = instance.exports.analyze(...data.metrics);
    if (!Number.isFinite(result))
      throw Error("Expected a finite numeric result");
    postMessage({ result });
  } catch (e) {
    postMessage({ error: e.message });
  }
};
