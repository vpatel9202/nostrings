// The same agent loop as agent.mjs, run on the maintainer's Claude subscription
// through the Claude Agent SDK. Only the setup's tools are offered (as one MCP
// server), with the same system prompt. Usage is read per API response from
// the SDK's stream events; cost is an estimate at API list prices so rows are
// comparable with the Messages API transport.
import { isDeepStrictEqual } from "node:util";
import { createSdkMcpServer, query, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { PRICES, costOf, promptTokens, resultStats, systemFor, turnCost } from "./agent.mjs";
import { LIMITS } from "./setups.mjs";

const PREFIX = "mcp__bench__";

// zod rewrites a schema on the way back out; drop what it adds so a real loss
// (a keyword zod ignores) shows up as a difference. zod also bounds every
// integer to the safe-integer range, reorders `required`, and writes a
// one-value enum as const; none of that changes what the schema allows.
function plain(s) {
  if (Array.isArray(s)) return s.map(plain);
  if (!s || typeof s !== "object") return s;
  const out = {};
  for (const [k, v] of Object.entries(s)) {
    if (k === "$schema" || ((k === "minimum" || k === "maximum") && Math.abs(v) === Number.MAX_SAFE_INTEGER) || (k === "additionalProperties" && v && typeof v === "object" && !Object.keys(v).length)) continue;
    if (k === "enum" && Array.isArray(v) && v.length === 1) out.const = v[0];
    else if (k === "required" && Array.isArray(v)) out.required = [...v].sort();
    else out[k] = plain(v);
  }
  return out;
}

// JSON Schema -> zod raw shape for tool(), refusing a lossy conversion.
export function schemaShape(name, inputSchema) {
  const schema = z.fromJSONSchema(inputSchema);
  if (!schema.shape) throw new Error(`Tool ${name}: input_schema is not an object schema`);
  if (!isDeepStrictEqual(plain(z.toJSONSchema(schema)), plain(inputSchema))) throw new Error(`Tool ${name}: input_schema does not survive conversion to zod; the model would see a different schema than on the API transport`);
  return schema.shape;
}

// Turns a stream of SDK messages into the per-response turns runAgent records.
// One API response = one turn; usage comes from message_start (input and cache)
// and message_delta (final output), because assistant messages carry a partial
// output count and repeat once per content block.
export function createRecorder(model, now = Date.now) {
  const turns = [];
  const meta = [];
  const models = new Set();
  const last = () => turns.at(-1);
  return {
    turns,
    models,
    drop() {
      turns.pop();
      meta.pop();
    },
    texts: () => meta.map((m) => m.text.join("\n").trim()),
    // Returns "start" when a new response begins, so the caller can check its caps first.
    stream(msg) {
      if (msg.parent_tool_use_id) return null;
      const e = msg.event;
      if (e.type === "message_start") {
        if (meta.at(-1)?.id === e.message.id) return null;
        const u = e.message.usage ?? {};
        models.add(e.message.model);
        turns.push({ input: u.input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0, output: 0, modelMs: 0, stop: null, calls: [] });
        meta.push({ id: e.message.id, t0: now(), text: [], write1h: u.cache_creation?.ephemeral_1h_input_tokens ?? 0 });
        const t = last();
        if (PRICES[model]?.longAbove && promptTokens(t) > PRICES[model].longAbove) t.longPrompt = true;
        return "start";
      }
      if (e.type === "message_delta" && turns.length) {
        last().output = e.usage?.output_tokens ?? last().output;
        last().stop = e.delta?.stop_reason ?? last().stop;
        last().modelMs = now() - meta.at(-1).t0;
      }
      return null;
    },
    assistant(msg) {
      if (msg.parent_tool_use_id || meta.at(-1)?.id !== msg.message.id) return;
      for (const b of msg.message.content) if (b.type === "text") meta.at(-1).text.push(b.text);
    },
    // A finished tool call belongs to the response whose tool_use it answers.
    call(name, input, results, ms) {
      const t = last();
      const stats = resultStats(results);
      t.toolMs = (t.toolMs ?? 0) + ms;
      t.resultChars = (t.resultChars ?? 0) + stats.chars;
      t.images = [...(t.images ?? []), ...stats.images];
      t.calls.push({ name, input, error: results[0]?.is_error === true, text: (results[0]?.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n") });
    },
    cacheWrite1h: () => meta.reduce((n, m) => n + m.write1h, 0),
  };
}

const sameModel = (seen, model) => seen === model || seen.startsWith(`${model}-`);

export async function runAgentSubscription({ model, effort, setup, prompt, followUps = [], maxTurns = 40, runCap = Infinity }) {
  const rec = createRecorder(model);
  const names = setup.tools.map((t) => t.name);
  // Fail on a lossy schema before anything is spent.
  const shapes = setup.tools.map((t) => schemaShape(t.name, t.input_schema));
  const fatal = (message) => Object.assign(new Error(message), { fatal: true });

  // The model may issue parallel calls; run them one at a time like the API loop does.
  let chain = Promise.resolve();
  let n = 0;
  const handle = (name) => (input) => {
    const run = chain.then(async () => {
      const started = Date.now();
      let results;
      try {
        results = await setup.execute([{ id: `toolu_bench_${++n}`, name, input }]);
      } catch (e) {
        results = [{ type: "tool_result", content: [{ type: "text", text: String(e.message) }], is_error: true }];
      }
      rec.call(name, input, results, Date.now() - started);
      const content = (results[0]?.content ?? []).map((c) => (c.type === "image" ? { type: "image", data: c.source.data, mimeType: c.source.media_type } : { type: "text", text: c.text }));
      return { content, isError: results[0]?.is_error === true };
    });
    chain = run.catch(() => {});
    return run;
  };
  // Claude Code saves a text result over 50,000 characters to a file and shows
  // the model a 2 KB preview; LIMITS in setups.mjs already caps text, so lift that.
  const tools = setup.tools.map((t, i) => {
    const def = tool(t.name, t.description ?? "", shapes[i], handle(t.name));
    def._meta = { ...def._meta, "anthropic/maxResultSizeChars": 2 * LIMITS.textChars };
    return def;
  });
  const server = createSdkMcpServer({ name: "bench", alwaysLoad: true, tools });

  const env = { ...process.env };
  for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_ADMIN_KEY"]) delete env[k];

  const texts = [prompt, ...followUps];
  let waiting;
  let resume;
  let done = false;
  async function* inputs() {
    for (const [i, text] of texts.entries()) {
      if (i > 0) {
        await waiting;
        if (done) return;
      }
      waiting = new Promise((r) => (resume = r));
      yield { type: "user", message: { role: "user", content: text }, parent_tool_use_id: null, session_id: "" };
    }
  }

  const segments = [];
  let segmentStart = 0;
  let stopReason = null;
  let apiError = null;
  let finalText = "";
  let halted = null;
  let result = null;
  let mismatch = false;
  let rateLimit = null;
  const q = query({
    prompt: inputs(),
    options: {
      model,
      effort,
      thinking: { type: "adaptive" },
      systemPrompt: systemFor(setup),
      tools: [],
      mcpServers: { bench: server },
      strictMcpConfig: true,
      settingSources: [],
      allowedTools: names.map((x) => PREFIX + x),
      permissionMode: "dontAsk",
      persistSession: false,
      includePartialMessages: true,
      // Backstop only; the loop below stops the run at maxTurns itself.
      maxTurns: maxTurns + 5,
      env,
    },
  });

  try {
    for await (const msg of q) {
      if (msg.type === "system" && msg.subtype === "init") {
        if (msg.apiKeySource !== "none") throw fatal(`the Agent SDK is using an API key (${msg.apiKeySource}), not the Claude login`);
        const want = names.map((x) => PREFIX + x).sort();
        if (!isDeepStrictEqual([...msg.tools].sort(), want)) throw fatal(`unexpected tools: ${msg.tools.join(", ")} (wanted ${want.join(", ")})`);
      } else if (msg.type === "rate_limit_event" && msg.rate_limit_info.status === "rejected") {
        rateLimit = `rate limit hit (${msg.rate_limit_info.rateLimitType ?? "unknown"})`;
      } else if (msg.type === "stream_event" && !halted) {
        if (rec.stream(msg) === "start") {
          const prior = rec.turns.slice(0, -1);
          if (![...rec.models].every((m) => sameModel(m, model))) mismatch = true;
          // Same checks, same order as runAgent, made when the next response starts.
          const spent = costOf(model, prior);
          const costliest = Math.max(0, ...prior.map((x) => turnCost(model, x)));
          if (prior.length >= maxTurns) halted = "max_turns";
          else if (prior.length > 0 && spent + 1.5 * costliest > runCap) halted = "run-cap";
          if (halted) {
            rec.drop();
            q.interrupt().catch(() => {});
          }
        }
      } else if (msg.type === "assistant" && !halted) {
        rec.assistant(msg);
      } else if (msg.type === "result") {
        result = msg;
        segments.push({ turns: rec.turns.length - segmentStart });
        segmentStart = rec.turns.length;
        if (msg.subtype !== "success" || msg.is_error) {
          if (!halted) {
            stopReason = "api-error";
            apiError = String(msg.errors?.join("; ") || msg.result || msg.subtype).slice(0, 500);
          }
        } else if (!halted) stopReason = rec.turns.at(-1)?.stop ?? stopReason;
        if (halted) stopReason = halted;
        await setup.onTurnEnd?.();
        if (["max_turns", "run-cap", "refusal", "api-error"].includes(stopReason) || mismatch) done = true;
        resume?.();
        if (done) break;
      }
    }
  } catch (e) {
    if (e.fatal) throw e;
    stopReason = "api-error";
    apiError = String(e.message).slice(0, 500);
  } finally {
    done = true;
    resume?.();
    q.close();
  }
  if (rateLimit) {
    apiError = [apiError, rateLimit].filter(Boolean).join("; ");
    stopReason ??= "api-error";
  }
  if (rec.turns.length && rec.turns.at(-1).stop !== "tool_use") finalText = rec.texts().at(-1) || (result?.result ?? "");

  const usage = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  for (const t of rec.turns) for (const k of Object.keys(usage)) usage[k] += t[k];
  const out = { usage, turns: rec.turns, segments, finalText, stopReason, apiError, cost: rec.turns.length ? costOf(model, rec.turns) : 0, transport: "subscription", sdkCostUsd: result?.total_cost_usd ?? 0, cacheWrite1h: rec.cacheWrite1h() };

  const sdkModels = Object.keys(result?.modelUsage ?? {});
  if (mismatch || sdkModels.some((m) => !sameModel(m, model))) out.stopReason = "model-mismatch";
  const sdk = sdkModels.reduce((s, m) => {
    const u = result.modelUsage[m];
    return { input: s.input + u.inputTokens, cacheWrite: s.cacheWrite + u.cacheCreationInputTokens, cacheRead: s.cacheRead + u.cacheReadInputTokens, output: s.output + u.outputTokens };
  }, { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 });
  if (result && !isDeepStrictEqual(sdk, usage)) out.usageMismatch = { perTurn: usage, sdk };
  return out;
}
