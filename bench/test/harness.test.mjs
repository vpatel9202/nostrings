// Unit tests for the harness parts that decide spend and scoring. No model
// calls and no apps: `node --test bench/test/`.
import assert from "node:assert/strict";
import test from "node:test";
import { costOf, turnCost } from "../lib/agent.mjs";
import { quantile, sideDoors } from "../lib/metrics.mjs";
import { assertCodexComputerUse, CODEX_CU_INSTRUCTIONS, codexComputerUseEnv, LIMITS, mcpContentToApi } from "../lib/setups.mjs";

const turn = (input, cacheRead, output) => ({ input, cacheWrite: 0, cacheRead, output });

test("Haiku requests over 100K prompt tokens use the long rate card", () => {
  const short = turnCost("claude-haiku-5-5", turn(1000, 90_000, 1000));
  const long = turnCost("claude-haiku-5-5", turn(1000, 110_000, 1000));
  assert.ok(Math.abs(short - (1000 * 0.1 + 90_000 * 0.01 + 1000 * 0.5) / 1e6) < 1e-12);
  assert.ok(Math.abs(long - (1000 * 0.5 + 110_000 * 0.05 + 1000 * 2.5) / 1e6) < 1e-12);
  // Sonnet has one rate card at any length.
  assert.equal(costOf("claude-sonnet-5-5", [turn(0, 200_000, 0)]), 0.04);
});

test("tool inputs that reach around the UI are flagged", () => {
  const calls = (...inputs) => [{ calls: inputs.map((input) => ({ input })) }];
  assert.deepEqual(sideDoors(calls({ code: "await app.click(3); await app.typeText('x')" })), []);
  assert.deepEqual(sideDoors(calls({ code: "executeStep(); const fsx = 1" })), []);
  assert.equal(sideDoors(calls({ code: "fs.renameSync('a', 'b')" })).length, 1);
  assert.equal(sideDoors(calls({ code: "const cp = require('child_process')" })).length, 2);
  assert.equal(sideDoors(calls({ text: "defaults write com.apple.TextEdit RichText 0" })).length, 1);
});

test("quantiles skip missing values", () => {
  assert.equal(quantile([], 0.9), null);
  assert.equal(quantile([null, 0.02, 0.01, 0.1], 0.9), 0.1);
  assert.equal(quantile([3, 1, 2], 0.5), 2);
});

test("tool results are capped the same way for every setup", () => {
  const [block] = mcpContentToApi([{ type: "text", text: "x".repeat(LIMITS.textChars + 50) }]);
  assert.ok(block.text.length < LIMITS.textChars + 80);
  assert.match(block.text, /truncated by the benchmark/);
  assert.deepEqual(mcpContentToApi([]), [{ type: "text", text: "(no output)" }]);
});

test("an image's type comes from its bytes, not its label", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1]).toString("base64");
  const [block] = mcpContentToApi([{ type: "image", mimeType: "image/png", data: jpeg }]);
  assert.equal(block.source.media_type, "image/jpeg");
});

test("codex-cu runs with Codex computer use turned on", () => {
  // The config the ChatGPT app writes with Codex's computer-use plugins off.
  const off = codexComputerUseEnv({ CUA_REPL_ENABLED_SURFACES: "", OTHER: "kept" });
  assert.equal(off.CUA_REPL_ENABLED_SURFACES, "computer");
  assert.equal(off.NODE_REPL_INSTRUCTIONS_USE_CASE_COMPUTER_USE, CODEX_CU_INSTRUCTIONS);
  assert.equal(off.OTHER, "kept");
  assert.equal(codexComputerUseEnv({ CUA_REPL_ENABLED_SURFACES: "browser" }).CUA_REPL_ENABLED_SURFACES, "browser,computer");
  // A config that already has computer use is left as the app wrote it.
  const on = { CUA_REPL_ENABLED_SURFACES: "browser,computer", NODE_REPL_INSTRUCTIONS_USE_CASE_COMPUTER_USE: "custom" };
  assert.deepEqual(codexComputerUseEnv(on), on);
});

test("codex-cu refuses a server that only describes browser control", () => {
  const setup = (instructions, description) => ({ instructions, tools: [{ name: "js", description }] });
  assert.throws(() => assertCodexComputerUse(setup("Control the browser.", "Runs JavaScript with a browser tab.")), /does not describe/);
  // The instructions the harness itself supplies prove nothing.
  assert.throws(() => assertCodexComputerUse(setup(CODEX_CU_INSTRUCTIONS, "Runs JavaScript in cua_repl.")), /does not describe/);
  assert.throws(() => assertCodexComputerUse(setup("Computer Use is not enabled.", "")), /does not describe/);
  assert.ok(assertCodexComputerUse(setup(CODEX_CU_INSTRUCTIONS, "Call cua.getApp(bundleId) to drive an app.")));
});
