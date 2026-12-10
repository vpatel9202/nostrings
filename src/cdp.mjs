// app.dom: read a Chromium or Electron app's web pages through the Chrome
// DevTools Protocol (CDP), on a debugging port the user opened themselves.
//
// Attach only. nostrings never relaunches an app, adds a flag, or opens a
// port. It finds a port the app already has open:
//   - the app was started with --remote-debugging-port=N (N = 0 means Chrome
//     picked one and wrote it to DevToolsActivePort in --user-data-dir), or
//   - Chrome 144+ with remote debugging turned on at
//     chrome://inspect/#remote-debugging, which writes DevToolsActivePort in
//     the profile folder; Chrome itself asks the user to allow the connection.
// The broker runs all of this (the runner has no network), checks that the
// port is held by that app's own process, asks first under
// macos:devtools:<bundle id>, and sends only the fixed, read-only requests
// below. A script never sends CDP methods or JavaScript of its own.
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const DOM_OPS = new Set(["targets", "query", "text", "html"]);
export const MAX_SELECTOR = 1000;
export const MAX_ELEMENTS = 500;
export const MAX_DOM_TEXT = 200_000;
// Characters a read returns in all: past this, the rest of the matches are left out.
export const MAX_RESULT_CHARS = 2_000_000;
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_FRAME = 64 * 1024 * 1024;

// Where Chromium browsers keep their default profile on macOS, for the
// Chrome 144+ toggle (no command-line flag to read).
const DEFAULT_PROFILES = {
  "com.google.chrome": "Google/Chrome",
  "com.google.chrome.beta": "Google/Chrome Beta",
  "com.google.chrome.dev": "Google/Chrome Dev",
  "com.google.chrome.canary": "Google/Chrome Canary",
  "com.microsoft.edgemac": "Microsoft Edge",
  "com.brave.browser": "BraveSoftware/Brave-Browser",
};

function coded(message, code) {
  return Object.assign(new Error(message), { code });
}

// --remote-debugging-port and --user-data-dir from a process's command line
// (`ps` joins argv with spaces, so a data dir with spaces runs to the next
// " --" flag).
export function parseDebugArgs(command) {
  const text = String(command ?? "");
  const port = /(?:^|\s)--remote-debugging-port=(\d{1,5})(?=\s|$)/.exec(text);
  const dir = /(?:^|\s)--user-data-dir=(?:"([^"]+)"|(.+?))(?=\s--|$)/.exec(text);
  return { port: port ? Number(port[1]) : null, userDataDir: dir ? (dir[1] ?? dir[2]).trim() : null };
}

const BROWSER_PATH = /^\/devtools\/browser\/[A-Za-z0-9-]{1,100}$/;

// DevToolsActivePort: the port on line 1, the browser's WebSocket path on line 2.
export function parseActivePort(text) {
  const [first, second] = String(text ?? "").split(/\r?\n/);
  const port = Number(first);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const wsPath = typeof second === "string" && BROWSER_PATH.test(second.trim()) ? second.trim() : null;
  return { port, wsPath };
}

async function commandLine(pid) {
  const { stdout } = await execFileAsync("/bin/ps", ["-ww", "-o", "command=", "-p", String(pid)], { timeout: 5000, maxBuffer: 1 << 20 });
  return stdout.trim();
}

function readActivePort(dir) {
  try {
    return parseActivePort(fs.readFileSync(path.join(dir, "DevToolsActivePort"), "utf8"));
  } catch {
    return null;
  }
}

// The app's debugging endpoint, or null when it has none open:
// {port, wsPath, source: "flag" | "chrome"}.
export async function findEndpoint({ pid, bundleId }, { readCommand = commandLine, readPortFile = readActivePort, home = os.homedir() } = {}) {
  let args = { port: null, userDataDir: null };
  try {
    args = parseDebugArgs(await readCommand(pid));
  } catch {
    // no command line: only the Chrome profile route is left
  }
  if (args.port != null && args.port > 0) {
    const file = args.userDataDir ? readPortFile(args.userDataDir) : null;
    return { port: args.port, wsPath: file?.port === args.port ? file.wsPath : null, source: "flag" };
  }
  if (args.port === 0 && args.userDataDir) {
    const file = readPortFile(args.userDataDir);
    return file ? { ...file, source: "flag" } : null;
  }
  const profile = DEFAULT_PROFILES[String(bundleId ?? "").toLowerCase()];
  if (profile) {
    const file = readPortFile(args.userDataDir ?? path.join(home, "Library", "Application Support", profile));
    if (file) return { ...file, source: "chrome" };
  }
  return null;
}

