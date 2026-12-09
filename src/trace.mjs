// Run traces: with `trace.enabled` (or NOSTRINGS_TRACE=1), each session writes
// one folder under ~/.nostrings/traces with trace.jsonl (every cell's code,
// every request it made with timing and outcome, and the result the agent got)
// and the images that result showed. `nostrings trace` turns a folder into a
// static index.html. The broker writes it, from what it already redacted:
// typeSecret values never reach it (see Broker#scrub).
import fs from "node:fs";
import path from "node:path";
import { homeDir, VERSION } from "./config.mjs";

export const MAX_CODE = 100_000;
export const MAX_TEXT = 200_000;
export const MAX_PARAM_TEXT = 2_000;
// A record longer than this is replaced by its size; a trace past
// MAX_TRACE_BYTES (lines and images) stops, with a warning.
const MAX_LINE = 1_000_000;
const MAX_TRACE_BYTES = 256 * 1024 * 1024;
const MAX_INLINE_RESULT = 400;
const NAME = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-p\d+-\d+$/;

let nextTrace = 1;
const openHere = new Set(); // trace folders this process is writing

export function tracesDir() {
  return path.join(homeDir(), "traces");
}

function cap(text, max) {
  const s = String(text ?? "");
  return s.length > max ? `${s.slice(0, max)}\n… (${s.length - max} more characters not traced)` : s;
}

// What a request returned, small enough for one trace line: short JSON as is,
// otherwise its size (the agent-facing text is in the cell's result record).
export function resultSummary(result) {
  if (result === undefined || result === null) return null;
  if (typeof result === "object" && !Array.isArray(result) && typeof result.data === "string" && /^image\//.test(String(result.mimeType))) {
    return { image: result.mimeType, ...(Number.isFinite(result.width) ? { width: result.width, height: result.height } : {}) };
  }
  let json;
  try {
    json = JSON.stringify(result);
  } catch {
    return { type: typeof result };
  }
  if (json === undefined) return { type: typeof result };
  if (json.length <= MAX_INLINE_RESULT) return result;
  return Array.isArray(result) ? { items: result.length, bytes: json.length } : { bytes: json.length };
}

export class Trace {
  #file;
  #images;
  #nextImage = 1;
  #broken = false;
  #bytes = 0;

  // keep: how many trace folders to keep; older ones are deleted when a new
  // one starts. 0 keeps all.
  constructor({ client, platform, keep = 20 } = {}) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    this.name = `${stamp}-p${process.pid}-${nextTrace++}`;
    this.dir = path.join(tracesDir(), this.name);
    this.#file = path.join(this.dir, "trace.jsonl");
    this.#images = path.join(this.dir, "images");
    fs.mkdirSync(this.#images, { recursive: true, mode: 0o700 });
    fs.chmodSync(tracesDir(), 0o700);
    openHere.add(this.name);
    prune(keep, this.name);
    this.write({ type: "session", version: VERSION, client, platform: platform ?? null, pid: process.pid });
  }

