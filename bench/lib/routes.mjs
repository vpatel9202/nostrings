// How each nostrings input reached the app during one run, from nostrings'
// own action log (~/.nostrings/actions.log). The cursor watch only sees that
// the pointer moved; this says whether nostrings sent any pointer input on
// the foreground route, the one route that moves the real pointer. A run
// with a cursor move and no foreground pointer input points away from
// nostrings (the harness, the system, or someone at the Mac).
import fs from "node:fs";
import { paths } from "../../src/config.mjs";

// Requests that post mouse events at a screen point when not in the background.
export const POINTER_ACTIONS = new Set(["click", "scroll", "drag", "hover", "gesture", "dropFiles"]);

// The benchmark's sessions name themselves "nostrings-bench" (MCP) and
// "nostrings bench (screenshot-first)"; other nostrings sessions on the Mac
// write to the same log and are left out, as is the harness's own oracle
// session ("nostrings bench oracle"), which sets up and checks tasks.
export const BENCH_CLIENT = /^nostrings(-bench$| bench \(screenshot-first\)$)/;

// Pure. `lines` are action-log lines (JSON strings); only the benchmark's,
// with a `ts` in [fromMs, toMs], count. Older logs leave foreground input without a
// route, so a pointer action with none counts as foreground. A foreground
// pointer action that failed may still have moved the pointer, so it counts
// toward foregroundPointer (but not toward routes).
// Returns {routes: {route: count}, foregroundPointer: count} or null when
// the window holds no entries.
export function foldRoutes(lines, fromMs, toMs) {
  const routes = {};
  let foregroundPointer = 0;
  let entries = 0;
  for (const line of lines) {
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const ts = Date.parse(entry?.ts);
    if (!(ts >= fromMs && ts <= toMs) || !BENCH_CLIENT.test(entry.client ?? "")) continue;
    entries += 1;
    const pointer = POINTER_ACTIONS.has(entry.action);
    const route = entry.route ?? (pointer ? "foreground" : null);
    if (entry.error) {
      // The log drops mode, so only an unrouted pointer failure is a maybe.
      if (pointer && !entry.route) foregroundPointer += 1;
      continue;
    }
    if (!route) continue;
    routes[route] = (routes[route] ?? 0) + 1;
    if (pointer && /^foreground/.test(route)) foregroundPointer += 1;
  }
  return entries ? { routes, foregroundPointer } : null;
}

// Reads the tail of the action log (it only grows, so the run's lines are at
// the end). Null when there is no log.
export function readRoutes(fromMs, toMs, { file = paths.log, tailBytes = 4 * 1024 * 1024 } = {}) {
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - tailBytes);
    const buffer = Buffer.alloc(size - start);
    fs.readSync(fd, buffer, 0, buffer.length, start);
    const lines = buffer.toString("utf8").split("\n");
    if (start > 0) lines.shift(); // a cut first line
    return foldRoutes(lines, fromMs, toMs);
  } catch {
    return null;
  } finally {
    if (fd != null) fs.closeSync(fd);
  }
}