// Whether `pid` itself listens on `port` (so a stale DevToolsActivePort or
// another program's port is never used as this app's).
// The listener must be one 127.0.0.1 reaches (loopback or every address).
export async function portOwnedBy(pid, port, { run = (args) => execFileAsync("/usr/sbin/lsof", args, { timeout: 5000 }) } = {}) {
  try {
    const { stdout } = await run(["-nP", "-a", "-p", String(pid), `-iTCP:${port}`, "-sTCP:LISTEN", "-F", "pn"]);
    let owner = null;
    for (const line of stdout.split("\n")) {
      if (line.startsWith("p")) owner = line.slice(1);
      else if (line.startsWith("n") && owner === String(pid) && new RegExp(`^(127\\.0\\.0\\.1|\\*|\\[::1\\]|\\[::\\]|localhost):${port}$`).test(line.slice(1))) return true;
    }
    return false;
  } catch {
    return false; // lsof exits 1 when nothing matches
  }
}

function getJson(port, urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: "127.0.0.1", port, path: urlPath, timeout: 5000, headers: { host: `127.0.0.1:${port}` } }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(coded(`DevTools on port ${port} answered ${res.statusCode} for ${urlPath}`, "no_devtools"));
        return;
      }
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        body += chunk;
        if (body.length > 1 << 20) req.destroy(new Error("reply too large"));
      });
      res.on("end", () => {
        try {
          resolve(JSON.parse(body));
        } catch {
          reject(coded(`DevTools on port ${port} sent a reply that is not JSON`, "no_devtools"));
        }
      });
    });
    req.on("timeout", () => req.destroy(new Error("timed out")));
    req.on("error", (error) => reject(coded(`Could not reach DevTools on port ${port}: ${error.message}`, "no_devtools")));
  });
}

// The browser-level WebSocket path: from DevToolsActivePort, else
// /json/version. Only a path on the same 127.0.0.1 port is used.
export async function browserPath({ port, wsPath }, { fetchJson = getJson } = {}) {
  if (wsPath) return wsPath;
  const version = await fetchJson(port, "/json/version");
  let url;
  try {
    url = new URL(String(version?.webSocketDebuggerUrl));
  } catch {
    throw coded(`DevTools on port ${port} named no browser endpoint`, "no_devtools");
  }
  if (url.protocol !== "ws:" || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || Number(url.port) !== port) {
    throw coded(`DevTools on port ${port} pointed somewhere else (${url.host}); not following it`, "no_devtools");
  }
  if (!BROWSER_PATH.test(url.pathname)) throw coded(`DevTools on port ${port} named an unexpected endpoint`, "no_devtools");
  return url.pathname;
}

// A minimal WebSocket client (RFC 6455, text frames) speaking CDP: enough
// for request/reply, without a dependency. Node 22 has a global WebSocket,
// but nostrings supports Node 20.
export class CdpConnection {
  #socket;
  #buffer = Buffer.alloc(0);
  #parts = [];
  #nextId = 1;
  #pending = new Map();
  #closed = false;
  #onClose = [];