  // One JSON line. Tracing must never break a call: a failed write stops
  // the trace and is reported once in the next result.
  write(record) {
    if (this.#broken) return;
    try {
      let line = JSON.stringify({ ts: new Date().toISOString(), ...record });
      if (Buffer.byteLength(line) > MAX_LINE) line = JSON.stringify({ ts: new Date().toISOString(), type: record.type, cell: record.cell, omitted: true, bytes: Buffer.byteLength(line) });
      if (!this.#budget(Buffer.byteLength(line) + 1)) return;
      fs.appendFileSync(this.#file, `${line}\n`, { mode: 0o600 });
    } catch (error) {
      this.#broken = `nostrings warning: the run trace stopped (${error.message}).`;
    }
  }

  #budget(bytes) {
    this.#bytes += bytes;
    if (this.#bytes <= MAX_TRACE_BYTES) return true;
    this.#broken = `nostrings warning: the run trace stopped at its ${MAX_TRACE_BYTES / 1024 / 1024} MB limit.`;
    return false;
  }

  // The session ended: the folder may be pruned from now on.
  close() {
    openHere.delete(this.name);
  }

  // Takes the "stopped" warning once.
  takeWarning() {
    const w = typeof this.#broken === "string" ? this.#broken : null;
    if (w) this.#broken = true;
    return w;
  }

  saveImage(image, cell) {
    if (this.#broken) return null;
    try {
      const ext = image.mimeType === "image/jpeg" ? "jpg" : "png";
      const name = `cell${cell}-${this.#nextImage++}.${ext}`;
      const bytes = Buffer.from(image.data, "base64");
      if (!this.#budget(bytes.length)) return null;
      fs.writeFileSync(path.join(this.#images, name), bytes, { mode: 0o600 });
      return `images/${name}`;
    } catch {
      return null;
    }
  }
}

// A trace whose session process is still running (a long-lived MCP server
// is often the oldest) is left alone.
function live(name) {
  const pid = Number(/-p(\d+)-\d+$/.exec(name)?.[1]);
  if (pid === process.pid) return openHere.has(name);
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

function prune(keep, current) {
  if (!(keep > 0)) return;
  try {
    const dirs = fs.readdirSync(tracesDir()).filter((n) => NAME.test(n) && n !== current && !live(n)).sort();
    for (const old of dirs.slice(0, Math.max(0, dirs.length - (keep - 1)))) {
      fs.rmSync(path.join(tracesDir(), old), { recursive: true, force: true });
    }
  } catch {
    // best effort
  }
}

// Trace folders, newest first.
export function listTraces() {
  try {
    return fs
      .readdirSync(tracesDir())
      .filter((n) => NAME.test(n))
      .sort()
      .reverse()
      .map((n) => path.join(tracesDir(), n));
  } catch {
    return [];
  }
}

// A trace folder by path, folder name, or nothing (the newest).
export function findTrace(which) {
  if (!which) {
    const [latest] = listTraces();
    if (!latest) throw new Error(`No traces yet in ${tracesDir()}. Set "trace": {"enabled": true} in the config, or NOSTRINGS_TRACE=1.`);
    return latest;
  }
  for (const dir of [which, path.join(tracesDir(), which)]) {
    if (fs.existsSync(path.join(dir, "trace.jsonl"))) return path.resolve(dir);
  }
  throw new Error(`No trace at ${which} (no trace.jsonl there or in ${tracesDir()}/${which})`);
}

export function readTrace(dir) {
  const records = [];
  for (const line of fs.readFileSync(path.join(dir, "trace.jsonl"), "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line));
    } catch {
      // a line cut by a crash
    }
  }
  return records;
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const json = (v) => (v === undefined || v === null ? "" : typeof v === "string" ? v : JSON.stringify(v));

// A static page for one trace: one section per cell with its code, its
// requests (method, app, params, time, outcome) and its result and images.
// No scripts, and nothing loaded from outside the folder.
export function renderHtml(records, { title = "nostrings trace" } = {}) {
  const session = records.find((r) => r.type === "session") ?? {};
  const cells = new Map();
  for (const r of records) {
    if (r.type === "session" || !Number.isInteger(r.cell)) continue;
    if (!cells.has(r.cell)) cells.set(r.cell, { calls: [], stops: [] });
    const c = cells.get(r.cell);
    if (r.type === "cell") c.start = r;
    else if (r.type === "call") c.calls.push(r);
    else if (r.type === "stop") c.stops.push(r);
    else if (r.type === "result") c.result = r;
  }
  const sections = [...cells].map(([id, c]) => {
    const ok = c.result ? c.result.ok : null;
    const status = ok === true ? "ok" : ok === false ? "failed" : "no result";
    const rows = c.calls
      .map(
        (r) => `<tr class="${r.error ? "err" : ""}"><td>${esc(r.ms)}</td><td>${esc(r.target)}</td><td>${esc(r.method)}</td><td>${esc(r.app)}</td><td><code>${esc(json(r.params))}</code></td><td>${
          r.error ? `<b>${esc(r.error.code)}</b> ${esc(r.error.message)}` : `${r.route ? `${esc(r.route)} ` : ""}<code>${esc(json(r.result))}</code>`
        }</td></tr>`,
      )
      .join("\n");
    const images = (c.result?.images ?? []).map((src) => `<a href="${esc(src)}"><img src="${esc(src)}" alt="${esc(src)}"></a>`).join("\n");
    return `<section class="${ok === false ? "failed" : ""}" id="cell${id}">
<h2>Call ${id}${c.start?.title ? `: ${esc(c.start.title)}` : ""} <span class="status">${status}${c.result ? `, ${esc(c.result.ms)} ms` : ""}</span></h2>
<p class="ts">${esc(c.start?.ts)}</p>
<pre class="code">${esc(c.start?.code)}</pre>
${c.calls.length ? `<details${c.calls.length <= 12 ? " open" : ""}><summary>${c.calls.length} request${c.calls.length === 1 ? "" : "s"}</summary><table><tr><th>ms</th><th>target</th><th>method</th><th>app</th><th>params</th><th>outcome</th></tr>\n${rows}</table></details>` : ""}
${c.stops.map((s) => `<p class="stop">Stopped (${esc(s.by)}): ${esc(s.reason)}</p>`).join("\n")}
${c.result ? `<pre class="result">${esc(c.result.text)}</pre>` : ""}
${images ? `<div class="images">${images}</div>` : ""}
</section>`;
  });
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'">
<title>${esc(title)}</title>
<style>
body{font:14px/1.45 -apple-system,system-ui,sans-serif;margin:24px auto;max-width:1100px;padding:0 16px;color:#1d1d1f;background:#fff}
h1{font-size:20px}h2{font-size:16px;margin:0}.status{font-weight:normal;color:#666;font-size:13px}
section{border:1px solid #ddd;border-left:4px solid #2a7;border-radius:6px;padding:12px 16px;margin:16px 0}
section.failed{border-left-color:#c33}.ts{color:#888;font-size:12px;margin:2px 0 8px}
pre{white-space:pre-wrap;word-break:break-word;background:#f6f6f7;padding:8px 10px;border-radius:4px;font:12px/1.4 ui-monospace,Menlo,monospace;max-height:480px;overflow:auto}
pre.result{background:#f3f7f3}table{border-collapse:collapse;width:100%;font-size:12px;margin:6px 0}
td,th{border-bottom:1px solid #eee;padding:3px 6px;text-align:left;vertical-align:top}td code{word-break:break-all}
tr.err td{background:#fdf0f0}.stop{color:#c33}.images img{max-width:100%;border:1px solid #ddd;margin:6px 0}
@media (prefers-color-scheme:dark){body{background:#1c1c1e;color:#eee}pre{background:#2a2a2d}pre.result{background:#25302a}section{border-color:#444}td,th{border-color:#333}tr.err td{background:#3a2525}}
</style></head><body>
<h1>${esc(title)}</h1>
<p>nostrings ${esc(session.version)} · ${esc(session.client)} · ${esc(session.platform)} · started ${esc(session.ts)} · ${cells.size} call${cells.size === 1 ? "" : "s"}</p>
${sections.join("\n")}
</body></html>
`;
}

// Writes index.html into a trace folder and returns its path.
export function writeHtml(dir) {
  const file = path.join(dir, "index.html");
  fs.writeFileSync(file, renderHtml(readTrace(dir), { title: `nostrings trace ${path.basename(dir)}` }), { mode: 0o600 });
  return file;
}
