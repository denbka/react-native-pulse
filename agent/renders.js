"use strict";

function displayName(fiber) {
  const type = fiber.type;
  return (
    type?.displayName ||
    type?.name ||
    type?.render?.displayName ||
    type?.render?.name ||
    type?.type?.displayName ||
    type?.type?.name
  );
}

function changes(prefix, a, b, out) {
  if (Object.is(a, b)) return;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") {
    out.push(prefix);
    return;
  }
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!Object.is(a[key], b[key]) || key in a !== key in b) {
      out.push(prefix + " · " + key.slice(0, 40));
      if (out.length >= 8) break;
    }
  }
}

function reasons(fiber) {
  const prev = fiber.alternate;
  const out = [];
  changes("Props", prev.memoizedProps, fiber.memoizedProps, out);
  if (fiber.tag === 1) {
    changes("State", prev.memoizedState, fiber.memoizedState, out);
  } else {
    let a = prev.memoizedState,
      b = fiber.memoizedState;
    for (let i = 1; a && b && i <= 100; i++, a = a.next, b = b.next) {
      if (b.queue && !Object.is(a.memoizedState, b.memoizedState))
        out.push("State · hook #" + i);
    }
  }
  let a = prev.dependencies?.firstContext,
    b = fiber.dependencies?.firstContext;
  for (let i = 0; a && b && i < 32; a = a.next, b = b.next, i++) {
    if (!Object.is(a.memoizedValue, b.memoizedValue)) {
      out.push("Context · " + (b.context?.displayName || "#" + (i + 1)));
    }
  }
  if (fiber.ref !== prev.ref) out.push("Ref");
  if (!out.length) {
    let parent = fiber.return;
    while (parent && !displayName(parent)) parent = parent.return;
    out.push(
      parent && parent.flags & 1
        ? "Parent · " + displayName(parent)
        : "Unknown",
    );
  }
  return out.slice(0, 12).map((x) => x.slice(0, 60));
}

// Inspect only plain data while profiling. Avoid getters, cycles and unbounded walks.
function sameValues(a, b, budget, depth = 0) {
  if (Object.is(a, b)) return true;
  if (depth >= 3 || !a || !b || typeof a !== "object" || typeof b !== "object")
    return false;
  const proto = Object.getPrototypeOf(a);
  if (
    (proto !== Object.prototype && proto !== Array.prototype) ||
    proto !== Object.getPrototypeOf(b)
  )
    return false;
  if (Array.isArray(a) && (a.length !== b.length || a.length > 32))
    return false;
  const keys = Object.keys(a);
  if ((budget.left -= keys.length) < 0 || keys.length !== Object.keys(b).length)
    return false;
  return keys.every((key) => {
    const left = Object.getOwnPropertyDescriptor(a, key),
      right = Object.getOwnPropertyDescriptor(b, key);
    return (
      left &&
      right &&
      "value" in left &&
      "value" in right &&
      sameValues(left.value, right.value, budget, depth + 1)
    );
  });
}
function profileDetail(fiber, ms) {
  let parent = fiber.return;
  while (parent && !displayName(parent)) parent = parent.return;
  let self = ms;
  if (self != null && fiber.child !== fiber.alternate?.child) {
    for (let child = fiber.child; child; child = child.sibling) {
      if (
        child.actualStartTime >= fiber.actualStartTime &&
        child.actualDuration > 0
      )
        self -= child.actualDuration;
    }
  }
  const refs = [];
  const old = fiber.alternate?.memoizedProps,
    next = fiber.memoizedProps;
  if (old && next) {
    const budget = { left: 48 };
    for (const key of Object.keys(next).slice(0, 32)) {
      const a = Object.getOwnPropertyDescriptor(old, key)?.value,
        b = Object.getOwnPropertyDescriptor(next, key)?.value;
      if (a === b) continue;
      if (typeof a === "function" && typeof b === "function")
        refs.push(key.slice(0, 38) + " · new function");
      else if (a && b && typeof a === "object" && sameValues(a, b, budget))
        refs.push(key.slice(0, 38) + " · same values");
      if (refs.length === 8) break;
    }
  }
  return {
    refs,
    parent: parent ? displayName(parent).slice(0, 60) : null,
    self_ms: self == null ? null : Math.max(0, self),
  };
}
module.exports = function observeRenders(emit, include, profile) {
  const hook = globalThis.__REACT_DEVTOOLS_GLOBAL_HOOK__;
  if (!hook || typeof hook.onCommitFiberRoot !== "function") return null;
  const original = hook.onCommitFiberRoot;
  const ids = new WeakMap();
  let instanceId = 0,
    commit = 0;
  function observe(root) {
    commit++;
    const pending = [root.current];
    while (pending.length) {
      const fiber = pending.pop();
      if (fiber.sibling) pending.push(fiber.sibling);
      // React may reuse a whole child list on bailout, including stale PerformedWork flags.
      if (fiber.child && fiber.child !== fiber.alternate?.child)
        pending.push(fiber.child);
      if (!(fiber.flags & 1) || ![0, 1, 11, 14, 15].includes(fiber.tag))
        continue;
      const name = displayName(fiber);
      if (!name || (include && !include(name))) continue;
      const prev = fiber.alternate;
      const instance =
        ids.get(fiber) || (prev && ids.get(prev)) || ++instanceId;
      ids.set(fiber, instance);
      const duration = fiber.actualDuration;
      const ms = duration >= 0 && fiber.actualStartTime >= 0 ? duration : null;
      let detail;
      if (profile && (profile === true || profile(name))) {
        try {
          detail = profileDetail(fiber, ms);
        } catch {}
      }
      emit({
        type: "render",
        name: name.slice(0, 60),
        instance,
        commit,
        phase: prev ? "update" : "mount",
        ms,
        detail,
        reasons: prev ? reasons(fiber) : [],
      });
    }
  }
  function wrapped(id, root, ...args) {
    const result = original.call(this, id, root, ...args);
    try {
      observe(root);
    } catch {
      /* An unsupported renderer must never break React. */
    }
    return result;
  }
  hook.onCommitFiberRoot = wrapped;
  return () => {
    if (hook.onCommitFiberRoot === wrapped) hook.onCommitFiberRoot = original;
  };
};
