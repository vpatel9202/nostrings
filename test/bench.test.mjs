// Pure parts of the benchmark's report: percentiles, Wilson intervals, and
// the focus and cursor watch. No apps, no model calls.
import assert from "node:assert/strict";
import test from "node:test";
import { brokenSetup, everyCallFailed, setupFailure } from "../bench/lib/metrics.mjs";
import { median, p90, percentile, wilson } from "../bench/lib/stats.mjs";
import { foldRoutes } from "../bench/lib/routes.mjs";
import { foldWatch } from "../bench/lib/watch.mjs";
import { routeOf } from "../src/broker.mjs";

const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} is not within ${eps} of ${b}`);

test("p90 is the nearest-rank value and skips missing data", () => {
  assert.equal(p90([]), null);
  assert.equal(p90([null, undefined]), null);
  assert.equal(p90([7]), 7);
  assert.equal(p90([1, 2, 3]), 3);
  assert.equal(p90([10, 9, 8, 7, 6, 5, 4, 3, 2, 1]), 9);
  assert.equal(p90([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), 10);
  assert.equal(percentile([5, 1, 3], 0.5), 3);
  assert.equal(median([1, 2, 3, 4]), 2.5);
});

test("Wilson 95% interval for pass rates", () => {
  assert.equal(wilson(0, 0), null);
  const half = wilson(5, 10);
  near(half.lo, 0.2366);
  near(half.hi, 0.7634);
  const none = wilson(0, 10);
  assert.equal(none.lo, 0);
  near(none.hi, 0.2775);
  const all = wilson(10, 10);
  near(all.lo, 0.7225);
  assert.equal(all.hi, 1);
  const one = wilson(1, 1);
  near(one.lo, 0.2065);
  assert.equal(one.hi, 1);
});

test("focus steals count departures from the starting app", () => {
  const s = (app, x = 100, y = 100) => ({ app, x, y });
  assert.equal(foldWatch([]), null);
  assert.equal(foldWatch([null, null]), null);
  const quiet = foldWatch([s("a"), s("a"), s("a")]);
  assert.equal(quiet.focusSteals, 0);
  assert.equal(quiet.cursorMoved, false);
  // Away, away, back, away again: two departures.
  const stolen = foldWatch([s("a"), s("b"), s("c"), s("a"), s("b")]);
  assert.equal(stolen.focusSteals, 2);
  assert.deepEqual(stolen.otherApps.sort(), ["b", "c"]);
});

test("cursor movement beyond the tolerance counts", () => {
  const s = (x, y) => ({ app: "a", x, y });
  assert.equal(foldWatch([s(10, 10), s(11, 11)]).cursorMoved, false);
  const moved = foldWatch([s(10, 10), s(10, 10), s(40, 50), s(10, 10)]);
  assert.equal(moved.cursorMoved, true);
  assert.equal(moved.cursorMaxPx, 50);
  // Put back by the end; no times given.
  assert.equal(moved.cursorEndPx, 0);
  assert.equal(moved.cursorFirstMoveMs, null);
  const t = (x, y, ms) => ({ app: "a", x, y, t: ms });
  const left = foldWatch([t(0, 0, 0), t(1, 0, 300), t(30, 40, 600), t(30, 40, 900)]);
  assert.equal(left.cursorFirstMoveMs, 600);
  assert.equal(left.cursorEndPx, 50);
});

test("action-log routes: the run's bench lines, foreground pointer input counted", () => {
  const at = (ms) => new Date(Date.UTC(2026, 11, 10, 0, 0, 0, ms)).toISOString();
  const from = Date.parse(at(1000));
  const to = Date.parse(at(9000));
  const line = (ms, fields, client = "nostrings-bench") => JSON.stringify({ app: "x", ...fields, ts: at(ms), client });
  const lines = [
    line(500, { action: "click" }), // before the run
    line(1500, { action: "click", route: "background" }),
    line(2000, { action: "performAction", route: "accessibility" }),
    line(2500, { action: "click" }), // an older log: foreground left unnamed
    line(3000, { action: "scroll", route: "foreground" }),
    line(3500, { action: "keys", route: "foreground" }),
    line(4000, { action: "setValue" }),
    line(4500, { action: "click", error: "no_window" }),
    line(5000, { action: "click" }, "Claude Code"), // another session on the Mac
    "not json",
    line(9500, { action: "click" }), // after the run
  ];
  assert.deepEqual(foldRoutes(lines, from, to), {
    routes: { background: 1, accessibility: 1, foreground: 3 },
    foregroundPointer: 3,
  });
  assert.equal(foldRoutes([line(500, { action: "click" })], from, to), null);
  const oracle = JSON.stringify({ action: "click", ts: at(2000), client: "nostrings bench oracle" });
  assert.equal(foldRoutes([oracle], from, to), null);
  const shot = JSON.stringify({ action: "click", ts: at(2000), client: "nostrings bench (screenshot-first)" });
  assert.equal(foldRoutes([shot], from, to).foregroundPointer, 1);
});

test("the action log names the foreground route for macOS input", () => {
  assert.deepEqual(routeOf({ route: "background" }, "click", { mode: "background" }), { route: "background" });
  assert.deepEqual(routeOf({ route: "background", focusRestored: true }, "click", {}), { route: "background (focus restored)" });
  assert.deepEqual(routeOf({}, "click", { x: 1, y: 2 }), { route: "foreground" });
  assert.deepEqual(routeOf({}, "keys", {}), { route: "foreground" });
  assert.deepEqual(routeOf({}, "click", { mode: "background" }), {});
  assert.deepEqual(routeOf({}, "setValue", {}), {});
  assert.deepEqual(routeOf({ route: "touch" }), { route: "touch" });
});

// The subscription transport needs bench's own dependencies (Agent SDK, zod); a
// root-only checkout skips these.
const sub = await import("../bench/lib/agent-sdk.mjs").catch(() => null);
const skip = sub ? false : "bench dependencies are not installed";

// One API response as the SDK streams it: message_start, one assistant message
// per content block (each repeating the id and a partial usage), message_delta.
function response(id, { usage, output, stop, blocks }) {
  const model = "claude-sonnet-5-5";
  return [
    { type: "stream_event", parent_tool_use_id: null, event: { type: "message_start", message: { id, model, usage } } },
    ...blocks.map((b) => ({ type: "assistant", parent_tool_use_id: null, message: { id, content: [b], usage: { ...usage, output_tokens: 24 } } })),
    { type: "stream_event", parent_tool_use_id: null, event: { type: "message_delta", delta: { stop_reason: stop }, usage: { output_tokens: output } } },
  ];
}

test("the recorder counts one turn per response, with output from message_delta", { skip }, () => {
  const rec = sub.createRecorder("claude-sonnet-5-5", () => 0);
  const u1 = { input_tokens: 10, cache_creation_input_tokens: 1000, cache_read_input_tokens: 0, cache_creation: { ephemeral_1h_input_tokens: 1000 } };
  const u2 = { input_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 1000 };
  const msgs = [
    ...response("m1", { usage: u1, output: 171, stop: "tool_use", blocks: [{ type: "text", text: "looking" }, { type: "tool_use", id: "t1", name: "mcp__bench__js", input: {} }] }),
    ...response("m2", { usage: u2, output: 20, stop: "end_turn", blocks: [{ type: "text", text: "DONE" }] }),
  ];
  const sizes = [];
  for (const m of msgs) {
    if (m.type === "stream_event") rec.stream(m);
    else rec.assistant(m);
    if (m.event?.type === "message_delta" && rec.turns.length === 1) {
      // The tool answers the first response before the second begins.
      rec.call("js", { code: "1" }, [{ type: "tool_result", content: [{ type: "text", text: "abc" }, { type: "image", source: { data: "", media_type: "image/png" } }] }], 7);
      sizes.push(rec.turns.length);
    }
  }
  assert.equal(rec.turns.length, 2);
  assert.deepEqual([rec.turns[0].input, rec.turns[0].cacheWrite, rec.turns[0].output, rec.turns[0].stop], [10, 1000, 171, "tool_use"]);
  assert.deepEqual([rec.turns[1].cacheRead, rec.turns[1].output, rec.turns[1].stop], [1000, 20, "end_turn"]);
  assert.equal(rec.turns[0].calls.length, 1);
  assert.equal(rec.turns[0].calls[0].name, "js");
  assert.equal(rec.turns[0].calls[0].text, "abc");
  assert.equal(rec.turns[0].toolMs, 7);
  assert.equal(rec.turns[0].resultChars, 3);
  assert.equal(rec.turns[1].calls.length, 0);
  assert.equal(rec.cacheWrite1h(), 1000);
  assert.deepEqual(rec.texts(), ["looking", "DONE"]);
});

test("the recorder ignores subagent messages", { skip }, () => {
  const rec = sub.createRecorder("claude-sonnet-5-5");
  rec.stream({ type: "stream_event", parent_tool_use_id: "x", event: { type: "message_start", message: { id: "s", model: "m", usage: {} } } });
  assert.equal(rec.turns.length, 0);
});

test("a subscription estimate prices cache writes at the 5-minute rate", { skip }, async () => {
  const { costOf } = await import("../bench/lib/agent.mjs");
  // Sonnet: $2 in, $10 out, $0.2 cache read, $2.5 cache write per million tokens.
  near(costOf("claude-sonnet-5-5", [{ input: 1e6, cacheWrite: 1e6, cacheRead: 1e6, output: 1e6 }]), 2 + 2.5 + 0.2 + 10);
});

test("tool schemas must survive the zod round trip", { skip }, () => {
  const mcp = {
    type: "object",
    additionalProperties: false,
    properties: {
      code: { type: "string", description: "JavaScript to run." },
      timeout_ms: { type: "integer", description: "Limit." },
      mode: { type: "string", enum: ["a", "b"] },
      opts: { type: "object", properties: { deep: { type: "array", items: { type: "string" } } } },
    },
    required: ["code"],
  };
  assert.deepEqual(Object.keys(sub.schemaShape("js", mcp)), ["code", "timeout_ms", "mode", "opts"]);
  assert.ok(sub.schemaShape("js_reset", { type: "object", additionalProperties: false, properties: {} }));
  // zod reorders `required` and writes a one-value enum as const (ocu's drag, Peekaboo's verify_state).
  assert.ok(sub.schemaShape("drag", { type: "object", properties: { app: { type: "string" }, from_x: { type: "number" }, kind: { type: "string", enum: ["window_exists"] } }, required: ["app", "from_x", "kind"] }));
  // minProperties makes zod return something other than a plain object schema; either way it must throw.
  assert.throws(() => sub.schemaShape("lossy", { type: "object", properties: { a: { type: "string" } }, minProperties: 1 }), /input_schema/);
});

// The 2026-12-11 codex-cu run (ns-008): every cua call failed with this error,
// js_reset succeeded, and the model gave up. 36 runs went down as task failures.
const PIPE = "Error: Sky Computer Use native pipe startup failed";
const call = (name, error, text = "") => ({ name, error, text, input: {} });
const pipeRun = [{ calls: [call("js", true, PIPE)] }, { calls: [call("js_reset", false, "reset")] }, { calls: [call("js", true, PIPE)] }];

test("codex-cu's native pipe error is a setup failure, not a task failure", () => {
  assert.match(setupFailure("codex-cu", pipeRun), /codex-cu did not start: native pipe startup failed \(on js\)/);
  // Only for the setup it belongs to, and only on an errored call.
  assert.equal(setupFailure("nostrings", pipeRun), null);
  assert.equal(setupFailure("codex-cu", [{ calls: [call("js", false, PIPE)] }]), null);
  assert.equal(setupFailure("codex-cu", [{ calls: [call("js", true, "TypeError: x is undefined")] }]), null);
  // A js call that never touched cua can succeed without the service.
  const plain = { ...call("js", false, "2"), input: { code: "1 + 1" } };
  assert.match(setupFailure("codex-cu", [...pipeRun, { calls: [plain] }]), /did not start/);
  // The pipe came up after a reset and a cua call worked: a real run.
  const recovered = { ...call("js", false, "ok"), input: { code: "await cua.getApp('Calculator')" } };
  assert.equal(setupFailure("codex-cu", [...pipeRun, { calls: [recovered] }]), null);
});

test("a reset that succeeds doesn't hide that every real call failed", () => {
  assert.equal(everyCallFailed(pipeRun), true);
  assert.equal(everyCallFailed([{ calls: [call("js", true), call("js", false)] }]), false);
  assert.equal(everyCallFailed([{ calls: [call("js_reset", false)] }]), false);
  assert.equal(everyCallFailed([]), false);
});

test("a setup stops after three infrastructure runs in a row, retries included", () => {
  const fresh = () => ({ infra: new Map(), broken: new Map() });
  const infra = { infra: true };
  const s = fresh();
  assert.equal(brokenSetup(s, "codex-cu", infra), null);
  assert.equal(brokenSetup(s, "codex-cu", infra), null);
  assert.equal(brokenSetup(s, "codex-cu", infra), "infrastructure");
  // Counted per setup, and a real run resets the streak.
  const t = fresh();
  brokenSetup(t, "codex-cu", infra);
  brokenSetup(t, "nostrings", infra);
  brokenSetup(t, "codex-cu", { infra: false, allCallsFailed: false });
  assert.equal(brokenSetup(t, "codex-cu", infra), null);
  assert.equal(brokenSetup(t, "nostrings", infra), null);
  assert.equal(brokenSetup(t, "nostrings", infra), "infrastructure");
  // Three runs where every call failed stop it too.
  const u = fresh();
  const allFailed = { infra: false, allCallsFailed: true };
  brokenSetup(u, "cu", allFailed);
  brokenSetup(u, "cu", allFailed);
  assert.equal(brokenSetup(u, "cu", allFailed), "every tool call");
  // An infrastructure blip between them doesn't restart the count.
  const v = fresh();
  brokenSetup(v, "cu", allFailed);
  brokenSetup(v, "cu", allFailed);
  brokenSetup(v, "cu", infra);
  assert.equal(brokenSetup(v, "cu", allFailed), "every tool call");
});
