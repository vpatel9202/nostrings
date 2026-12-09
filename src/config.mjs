// Paths and user configuration. Everything lives under one directory so a user
// can inspect or delete it: NOSTRINGS_HOME, else ~/.nostrings.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { closest } from "./suggest.mjs";

export const VERSION = "0.7.0";

export function homeDir() {
  return process.env.NOSTRINGS_HOME || path.join(os.homedir(), ".nostrings");
}

export const paths = {
  get home() {
    return homeDir();
  },
  get config() {
    return path.join(homeDir(), "config.json");
  },
  get log() {
    return path.join(homeDir(), "actions.log");
  },
  get bin() {
    return path.join(homeDir(), "bin");
  },
  get shots() {
    return path.join(homeDir(), "screenshots");
  },
  get socket() {
    return process.platform === "win32"
      ? `\\\\.\\pipe\\nostrings-${os.userInfo().username}`
      : path.join(homeDir(), "daemon.sock");
  },
};

export const DEFAULTS = {
  // ask: native dialog on first use of each app. allowlist: only apps in `allow`.
  // allow-all: no prompts, except for ask-first apps (terminals, System
  // Settings, password managers, ...), which always ask unless on `allow`.
  // Nothing is blocked outright.
  approval: "ask",
  allow: [],
  deny: [],
  // More apps (bundle ids, packages) that always ask, on top of the defaults.
  askFirst: [],
  // background: input reaches apps without focusing them (falls back to
  // foreground when the app or macOS can't take it). foreground: always front.
  input: "background",
  // Apps that need foreground input, by name or bundle id.
  foregroundApps: [],
  // Draw the agent cursor where actions land.
  cursor: true,
  // Pause after each action so the app can update before the next one.
  settleMs: 80,
  // After a click, typeText or setValue, say so when the window reads the
  // same as at the last read (the input may have been dropped).
  effectCheck: true,
  screenshot: { maxLongSide: 1568, maxPixels: 1_150_000, format: "png", quality: 80 },
  // A read of more elements than outlineAbove prints an outline instead.
  ax: { maxNodes: 800, searchMaxNodes: 10_000, maxDepth: 40, maxTextLength: 160, outlineAbove: 250 },
  log: { enabled: true, text: false },
  // A run trace per session under ~/.nostrings/traces (see trace.mjs);
  // keep: how many trace folders to keep (0: all).
  trace: { enabled: false, keep: 20 },
  daemon: { idleMinutes: 60 },
  timeoutMs: 120_000,
  // An action in an app holds it for this session until this many seconds
  // after its last action, so another session's actions there are refused
  // (app_in_use). 0 turns this off.
  leaseSeconds: 60,
  // strict: on macOS, scripts run only inside the Seatbelt sandbox.
  // best-effort: run with whatever isolation this host allows, and warn.
  isolation: "strict",
};

function merge(base, extra) {
  const out = { ...base };
  for (const [key, value] of Object.entries(extra ?? {})) {
    out[key] =
      value && typeof value === "object" && !Array.isArray(value) && base[key] && typeof base[key] === "object"
        ? merge(base[key], value)
        : value;
  }
  return out;
}

// setTimeout fires after 1 ms above this, so it is the limit everywhere.
export const MAX_TIMEOUT_MS = 2147483647;

export function parseTimeoutMs(value) {
  const n = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (Number.isInteger(n) && n >= 1 && n <= MAX_TIMEOUT_MS) return n;
  throw new Error(`time limit must be a whole number of ms, 1 to ${MAX_TIMEOUT_MS} (got ${JSON.stringify(value)})`);
}

