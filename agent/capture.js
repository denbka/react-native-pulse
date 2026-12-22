"use strict";

// Shared by the agent and the desktop form. Only data crosses the wire.
const modes = ["light", "inspect", "profile"];
const common = [
  "network",
  "httpOnly",
  "errors",
  "samples",
  "memory",
  "stateHistory",
  "storageHistory",
  "liveState",
  "liveStorage",
  "secureStorage",
];
const detail = ["renders", "thread", "bodies", "stateValues"];
const flags = [...common, ...detail, "sockets"];
function preset(mode) {
  return {
    mode,
    enabled: mode === "light" ? [...common] : [...common, ...detail],
    components: [],
    excludeUrls: [],
    statePaths: [],
  };
}

const profileKeys = Object.keys(preset("light"));
function valid(profile) {
  const list = (items) =>
    Array.isArray(items) &&
    items.length <= 32 &&
    items.every(
      (s) =>
        typeof s === "string" &&
        s.length <= 160 &&
        s &&
        s.trim() === s &&
        !/[,\x00-\x1f\x7f]/.test(s),
    );
  return (
    profile &&
    modes.includes(profile.mode) &&
    Object.keys(profile).every((key) => profileKeys.includes(key)) &&
    Array.isArray(profile.enabled) &&
    profile.enabled.length <= flags.length &&
    profile.enabled.every((key) => flags.includes(key)) &&
    new Set(profile.enabled).size === profile.enabled.length &&
    list(profile.components) &&
    list(profile.excludeUrls) &&
    list(profile.statePaths)
  );
}

// A star may occur at either end of a component name. No executable patterns.
function matches(name, pattern) {
  if (pattern === "*") return true;
  if (pattern.startsWith("*"))
    return pattern.endsWith("*")
      ? name.includes(pattern.slice(1, -1))
      : name.endsWith(pattern.slice(1));
  return pattern.endsWith("*")
    ? name.startsWith(pattern.slice(0, -1))
    : name === pattern;
}

function pathRule(paths, desktop = false) {
  if (paths == null) return;
  const rules = Array.isArray(paths)
    ? paths.map((s) => s.split("."))
    : Object.entries(paths).flatMap(([prefix, keys]) =>
        keys.map((key) => [...prefix.split("."), key]),
      );
  // Existing app rules always treat ** as a literal key.
  const choices = rules.map((parts) => {
    const subtree =
      desktop && parts.length > 1 && parts[parts.length - 1] === "**";
    return { parts: subtree ? parts.slice(0, -1) : parts, subtree };
  });
  return (path, leaf) =>
    choices.some(({ parts, subtree }) => {
      if (leaf && path.length < parts.length) return false;
      if (!subtree && path.length > parts.length) return false;
      return path.every(
        (s, i) =>
          (subtree && i >= parts.length) ||
          parts[i] === "*" ||
          (parts[i] === "#" ? /^\d+$/.test(s) : parts[i] === s),
      );
    });
}

function restrictions(options) {
  return flags.filter((key) => {
    if (key === "httpOnly") return options.httpOnly === true;
    if (key === "secureStorage" && options.dangerAccess === false) return true;
    if (
      key === "stateValues" &&
      (options.statePaths != null || options.allowStatePath)
    )
      return true;
    return options[key] === false;
  });
}

function resolve(options, profile) {
  const fallback = preset(options.mode || "light");
  const source = profile || fallback;
  const locked = restrictions(options);
  const config = {
    mode: source.mode,
    allowStatePath: undefined,
    allowStore: undefined,
  };
  for (const key of flags) {
    config[key] = locked.includes(key)
      ? key === "httpOnly"
      : !profile && typeof options[key] === "boolean"
        ? options[key]
        : source.enabled.includes(key);
  }
  if (!profile && options.samples === false && options.thread == null)
    config.thread = false;
  if (source.statePaths.length || !config.stateHistory)
    config.stateValues = false;
  const appPath = pathRule(options.statePaths);
  const selectedPath = source.statePaths.length
    ? pathRule(source.statePaths, true)
    : null;
  if (appPath || selectedPath)
    config.allowStore = (name) =>
      (!appPath || appPath([name])) && (!selectedPath || selectedPath([name]));
  if (appPath || selectedPath || options.allowStatePath)
    config.allowStatePath = (path, leaf = false) =>
      (!appPath || appPath(path, leaf)) &&
      (!selectedPath || selectedPath(path, leaf)) &&
      (leaf || !options.allowStatePath || options.allowStatePath(path));
  config.stateFiltered = !!selectedPath;
  // Only an app may grant access to additional slice names. Desktop paths
  // and a custom predicate can narrow the list, but never expand it.
  config.allowSliceName =
    options.reduxSliceNames === true && appPath
      ? (path, leaf = false) =>
          !appPath(path, leaf) &&
          (!selectedPath || selectedPath(path)) &&
          (leaf || !options.allowStatePath || options.allowStatePath(path))
      : undefined;
  const excluded = source.excludeUrls.map((s) => s.toLowerCase());
  config.ignoreURL = (url) =>
    !!options.ignoreURL?.(url) ||
    (excluded.length > 0 &&
      excluded.some((part) => url.toLowerCase().includes(part)));
  config.include = (name) =>
    (!options.include || options.include(name)) &&
    (!source.components.length ||
      source.components.some((s) => matches(name, s)));
  return config;
}

module.exports = { modes, flags, preset, valid, restrictions, resolve };
