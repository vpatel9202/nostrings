// The privileged side of a session. One Broker per runner process: it holds
// the real backends (and so the session's approvals), the action log, saved
// scripts, OCR, screenshots on disk, help text and config, and forwards what
// the runner asks for after checking it.
//
// Everything from the runner is treated as hostile: a cell can take over the
// runner process (node:vm is not a boundary), so the runner's messages may be
// forged. The broker
//   - accepts only known methods per target, with params it rewrites where
//     they reach approval dialogs (prompt text comes from fixed tables or
//     from what the backend resolves, never from the runner);
//   - attributes every request to the cell it is running itself, refuses
//     requests between cells, and after a stop (Escape, a timeout, the user
//     switching away, a device server exiting) refuses every request until
//     the next cell;
//   - writes the action log (and, when on, the run trace) from the requests
//     it forwards, after taking secrets out;
//   - writes files only for its own reasons (screenshots in file mode, saved
//     scripts with validated names).
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { createBackend, createDeviceBackend } from "./backends/index.mjs";
import { ACTING as DEVICE_ACTING } from "./backends/android.mjs";
import { loadConfig, paths, SECRET_NAME, unknownConfigKeys } from "./config.mjs";
import { listScripts, readScript, saveScript, scriptsDir, SCRIPT_NAME } from "./scripts.mjs";
import { LOG_LIMIT, scriptLogData } from "./api.mjs";
import { promptOpen } from "./approval.mjs";
import { Leases } from "./leases.mjs";
import { browserPath, CdpConnection, DOM_OPS, findEndpoint, MAX_DOM_TEXT, MAX_ELEMENTS, MAX_SELECTOR, portOwnedBy, runDomOp } from "./cdp.mjs";
import { MAX_CODE, MAX_PARAM_TEXT, MAX_TEXT, resultSummary, Trace } from "./trace.mjs";

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));

// Methods the runner may send to the macOS helper: its dispatch table minus
// `hello`, which names the client in approval dialogs and is the broker's own.
export const HOST_METHODS = new Set([
  "ping", "permissions", "listApps", "resolveApp", "launch", "activate", "isActive", "windows", "otherSpaceWindows",
  "axTree", "menus", "menuPress", "menuShortcut", "selectMenuItem", "windowAction", "appAction", "hover", "gesture",
  "displays", "approveSurface", "elementAtPoint", "allWindows", "screenCapture", "menuExtras", "systemKeys", "clipboard",
  "pasteStash", "open", "dropFiles", "hitTest", "elementFrame", "performAction", "actionNames", "setValue", "selectText",
  "focusElement", "keys", "type", "insertText", "click", "cursor", "makeKey", "move", "scroll", "drag", "screenshot",
  "forget", "_bringForward",
]);

// Android: any plain method name the server knows (the backend gates every
// one that is not read-only), but not `hello` and not the `_` debug methods,
// which are ungated. `_push`, `_appFunctions` and `_callAppFunction` are the
// broker's own (run over adb on this computer; each asks first).
const DEVICE_METHOD = /^[a-z][A-Za-z]{1,40}$/;
const NOSTRINGS_METHODS = new Set(["ocr", "saveScript", "scriptRun", "scriptLog", "dom"]);

// Surfaces the scripting layer asks for by key. The dialog text is here,
// not in the request.
export const SURFACES = {
  "macos:notifications": { name: "your notifications", reason: "Notifications can show messages and one-time codes." },
};

// app.typeSecret: the methods a secret can go to, per target. The runner
// sends {secret: name}; the broker puts the value in and the backend checks
// where it lands (a password field of a listed app).
const SECRET_METHODS = { host: new Set(["type", "insertText"]), device: new Set(["type"]) };
// Shorter values would also be scrubbed out of every reply (a 2-letter
// secret matches half the words on screen).
// The scrubber is also an oracle: a script can type a guess into a field and
// see whether it comes back scrubbed. Eight characters keeps that from
// being a quick search; SECURITY.md says low-entropy secrets are not protected.
const MIN_SECRET_LENGTH = 8;
const MAX_SECRET_LENGTH = 4096;
const SECURITY = "/usr/bin/security";

// Reads, not logged (as before the split).
const QUIET = new Set([
  "ping", "permissions", "listApps", "resolveApp", "resolveIntent", "isActive", "windows", "otherSpaceWindows", "axTree",
  "menus", "displays", "elementFrame", "hitTest", "actionNames", "cursor", "forget", "screenshot", "allWindows",
  "menuExtras", "elementAtPoint", "inspect", "waitEvent", "waitQuiet", "move", "makeKey", "approveSurface",
]);

const SYSTEM_KEYS = { screenCapture: "macos:screen", allWindows: "macos:screen", elementAtPoint: "macos:screen", menuExtras: "macos:system", systemKeys: "macos:system", clipboard: "macos:clipboard", dropFiles: "macos:files" };

const SERIAL = /^[A-Za-z0-9._:\-[\]%@]{1,128}$/;
const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9.\-_]{0,254}$/;
const LANGUAGE = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,3}$/;
const MAX_DEVICES = 16;
// Captures kept per cell, for out.image and OCR by reference: a few shown
// ones, a few silent ones, and a cap on their total size.
const MAX_IMAGES = 16;
const MAX_SHOWN = 8;
const MAX_IMAGE_BYTES = 64 * 1024 * 1024;
// Requests a cell may have waiting; the broker runs one at a time.
const MAX_QUEUE = 64;
const KILL_GRACE_MS = 1000;

// Errors after which a request did nothing in the app: a lease taken for
// it is given back.
const NOTHING_DONE = new Set(["denied", "not_allowed", "needs_approval", "bad_request", "cancelled", "not_found", "not_running", "busy"]);

// Methods that only read: allowed while an approval dialog is open.
let readsCache;
function isRead(method) {
  readsCache ??= new Set([...QUIET].filter((m) => !["move", "makeKey", "approveSurface"].includes(m)));
  return readsCache.has(method);
}

// Helper methods whose approval is that of the app named by `pid` (the
// helper's gate looks the app up from the pid). Passing one is what lets
// `_bringForward` run `open -b` for that app; surface methods such as
// allWindows are approved under their own key and do not count.
const PID_GATED = new Set([
  "activate", "isActive", "windows", "otherSpaceWindows", "axTree", "menus", "menuPress", "menuShortcut", "selectMenuItem",
  "windowAction", "appAction", "hover", "gesture", "pasteStash", "hitTest", "elementFrame", "performAction", "actionNames",
  "setValue", "selectText", "focusElement", "keys", "type", "insertText", "click", "makeKey", "move", "scroll", "drag", "screenshot",
]);

// Numbers in requests: finite and of sane size; timing and repeat params
// are clamped.
const MAX_NUMBER = 1e7;
const CLAMPS = { count: 3, clickCount: 3, holdMs: 10_000, ms: 10_000, duration: 10_000, durationMs: 10_000, timeout: 60_000, steps: 200, quiet: 10_000, max: 60_000 };