  static connect(port, wsPath, { timeout = REQUEST_TIMEOUT_MS } = {}) {
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString("base64");
      const req = http.request({
        host: "127.0.0.1",
        port,
        path: wsPath,
        timeout,
        headers: { host: `127.0.0.1:${port}`, connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": key },
      });
      req.on("upgrade", (res, socket, head) => {
        const expect = crypto.createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
        if (res.headers["sec-websocket-accept"] !== expect) {
          socket.destroy();
          reject(coded("DevTools answered with a bad WebSocket handshake", "no_devtools"));
          return;
        }
        socket.setTimeout(0);
        resolve(new CdpConnection(socket, head));
      });
      req.on("response", (res) => {
        res.resume();
        reject(coded(`DevTools on port ${port} refused the connection (HTTP ${res.statusCode})${res.statusCode === 403 || res.statusCode === 500 ? "; the user may have declined it" : ""}`, "no_devtools"));
      });
      req.on("timeout", () => req.destroy(new Error("timed out")));
      req.on("error", (error) => reject(coded(`Could not connect to DevTools on port ${port}: ${error.message}`, "no_devtools")));
      req.end();
    });
  }

  constructor(socket, head) {
    this.#socket = socket;
    socket.on("data", (chunk) => this.#onData(chunk));
    socket.on("close", () => this.#shut(new Error("DevTools connection closed")));
    socket.on("error", (error) => this.#shut(error));
    if (head?.length) this.#onData(head);
  }

  get closed() {
    return this.#closed;
  }

  onClose(fn) {
    this.#onClose.push(fn);
  }

  send(method, params = {}, sessionId, { timeout = REQUEST_TIMEOUT_MS } = {}) {
    if (this.#closed) return Promise.reject(coded("DevTools connection is closed", "no_devtools"));
    const id = this.#nextId++;
    const message = JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(coded(`DevTools did not answer ${method} within ${timeout / 1000} s`, "timeout"));
      }, timeout);
      timer.unref?.();
      this.#pending.set(id, { resolve, reject, timer, method });
      this.#write(0x1, Buffer.from(message, "utf8"));
    });
  }

  close() {
    if (this.#closed) return;
    try {
      this.#write(0x8, Buffer.alloc(0));
      this.#socket.end();
    } catch {}
    this.#shut(new Error("DevTools connection closed"));
  }

  #write(opcode, payload) {
    const mask = crypto.randomBytes(4);
    let header;
    if (payload.length < 126) header = Buffer.from([0x80 | opcode, 0x80 | payload.length]);
    else if (payload.length < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(payload.length, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(payload.length), 2);
    }
    const masked = Buffer.alloc(payload.length);
    for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i & 3];
    this.#socket.write(Buffer.concat([header, mask, masked]));
  }

  #onData(chunk) {
    this.#buffer = this.#buffer.length ? Buffer.concat([this.#buffer, chunk]) : chunk;
    for (;;) {
      const b = this.#buffer;
      if (b.length < 2) return;
      const fin = (b[0] & 0x80) !== 0;
      const opcode = b[0] & 0x0f;
      const masked = (b[1] & 0x80) !== 0;
      let length = b[1] & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (b.length < 4) return;
        length = b.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (b.length < 10) return;
        const big = b.readBigUInt64BE(2);
        if (big > BigInt(MAX_FRAME)) return this.#shut(new Error("DevTools frame too large"));
        length = Number(big);
        offset = 10;
      }
      if (length > MAX_FRAME) return this.#shut(new Error("DevTools frame too large"));
      const maskKey = masked ? b.subarray(offset, offset + 4) : null;
      if (masked) offset += 4;
      if (b.length < offset + length) return;
      let payload = b.subarray(offset, offset + length);
      if (maskKey) payload = Buffer.from(payload.map((v, i) => v ^ maskKey[i & 3]));
      this.#buffer = b.subarray(offset + length);
      if (opcode === 0x8) return this.#shut(new Error("DevTools closed the connection"));
      if (opcode === 0x9) {
        this.#write(0xa, payload);
        continue;
      }
      if (opcode === 0xa) continue;
      if (opcode === 0x1 || opcode === 0x0) {
        this.#parts.push(Buffer.from(payload));
        if (this.#parts.reduce((n, p) => n + p.length, 0) > MAX_FRAME) return this.#shut(new Error("DevTools message too large"));
        if (fin) {
          const text = Buffer.concat(this.#parts).toString("utf8");
          this.#parts = [];
          this.#onMessage(text);
        }
      }
    }
  }

  #onMessage(text) {
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (!Number.isInteger(message?.id)) return; // events: not used
    const waiter = this.#pending.get(message.id);
    if (!waiter) return;
    this.#pending.delete(message.id);
    clearTimeout(waiter.timer);
    if (message.error) waiter.reject(coded(`DevTools refused ${waiter.method}: ${String(message.error.message ?? "error").slice(0, 300)}`, "failed"));
    else waiter.resolve(message.result ?? {});
  }

  #shut(error) {
    if (this.#closed) return;
    this.#closed = true;
    try {
      this.#socket.destroy();
    } catch {}
    for (const waiter of this.#pending.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(coded(`${error.message} (during ${waiter.method})`, "no_devtools"));
    }
    this.#pending.clear();
    for (const fn of this.#onClose) fn();
  }
}

