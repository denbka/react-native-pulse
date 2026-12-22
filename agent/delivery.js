"use strict";

// One event batch and one presence check may be in flight. They share the
// connection clock so that normal activity can replace an idle heartbeat.
module.exports = function delivery({
  endpoint,
  transport,
  session,
  headers,
  controlled,
  interval,
  startTime,
  time,
  handleReply,
  onIdle,
}) {
  let lastContact = 0,
    pinging,
    requested = 0,
    acknowledge = false,
    heartbeat;
  let stopped = false,
    dropped = 0,
    sending = null,
    scheduled = null,
    retryAt = 0,
    lastTransport = 0,
    backoff = 0,
    tick = 0,
    nextProbe = 0;
  const queue = [];

  const loss = (event) => (event.type === "dropped" ? event.count : 1);
  function contact(serial, response, sentAt) {
    // The initial presence and first event batch can finish out of order.
    if (stopped || serial < lastTransport) return;
    lastTransport = serial;
    if (response?.ok) lastContact = time();
    if (!controlled) return;
    const status = response?.status;
    const unavailable =
      !response || status === 408 || status === 429 || status >= 500;
    if (!unavailable) {
      // A collector that rejects the presence route may still accept events.
      if (backoff) {
        backoff = retryAt = 0;
        schedule();
      }
      return;
    }
    if (!backoff) {
      if (scheduled !== null) clearTimeout(scheduled);
      scheduled = null;
      // Preserve the one built-in startup measurement, never stale app data.
      const startup = queue.find((event) => event.type === "startup");
      for (const event of queue) if (event !== startup) dropped += loss(event);
      queue.length = 0;
      if (startup) queue.push(startup);
    }
    // Include ticks spent waiting on the request, even when it timed out.
    backoff = Math.min(3, backoff + 1);
    nextProbe = sentAt + backoff;
  }

  async function request(path, body, timeoutMs) {
    const sentAt = tick;
    const serial = ++requested;
    const controller = globalThis.AbortController
      ? new AbortController()
      : null;
    const timeout =
      controller && setTimeout(() => controller.abort(), timeoutMs);
    let response;
    try {
      response = await transport(endpoint + "/api/v1/" + path, {
        method: body === undefined ? "DELETE" : "POST",
        headers,
        signal: controller?.signal,
        body,
      });
      contact(serial, response, sentAt);
      if (response?.ok && !stopped) await handleReply(response, serial);
    } catch {
      contact(serial, null, sentAt);
    } finally {
      if (timeout) clearTimeout(timeout);
    }
    return response?.ok;
  }
  async function presence(disconnect = false) {
    if (!transport) return;
    await request(
      disconnect ? "presence/" + session.id : "presence",
      disconnect ? undefined : JSON.stringify(session),
      1500,
    );
  }

  function schedule() {
    if (sending || stopped || backoff || (!queue.length && !dropped)) return;
    if (scheduled !== null && queue.length !== 128) return;
    if (scheduled !== null) clearTimeout(scheduled);
    scheduled = setTimeout(
      flush,
      Math.max(retryAt - time(), queue.length >= 128 ? 0 : interval),
    );
  }

  async function send() {
    while (queue.length || dropped) {
      if (dropped && queue.length < 512) {
        const count = Math.min(dropped, 0xffffffff);
        queue.push({
          at: Math.round(time() - startTime),
          type: "dropped",
          count,
        });
        dropped -= count;
      }
      // Cap the UTF-8 request even for non-ASCII payloads and keep only one POST in flight.
      const parts = [];
      let length = 0,
        unconfirmed = 0,
        startup;
      while (queue.length && parts.length < 256) {
        const part = JSON.stringify(queue[0]);
        if (part.length > 65536) {
          queue.shift();
          dropped++;
          continue;
        }
        if (length + part.length > 150000) break;
        length += part.length;
        parts.push(part);
        const event = queue.shift();
        if (event.type === "startup") startup = event;
        else unconfirmed += loss(event);
      }
      if (!parts.length) continue;
      const accepted = await request(
        "events",
        '{"session":' +
          JSON.stringify(session) +
          ',"events":[' +
          parts.join(",") +
          "]}",
        3000,
      );
      if (!accepted) {
        retryAt = time() + 1000;
        dropped += unconfirmed;
        if (startup) {
          if (backoff) queue.unshift(startup);
          else dropped++;
        }
        break;
      }
      retryAt = 0;
      if (backoff) break;
    }
  }
  function flush() {
    if (scheduled !== null) clearTimeout(scheduled);
    scheduled = null;
    if (!sending)
      sending = send().finally(() => {
        sending = null;
        schedule();
      });
    return sending;
  }

  function ping() {
    acknowledge = false;
    pinging = presence().finally(() => {
      pinging = null;
    });
  }
  function checkConnection() {
    if (stopped) return;
    tick++;
    const idle = time() - lastContact;
    if (idle >= 7000) onIdle(requested);
    if (
      !pinging &&
      !sending &&
      (backoff ? tick >= nextProbe : acknowledge || idle >= 2200)
    )
      ping();
  }

  return {
    start() {
      if (controlled) ping();
      heartbeat = setInterval(checkConnection, 1250);
    },
    acknowledge() {
      acknowledge = true;
    },
    get offline() {
      return backoff > 0;
    },
    get full() {
      return queue.length >= 512;
    },
    drop() {
      dropped++;
      // A missed read may be the only activity until the next user action.
      if (!queue.length) schedule();
    },
    enqueue(event, at) {
      if (backoff && event.type !== "startup") {
        dropped++;
        return false;
      }
      if (queue.length >= 512) {
        if (event.type !== "startup") {
          dropped++;
          return false;
        }
        // The first frame won't be sampled again on this app launch.
        dropped += loss(queue.pop());
      }
      queue.push({ ...event, at });
      schedule();
      return true;
    },
    flush,
    async stop() {
      stopped = true;
      clearInterval(heartbeat);
      if (scheduled !== null) clearTimeout(scheduled);
      if (sending) await sending;
      await flush();
      if (pinging) await pinging;
      await presence(true);
    },
  };
};
