import { start, type Options } from "../agent";
import { configureStore } from "@reduxjs/toolkit";
import { createStore } from "zustand/vanilla";
import { spy } from "mobx";
import { QueryClient } from "@tanstack/query-core";
import { atom, createStore as createJotaiStore } from "jotai/vanilla";

// Compile-time alternatives for applications that need access limits.
export const restricted: Options = {
  appId: "example.cart",
  statePaths: ["Redux.cart.items.#.count"],
  dangerAccess: false,
  allowStatePath: (path) => !path.includes("billing"),
};
export const grouped: Options = {
  deviceId: {
    key: "pulse",
    store: { getString: () => undefined, set: () => {} },
  },
  reduxSliceNames: true,
  statePaths: { "Redux.cart": ["count"], "Cart.items.#": ["name"] },
};

// All adapters share the instance started in the development entry point.
export function checkAdapters(pulse = start()) {
  configureStore({
    reducer: (state = 0) => state,
    middleware: (def) => def().concat(pulse.redux),
  });
  // Redux 4 (RTK 1.x) passes a dispatch function that requires an action.
  type LegacyAction = { type: string };
  const dispatch = pulse.redux({ getState: () => 0 })(
    (action: LegacyAction) => action.type,
  );
  const type: string = dispatch({ type: "refresh" });
  void type;
  pulse.zustand(createStore(() => ({ count: 0 })));
  pulse.mobx(spy);
  pulse.query(new QueryClient());
  pulse.jotai(createJotaiStore(), atom(0), "count");
  pulse.use(({ metric }) => metric("Image cache", "Hits", 42));

  pulse.inspectState("Preferences", () => ({ theme: "dark" }));
  const settings = pulse.observeStorage(
    { getItemAsync: async (key: string) => key },
    { name: "Settings", area: "keychain" },
  );
  void settings.getItemAsync("theme");
  pulse.storage(
    {},
    {
      name: "Metadata",
      methods: [],
      previewEntries: () => ({ theme: "sample" }),
    },
  );
  const storage = { getItem: async (key: string) => key };
  pulse.persist({ key: "cart", storage });
  pulse.persist({ name: "session", storage });
  pulse.persist(storage, { name: "Preferences", keys: ["theme", "version"] });
  pulse.persist({}, { keys: async () => ["theme"], read: (key) => key });
  pulse.inspectStorage("Display", () => ({ theme: "sample" }));
  pulse.storage({}, { area: "secure", name: "TestStore" });
  pulse.storage(
    { getAllKeys: () => ["test"], getItem: (key: string) => key },
    { area: "secure", name: "App preferences", browse: true },
  );
}