const PAGE_TYPES = new Set(["page", "webview", "app"]);
const INTERNAL_URL = /^(devtools|chrome|chrome-extension|chrome-untrusted|edge|brave):/i;

// Pages a script can read: [{id, type, title, url}].
export async function listTargets(conn) {
  const { targetInfos = [] } = await conn.send("Target.getTargets");
  return targetInfos
    .filter((t) => PAGE_TYPES.has(t.type) && !INTERNAL_URL.test(String(t.url ?? "")))
    .map((t) => ({ id: String(t.targetId), type: String(t.type), title: String(t.title ?? ""), url: String(t.url ?? "") }));
}

// The page to read: `target` is a target id, or text found in a page's
// title or URL; with none, the page whose title the app's front window
// shows (`hint`), else the only page.
export function pickTarget(targets, { target, hint } = {}) {
  if (!targets.length) throw coded("The app has no web pages open to read", "not_found");
  if (target != null) {
    const want = String(target);
    const byId = targets.find((t) => t.id === want);
    if (byId) return byId;
    const lower = want.toLowerCase();
    const hits = targets.filter((t) => t.title.toLowerCase().includes(lower) || t.url.toLowerCase().includes(lower));
    if (hits.length === 1) return hits[0];
    if (!hits.length) throw coded(`No page matches ${JSON.stringify(want)}; app.dom.targets() lists them`, "not_found");
    throw coded(`${hits.length} pages match ${JSON.stringify(want)}; pass a target id from app.dom.targets()`, "bad_request");
  }
  if (targets.length === 1) return targets[0];
  if (hint) {
    const h = String(hint).toLowerCase();
    const hits = targets.filter((t) => t.title && h.startsWith(t.title.toLowerCase()));
    if (hits.length) return hits.sort((a, b) => b.title.length - a.title.length)[0];
  }
  throw coded(`The app has ${targets.length} pages; pass {target} (an id, or text in its title or URL) from app.dom.targets()`, "bad_request");
}

