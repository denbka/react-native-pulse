"use strict";
const { clean } = require("./privacy");
const safely =
  (fn) =>
  (...args) => {
    try {
      fn(...args);
    } catch {}
  };

function diff(a, b) {
  if (!a || !b || typeof a !== "object" || typeof b !== "object")
    return { from: a, to: b };
  const out = Object.create(null);
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!Object.is(a[k], b[k]) || k in a !== k in b)
      out[k] = { from: a[k], to: b[k] };
  }
  return out;
}

module.exports = function stores(state, register, captureError, preview) {
  function observe(name, read, unsubscribe) {
    const remove = preview(name, read);
    return register(() => {
      remove();
      unsubscribe?.();
    });
  }
  const reportRedux = safely((action, error) => {
    const type = action?.type || "dispatch";
    const detail = error?.message || (typeof error === "string" ? error : null);
    captureError?.(
      {
        message: detail ? type + " · " + detail : type,
        stack: error?.stack,
      },
      "Redux",
    );
  });
  const recordRedux = safely((action, before, store) => {
    if (
      captureError &&
      (action?.meta?.requestStatus === "rejected" ||
        action?.error === true ||
        action?.error instanceof Error)
    )
      reportRedux(action, action.error);
    state("Redux", action?.type || "dispatch", diff(before, store.getState()));
  });
  return {
    xstate: (actor) => {
      const sub = actor.subscribe(
        safely((snapshot) =>
          state("XState", "transition", {
            value: snapshot.value,
            context: snapshot.context,
          }),
        ),
      );
      return observe(
        "XState",
        () => {
          const { value, context } = actor.getSnapshot();
          return { value, context };
        },
        () => sub.unsubscribe(),
      );
    },
    form: (form) =>
      observe(
        "React Hook Form",
        () => form.getValues(),
        form.subscribe({
          formState: { values: true, errors: true, isDirty: true },
          callback: safely((e) =>
            state("React Hook Form", e.name || "change", {
              values: e.values,
              errors: Object.keys(e.errors || {}),
            }),
          ),
        }),
      ),
    apollo: (client, query, variables) =>
      observe(
        "Apollo",
        () => client.cache.readQuery({ query, variables }),
        client.cache.watch({
          query,
          variables,
          optimistic: true,
          callback: safely((diff) =>
            state("Apollo", "cache update", {
              result: diff.result,
              complete: diff.complete,
            }),
          ),
        }),
      ),
    redux: (store) => {
      preview("Redux", () => store.getState());
      return (next) => (action) => {
        const before = store.getState();
        let result;
        try {
          result = next(action);
        } catch (error) {
          reportRedux(action, error);
          throw error;
        }
        recordRedux(action, before, store);
        return result;
      };
    },
    zustand: (store, name = "setState") =>
      observe(
        "Zustand",
        () => store.getState(),
        store.subscribe(
          safely((value, prev) => {
            state("Zustand", name, diff(prev, value));
          }),
        ),
      ),
    mobx: (spy, read) => {
      let last;
      return observe(
        "MobX",
        read || (() => last?.deref?.() ?? {}),
        spy(
          safely((e) => {
            if (
              !read &&
              typeof WeakRef === "function" &&
              e.object &&
              typeof e.object === "object" &&
              ["update", "add", "delete"].includes(e.type)
            )
              last = new WeakRef(e.object);
            if (e.type === "action")
              state("MobX", e.name || "action", {
                arguments: clean(e.arguments),
              });
            if (
              e.type === "update" ||
              e.type === "add" ||
              e.type === "delete"
            ) {
              const name = String(e.name ?? e.index ?? e.type);
              state("MobX", e.type, {
                [name]: { from: e.oldValue, to: e.newValue },
              });
            }
          }),
        ),
      );
    },
    query: (client) => {
      const subs = [client.getQueryCache(), client.getMutationCache?.()]
        .filter(Boolean)
        .map((cache) =>
          cache.subscribe(
            safely((e) => {
              if (!["updated", "added", "removed"].includes(e.type)) return;
              const item = e.query || e.mutation;
              state(
                "TanStack Query",
                (e.query ? "query" : "mutation") +
                  "/" +
                  (e.action?.type || e.type),
                {
                  key: item.queryKey ?? item.options?.mutationKey,
                  status: item.state.status,
                  observers: item.getObserversCount?.(),
                  stale: item.isStale?.(),
                  failures:
                    item.state.fetchFailureCount ?? item.state.failureCount,
                  data: item.state.data,
                  error: item.state.error?.message,
                },
              );
            }),
          ),
        );
      return observe(
        "TanStack Query",
        () => ({
          queries: client
            .getQueryCache()
            .getAll()
            .slice(-256)
            .map((q) => ({ key: q.queryKey, state: q.state })),
          mutations: client
            .getMutationCache?.()
            .getAll()
            .slice(-256)
            .map((m) => ({ key: m.options?.mutationKey, state: m.state })),
        }),
        () => subs.forEach((fn) => fn()),
      );
    },
    jotai: (store, atom, name = atom.debugLabel || "atom") => {
      let prev = store.get(atom);
      return observe(
        "Jotai · " + name,
        () => ({ [name]: store.get(atom) }),
        store.sub(
          atom,
          safely(() => {
            const value = store.get(atom);
            state("Jotai", name, { [name]: { from: prev, to: value } });
            prev = value;
          }),
        ),
      );
    },
  };
};
