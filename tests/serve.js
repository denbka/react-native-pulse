const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { join } = require("node:path");

module.exports = async function serve(dir) {
  const cmd = process.env.PULSE_BIN || "./target/debug/pulse-rn";
  const child = spawn(cmd, {
    env: { ...process.env, PULSE_PORT: 0, PULSE_DB: join(dir, "test.sqlite") },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const address = await Promise.race([
    once(child.stdout, "data").then(
      ([data]) => data.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0],
    ),
    once(child, "exit").then(() => {
      throw Error("Server exited");
    }),
  ]);
  const api = address + "/api/v1";
  return {
    api,
    address,
    db: join(dir, "test.sqlite"),
    async stop() {
      const exited = once(child, "exit");
      child.kill("SIGTERM");
      await exited;
    },
    async read(path, params) {
      const r = await fetch(api + path, params);
      assert.equal(r.status, 200);
      return r.json();
    },
    async post(session, events) {
      return fetch(api + "/events", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session, events }),
      });
    },
  };
};
