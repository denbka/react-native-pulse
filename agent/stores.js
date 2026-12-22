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

module.exports = function stores(state, register, captureError) {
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
      return register(() => sub.unsubscribe());
    },
    form: (form) =>
      register(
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
      register(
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
    redux: (store) => (next) => (action) => {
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
    },
    zustand: (store, name = "setState") =>
      register(
        store.subscribe(
          safely((value, prev) => {
            state("Zustand", name, diff(prev, value));
          }),
        ),
      ),
    mobx: (spy) =>
      register(
        spy(
          safely((e) => {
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
      ),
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
      return register(() => subs.forEach((fn) => fn()));
    },
    jotai: (store, atom, name = atom.debugLabel || "atom") => {
      let prev = store.get(atom);
      return register(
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