export function checkParams(params, depth = 0, maxNumber = MAX_NUMBER) {
  if (depth > 8) throw coded("Refused: params nest too deep", "bad_request");
  if (Array.isArray(params)) {
    if (params.length > 10_000) throw coded("Refused: too many items in a param", "bad_request");
    return params.map((v) => checkParams(v, depth + 1, maxNumber));
  }
  if (typeof params === "number") {
    if (!Number.isFinite(params) || Math.abs(params) > maxNumber) throw coded("Refused: a number in the request is out of range", "bad_request");
    return params;
  }
  if (!isPlainObject(params)) return params;
  const out = {};
  for (const [key, value] of Object.entries(params)) {
    // JSON.parse makes `__proto__` an own key; assigning it would set out's prototype.
    if (key === "__proto__") throw coded("Refused: a param is named __proto__", "bad_request");
    let v = checkParams(value, depth + 1, maxNumber);
    if (depth === 0 && typeof v === "number" && Object.hasOwn(CLAMPS, key)) {
      if (v < 0) throw coded(`Refused: ${key} cannot be negative`, "bad_request");
      v = Math.min(v, CLAMPS[key]);
    }
    out[key] = v;
  }
  return out;
}

// macOS input requests that send events; without mode "background" they go
// to the system at a screen point (pointer ones move the real cursor).
const HOST_INPUT = new Set(["click", "scroll", "drag", "hover", "gesture", "keys", "type", "insertText"]);

// The route for the action log. The helper names background and
// accessibility routes; foreground input reports none, so it is named here.
export function routeOf(result, method, params) {
  const route = isPlainObject(result) && typeof result.route === "string" ? result.route.slice(0, 100) : null;
  if (route) return { route: result.focusRestored ? `${route} (focus restored)` : route };
  if (HOST_INPUT.has(method) && params?.mode !== "background") return { route: "foreground" };
  return {};
}