export function readUserConfig() {
  try {
    return JSON.parse(fs.readFileSync(paths.config, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw new Error(`Cannot read ${paths.config}: ${error.message}`);
  }
}

// Settings with no default value: unset means the built-in behavior.
// hidden: Android 14+ apps run on a private screen. phone: the phone's own.
// secrets: values app.typeSecret() can type by name (see secretErrors).
const OPTIONAL = { androidScreen: "string", androidSettleMs: "number", secrets: "object" };
// Settings that take one of a few words. Anything else is an error, since
// the code compares exactly and a typo would quietly pick the default.
const CHOICES = {
  approval: ["ask", "allowlist", "allow-all"],
  isolation: ["strict", "best-effort"],
  input: ["background", "foreground"],
  "screenshot.format": ["png", "jpeg"],
  androidScreen: ["hidden", "phone"],
};

// Numbers with a tighter range than "0 or more".
const RANGES = { timeoutMs: [1, MAX_TIMEOUT_MS], leaseSeconds: [0, 86_400], "screenshot.quality": [0, 100], "trace.keep": [0, 100_000] };

const kind = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : typeof v);

// Unknown keys in a user config, with a hint for each: ["ax.maxnodes (did
// you mean ax.maxNodes?)"]. They are warnings, not errors, so a key from
// another nostrings version does not stop every session.
export function unknownConfigKeys(user = readUserConfig()) {
  const out = [];
  const walk = (obj, base, prefix) => {
    if (kind(obj) !== "object") return;
    const known = Object.keys(base);
    for (const key of Object.keys(obj)) {
      const name = prefix + key;
      if (Object.hasOwn(base, key)) {
        if (kind(base[key]) === "object") walk(obj[key], base[key], `${name}.`);
        continue;
      }
      const guess = closest(key, known);
      out.push(guess ? `${name} (did you mean ${prefix}${guess}?)` : name);
    }
  };
  walk(user, { ...DEFAULTS, ...OPTIONAL }, "");
  return out;
}

// Errors in a merged config: a known key with the wrong type, or a word
// setting outside its choices. Unknown keys are left to unknownConfigKeys.
function configErrors(config) {
  const errors = [];
  const check = (value, base, name) => {
    if (value === undefined) return;
    const want = kind(base);
    if (kind(value) !== want) {
      errors.push(`${name} must be ${want === "array" ? "a list" : want === "object" ? "an object" : `a ${want}`} (got ${JSON.stringify(value)})`);
      return;
    }
    if (want === "object") {
      for (const key of Object.keys(base)) check(value[key], base[key], `${name}.${key}`);
      return;
    }
    const range = RANGES[name];
    if (want === "number" && !range && !(Number.isFinite(value) && value >= 0)) errors.push(`${name} must be a number 0 or more (got ${JSON.stringify(value)})`);
    if (want === "array" && !value.every((e) => typeof e === "string")) errors.push(`${name} must be a list of app names or bundle ids (strings)`);
    const whole = name === "timeoutMs" || name === "leaseSeconds";
    if (range && !((whole ? Number.isInteger(value) : Number.isFinite(value)) && value >= range[0] && value <= range[1])) errors.push(`${name} must be a ${whole ? "whole " : ""}number from ${range[0]} to ${range[1]} (got ${JSON.stringify(value)})`);
    const choices = CHOICES[name];
    if (choices && !choices.includes(value)) errors.push(`${name} must be ${choices.slice(0, -1).join(", ")}${choices.length > 2 ? "," : ""} or ${choices.at(-1)} (got ${JSON.stringify(value)})`);
  };
  for (const key of Object.keys(DEFAULTS)) check(config[key], DEFAULTS[key], key);
  for (const [key, type] of Object.entries(OPTIONAL)) {
    const value = config[key];
    if (value == null) continue;
    if (key === "secrets") {
      errors.push(...secretErrors(value));
      continue;
    }
    if (typeof value !== type || (type === "number" && !(Number.isFinite(value) && value >= 0))) errors.push(`${key} must be a ${type === "number" ? "number 0 or more" : type} (got ${JSON.stringify(value)})`);
    else if (CHOICES[key] && !CHOICES[key].includes(value)) errors.push(`${key} must be ${CHOICES[key].join(" or ")} (got ${JSON.stringify(value)})`);
  }
  return errors;
}

// A secret's name, its env variable, and its Keychain service and account.
export const SECRET_NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const SECRET_KEYS = new Set(["env", "keychain", "apps", "anyField"]);

// `secrets`: {name: {env: "VAR" | keychain: {service, account?}, apps: [...],
// anyField?: true}}. The value never appears here: only where to read it.
function secretErrors(secrets) {
  if (kind(secrets) !== "object") return [`secrets must be an object of named secrets (got ${JSON.stringify(secrets)})`];
  const errors = [];
  for (const [name, entry] of Object.entries(secrets)) {
    const where = `secrets.${name}`;
    if (!SECRET_NAME.test(name)) errors.push(`${where}: a secret name is letters, digits, ".", "_" or "-", up to 64 characters`);
    if (kind(entry) !== "object") {
      errors.push(`${where} must be an object like {"env": "MY_TOKEN", "apps": ["com.example.app"]}`);
      continue;
    }
    for (const key of Object.keys(entry)) if (!SECRET_KEYS.has(key)) errors.push(`${where}.${key} is not a secret setting (env, keychain, apps, anyField)`);
    const sources = ["env", "keychain"].filter((k) => entry[k] != null);
    if (sources.length !== 1) errors.push(`${where} needs exactly one of env or keychain`);
    if (entry.env != null && !(typeof entry.env === "string" && ENV_NAME.test(entry.env))) errors.push(`${where}.env must be an environment variable name`);
    if (entry.keychain != null) {
      const k = entry.keychain;
      const ok = (v) => typeof v === "string" && v.length > 0 && v.length <= 255;
      if (!(kind(k) === "object" && ok(k.service) && (k.account == null || ok(k.account)) && Object.keys(k).every((x) => x === "service" || x === "account"))) {
        errors.push(`${where}.keychain must be {"service": "...", "account": "..."} (account optional)`);
      }
    }
    if (!(Array.isArray(entry.apps) && entry.apps.length > 0 && entry.apps.every((a) => typeof a === "string" && a.length > 0 && a.length <= 255))) {
      errors.push(`${where}.apps must list the bundle ids or Android packages it may be typed into`);
    }
    if (entry.anyField != null && typeof entry.anyField !== "boolean") errors.push(`${where}.anyField must be true or false`);
  }
  return errors;
}

export function loadConfig() {
  const user = readUserConfig();
  if (kind(user) !== "object") throw new Error(`${paths.config} must hold a JSON object (got ${kind(user)})`);
  const env = process.env.NOSTRINGS_APPROVAL;
  if (env && !CHOICES.approval.includes(env)) throw new Error(`NOSTRINGS_APPROVAL must be ask, allowlist, or allow-all (got ${JSON.stringify(env)})`);
  const traceEnv = process.env.NOSTRINGS_TRACE;
  if (traceEnv && !["0", "1", "true", "false"].includes(traceEnv)) throw new Error(`NOSTRINGS_TRACE must be 1, 0, true or false (got ${JSON.stringify(traceEnv)})`);
  const config = merge(DEFAULTS, user);
  if (env) config.approval = env;
  if (traceEnv && kind(config.trace) === "object") config.trace = { ...config.trace, enabled: traceEnv === "1" || traceEnv === "true" };
  const errors = configErrors(config);
  if (errors.length === 1) throw new Error(`${paths.config}: ${errors[0]}`);
  if (errors.length) throw new Error(`${paths.config}:\n- ${errors.join("\n- ")}`);
  return config;
}

export function writeUserConfig(update) {
  fs.mkdirSync(homeDir(), { recursive: true, mode: 0o700 });
  const next = { ...readUserConfig(), ...update };
  fs.writeFileSync(paths.config, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  return next;
}
