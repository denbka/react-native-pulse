// Run in the real system webview against a temporary in-memory inspector.
(() => {
  let phase = "loading assets";
  const stage = (message) => {
    phase = message;
    document.title = "Smoke: " + message;
  };
  const fail = (reason) => {
    document.title =
      "Smoke failed: " + phase + " - " + String(reason).slice(0, 200);
  };
  window.addEventListener("error", (event) => fail(event.message));
  window.addEventListener("unhandledrejection", (event) => fail(event.reason));
  const find = (selector) => document.querySelector(selector);
  // CI WebKit may throttle timers in a background window. Wait for the DOM
  // transition being tested and fail on an exception at the actual stage.
  const ready = (selector) =>
    new Promise((resolve) => {
      const observer = new MutationObserver(check);
      function check() {
        const node = find(selector);
        if (node) {
          observer.disconnect();
          resolve(node);
        }
      }
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
      });
      check();
    });
  // Drive the visibility lifecycle of this in-memory fixture explicitly.
  // A background CI window can start out hidden. Production visibility is
  // handled by the real document and this script is only injected for smoke.
  function visible(value) {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: !value,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  }
  async function run() {
    const background = document.hidden;
    stage(
      "waiting for empty state · " + (background ? "background" : "foreground"),
    );
    if (background) visible(true);
    await ready("#main .waiting [data-action=help]");
    stage("checking integration examples before connecting");
    find("#main .waiting [data-action=help]").click();
    find("#dialog [data-nav=plugins]").click();
    const search = await ready("#integrationSearch");
    if (
      document.querySelectorAll("#adapterChoices button").length < 16 ||
      find("#main").textContent.includes("undefined") ||
      !find("#adapterDetails pre").textContent.includes("screenListeners")
    )
      throw Error("Integration examples require a session");
    search.value = "tanstack";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    if (
      document.querySelectorAll("#adapterChoices button").length !== 1 ||
      !find("#adapterDetails pre").textContent.includes("pulse?.query")
    )
      throw Error("Integration search");
    search.value = "";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    find('#adapterChoices [data-example="read-storage"]').click();
    if (!find("#adapterDetails pre").textContent.includes("inspectStorage"))
      throw Error("Read-only projection not available");
    find("#rail [data-nav=overview]").click();
    await ready("#main .waiting [data-action=help]");
    stage("posting first batch");
    if (!/^v\d+\.\d+\.\d+$/.test(find(".brand .appVersion")?.textContent))
      throw Error("Unexpected inspector state");
    if (find("#plot") || find("#main [data-action=export]"))
      throw Error("Unexpected inspector state");
    const response = await fetch("/api/v1/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session: { id: "smoke", build: "Test", device: "Test", source: "rn" },
        events: [
          { type: "sample", at: 1, memory: 12, fps: 60 },
          { type: "sample", at: 1001, memory: 13, fps: 58 },
          ...Array.from({ length: 210 }, (_, i) => ({
            type: "network",
            at: 12 + i,
            method: "GET",
            url: "https://example.test/",
            status: 200,
            ms: 10,
            request: {},
            response: { bodyState: "disabled" },
          })),
        ],
      }),
    });
    stage("first batch HTTP " + response.status);
    if (!response.ok) throw Error("Unexpected inspector state");
    find("#rail [data-nav=overview]").click();
    await ready("#main [data-action=export]");
    await ready("#plot svg");
    async function liveTree(
      area,
      value,
      version = "2",
      control,
      session = { id: "smoke", build: "Test", device: "Test", source: "rn" },
    ) {
      stage("checking live " + area + " v" + version);
      await ready('#main [data-live="refresh"]:disabled');
      const headers = {
        "Content-Type": "application/json",
        "X-Pulse-Inspect": version,
      };
      if (control) headers["X-Pulse-Capture"] = JSON.stringify(control);
      // The loopback server and WebKit IPC run independently. On slower
      // runners a burst of local heartbeats can finish before IPC starts.
      const deadline = performance.now() + 7000;
      let request;
      while (!request) {
        const response = await fetch("/api/v1/presence", {
          method: "POST",
          headers,
          body: JSON.stringify(session),
        });
        if (!response.ok) throw Error("Heartbeat HTTP " + response.status);
        request = (await response.json()).preview;
        if (!request) {
          if (performance.now() >= deadline)
            throw Error("No preview request within 7s for " + area);
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
      if (request.area !== area)
        throw Error("Expected " + area + " preview, received " + request.area);
      // The 0.5.5 agent only sends children requested by path.
      if (version === "1") {
        const expected = value ? [["Test", "settings"]] : [];
        if (JSON.stringify(request.expanded) !== JSON.stringify(expected))
          throw Error("Unexpected preview paths");
      } else if ("expanded" in request) throw Error("Unexpected v2 paths");
      const object = (children) => ({ kind: "Object", children });
      const root = object([
        [
          "settings",
          value
            ? object([
                ["theme", { value }],
                ["size", { value: 42 }],
              ])
            : { kind: "Object" },
        ],
      ]);
      const stores = [{ name: "Test", root }];
      if (area === "state") {
        stores.push({
          name: "Redux",
          redux: true,
          root: object(
            Array.from({ length: 33 }, (_, i) => [
              "slice" + i,
              i < 4
                ? object([["allowed", { value: "visible-" + i }]])
                : { kind: "Restricted", children: [], restricted: true },
            ]),
          ),
        });
      }
      const delivery = await fetch("/api/v1/preview", {
        method: "POST",
        headers,
        body: JSON.stringify({
          id: session.id,
          ticket: request.ticket,
          data:
            typeof value === "function"
              ? value(request)
              : { stores, filtered: !!control && session.id === "smoke" },
        }),
      });
      if (!delivery.ok) throw Error("Preview delivery failed");
      await ready('#main [data-live="refresh"]:enabled');
      if (typeof value === "function") return;
      return ready(`.liveTree [data-branch][aria-expanded="${!!value}"]`);
    }
    find("#rail [data-nav=state]").click();
    const settings = await liveTree("state", "cerulean");
    if (!find(".liveTree").textContent.includes("cerulean"))
      throw Error("State did not show a nested value");
    settings.click();
    if (find(".liveTree").textContent.includes("cerulean"))
      throw Error("State did not collapse");
    stage("checking the Redux slice list");
    const slices = () => find(".sliceHeader").closest("section");
    const queryState = (text) => {
      const field = find("#livePreview input[type=search]");
      field.value = text;
      field.dispatchEvent(new Event("input", { bubbles: true }));
    };
    if (
      slices().querySelectorAll("[data-branch][aria-expanded=true]").length !==
        4 ||
      !slices().textContent.includes("visible-3") ||
      slices().querySelector("[data-sample]")
    )
      throw Error("Permitted Redux contents should be open on first paint");
    slices().querySelector("[data-slices]").click();
    if (
      slices().querySelectorAll(".branch").length !== 33 ||
      slices().querySelectorAll("div[data-restricted]").length !== 29 ||
      !slices().textContent.includes("slice32") ||
      !slices().textContent.includes("visible-3") ||
      slices().querySelectorAll("[data-sample]").length !== 4
    )
      throw Error("Expected compact previews of the four permitted slices");
    slices().querySelector("[data-slices]").click();
    if (
      !slices().textContent.includes("visible-3") ||
      slices().querySelector("[data-sample]")
    )
      throw Error("Expand Redux");
    slices().querySelector("[data-slices]").click();
    queryState("visible-2");
    if (
      !slices().textContent.includes("1 / 33") ||
      !slices().textContent.includes("slice2") ||
      !slices().textContent.includes("visible-2")
    )
      throw Error("Search in collapsed Redux");
    slices().querySelector("[data-branch]").click();
    if (
      slices().textContent.includes("visible-2") ||
      !slices().textContent.includes("slice2")
    )
      throw Error("Search collapse lost its match");
    queryState("slice0");
    if (!slices().textContent.includes("visible-0"))
      throw Error("Matching slice should show all allowed fields");
    queryState("SLICE32");
    if (
      !slices().textContent.includes("1 / 33") ||
      slices().querySelector("button") ||
      !slices().querySelector("[data-restricted]")
    )
      throw Error("Restricted slice should be a label only");
    queryState("");
    if (slices().querySelectorAll(".branch").length !== 33)
      throw Error("Search lost collapsed branches");
    stage("checking nested values after removing state filters");
    find('[data-live="refresh"]').click();
    await liveTree("state", () => ({
      stores: [
        {
          name: "Redux",
          redux: true,
          root: {
            kind: "Object",
            children: Array.from({ length: 33 }, (_, i) => [
              "slice" + i,
              {
                kind: "Object",
                children: [
                  [
                    "nested",
                    {
                      kind: "Object",
                      children: [["text", { value: "branch-value-" + i }]],
                    },
                  ],
                ],
              },
            ]),
          },
        },
      ],
    }));
    if (
      !slices().textContent.includes("branch-value-32") ||
      slices().querySelector("[data-restricted]")
    )
      throw Error("Unfiltered slice values did not appear");
    queryState("branch-value-");
    const available = Array.from(
      slices().querySelectorAll(".branch code"),
      (c) => c.textContent,
    );
    for (let i = 0; i < 33; i++)
      if (!available.includes('"branch-value-' + i + '"'))
        throw Error("Missing value of slice " + i);
    queryState("");
    stage("checking a large open Redux tree and unchanged refreshes");
    let updated = false;
    const largeState = () => ({
      stores: [
        {
          name: "Redux",
          redux: true,
          root: {
            kind: "Object",
            children: Array.from({ length: 33 }, (_, i) => [
              "group-" + i,
              {
                kind: "Object",
                children: Array.from({ length: 200 }, (_, j) => [
                  "item-" + j,
                  {
                    value:
                      updated && i === 0 && j === 0
                        ? "replacement"
                        : `cell-${i}-${j}` +
                          (i === 0 && j % 4 === 0 ? "x".repeat(1600) : ""),
                  },
                ]),
              },
            ]),
          },
        },
      ],
    });
    find('[data-live="refresh"]').click();
    await liveTree("state", largeState);
    const big = find(".liveTree");
    const firstLine = big.querySelector(".branch");
    if (
      !firstLine ||
      !big.textContent.includes("cell-0-0") ||
      big.querySelectorAll(".branch").length > 192
    )
      throw Error("Expected a bounded set of rows from an open Redux tree");
    find('[data-live="refresh"]').click();
    await liveTree("state", largeState);
    if (!firstLine.isConnected) throw Error("Identical data rebuilt the tree");
    function moveTo(y, extent) {
      big.scrollTop = y;
      const requested = big.scrollTop;
      big.dispatchEvent(new Event("scroll"));
      if (
        Math.abs(big.scrollTop - requested) > 1 ||
        big.scrollHeight !== extent
      )
        throw Error(
          "Scrolling changed the requested position or scrollbar range",
        );
    }
    const extent = big.scrollHeight;
    for (let i = 0; i < 20; i++) moveTo(big.scrollTop + 430, extent);
    const position = (surface = big) => {
      const top = surface.getBoundingClientRect().top;
      const row = Array.from(surface.querySelectorAll(".branch")).find(
        (r) => r.getBoundingClientRect().bottom > top,
      );
      if (!row || row.getBoundingClientRect().top - top > 80)
        throw Error("Blank viewport after scrolling");
      return [
        row.querySelector("code").textContent,
        Math.round(row.getBoundingClientRect().top - top),
      ];
    };
    function samePosition(surface, before, action) {
      const after = position(surface);
      if (
        surface !== find(".liveTree") ||
        after[0] !== before[0] ||
        Math.abs(after[1] - before[1]) > 1
      )
        throw Error(action + " moved the visible field");
    }
    const before = position();
    updated = true;
    find('[data-live="refresh"]').click();
    await liveTree("state", largeState);
    samePosition(big, before, "Updating a value above the viewport");
    // A connection or status change also rebuilds the surrounding view.
    window.render();
    samePosition(big, before, "Reconnecting the panel");
    const prepend = () => {
      const next = largeState();
      next.stores[0].root.children.unshift([
        "inserted",
        {
          kind: "Object",
          children: Array.from({ length: 37 }, (_, i) => [
            "new" + i,
            { value: i },
          ]),
        },
      ]);
      return next;
    };
    for (const snapshot of [prepend, largeState]) {
      find('[data-live="refresh"]').click();
      await liveTree("state", snapshot);
      samePosition(big, before, "Inserting or removing fields");
    }
    updated = false;
    const updatedExtent = big.scrollHeight;
    for (const fraction of [0.8, 0.1, 0.63, 0.42, 0.01, 0.94, 0.02, 0, 1]) {
      moveTo(fraction * updatedExtent, updatedExtent);
      position();
    }
    if (
      !big.textContent.includes("cell-32-199") ||
      big.querySelectorAll(".branch").length > 192
    )
      throw Error("Last Redux values missing after scrolling");
    queryState("cell-12-197");
    if (
      !find(".liveTree").textContent.includes("cell-12-197") ||
      !slices().textContent.includes("1 / 33")
    )
      throw Error("Search missed an offscreen Redux field");
    queryState("");
    if (!find(".liveTree").textContent.includes("replacement"))
      throw Error(
        "Resetting search did not restore the updated value at the top",
      );
    slices().querySelector("[data-slices]").click();
    if (slices().querySelectorAll("[data-sample]").length !== 33)
      throw Error("Failed to collapse the full tree");
    slices().querySelector("[data-slices]").click();
    if (!find(".liveTree").textContent.includes("replacement"))
      throw Error("Failed to reopen the full tree");
    stage("checking pages, direct array access and return to the full tree");
    const pageData = ({ target }) => {
      const list = {
        kind: "Array",
        size: 4500,
        next: 1024,
        children: [["0", { value: "start" }]],
      };
      const root = { kind: "Object", children: [["rows.v2", list]] };
      if (!target) return { stores: [{ name: "Redux", root }], limited: true };
      if (target.source !== "Redux" || target.path[0] !== "rows.v2")
        throw Error("Wrong target");
      if (target.path.length === 1 && target.offset === 1024)
        return {
          targeted: true,
          stores: [
            {
              name: "Redux",
              root: {
                kind: "Array",
                size: 4500,
                children: [["1024", { value: "next-page" }]],
              },
            },
          ],
        };
      if (target.path[1] === "4499" && target.offset === 0)
        return {
          targeted: true,
          stores: [{ name: "Redux", root: { value: "last-row" } }],
        };
      throw Error("Unexpected paging request");
    };
    find('[data-live="refresh"]').click();
    await liveTree("state", pageData);
    find(".liveMore [data-page]").click();
    await liveTree("state", pageData);
    if (
      !find(".liveTree").textContent.includes("next-page") ||
      !find(".liveLocation").textContent.includes("rows.v2")
    )
      throw Error("Page not rendered");
    find('[data-live="back"]').click();
    await liveTree("state", pageData);
    const jump = find(".liveMore form");
    jump.querySelector("input").value = "4499";
    jump.querySelector("button").click();
    await liveTree("state", pageData);
    if (!find(".liveTree").textContent.includes("last-row"))
      throw Error("Array index not rendered");
    find("#rail [data-nav=storage]").click();
    for (const area of ["storage", "keychain", "keystore"]) {
      if (area !== "storage") find(`#main [data-nav="${area}"]`).click();
      window.dispatchEvent(new Event("focus"));
      await liveTree(area, "cerulean");
      const firstLeaf = () => find('.liveTree [data-leaf="0"]');
      if (
        find('[data-live="mask"]') ||
        find(".liveTree").textContent.includes("********")
      )
        throw Error("Unexpected value mask");
      if (area === "storage") {
        if (!find(".liveTree").textContent.includes("cerulean") || firstLeaf())
          throw Error("Ordinary values must open immediately");
        const filter = (value) => {
          const field = find('.liveValues input[type="search"]');
          field.value = value;
          field.dispatchEvent(new Event("input", { bubbles: true }));
        };
        filter("cerulean");
        if (
          !find(".liveTree").textContent.includes("cerulean") ||
          find(".liveTree").textContent.includes("size")
        )
          throw Error("Filter did not use the original value");
        filter("");
        find('[data-live="refresh"]').click();
        await liveTree(area, "sienna");
        window.dispatchEvent(new Event("blur"));
        if (!find(".liveTree").textContent.includes("sienna") || firstLeaf())
          throw Error("Ordinary values hidden after refresh or blur");
        window.dispatchEvent(new Event("focus"));
        stage("checking original storage including line breaks and markup");
        const raw =
          '  {"message":"<test> & \\"data\\""}\r\n' +
          "long ".repeat(440) +
          "\0end";
        find('[data-live="refresh"]').click();
        await liveTree("storage", () => ({
          stores: [
            {
              name: "Snapshot",
              root: { kind: "Object", children: [["sample", { value: raw }]] },
            },
          ],
        }));
        if (
          find(".liveTree code").textContent !== raw ||
          find(".liveTree test")
        )
          throw Error("Storage changed the original text");
        stage("checking position on a full page of storage keys");
        const values = Array.from({ length: 128 }, (_, i) => [
          "id" + i,
          { value: "row" + i },
        ]);
        const refreshStore = async () => {
          find('[data-live="refresh"]').click();
          await liveTree(area, () => ({
            stores: [
              {
                name: "MMKV",
                persist: true,
                formats: ["string", "json"],
                root: { kind: "Object", children: values },
              },
            ],
          }));
        };
        values[48][1].value = ("x".repeat(900) + "\r\n").repeat(36);
        await refreshStore();
        const shortList = find(".liveTree");
        const longValue = () =>
          Array.from(shortList.querySelectorAll(".branch"))
            .find((el) => el.querySelector("span")?.textContent === "id48")
            ?.querySelector("code");
        shortList.scrollTop =
          longValue().getBoundingClientRect().top -
          shortList.getBoundingClientRect().top;
        shortList.dispatchEvent(new Event("scroll"));
        const pinned = position(shortList);
        const text = longValue();
        text.scrollTop = 280;
        text.scrollLeft = 719;
        text.dispatchEvent(new Event("scroll"));
        if (!text.scrollTop || !text.scrollLeft)
          throw Error("Expected scrollable original text");
        const checkReading = (action) => {
          samePosition(shortList, pinned, action);
          if (longValue()?.scrollTop !== 280 || longValue()?.scrollLeft !== 719)
            throw Error(action + " reset the position inside the value");
        };
        values[0][1].value = "multiple lines\n".repeat(12);
        await refreshStore();
        checkReading("Wrapping text");
        values.unshift(["id-new", { value: "top" }]);
        await refreshStore();
        checkReading("Switching to a virtual list");
        const previous = shortList.scrollTop;
        for (const y of [shortList.scrollHeight, previous]) {
          shortList.scrollTop = y;
          shortList.dispatchEvent(new Event("scroll"));
        }
        checkReading("Returning to an unmounted row");
        values.shift();
        await refreshStore();
        checkReading("Returning to a short list");
        stage("checking existing values, key filters and multiple stores");
        const storageData = ({ target }) => {
          const store = (name, key, value) => ({
            name,
            persist: true,
            formats: ["string", "number", "boolean", "bytes"],
            root: { kind: "Object", size: 1, children: [[key, { value }]] },
          });
          const a = store("MMKV", "persist:demo", "first-demo");
          const b = store("MMKV · More", "tag.example", "second-demo");
          if (!target) return { stores: [a, b] };
          if (target.source === b.name) return { targeted: true, stores: [b] };
          if (target.format && !target.path?.length) {
            if (
              target.source !== a.name ||
              target.keyFilter !== "test." ||
              target.format !== "number"
            )
              throw Error("Wrong group read");
            a.root = {
              kind: "Object",
              size: 2,
              children: [
                ["test.250", { value: 250 }],
                ["test.251", { value: 251 }],
              ],
            };
            return { targeted: true, stores: [a] };
          }
          if (target.format) {
            if (
              target.source !== a.name ||
              target.path?.length !== 1 ||
              target.path[0] !== "test.250" ||
              !["string", "number"].includes(target.format)
            )
              throw Error("Wrong typed read");
            a.root = { value: target.format === "string" ? '{"demo":42}' : 42 };
            return { targeted: true, stores: [a] };
          }
          if (target.source !== a.name || target.keyFilter !== "test.250")
            throw Error("Storage filtering request");
          return {
            targeted: true,
            stores: [store(a.name, "test.250", "filtered-demo")],
          };
        };
        find('[data-live="refresh"]').click();
        await liveTree(area, storageData);
        if (
          !find(".liveTree").textContent.includes("first-demo") ||
          !find(".liveTree").textContent.includes("second-demo")
        )
          throw Error("Persisted values missing");
        if (find('[data-live="mask"]')) throw Error("Unexpected mask control");
        const keys = find(".liveTree .liveKeys");
        keys.querySelector("input").value = "test.250";
        keys.querySelector("button").click();
        await liveTree(area, storageData);
        if (
          !find(".liveTree").textContent.includes("filtered-demo") ||
          find(".liveTree").textContent.includes("second-demo")
        )
          throw Error("Key filter crossed libraries");
        stage("checking original text and typed MMKV reads");
        for (const [type, expected] of [
          ["string", '{"demo":42}'],
          ["number", "42"],
        ]) {
          const field = find(".liveTree [data-format]");
          field.value = type;
          field.dispatchEvent(new Event("change", { bubbles: true }));
          await liveTree(area, storageData);
          if (
            find(".liveTree .branch code").textContent !== expected ||
            find(".liveTree [data-format]").value !== type
          )
            throw Error("Typed MMKV value missing");
        }
        find('[data-live="back"]').click();
        await liveTree(area, storageData);
        if (find(".liveKeys input").value !== "test.250")
          throw Error("Typed read lost the key filter");
        stage("checking type selection for all matching keys");
        const form = find(".liveTree .liveKeys");
        form.querySelector("input").value = "test.";
        form.querySelector("[data-read-as]").value = "number";
        form.querySelector("button").click();
        await liveTree(area, storageData);
        if (
          Array.from(
            document.querySelectorAll(".liveTree .branch code"),
            (code) => code.textContent,
          ).join(",") !== "250,251" ||
          find(".liveKeys [data-read-as]").value !== "number"
        )
          throw Error("Missing typed key group");
        const choose = (value) => {
          const field = find("[data-live-store]");
          field.value = value;
          field.dispatchEvent(new Event("change", { bubbles: true }));
        };
        choose("1");
        await liveTree(area, storageData);
        if (
          find(".liveTree").textContent.includes("filtered-demo") ||
          !find(".liveTree").textContent.includes("second-demo")
        )
          throw Error("Library filter ignored");
        choose("");
        await liveTree(area, storageData);
        if (find(".liveTree").querySelectorAll("section").length !== 2)
          throw Error("Could not clear storage filter");
      } else {
        const checkOriginals = () => {
          const values = [...document.querySelectorAll(".liveTree code")].map(
            (element) => element.textContent,
          );
          if (
            firstLeaf() ||
            !values.includes("cerulean") ||
            !values.includes("42")
          )
            throw Error("Missing original library values in " + area);
        };
        checkOriginals();
        window.dispatchEvent(new Event("blur"));
        if (find(".liveTree")?.textContent.includes("cerulean"))
          throw Error("Library values remained on blur");
        window.dispatchEvent(new Event("focus"));
        checkOriginals();
        stage("checking manual " + area + " entry reads");
        if (find(".liveTree [data-read-as]"))
          throw Error("Unexpected protected group control");
        let listing;
        const chosenText = '  <chosen-demo>\r\n{"flag": 0}\0  ';
        const secureData = ({ target, ticket }) => {
          const store = { name: "App", browse: true };
          if (!target) {
            listing = ticket;
            return {
              stores: [
                {
                  ...store,
                  listing,
                  root: {
                    kind: "Object",
                    size: 2,
                    children: [
                      ["demo.a", { value: null }],
                      ["demo.b", { value: null }],
                    ],
                  },
                },
              ],
            };
          }
          if (
            target.source !== store.name ||
            target.listing !== listing ||
            target.path?.length !== 1 ||
            target.path[0] !== "demo.b"
          )
            throw Error("Wrong protected selection");
          return {
            targeted: true,
            stores: [{ ...store, root: { value: chosenText } }],
          };
        };
        find('[data-live="refresh"]').click();
        await liveTree(area, secureData);
        const manual = () => find('.liveTree [data-entry="1"]');
        if (
          !manual() ||
          manual().textContent !== "demo.b" ||
          find(".liveTree").textContent.includes("chosen-demo")
        )
          throw Error("Missing protected key");
        manual().click();
        await liveTree(area, secureData);
        if (
          manual().parentElement.querySelector("code").textContent !==
            chosenText ||
          find(".liveTree chosen-demo")
        )
          throw Error("Chosen protected value not rendered safely");
        window.dispatchEvent(new Event("blur"));
        if (find(".liveTree").innerHTML.includes("chosen-demo"))
          throw Error("Value retained on blur");
        window.dispatchEvent(new Event("focus"));
        if (area === "keystore") {
          manual().click();
          await liveTree(area, secureData);
          if (!find(".liveTree").textContent.includes("chosen-demo"))
            throw Error("Missing test selection before hiding");
          visible(false);
          if (find("#livePreview").textContent.trim())
            throw Error("Background view retained live values");
          visible(true);
          await liveTree(area, secureData);
          if (
            !manual() ||
            find(".liveTree").innerHTML.includes("chosen-demo") ||
            find("[data-read-as]")
          )
            throw Error("Foreground view restored a protected value");
        }
      }
    }
    for (const area of ["state", "storage"]) {
      find(`#rail [data-nav=${area}]`).click();
      const branch = await liveTree(area, null, "1");
      branch.click();
      await liveTree(area, "indigo", "1");
      if (!find(".liveTree").textContent.includes("indigo"))
        throw Error("Missing legacy value");
    }
    find("#rail [data-nav=overview]").click();
    await ready("#plot svg");
    stage("checking settings");
    find("#rail [data-action=settings]").click();
    const originalLanguage = find("#language").value;
    for (const [language, label] of [
      ["ru", "События"],
      ["de", "Zeitachse"],
      ["en", "Timeline"],
      [originalLanguage, null],
    ]) {
      const field = find("#language");
      field.value = language;
      field.dispatchEvent(new Event("change", { bubbles: true }));
      if (
        label &&
        !find("#rail [data-nav=timeline]").textContent.includes(label)
      )
        throw Error("Unexpected inspector state");
    }
    const toggle = (key) => find(`[data-screen-toggle="${key}"]`);
    toggle("timeline").click();
    toggle("storage").click();
    toggle("debugger").click();
    if (
      find("#rail [data-nav=timeline]") ||
      find("#rail [data-nav=storage]") ||
      find("#rail [data-nav=debugger]") ||
      !toggle("keychain").disabled ||
      toggle("timeline").getAttribute("aria-checked") !== "false" ||
      !JSON.parse(localStorage.getItem("pulse.hiddenScreens.v1")).includes(
        "timeline",
      )
    )
      throw Error("Visibility settings");
    find("[data-action=show-all]").click();
    if (!find("#rail [data-nav=timeline]") || toggle("keystore").disabled)
      throw Error("Restore screens");
    find("#dialog [data-action=close]").click();
    stage("checking connection help");
    find("#top [data-action=help]").click();
    const help = find("#dialog[open]");
    stage("checking the Android port on a simulated ADB device");
    find("#androidPort [data-android=list]").click();
    (await ready("#androidPort [data-android=connect]")).click();
    await ready("#androidPort [data-state=ready]");
    find("#androidPort [data-android=list]").click();
    await ready("#androidPort [data-state=ready]");
    if (
      find("#androidPort [data-android=connect]") ||
      !find("#androidPort").textContent.includes("Test Android · #8") ||
      !find("#androidPort").textContent.includes(
        `adb reverse --no-rebind tcp:${location.port} tcp:${location.port}`,
      )
    )
      throw Error("Android port not confirmed");
    stage("previewing the sample RN entry and cancelling");
    const project = (name) => ready(`#projectSetup [data-project="${name}"]`);
    (await project("pick")).click();
    await project("install");
    if (
      !help.textContent.includes("sample-store 1.0.0") ||
      !help.textContent.includes(location.port) ||
      !help.textContent.includes("if (__DEV__)") ||
      !help.textContent.includes("agent.d.ts")
    )
      throw Error("Incomplete project preview");
    (await project("cancel")).click();
    (await project("pick")).click();
    stage("installing the matching agent and checking its status");
    (await project("install")).click();
    await ready("#projectStatus .deviceState");
    if (
      find("#projectStatus [data-device]") ||
      !help.textContent.includes("import { pulse }")
    )
      throw Error("Project matched the wrong device");
    stage("distinguishing a heartbeat from the first recorded events");
    const example = await window.__TAURI_INTERNALS__.invoke("setup_project", {
      request: { op: "pick" },
    });
    await window.__TAURI_INTERNALS__.invoke("setup_project", {
      request: { op: "cancel", revision: example.revision },
    });
    const demoSession = {
      id: "setup-smoke",
      build: example.build,
      device: "Demo phone",
      source: "rn",
    };
    const demoAgent = {
      v: 1,
      app: example.app,
      enabled: ["samples", "liveState", "liveStorage", "secureStorage"],
      mode: "light",
      locked: [],
      missing: [],
      mocks: false,
      applied: 0,
    };
    async function demoContact(events) {
      const result = await fetch(
        "/api/v1/" + (events ? "events" : "presence"),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Pulse-Presence": "1",
            "X-Pulse-Capture": JSON.stringify(demoAgent),
          },
          body: JSON.stringify(
            events ? { session: demoSession, events } : demoSession,
          ),
        },
      );
      if (!result.ok) throw Error("Sample app unavailable");
    }
    await demoContact();
    await ready(
      '#projectStatus [data-progress="connected"] [data-connection="record"]',
    );
    if (find('#projectStatus [data-connection="open"]'))
      throw Error("No events yet");
    stage("checking skipped reports without an app event");
    const lossTimer = setTimeout(
      () =>
        fail(
          "Expected loss report, got " +
            find("#projectStatus")
              ?.textContent?.trim()
              .replace(/\s+/g, " ")
              .slice(0, 148),
        ),
      6000,
    );
    await demoContact([{ type: "dropped", at: 0, count: 42 }]);
    await ready(
      '#projectStatus [data-progress="skipped"] [data-connection="state"]',
    );
    clearTimeout(lossTimer);
    stage("recording the first sample after skipped events");
    if (find('#projectStatus [data-connection="open"]'))
      throw Error("A loss report alone cannot confirm a recording");
    await demoContact([
      { type: "sample", at: 1, fps: 60 },
      { type: "sample", at: 2, fps: 59 },
    ]);
    await ready(
      '#projectStatus [data-progress="recorded"] [data-connection="open"]',
    );
    stage("disconnecting after an app event");
    await fetch("/api/v1/presence/" + demoSession.id, { method: "DELETE" });
    await ready('#projectStatus [data-progress="disconnected"]');
    if (find("#projectStatus [data-device]"))
      throw Error("Showing an offline app");
    find("#dialog [data-install=project]").click();
    (await project("pick")).click();
    await project("confirm");
    if (
      find("#projectSetup [data-project=update]") ||
      find("#projectSetup [data-project=install]")
    )
      throw Error("Unexpected duplicate setup");
    stage("confirming removal of the sample agent");
    (await project("confirm")).click();
    (await project("keep")).click();
    (await project("confirm")).click();
    (await project("remove")).click();
    (await project("pick")).click();
    await project("install");
    find("#dialog [data-install=npm]").click();
    stage("checking manual setup");
    if (
      !help?.textContent.includes("npm install -D @madreir/react-native-pulse")
    )
      throw Error("Agent command");
    find("#dialog [data-install=standalone]").click();
    if (
      !help.textContent.includes(location.origin + "/pulse-rn.js") ||
      !help.textContent.includes("require('./pulse-rn')")
    )
      throw Error("Standalone example");
    find("#dialog [data-install=npm]").click();
    if (
      !help.textContent.includes("require('@madreir/react-native-pulse')") ||
      !help.textContent.includes(".start(") ||
      help.textContent.includes("mode:")
    )
      throw Error("npm example");
    find("#dialog [data-action=close]").click();
    stage("checking desktop recording controls");
    const agent = {
      v: 1,
      applied: 0,
      mode: "light",
      app: "smoke.test",
      enabled: ["network", "errors"],
      locked: ["stateValues"],
      missing: [],
      mocks: false,
    };
    async function contact() {
      const result = await fetch("/api/v1/presence", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Pulse-Capture": JSON.stringify(agent),
        },
        body: JSON.stringify({
          id: "smoke",
          build: "Test",
          device: "Test",
          source: "rn",
        }),
      });
      if (!result.ok) throw Error("Agent heartbeat failed");
      return (await result.json()).capture;
    }
    await contact();
    await ready('#top [data-action="capture"]');
    stage("checking suggestions from empty panels");
    for (const [view, source] of [
      ["renders", "renders"],
      ["socket", "sockets"],
      ["health", "thread"],
    ]) {
      stage("checking suggestion for " + source);
      find("#rail [data-nav=" + view + "]").click();
      await ready("#rail .on[data-nav=" + view + "]");
      (await ready('#main [data-enable="' + source + '"]')).click();
      const field = await ready(
        '#dialog[open] #captureForm [name="' + source + '"]',
      );
      if (!field.checked || find("#captureForm [type=submit]").disabled)
        throw Error("Missing suggested setting: " + source);
      find("#dialog [data-action=close]").click();
    }
    find("#rail [data-nav=timeline]").click();
    stage("checking suggestion for bodies");
    (await ready('#rows [data-kind="network"]')).click();
    (await ready('#dialog[open] [data-enable="bodies"]')).click();
    if (
      !(await ready('#dialog[open] #captureForm [name="bodies"]')).checked ||
      (await contact())
    )
      throw Error("Recording should require explicit Apply");
    find("#dialog [data-action=close]").click();
    find("#rail [data-nav=overview]").click();
    await ready("#main [data-action=export]");
    await ready("#plot svg");
    find('#top [data-action="capture"]').click();
    const inspect = await ready(
      '#dialog[open] #captureForm [data-preset="inspect"]',
    );
    const apply = find("#captureForm [type=submit]");
    if (!apply.disabled) throw Error("No changes to save");
    inspect.click();
    if (apply.disabled) throw Error("Mode change ignored");
    if (
      !find("#captureForm [name=bodies]").checked ||
      !find("#captureForm [name=stateValues]").disabled ||
      find("#captureForm [name=stateValues]").checked
    )
      throw Error("App restrictions not enforced");
    stage("importing recording settings");
    const profileFile = find("#captureFile");
    const importProfile = async (profile) => {
      const data = JSON.stringify({ format: "pulse-recording/v1", profile });
      const files = new DataTransfer();
      files.items.add(
        new File([data], "test.pulse.json", { type: "application/json" }),
      );
      profileFile.files = files.files;
      await profileFile.onchange();
    };
    const portable = {
      mode: "inspect",
      enabled: ["network", "bodies", "stateValues", "renders"],
      components: ["App", "*Screen"],
      excludeUrls: [],
      statePaths: [],
    };
    await importProfile({ ...portable, allowMocks: true });
    if (find("#captureForm [name=components]").value)
      throw Error("Unexpected import of unsupported options");
    await importProfile(portable);
    if (
      find("#captureForm [name=components]").value !== "App, *Screen" ||
      find("#captureForm [name=stateValues]").checked ||
      find("#captureForm [name=remember]")?.checked ||
      (await contact())
    )
      throw Error("Import should preserve app locks and wait for Apply");
    // Capture the Blob in memory to keep a smoke run out of Downloads.
    const clickLink = HTMLAnchorElement.prototype.click;
    const createUrl = URL.createObjectURL;
    let download, content;
    try {
      URL.createObjectURL = (data) => {
        content = data;
        return createUrl.call(URL, data);
      };
      HTMLAnchorElement.prototype.click = function () {
        download = this.download;
      };
      find("#captureForm [data-export]").click();
    } finally {
      HTMLAnchorElement.prototype.click = clickLink;
      URL.createObjectURL = createUrl;
    }
    const exported = JSON.parse(await content.text());
    if (
      download !== "pulse-inspect.pulse.json" ||
      Object.keys(exported).sort().join() !== "format,profile" ||
      exported.format !== "pulse-recording/v1" ||
      exported.profile.enabled.includes("stateValues") ||
      !exported.profile.enabled.includes("bodies") ||
      JSON.stringify(exported).includes("smoke.test")
    ) {
      throw Error("Export must contain only the draft with app restrictions");
    }
    stage("copying a live device profile without a file");
    if (!find("#capturePeers").hidden) throw Error("Unexpected profile source");
    const peerPath = "/api/v1/capture/peer";
    const peerHeaders = { "Content-Type": "application/json" };
    const peerStatus = { ...agent, locked: [] };
    async function peerContact() {
      const result = await fetch("/api/v1/presence", {
        method: "POST",
        headers: {
          ...peerHeaders,
          "X-Pulse-Capture": JSON.stringify(peerStatus),
        },
        body: JSON.stringify({
          id: "peer",
          source: "rn",
          device: "Other phone",
          build: "Test",
        }),
      });
      if (!result.ok) throw Error("Missing second device");
    }
    await peerContact();
    const shared = {
      ...portable,
      excludeUrls: ["/health"],
      statePaths: ["Shop.count"],
    };
    const peerResponse = await fetch(peerPath, {
      method: "POST",
      headers: peerHeaders,
      body: JSON.stringify({ revision: 0, profile: shared, remember: true }),
    });
    if (!peerResponse.ok) throw Error("Could not save source");
    const { revision } = await peerResponse.json();
    await ready("#capturePeers button:disabled");
    await contact();
    Object.assign(peerStatus, {
      applied: revision,
      mode: shared.mode,
      enabled: shared.enabled,
    });
    await peerContact();
    const peer = await ready("#capturePeers button:not(:disabled)");
    find("#capturePeers summary").click();
    await peer.onclick();
    if (
      find("#captureForm [name=excludeUrls]").value !== "/health" ||
      find("#captureForm [name=statePaths]").value !== "Shop.count" ||
      find("#captureForm [name=stateValues]").checked ||
      find("#captureForm [name=remember]").checked ||
      (await contact()) ||
      (await (await fetch(peerPath)).json()).revision !== revision
    )
      throw Error("Copy changed the source, target or Remember setting");
    await fetch(peerPath + "?revision=" + revision, { method: "DELETE" });
    await fetch("/api/v1/presence/peer", { method: "DELETE" });
    await ready("#capturePeers[hidden]");
    find("#captureForm [name=remember]").click();
    find("#captureForm [type=submit]").click();
    await ready("#top .captureButton.pending");
    const capture = await contact();
    if (
      capture?.profile.mode !== "inspect" ||
      capture.profile.components.join(",") !== "App,*Screen" ||
      capture.profile.statePaths.join(",") !== "Shop.count" ||
      capture.profile.excludeUrls.join(",") !== "/health" ||
      !capture.profile.enabled.includes("bodies") ||
      capture.profile.enabled.includes("stateValues")
    )
      throw Error("Invalid profile");
    Object.assign(agent, {
      applied: capture.revision,
      mode: "inspect",
      enabled: capture.profile.enabled,
    });
    if (await contact()) throw Error("Agent acknowledgement ignored");
    const active = await ready("#top .captureButton:not(.pending)");
    if (!active.textContent.includes("Inspect"))
      throw Error("Wrong recording mode");
    find("#dialog [data-action=close]").click();
    stage("editing a narrowed state tree");
    find("#rail [data-nav=state]").click();
    await liveTree("state", "test", "2", agent);
    (await ready('#livePreview [data-enable="statePaths"]')).click();
    const paths = await ready("#dialog[open] #captureForm [name=statePaths]");
    if (
      !paths.closest("details").open ||
      paths.value !== "Shop.count" ||
      document.activeElement !== paths ||
      !find("#captureForm [type=submit]").disabled
    )
      throw Error("State path shortcut must only focus the current filter");
    find("#dialog [data-action=close]").click();
    find("#rail [data-nav=overview]").click();
    await ready("#plot svg");
    stage("checking saved profiles and confirmation");
    find("#rail [data-action=settings]").click();
    find('#dialog [data-action="saved-recordings"]').click();
    const reset = await ready("#savedRecordings .savedRecording button");
    if (!find("#savedRecordings").textContent.includes("smoke.test"))
      throw Error("Missing saved recording profile");
    reset.click();
    if ((await contact()) || !find("#resetSaved"))
      throw Error("Profile reset needs confirmation");
    find("#resetSaved").click();
    await ready("#savedRecordings p");
    const restored = await contact();
    if (!restored || restored.profile !== null)
      throw Error("Forgotten profile not reset on the device");
    Object.assign(agent, {
      applied: restored.revision,
      mode: "light",
      enabled: ["network", "errors"],
    });
    if (await contact()) throw Error("Reset acknowledgement ignored");
    find("#dialog [data-action=close]").click();
    find("#rail [data-nav=timeline]").click();
    stage("waiting for network events");
    await ready("#rows [aria-rowcount='212']");
    if (find("#rail [data-nav=network], #rail [data-nav=errors]"))
      throw Error("Obsolete page");
    stage("filtering timeline");
    find("[data-event-kind=sample]").click();
    await ready("#rows [aria-rowcount='210']");
    const first = await ready("#rows tr[data-event]");
    if (find("#rows").querySelectorAll("tr").length > 40)
      throw Error("Unbounded list");
    stage("jumping to oldest request");
    first.dispatchEvent(
      new KeyboardEvent("keydown", { key: "End", bubbles: true }),
    );
    await ready('#rows [data-event="3"]');
    stage("hiding the current screen");
    find("#rail [data-action=settings]").click();
    toggle("timeline").click();
    if (location.hash !== "#overview" || !find("#dialog[open]"))
      throw Error("Unexpected inspector state");
    find("[data-action=show-all]").click();
    find("#dialog [data-action=close]").click();
    stage("opening history before selecting another live app");
    find("#rail [data-nav=sessions]").click();
    (await ready('#main [data-select="smoke"]')).click();
    await Promise.resolve();
    if (location.hash === "#sessions")
      throw Error("Session did not open: " + find("#toast").textContent);
    await ready('#top [data-action="follow"]');
    stage("opening the chosen live recording after a manual connection");
    await demoContact();
    find("#top [data-action=help]").click();
    find("#dialog [data-install=standalone]").click();
    (
      await ready(
        '#projectStatus [data-connection=record][data-session="setup-smoke"]',
      )
    ).click();
    await ready('#captureForm[data-session="setup-smoke"]');
    find("#dialog [data-action=close]").click();
    stage("opening live Redux before the first event");
    demoSession.id = "setup-empty";
    await demoContact();
    find("#top [data-action=help]").click();
    find("#dialog [data-install=standalone]").click();
    (
      await ready(
        '#projectStatus [data-connection=state][data-session="setup-empty"]',
      )
    ).click();
    await liveTree("state", "fresh-state", "2", demoAgent, demoSession);
    if (
      !find("#livePreview .liveTree").textContent.includes("fresh-state") ||
      !find("#livePreview .sliceHeader") ||
      find("#main .waiting") ||
      (await (await fetch("/api/v1/sessions")).json()).some(
        (row) => row.id === demoSession.id,
      )
    )
      throw Error("Live-only State requires no recording");
    for (const area of ["storage", "keychain", "keystore"]) {
      const root = area === "storage" ? "#rail" : "#main";
      find(root + " [data-nav=" + area + "]").click();
      // Native dialogs may have left this background CI window unfocused.
      window.dispatchEvent(new Event("focus"));
      const sample = '  {"id":"<live-only>"}\r\n\0  ';
      await liveTree(area, sample, "2", demoAgent, demoSession);
      if (find("#main .waiting"))
        throw Error("Live-only navigation lost in " + area);
      if (find("#livePreview [data-leaf]"))
        throw Error("Unexpected reveal control in " + area);
      if (
        find("#livePreview live-only") ||
        ![...document.querySelectorAll("#livePreview code")].some(
          (element) => element.textContent === sample,
        )
      )
        throw Error("Missing exact live-only value in " + area);
    }
    find("#rail [data-nav=debugger]").click();
    stage("checking debugger");
    await ready("#dbg-connect");
    // Check the webview capability without attaching to a device.
    try {
      await window.__TAURI_INTERNALS__.invoke("hermes", {
        session: 0,
        request: { op: "targets", port: 1 },
      });
    } catch (error) {
      if (String(error).includes("Choose a Metro port")) {
        document.title = "Pulse RN smoke passed";
        return;
      }
      throw error;
    }
    throw Error("Invalid debugger target accepted");
  }
  if (document.readyState !== "complete")
    window.addEventListener("load", () => run().catch(fail), {
      once: true,
    });
  else run().catch(fail);
})();