function coded(message, code) {
  return Object.assign(new Error(message), { code });
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// A compact, redacted copy of a request's params for the action log.
// Methods whose string params carry typed or pasted text.
const TEXT_METHODS = new Set(["type", "insertText", "setValue", "pasteStash", "systemKeys", "clipboard"]);

export function summarize(method, params, logText) {
  const out = {};
  // app.typeSecret: the secret's name only, never its text or length.
  if (typeof params?.secret === "string") return { secret: params.secret.slice(0, 64) };
  for (const [key, value] of Object.entries(params ?? {})) {
    if (key === "pid" || key === "data" || key === "screen" || key === "mode" || key === "windowId") continue;
    const isText = typeof value === "string" && (key === "text" || key === "value" || (TEXT_METHODS.has(method) && key !== "op"));
    if (isText) {
      if (logText) out[key] = value;
      else out[key === "text" || key === "value" ? "length" : `${key}Length`] = value.length;
      continue;
    }
    if (key === "files" && Array.isArray(value)) {
      out.files = value.length;
      continue;
    }
    if (typeof value === "number" || typeof value === "boolean") out[key] = value;
    else if (typeof value === "string") out[key] = value.length > 300 ? `${value.slice(0, 300)}…` : value;
    else if (value != null) {
      const json = JSON.stringify(value);
      if (json && json.length <= 300) out[key] = value;
      else out[key] = Array.isArray(value) ? `[${value.length} items]` : "[object]";
    }
  }
  return out;
}

export class Broker {
  #runner;
  #client;
  #imageMode;
  #host;
  #devices = new Map();
  #createDevice;
  #cell = null; // {id, title, stopped, images, notes, done}
  #configWarning = null; // the unknown-keys warning last shown, shown again only if it changes
  #nextCell = 1;
  #chain = Promise.resolve();
  #closed = false;
  #pidBundle = new Map(); // macOS pid -> bundle id, from results the helper returned
  #authorizedPids = new Set(); // pids a gated request passed the helper's approval for
  #secrets = new Map(); // secret value -> name, for every secret this session has read
  #readKeychain;
  #onExit;
  #trace = null; // this session's run trace, made at the first cell with trace.enabled
  #traceNote; // a line about the trace the agent has not seen yet (false once a failure was shown)

  #openBundle;
  #leases;
  #leaseSecondsOverride = null;
  #pidLooked = new Map(); // pid -> when the lease check last looked it up in listApps
  #devtools; // how app.dom finds, checks and connects to a DevTools port (tests swap it)
  #cdp = new Map(); // pid -> {port, conn}: one DevTools connection per app, kept for the session

  constructor({ runner, client = "An agent", imageMode = "inline", host, createDevice = (options) => createDeviceBackend(options), onExit, openBundle, readKeychain, leases, devtools, leaseSeconds } = {}) {
    // A host-side override of the leaseSeconds setting. 0 is for a session
    // that must never block others (the bench harness's own oracle); it also
    // stops this session checking other sessions' leases.
    if (leaseSeconds !== undefined && !(Number.isInteger(leaseSeconds) && leaseSeconds >= 0 && leaseSeconds <= 86_400)) throw new TypeError("leaseSeconds must be a whole number from 0 to 86400");
    this.#leaseSecondsOverride = leaseSeconds ?? null;
    this.#devtools = { find: findEndpoint, owns: portOwnedBy, browserPath, connect: (port, wsPath, options) => CdpConnection.connect(port, wsPath, options), run: runDomOp, ...devtools };
    this.#leases = leases ?? new Leases({ client });
    this.#readKeychain = readKeychain ?? readKeychainItem;
    this.#openBundle = openBundle ?? ((bundleId) => execFileAsync("/usr/bin/open", ["-b", bundleId], { timeout: 20_000 }));
    this.#runner = runner;
    this.#client = client;
    this.#imageMode = imageMode;
    this.#createDevice = createDevice;
    this.#onExit = onExit;
    this.isolation = runner.isolation;
    this.#host = host ?? createBackend({ client });
    this.#host.on?.("escape", () => this.#stop("Stopped: the user pressed Escape. Do not continue GUI actions until the user asks.", "escape"));
    runner.lines.on("message", (message) => this.#onMessage(message));
    runner.lines.on("overflow", () => this.#fail("The script runner sent a line over the size limit; it was stopped."));
    runner.child.on("exit", (code, signal) => this.#exited(code, signal));
    this.#send({ op: "init", platform: this.#host.platform ?? null, help: this.#helpText(), scriptsDir: scriptsDir() });
  }

  get closed() {
    return this.#closed;
  }

  #helpText() {
    try {
      return fs.readFileSync(path.join(here, "..", "docs", "api.md"), "utf8");
    } catch {
      return "The API reference (docs/api.md) is missing from this install.";
    }
  }

  #send(message) {
    if (this.#closed) return;
    try {
      this.#runner.child.stdin.write(`${JSON.stringify(message)}\n`);
    } catch {
      // The runner is gone; exit handling reports it.
    }
  }

  #log(entry) {
    const config = this.#cell?.config ?? safeConfig();
    if (!config?.log?.enabled) return;
    try {
      fs.mkdirSync(paths.home, { recursive: true, mode: 0o700 });
      // Fixed fields last: nothing in `entry` can overwrite them.
      const line = this.#scrub({ ...entry, ts: new Date().toISOString(), client: this.#client, step: this.#cell?.title ?? undefined });
      fs.appendFileSync(paths.log, `${JSON.stringify(line)}\n`, { mode: 0o600 });
    } catch {
      // Logging must never break an action.
    }
  }

  // Runs one cell (already rewritten by transform.mjs) and returns
  // {ok, content}. Cells run one at a time.
  // `source` is the cell as the agent wrote it, for the run trace.
  eval(code, { title, source } = {}) {
    const run = this.#chain.then(() => this.#eval(code, title, source ?? code));
    this.#chain = run.catch(() => {});
    return run;
  }

  async #eval(code, title, source) {
    if (this.#closed) return { ok: false, content: [{ type: "text", text: this.#exitText ?? "The session process exited; bindings were lost." }] };
    let config;
    try {
      config = loadConfig();
      if (this.#leaseSecondsOverride != null) config.leaseSeconds = this.#leaseSecondsOverride;
    } catch (error) {
      return { ok: false, content: [{ type: "text", text: error.message }] };
    }
    let warning = null;
    try {
      const unknown = unknownConfigKeys();
      warning = unknown.length ? `nostrings warning: ${paths.config} has unknown setting${unknown.length > 1 ? "s" : ""}, ignored: ${unknown.join(", ")}.` : null;
    } catch {}
    const showWarning = warning !== this.#configWarning ? warning : null;
    const id = this.#nextCell++;
    let resolveDone;
    const done = new Promise((resolve) => (resolveDone = resolve));
    const trace = this.#traceFor(config);
    this.#cell = { id, title: title || null, config, trace, started: Date.now(), traceImages: [], tracedRefs: new Map(), stopped: null, images: new Map(), imageBytes: 0, dropped: 0, nextImage: 1, notes: [], queue: [], pumping: false, resolve: resolveDone };
    // Scrub, then cut: a cut through a secret would leave part of it.
    trace?.write({ type: "cell", cell: id, ...(title ? { title: capText(this.#scrub(String(title)), 300) } : {}), code: capText(this.#scrub(String(source ?? "")), MAX_CODE) });
    // The runner gets the settings the script layer reads, not the approval
    // lists or mode.
    const { approval, allow, deny, askFirst, daemon, secrets, trace: _trace, ...forRunner } = config;
    this.#send({ op: "eval", id, code, config: forRunner, scripts: this.#scriptSnapshot() });
    const reply = await done;
    const cell = this.#cell;
    this.#cell = null;
    const result = reply.raw ?? this.#result(reply, cell, warning, showWarning);
    if (this.#traceNote) {
      result.content.unshift({ type: "text", text: this.#traceNote });
      this.#traceNote = false;
    }
    if (trace) {
      const text = result.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
      trace.write({ type: "result", cell: id, ok: result.ok, ms: Date.now() - cell.started, text: capText(this.#scrub(text), MAX_TEXT), ...(cell.traceImages.length ? { images: cell.traceImages } : {}) });
      const broken = trace.takeWarning();
      if (broken) result.content.unshift({ type: "text", text: broken });
    }
    return result;
  }

  #result(reply, cell, warning, showWarning) {
    const content = this.#finish(reply.content, cell);
    this.#configWarning = warning;
    if (showWarning) content.unshift({ type: "text", text: showWarning });
    if (cell.stopped) {
      // Whatever the runner says, a stopped call failed, and says why.
      const last = content.at(-1);
      if (!(last?.type === "text" && last.text.endsWith(cell.stopped))) {
        if (last?.type === "text") last.text += `\n${cell.stopped}`;
        else content.push({ type: "text", text: cell.stopped });
      }
      return { ok: false, content };
    }
    return { ok: reply.ok && !cell.notes.length, content };
  }

  // The session's trace when this cell's config turns tracing on (one folder
  // for the whole session); null for a cell with it off.
  #traceFor(config) {
    if (!config.trace?.enabled) return null;
    if (!this.#trace) {
      try {
        this.#trace = new Trace({ client: this.#client, platform: this.#host.platform ?? null, keep: config.trace.keep });
        this.#traceNote = `nostrings note: this session's run trace is in ${this.#trace.dir} (\`nostrings trace\` makes a page of it).`;
      } catch (error) {
        // Tell the agent once; try again at the next cell.
        this.#traceNote ??= `nostrings warning: could not start the run trace (${error.message}).`;
        return null;
      }
    }
    return this.#trace;
  }

  #scriptSnapshot() {
    try {
      return listScripts().map(({ name, description }) => ({ name, description, source: readScript(name) }));
    } catch {
      return [];
    }
  }

  // Validates the runner's content and turns image references into images
  // (or files, for the CLI).
  #finish(content, cell) {
    const out = [];
    const pushText = (text) => {
      if (text === "") return;
      const last = out.at(-1);
      if (last?.type === "text") last.text += `\n${text}`;
      else out.push({ type: "text", text });
    };
    for (const item of Array.isArray(content) ? content.slice(0, 2000) : []) {
      if (!isPlainObject(item)) continue;
      if (item.type === "text" && typeof item.text === "string") pushText(item.text);
      else if (item.type === "image" && typeof item.ref === "string") {
        const image = cell.images.get(item.ref);
        if (!image) continue;
        if (cell.trace && !cell.tracedRefs.has(item.ref)) {
          // One file per image, however many times the result names it.
          const traced = cell.trace.saveImage(image, cell.id);
          cell.tracedRefs.set(item.ref, traced);
          if (traced) cell.traceImages.push(traced);
        }
        if (this.#imageMode === "file") pushText(this.#saveImage(image, String(item.label ?? "")));
        else out.push({ type: "image", mimeType: image.mimeType, data: image.data });
      }
    }
    if (cell.dropped) pushText(`(${cell.dropped} earlier image${cell.dropped === 1 ? "" : "s"} from this call not shown: over the per-call limit)`);
    for (const note of cell.notes) pushText(note);
    return out;
  }

  #saveImage(image, label) {
    try {
      fs.mkdirSync(paths.shots, { recursive: true, mode: 0o700 });
      const ext = image.mimeType === "image/jpeg" ? "jpg" : "png";
      const safe = label.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80) || "image";
      const file = path.join(paths.shots, `${new Date().toISOString().replace(/[:.]/g, "-")}-${safe}.${ext}`);
      fs.writeFileSync(file, Buffer.from(image.data, "base64"), { mode: 0o600 });
      return `Image saved: ${file}`;
    } catch (error) {
      return `Could not save the image: ${error.message}`;
    }
  }

  // Stops the running cell: the runner is told, and the broker refuses its
  // requests until the next cell.
  abort(reason) {
    this.#stop(reason, "timeout");
  }

  // `by` says who stopped it: "escape", "timeout", "device", or "runner"
  // (whose reason is the runner's own text, capped and logged as such).
  #stop(reason, by = "host") {
    const cell = this.#cell;
    if (!cell || cell.stopped) return;
    const text = String(reason).slice(0, by === "runner" ? 300 : 500);
    cell.stopped = by === "runner" && !text.startsWith("Stopped") ? `Stopped: ${text}` : text;
    this.#log({ action: "stopped", by, reason: cell.stopped });
    cell.trace?.write({ type: "stop", cell: cell.id, by, reason: this.#scrub(cell.stopped) });
    this.#send({ op: "abort", reason: cell.stopped });
    // Requests already queued here are refused as they come up; the helper
    // drops what it still has queued or running for this session.
    try {
      this.#host.cancel?.();
    } catch {
      // best effort
    }
  }

  #onMessage(message) {
    if (!isPlainObject(message)) return;
    switch (message.op) {
      case "call":
        this.#onCall(message);
        return;
      case "show":
        // out.image fired: keep that capture for the result.
        if (this.#cell && typeof message.ref === "string") {
          const image = this.#cell.images.get(message.ref);
          if (image && !image.shown) {
            image.shown = true;
            this.#trimImages(this.#cell, message.ref);
          }
        }
        return;
      case "stop":
        if (typeof message.reason === "string") this.#stop(message.reason, "runner");
        return;
      case "done":
        if (this.#cell && message.id === this.#cell.id) this.#cell.resolve({ ok: message.ok === true, content: this.#scrub(message.content) });
        return;
      default:
      // Anything else (a second ready, junk a cell printed) is ignored.
    }
  }

  #reply(rid, body) {
    this.#send({ op: "reply", rid, ...this.#scrub(body) });
  }

  // Every secret this session has read, taken out of what goes back to the
  // runner (and so to the model): tree values, OCR text, clipboard reads,
  // error messages. Screenshots are pictures and are not changed, which is
  // why secrets go only into password fields unless a secret says anyField.
  #scrub(value, depth = 0) {
    if (this.#secrets.size === 0 || depth > 64) return value;
    if (typeof value === "string") {
      let out = value;
      for (const [secret, name] of this.#secrets) if (out.includes(secret)) out = out.split(secret).join(`[secret ${name}]`);
      return out;
    }
    if (Array.isArray(value)) return value.map((v) => this.#scrub(v, depth + 1));
    if (isPlainObject(value)) {
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        // Image bytes are base64; a secret could match by chance, and changing them breaks the image.
        if (k === "data" && /^image\//.test(String(value.mimeType))) out[k] = v;
        else out[k] = this.#scrub(v, depth + 1);
      }
      return out;
    }
    return value;
  }

  // Swaps {secret: name} for the value, from the config's entry for that
  // name, and adds what the backend checks before typing it: the apps it may
  // go to and, unless the entry says anyField, a password field.
  async #withSecret(cell, target, method, params) {
    const name = params.secret;
    if (!SECRET_METHODS[target]?.has(method)) throw coded("Refused: a secret can only be typed with app.typeSecret()", "bad_request");
    if (typeof name !== "string" || !SECRET_NAME.test(name)) throw coded("Refused: bad secret name", "bad_request");
    const secrets = cell.config.secrets ?? {};
    const entry = Object.hasOwn(secrets, name) ? secrets[name] : null;
    if (!entry) {
      const names = Object.keys(secrets);
      throw coded(`No secret named "${name}" in ${paths.config}${names.length ? ` (it has: ${names.join(", ")})` : "; add one under \"secrets\" (see SECURITY.md)"}`, "not_found");
    }
    const apps = entry.apps.map((a) => a.toLowerCase());
    let app;
    if (target === "host") {
      if (!Number.isInteger(params.pid)) throw coded("Refused: typeSecret needs an app", "bad_request");
      if (!this.#pidBundle.has(params.pid)) this.#remember(await this.#host.request("listApps"));
      app = this.#pidBundle.get(params.pid);
    } else app = typeof params.pid === "string" ? params.pid : undefined;
    if (!app || !apps.includes(app.toLowerCase())) {
      throw coded(`Refused: secret "${name}" may only be typed into ${entry.apps.join(", ")}${app ? `, not ${app}` : ""}`, "denied");
    }
    const value = await this.#secretValue(name, entry);
    this.#secrets.set(value, name);
    const { text, secretApps, anyField, ...rest } = params;
    return { ...rest, text: value, secret: name, secretApps: entry.apps, ...(entry.anyField === true ? { anyField: true } : {}) };
  }

  async #secretValue(name, entry) {
    let value;
    if (entry.env != null) {
      value = process.env[entry.env];
      if (value == null || value === "") throw coded(`Secret "${name}": $${entry.env} is not set where nostrings runs (the MCP server's environment)`, "not_found");
    } else {
      if (process.platform !== "darwin") throw coded(`Secret "${name}": Keychain secrets are for the Mac; use env on this computer`, "bad_request");
      try {
        value = await this.#readKeychain(entry.keychain);
      } catch (error) {
        throw coded(`Secret "${name}": no Keychain item for service "${entry.keychain.service}"${entry.keychain.account ? ` and account "${entry.keychain.account}"` : ""} (${String(error?.message ?? error).split("\n")[0].slice(0, 160)})`, "not_found");
      }
    }
    if (typeof value !== "string" || value.length < MIN_SECRET_LENGTH || value.length > MAX_SECRET_LENGTH) {
      throw coded(`Secret "${name}" must be ${MIN_SECRET_LENGTH} to ${MAX_SECRET_LENGTH} characters`, "bad_request");
    }
    // Return and Tab would move focus out of the checked field mid-secret.
    if (/[\u0000-\u001f\u007f]/.test(value)) throw coded(`Secret "${name}" has a line break, tab or other control character; it is typed only as one line`, "bad_request");
    return value;
  }

  // Requests run one at a time per cell, in order. A stop refuses the ones
  // still waiting.
  #onCall(message) {
    if (!Number.isSafeInteger(message.rid)) return;
    const cell = this.#cell;
    if (!cell) return this.#refuse(message, coded("Refused: no call is running. nostrings acts only while a js call runs.", "stopped"));
    if (cell.stopped) return this.#refuse(message, coded(cell.stopped, "stopped"));
    if (cell.queue.length >= MAX_QUEUE) return this.#refuse(message, coded(`Refused: more than ${MAX_QUEUE} requests waiting`, "busy"));
    cell.queue.push(message);
    if (!cell.pumping) this.#pump(cell);
  }

  async #pump(cell) {
    cell.pumping = true;
    try {
      while (cell.queue.length) {
        const message = cell.queue.shift();
        await this.#runCall(cell, message);
        // Respect the pipe: wait for the runner to take a reply before the next.
        const stdin = this.#runner.child.stdin;
        if (stdin?.writableNeedDrain && !this.#closed) {
          await new Promise((resolve) => {
            stdin.once("drain", resolve);
            this.#runner.child.once("exit", resolve);
          });
        }
      }
    } finally {
      cell.pumping = false;
    }
  }

  #refuse(message, error) {
    const meta = message.target === "device" ? this.#deviceMeta(message.serial) : undefined;
    this.#reply(message.rid, { error: { message: String(error?.message ?? error), code: typeof error?.code === "string" ? error.code : "failed" }, ...(meta ? { meta } : {}) });
  }

  async #runCall(cell, message) {
    const { rid, target, method } = message;
    const started = Date.now();
    let params;
    try {
      if (this.#cell !== cell) throw coded("Refused: that call has ended.", "stopped");
      if (cell.stopped) throw coded(cell.stopped, "stopped");
      if (typeof method !== "string") throw coded("Refused: the request names no method", "bad_request");
      const raw = isPlainObject(message.params) ? message.params : {};
      if (target === "device" && method === "_callAppFunction") {
        const { params: payload, timeout, ...controls } = raw;
        params = checkParams(controls);
        // The app's schema owns payload numbers, not the GUI coordinate cap.
        if (payload !== undefined) params.params = checkParams(payload, 1, Infinity);
        // The backend allows up to 300000 ms; the 60 s action clamp would cut it silently.
        if (timeout !== undefined) params.timeout = checkParams(timeout, 1);
      } else params = checkParams(raw);
      if (params.secret !== undefined) params = await this.#withSecret(cell, target, method, params);
      else if (target === "host" || target === "device") {
        // Only the broker sets these, and only with a secret's value.
        delete params.secretApps;
        delete params.anyField;
      }
      if ((target === "host" || target === "device") && !isRead(method) && promptOpen()) {
        throw coded("Refused: an approval dialog is open; nothing acts until the user answers it.", "busy");
      }
      let result;
      let meta;
      if (target === "host") result = await this.#hostCall(cell, method, params);
      else if (target === "device") ({ result, meta } = await this.#deviceCall(cell, message.serial, method, params));
      else if (target === "nostrings") result = await this.#nostringsCall(cell, method, params);
      else throw coded(`Refused: unknown target ${JSON.stringify(String(target)).slice(0, 40)}`, "bad_request");
      const imageRef = this.#keepImage(cell, result);
      this.#traceCall(cell, message, params, started, { result, imageRef });
      this.#reply(rid, { result: result ?? null, ...(meta ? { meta } : {}), ...(imageRef ? { imageRef } : {}) });
    } catch (error) {
      this.#traceCall(cell, message, params, started, { error });
      this.#refuse(message, error);
    }
  }

  // One trace line per request: what was asked (params as in the action log,
  // with typed text, and a secret by name only), how long it took, and what
  // came back (short results as is, long ones by size; the agent-facing text
  // is in the cell's result line).
  #traceCall(cell, message, params, started, { result, imageRef, error }) {
    const trace = cell.trace;
    if (!trace) return;
    try {
      const { target, method } = message;
      const p = params ?? (isPlainObject(message.params) ? message.params : {});
      const found = target === "host" ? this.#hostApp(String(method), p) : target === "device" ? p.pid : undefined;
      const app = typeof found === "string" ? found.slice(0, 200) : undefined;
      const record = {
        type: "call",
        cell: cell.id,
        ms: Date.now() - started,
        target: String(target).slice(0, 20),
        method: String(method).slice(0, 60),
        ...(app ? { app } : {}),
        ...(target === "device" && typeof message.serial === "string" ? { serial: message.serial.slice(0, 64) } : {}),
        params: summarize(method, p, true),
      };
      if (error) record.error = { code: typeof error?.code === "string" ? error.code.slice(0, 60) : "failed", message: String(error?.message ?? error) };
      else {
        Object.assign(record, target === "host" ? routeOf(result, method, p) : routeOf(result));
        record.result = resultSummary(result);
        if (imageRef) record.imageRef = imageRef;
      }
      // Scrub, then cut.
      const clean = this.#scrub(record);
      for (const [key, value] of Object.entries(clean.params)) if (typeof value === "string") clean.params[key] = capText(value, MAX_PARAM_TEXT);
      if (clean.error) clean.error.message = capText(clean.error.message, 1000);
      trace.write(clean);
    } catch {
      // Tracing must never break a call.
    }
  }

  // Captures (screenshots) are kept for this cell, so the runner can show
  // or OCR one by reference instead of sending its bytes back.
  #keepImage(cell, result) {
    if (!isPlainObject(result) || typeof result.data !== "string" || !/^image\/(png|jpeg)$/.test(String(result.mimeType))) return null;
    const ref = `img${cell.nextImage++}`;
    cell.images.set(ref, { data: result.data, mimeType: result.mimeType, shown: false });
    cell.imageBytes += result.data.length;
    this.#trimImages(cell);
    return ref;
  }

  // Silent captures (polling, OCR) go first, oldest first; shown ones only
  // past MAX_SHOWN or the byte cap, and the result then says how many.
  #trimImages(cell, keep) {
    const drop = (ref) => {
      const image = cell.images.get(ref);
      cell.images.delete(ref);
      cell.imageBytes -= image.data.length;
      if (image.shown) cell.dropped += 1;
    };
    const over = () => cell.images.size > MAX_IMAGES || cell.imageBytes > MAX_IMAGE_BYTES;
    while (over()) {
      const silent = [...cell.images].find(([ref, image]) => !image.shown && ref !== keep);
      if (!silent) break;
      drop(silent[0]);
    }
    let shown = [...cell.images].filter(([, image]) => image.shown);
    while ((shown.length > MAX_SHOWN || cell.imageBytes > MAX_IMAGE_BYTES) && shown.length) {
      drop(shown.shift()[0]);
    }
  }

  #remember(result) {
    const list = Array.isArray(result) ? result : [result];
    for (const app of list) {
      if (isPlainObject(app) && Number.isInteger(app.pid) && typeof app.bundleId === "string") this.#pidBundle.set(app.pid, app.bundleId);
    }
  }

  #hostApp(method, params) {
    if (SYSTEM_KEYS[method]) return SYSTEM_KEYS[method];
    if (method === "open") return params.bundleId ?? "default";
    if (method === "launch") return params.bundleId;
    if (Number.isInteger(params.pid)) return this.#pidBundle.get(params.pid) ?? `pid:${params.pid}`;
    return undefined;
  }

  async #hostCall(cell, method, raw) {
    if (!HOST_METHODS.has(method)) throw coded(`Refused: ${method.slice(0, 60)} is not a method scripts may call`, "bad_request");
    const lease = await this.#leaseHost(cell, method, raw);
    return this.#leased(cell, lease, method, () => this.#hostRequest(cell, method, raw));
  }

  async #hostRequest(cell, method, raw) {
    if (method === "_bringForward") return this.#bringForward(cell, raw);
    const params = await this.#hostParams(method, raw);
    // One log line per request, written when it ends, with the route the
    // backend reports or the error code.
    const entry = QUIET.has(method) ? null : { app: this.#hostApp(method, params), action: method, params: summarize(method, params, cell.config.log?.text) };
    try {
      const result = await this.#host.request(method, params);
      if (["listApps", "resolveApp", "launch", "open"].includes(method)) this.#remember(result);
      if (Number.isInteger(params.pid) && PID_GATED.has(method)) this.#authorizedPids.add(params.pid);
      if (entry) this.#log({ ...entry, ...routeOf(result, method, params) });
      this.#noteLateFocus(params, result);
      return result;
    } catch (error) {
      // activate_failed comes after the helper's approval passed.
      if (error?.code === "activate_failed" && Number.isInteger(params.pid)) this.#authorizedPids.add(params.pid);
      if (entry) this.#log({ ...entry, error: typeof error?.code === "string" ? error.code : "error" });
      throw error;
    }
  }

  // An action in an app takes this session's lease on it (leases.mjs), so
  // two sessions don't interleave input in one app. Reads, the agent cursor
  // and system surfaces (screen, clipboard, global keys) take none. The key
  // is the bundle id, so sessions that know the app by pid agree on it.
  // ui.getApp() launches an app it needs without bringing it forward; that
  // is not acting in it, so only a launch that activates takes the lease.
  async #leaseHost(cell, method, raw) {
    if (!(cell.config.leaseSeconds > 0)) return null;
    if (isRead(method) || method === "move" || method === "approveSurface" || SYSTEM_KEYS[method]) return null;
    if (method === "launch" && raw.activate !== true) return null;
    let app;
    if (method === "launch" || method === "open") app = typeof raw.bundleId === "string" ? raw.bundleId : undefined;
    else if (Number.isInteger(raw.pid)) {
      // One listApps per pid (again after 5 s if it missed), so this session
      // keys the app by bundle id as other sessions do.
      const looked = this.#pidLooked.get(raw.pid);
      if (!this.#pidBundle.has(raw.pid) && !(looked && Date.now() - looked < 5000)) {
        this.#pidLooked.set(raw.pid, Date.now());
        try {
          this.#remember(await this.#host.request("listApps"));
        } catch {
          // fall back to the pid
        }
      }
      app = this.#pidBundle.get(raw.pid) ?? `pid:${raw.pid}`;
    }
    return app ? { key: `mac:${app.toLowerCase()}`, name: app, app } : null;
  }

  // Runs `run` under the lease: taken before (app_in_use if another session
  // holds it, logged), renewed when it returns so a long action or an
  // approval dialog does not let it lapse, and given back if it was taken
  // for this call and the call did nothing (refused or denied).
  async #leased(cell, lease, method, run, extra = {}) {
    if (!lease) return run();
    const seconds = cell.config.leaseSeconds;
    let fresh;
    try {
      fresh = this.#leases.acquire(lease.key, { seconds, name: lease.name });
    } catch (error) {
      if (error?.code === "app_in_use") this.#log({ app: lease.app, action: method, ...extra, error: "app_in_use", holder: error.holder?.client ?? undefined });
      throw error;
    }
    try {
      const result = await run();
      this.#renew(lease, seconds);
      return result;
    } catch (error) {
      if (fresh && NOTHING_DONE.has(error?.code)) this.#leases.release(lease.key);
      else this.#renew(lease, seconds);
      throw error;
    }
  }

  #renew(lease, seconds) {
    try {
      this.#leases.acquire(lease.key, { seconds, name: lease.name, force: true });
    } catch {
      // Lapsed during the action and taken by another session: the next action is refused.
    }
  }

  // The helper's focus guard reports an app that took focus after an
  // earlier background action had returned; log it once, as the JS layer did.
  #noteLateFocus(params, result) {
    const late = isPlainObject(result) ? result.lateFocusRestored : null;
    if (!isPlainObject(late)) return;
    this.#log({
      app: this.#hostApp("", params),
      action: "focus",
      late: true,
      ...(Number.isFinite(late.afterMs) ? { afterMs: late.afterMs } : {}),
      restored: late.restored === true,
      ...(typeof late.reason === "string" ? { reason: late.reason.slice(0, 200) } : {}),
    });
  }

  // Params the helper puts in approval dialogs come from the broker.
  async #hostParams(method, raw) {
    switch (method) {
      case "permissions":
        return {}; // `ask` fires a macOS privacy prompt; only setup asks
      case "approveSurface": {
        const surface = SURFACES[raw.key];
        if (!surface || !Object.hasOwn(SURFACES, raw.key)) throw coded(`Refused: unknown surface ${String(raw.key).slice(0, 60)}`, "bad_request");
        return { key: raw.key, ...surface };
      }
      case "launch": {
        // The helper approves `bundleId` but launches `path`; take both, and
        // the name, from the helper's own resolution of the bundle id.
        if (typeof raw.bundleId !== "string" || !BUNDLE_ID.test(raw.bundleId)) throw coded("Refused: launch needs a bundle id", "bad_request");
        const info = await this.#host.request("resolveApp", { query: raw.bundleId });
        if (!isPlainObject(info) || typeof info.bundleId !== "string" || info.bundleId.toLowerCase() !== raw.bundleId.toLowerCase()) {
          throw coded(`Refused: ${raw.bundleId} does not resolve to that app`, "bad_request");
        }
        return { bundleId: info.bundleId, ...(typeof info.path === "string" ? { path: info.path } : {}), ...(typeof info.name === "string" ? { name: info.name } : {}), activate: raw.activate === true };
      }
      case "open":
        if (typeof raw.target !== "string" || !raw.target) throw coded("Refused: open needs a path or URL", "bad_request");
        if (raw.bundleId != null && (typeof raw.bundleId !== "string" || !BUNDLE_ID.test(raw.bundleId))) throw coded("Refused: bad bundle id", "bad_request");
        return { target: raw.target, ...(raw.bundleId != null ? { bundleId: raw.bundleId } : {}), activate: raw.activate === true };
      case "clipboard":
        if (!["read", "write", "stash", "restore"].includes(raw.op)) throw coded("Refused: unknown clipboard op", "bad_request");
        return raw;
      default:
        return raw;
    }
  }

  // LaunchServices (`open -b`) brings an app forward when macOS refuses a
  // background app's activation. Only for an app the helper already approved
  // in this session, by the bundle id the helper reported for that pid.
  async #bringForward(cell, raw) {
    const pid = raw.pid;
    if (process.platform !== "darwin" || this.#host.platform !== "macos") throw coded("Refused: bringing forward is for the Mac", "bad_request");
    if (!Number.isInteger(pid) || !this.#authorizedPids.has(pid)) throw coded("Refused: that app was not approved in this session", "denied");
    if (!this.#pidBundle.has(pid)) this.#remember(await this.#host.request("listApps"));
    const bundleId = this.#pidBundle.get(pid);
    if (typeof bundleId !== "string" || !BUNDLE_ID.test(bundleId)) throw coded("Refused: no bundle id for that app", "not_found");
    this.#log({ app: bundleId, action: "bring forward" });
    await this.#openBundle(bundleId);
    return {};
  }

  #device(serial) {
    if (serial != null && (typeof serial !== "string" || !SERIAL.test(serial))) throw coded("Refused: bad device serial", "bad_request");
    const key = serial ?? "";
    let device = this.#devices.get(key);
    if (!device) {
      if (this.#devices.size >= MAX_DEVICES) throw coded("Refused: too many devices in one session", "bad_request");
      device = this.#createDevice({ serial: serial ?? null, client: this.#client });
      device.on?.("escape", () => this.#stop("Stopped: the user asked to stop on the device. Do not continue GUI actions until the user asks.", "device"));
      device.on?.("exit", ({ reason } = {}) => this.#stop(`Stopped: the nostrings server on ${device.label} stopped (${reason}). Do not continue GUI actions on it until the user asks.`, "device"));
      this.#devices.set(key, device);
    }
    return device;
  }

  #deviceMeta(serial) {
    const device = this.#devices.get(serial ?? "");
    if (!device) return undefined;
    return { label: String(device.label ?? ""), info: device.info ? { hiddenScreen: Boolean(device.info.hiddenScreen) } : null };
  }

  async #deviceCall(cell, serial, method, raw) {
    const device = this.#device(serial);
    let result;
    if (method === "_push") {
      if (typeof raw.path !== "string" || !raw.path) throw coded("Refused: push needs a file path", "bad_request");
      if (raw.to != null && typeof raw.to !== "string") throw coded("Refused: bad destination", "bad_request");
      result = await device.push(raw.path, raw.to != null ? { to: raw.to } : {});
      this.#log({ app: "android:files", action: "push", device: device.label, path: result?.path, bytes: result?.bytes });
    } else if (method === "_appFunctions") {
      if (raw.package != null && typeof raw.package !== "string") throw coded("Refused: bad package", "bad_request");
      result = await device.appFunctions(raw.package != null ? { package: raw.package } : {});
      this.#log({ app: "android:appfunctions", action: "list app functions", device: device.label, count: result?.length });
    } else if (method === "_callAppFunction") {
      if (typeof raw.package !== "string" || typeof raw.id !== "string") throw coded("Refused: callAppFunction needs a package and a function id", "bad_request");
      const entry = { app: raw.package.slice(0, 200), action: "callAppFunction", device: device.label, function: raw.id.slice(0, 200) };
      try {
        result = await device.callAppFunction(raw.package, raw.id, raw.params ?? {}, raw.timeout != null ? { timeout: raw.timeout } : {});
      } catch (error) {
        this.#log({ ...entry, error: typeof error?.code === "string" ? error.code : "error" });
        throw error;
      }
      this.#log(entry);
    } else {
      if (!DEVICE_METHOD.test(method) || method === "hello") throw coded(`Refused: ${method.slice(0, 60)} is not a method scripts may call`, "bad_request");
      const lease = await this.#leaseDevice(cell, device, method, raw);
      const entry = QUIET.has(method)
        ? null
        : { app: method === "notifications" ? "android:notifications" : typeof raw.pid === "string" ? raw.pid.slice(0, 200) : undefined, action: method, device: device.label, params: summarize(method, raw, cell.config.log?.text) };
      try {
        result = await this.#leased(cell, lease, method, () => device.request(method, raw), { device: device.label });
      } catch (error) {
        if (entry) this.#log({ ...entry, error: typeof error?.code === "string" ? error.code : "error" });
        throw error;
      }
      if (entry) this.#log({ ...entry, ...routeOf(result) });
    }
    return { result, meta: this.#deviceMeta(serial) };
  }

  // Android: the same lease, per phone (hardware serial, so USB and
  // wireless debugging agree) and package. A hidden screen is the session's
  // own and the server keeps one copy of an app per phone
  // (open_in_other_session), so only the phone's own screen is leased.
  // AppFunctions don't touch the screen and take no lease.
  async #leaseDevice(cell, device, method, raw) {
    if (!(cell.config.leaseSeconds > 0)) return null;
    const pkg = raw.pid;
    if (!DEVICE_ACTING.has(method) || typeof pkg !== "string" || !pkg || raw.screen === "hidden") return null;
    await device.connect?.();
    const phone = String(device.hardware ?? device.transport ?? device.serial ?? device.label ?? "");
    return { key: `android:${phone}:${pkg}`, name: `${pkg.slice(0, 200)} on ${device.label}`, app: pkg.slice(0, 200) };
  }

  async #nostringsCall(cell, method, raw) {
    if (!NOSTRINGS_METHODS.has(method)) throw coded(`Refused: unknown request ${method.slice(0, 60)}`, "bad_request");
    if (method === "ocr") {
      const image = typeof raw.ref === "string" ? cell.images.get(raw.ref) : undefined;
      if (!image) throw coded("OCR needs a capture from this call", "bad_request");
      const languages = Array.isArray(raw.languages) ? raw.languages.slice(0, 8).filter((l) => typeof l === "string" && LANGUAGE.test(l)) : [];
      const { recognizeText } = await import("./ocr.mjs");
      return recognizeText(Buffer.from(image.data, "base64"), { languages });
    }
    if (method === "dom") return this.#dom(cell, raw);
    if (method === "scriptLog") {
      // ui.log: the runner already checked this, but it is not trusted.
      if (raw.data === null || typeof raw.data !== "object" || Array.isArray(raw.data)) throw coded("Refused: ui.log takes a plain object", "bad_request");
      const full = scriptLogData(raw.data, true);
      if (Buffer.byteLength(JSON.stringify(full)) > LOG_LIMIT) throw coded(`Refused: ui.log entry over ${LOG_LIMIT} bytes`, "bad_request");
      this.#log({ source: "script", data: scriptLogData(raw.data, Boolean(cell.config.log?.text)) });
      return {};
    }
    if (typeof raw.name !== "string" || !SCRIPT_NAME.test(raw.name)) throw coded("Refused: bad script name", "bad_request");
    if (method === "scriptRun") {
      this.#log({ action: "run script", script: raw.name });
      return {};
    }
    // saveScript
    try {
      // Saving under an existing name replaces it (ui.scripts.source then
      // save is how a script is changed); the log says so.
      const replaced = listScripts().some((s) => s.name === raw.name);
      const file = saveScript(raw.name, raw.code, typeof raw.description === "string" ? raw.description : "");
      this.#log({ action: "save script", script: raw.name, file, ...(replaced ? { replaced: true } : {}) });
      return { file };
    } catch (error) {
      cell.notes.push(`Saving script "${raw.name}" failed: ${error.message}`);
      throw error;
    }
  }

  // app.dom: read an app's web pages over a DevTools port the user opened.
  // The app must pass its own approval, the port must be held by that app's
  // process, and reading it asks first (macos:devtools:<bundle id>). Only the
  // fixed reads in cdp.mjs are sent.
  async #dom(cell, raw) {
    if (this.#host.platform !== "macos") throw coded("app.dom is for macOS apps", "unsupported");
    const pid = raw.pid;
    if (!Number.isInteger(pid) || pid <= 0) throw coded("Refused: app.dom needs an app", "bad_request");
    if (!DOM_OPS.has(raw.op)) throw coded("Refused: unknown dom op", "bad_request");
    if (raw.selector != null && (typeof raw.selector !== "string" || !raw.selector || raw.selector.length > MAX_SELECTOR)) throw coded(`Refused: the selector must be a CSS selector of 1 to ${MAX_SELECTOR} characters`, "bad_request");
    // [value...] matches on a field's value attribute, which can hold a
    // password; a count of matches would give it away a character at a time.
    if (raw.selector != null && /\[\s*value/i.test(raw.selector.replace(/\\./g, ""))) throw coded("Refused: selectors on the value attribute are not allowed (it can hold a password); read values with app.dom.query()", "bad_request");
    if (raw.target != null && (typeof raw.target !== "string" || raw.target.length > 300)) throw coded("Refused: bad target", "bad_request");
    const hint = typeof raw.hint === "string" ? raw.hint.slice(0, 300) : undefined;
    const max = Number.isInteger(raw.max) ? Math.min(Math.max(raw.max, 1), MAX_ELEMENTS) : 50;
    const maxText = Number.isInteger(raw.maxText) ? Math.min(Math.max(raw.maxText, 1), MAX_DOM_TEXT) : raw.op === "query" ? 300 : 20_000;
    // The app's own approval first (the helper asks if needed), then its bundle id.
    await this.#host.request("isActive", { pid });
    this.#authorizedPids.add(pid);
    if (!this.#pidBundle.has(pid)) this.#remember(await this.#host.request("listApps"));
    const bundleId = this.#pidBundle.get(pid);
    if (typeof bundleId !== "string" || !BUNDLE_ID.test(bundleId)) throw coded("Refused: no bundle id for that app", "not_found");
    const conn = await this.#devtoolsFor(pid, bundleId);
    const entry = { app: bundleId, action: "dom", op: raw.op, ...(raw.selector ? { selector: raw.selector.slice(0, 300) } : {}) };
    try {
      const result = await this.#devtools.run(conn, { op: raw.op, selector: raw.selector ?? undefined, target: raw.target ?? undefined, hint, max, maxText });
      this.#log({ ...entry, ...(Number.isInteger(result?.count) ? { count: result.count } : {}) });
      return result;
    } catch (error) {
      this.#log({ ...entry, error: typeof error?.code === "string" ? error.code : "error" });
      throw error;
    }
  }

  async #devtoolsFor(pid, bundleId) {
    // Asked every time (the helper remembers an answer for the session), so
    // Revoke Session Approvals also stops reads on a connection already open.
    const approve = () => this.#host.request("approveSurface", {
      key: `macos:devtools:${bundleId.toLowerCase()}`,
      name: `${bundleId}'s web pages, through its DevTools port`,
      reason: "Reading a page through DevTools can show anything in it, including messages and text the window does not show.",
    });
    const cached = this.#cdp.get(pid);
    if (cached) {
      // A connection made, or being made, by an earlier read (two reads at
      // once share one, so Chrome asks once).
      let conn = null;
      try {
        conn = await cached.pending;
      } catch {}
      if (conn && !conn.closed) {
        await approve();
        return conn;
      }
      if (this.#cdp.get(pid) === cached) this.#cdp.delete(pid);
    }
    const entry = { pending: this.#connectDevtools(pid, bundleId, approve) };
    this.#cdp.set(pid, entry);
    try {
      return await entry.pending;
    } catch (error) {
      if (this.#cdp.get(pid) === entry) this.#cdp.delete(pid);
      throw error;
    }
  }

  async #connectDevtools(pid, bundleId, approve) {
    const endpoint = await this.#devtools.find({ pid, bundleId });
    const how = "Start the app with --remote-debugging-port=<port> (Electron apps and other Chromium browsers), or in Chrome 144+ turn on remote debugging at chrome://inspect/#remote-debugging. nostrings never opens a port itself.";
    if (!endpoint) throw coded(`${bundleId} has no DevTools port open. ${how}`, "no_devtools");
    if (!(await this.#devtools.owns(pid, endpoint.port))) throw coded(`Port ${endpoint.port} is not held by ${bundleId} (pid ${pid}); the app may have restarted without it. ${how}`, "no_devtools");
    await approve();
    // Chrome's toggle may hold the connection until the user answers its own prompt.
    const options = endpoint.source === "chrome" ? { timeout: 120_000 } : {};
    let conn;
    try {
      conn = await this.#devtools.connect(endpoint.port, await this.#devtools.browserPath(endpoint), options);
    } catch (error) {
      // A DevToolsActivePort left from an earlier run can name an old path on the same port.
      if (!endpoint.wsPath || !/HTTP 404/.test(String(error?.message))) throw error;
      conn = await this.#devtools.connect(endpoint.port, await this.#devtools.browserPath({ ...endpoint, wsPath: null }), options);
    }
    this.#log({ app: bundleId, action: "devtools connect", port: endpoint.port, source: endpoint.source });
    return conn;
  }

  #exitText = null;

  #exited(code, signal) {
    const why = this.#runner.stderr?.().trim().split("\n").slice(-3).join("\n");
    this.#exitText = `The session process exited (${signal ?? code}); bindings were lost.${why ? `\n${why}` : ""}`;
    this.#closeBackends();
    this.#closed = true;
    this.#trace?.close();
    if (this.#cell) this.#cell.resolve({ raw: { ok: false, content: [{ type: "text", text: this.#exitText }] } });
    this.#onExit?.(this);
  }

  #fail(text) {
    if (this.#cell) this.#cell.resolve({ raw: { ok: false, content: [{ type: "text", text: `${text} Bindings were lost.` }] } });
    this.kill();
  }

  // Settles once every backend has finished closing (an Android session's
  // hidden screens are freed on the phone); a new session waits for it.
  get drained() {
    return this.#drained;
  }

  #drained = Promise.resolve();

  #closeBackends() {
    const closing = [];
    try {
      this.#leases.releaseAll();
    } catch {
      // best effort: a lease left behind lapses on its own
    }
    for (const device of this.#devices.values()) {
      try {
        closing.push(device.close?.());
      } catch {
        // already closed
      }
    }
    this.#devices.clear();
    for (const { pending } of this.#cdp.values()) pending.then((conn) => conn.close(), () => {});
    this.#cdp.clear();
    try {
      this.#host.close?.();
    } catch {
      // already closed
    }
    if (closing.some((c) => c)) this.#drained = Promise.allSettled([this.#drained, ...closing]).then(() => {});
  }

  // Ends the runner and drops the backends, and with them this session's
  // approvals.
  kill(signal = "SIGKILL") {
    const child = this.#runner.child;
    try {
      child.kill(signal);
      // A runner that ignores SIGTERM (a cell can install a handler) gets
      // SIGKILL after a short grace.
      if (signal !== "SIGKILL") {
        const timer = setTimeout(() => {
          try {
            child.kill("SIGKILL");
          } catch {
            // already gone
          }
        }, KILL_GRACE_MS);
        timer.unref?.();
        child.once?.("exit", () => clearTimeout(timer));
      }
    } catch {
      // already gone
    }
    this.#closeBackends();
    this.#closed = true;
    this.#trace?.close();
  }
}

function capText(text, max) {
  const s = String(text ?? "");
  return s.length > max ? `${s.slice(0, max)}\n… (${s.length - max} more characters not traced)` : s;
}

function safeConfig() {
  try {
    return loadConfig();
  } catch {
    return null;
  }
}

// A generic password from the login Keychain, by service (and account), with
// /usr/bin/security. Items made with `security add-generic-password` list
// `security` as trusted, so this does not prompt; others make macOS ask.
export async function readKeychainItem({ service, account }) {
  const args = ["find-generic-password", "-s", service, ...(account ? ["-a", account] : []), "-w"];
  const { stdout } = await execFileAsync(SECURITY, args, { timeout: 60_000, maxBuffer: 1 << 16 });
  return stdout.endsWith("\n") ? stdout.slice(0, -1) : stdout;
}