// The fixed read run in the page, in an isolated world (page scripts cannot
// see or change it, and it uses the DOM's own functions, not ones the page
// replaced). Inputs go in as JSON, never as code.
function readScript(op, { selector, max, maxText }) {
  const input = JSON.stringify({ op, selector: selector ?? null, max, maxText, budget: MAX_RESULT_CHARS });
  return `(() => {
  const { op, selector, max, maxText, budget } = ${input};
  // The DOM's own getters, not properties an element may shadow (a <form>
  // with a field named "id" or "getAttribute").
  const E = Element.prototype, H = HTMLElement.prototype;
  const call = (proto, name, el, ...args) => Object.getOwnPropertyDescriptor(proto, name).value.apply(el, args);
  const get = (proto, name, el) => Object.getOwnPropertyDescriptor(proto, name).get.call(el);
  const tagOf = (e) => get(E, "tagName", e);
  const attr = (e, a) => call(E, "getAttribute", e, a);
  const isPassword = (e) => tagOf(e) === "INPUT" && String(attr(e, "type") ?? "").toLowerCase() === "password";
  const clip = (s, n) => { s = String(s ?? ""); return s.length > n ? s.slice(0, n) + "…" : s; };
  const squash = (s) => String(s ?? "").replace(/\\s+/g, " ").trim();
  const textOf = (e) => (e instanceof HTMLElement ? get(H, "innerText", e) : get(Node.prototype, "textContent", e));
  // outerHTML with password fields' value attributes taken out.
  const htmlOf = (e) => {
    const copy = call(Node.prototype, "cloneNode", e, true);
    const all = [copy, ...call(E, "querySelectorAll", copy, "input")];
    for (const x of all) if (x instanceof Element && isPassword(x)) call(E, "removeAttribute", x, "value");
    return get(E, "outerHTML", copy);
  };
  let els;
  try { els = selector ? Array.from(call(Document.prototype, "querySelectorAll", document, selector)) : [document.body ?? document.documentElement]; }
  catch (e) { return { error: "bad_selector", message: String(e && e.message || e) }; }
  const count = els.length;
  els = els.slice(0, max);
  const base = { url: location.href, title: document.title, count };
  let used = 0, truncated = false;
  const items = [];
  const attrs = ["role", "name", "aria-label", "title", "placeholder", "href", "type", "data-testid", "alt"];
  for (const e of els) {
    if (used >= budget) { truncated = true; break; }
    let item;
    try {
      if (op === "html") item = clip(htmlOf(e), maxText);
      else if (op === "text") item = clip(textOf(e), maxText);
      else {
        const r = call(E, "getBoundingClientRect", e);
        const style = getComputedStyle(e);
        item = { tag: tagOf(e).toLowerCase() };
        const id = get(E, "id", e);
        if (id) item.id = String(id);
        const cls = squash(attr(e, "class")).split(" ").filter(Boolean).slice(0, 6);
        if (cls.length) item.classes = cls;
        for (const a of attrs) { const v = attr(e, a); if (v != null && v !== "") item[a] = clip(v, 300); }
        const text = squash(textOf(e));
        if (text) item.text = clip(text, maxText);
        const tag = tagOf(e);
        if (isPassword(e)) item.password = true;
        else if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") item.value = clip(e.value, maxText);
        if (tag === "INPUT" && e.checked === true) item.checked = true;
        if (call(E, "hasAttribute", e, "disabled")) item.disabled = true;
        item.visible = r.width > 0 && r.height > 0 && style.visibility !== "hidden" && style.display !== "none";
        item.rect = [r.x, r.y, r.width, r.height].map(Math.round);
      }
    } catch (error) {
      item = op === "query" ? { tag: "?", error: clip(String(error && error.message || error), 200) } : "";
    }
    used += JSON.stringify(item).length;
    items.push(item);
  }
  return { ...base, items, ...(truncated ? { truncated: true } : {}) };
})()`;
}

// Runs one read op on a connection. `conn` is the browser-level connection.
export async function runDomOp(conn, { op, selector, target, hint, max = 50, maxText = 300 }) {
  if (!DOM_OPS.has(op)) throw coded(`Refused: unknown dom op ${String(op).slice(0, 40)}`, "bad_request");
  const targets = await listTargets(conn);
  if (op === "targets") return { targets };
  const page = pickTarget(targets, { target, hint });
  const { sessionId } = await conn.send("Target.attachToTarget", { targetId: page.id, flatten: true });
  try {
    const { frameTree } = await conn.send("Page.getFrameTree", {}, sessionId);
    const frameId = frameTree?.frame?.id;
    if (!frameId) throw coded("The page has no main frame yet", "not_visible");
    const { executionContextId } = await conn.send("Page.createIsolatedWorld", { frameId, worldName: "nostrings-dom", grantUniveralAccess: false }, sessionId);
    const { result, exceptionDetails } = await conn.send("Runtime.evaluate", { expression: readScript(op, { selector, max, maxText }), contextId: executionContextId, returnByValue: true, silent: true }, sessionId);
    if (exceptionDetails) throw coded(`Reading the page failed: ${String(exceptionDetails.exception?.description ?? exceptionDetails.text ?? "error").slice(0, 300)}`, "failed");
    const value = result?.value;
    if (value?.error === "bad_selector") throw coded(`Bad CSS selector: ${String(value.message).slice(0, 300)}`, "bad_request");
    return { target: page, ...value };
  } finally {
    await conn.send("Target.detachFromTarget", { sessionId }).catch(() => {});
  }
}
