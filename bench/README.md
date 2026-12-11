# nostrings benchmark

Runs the same seven macOS tasks through three computer-use setups with the
same model, prompt, and agent loop, and records what each run costs. Results
are raw JSON lines in `results/raw/`, one per run.

This folder is not part of the published package.

> Latest results: [results/v2-final/summary.md](results/v2-final/summary.md)
> (Sonnet 5.5) and [results/v2-final/haiku/summary.md](results/v2-final/haiku/summary.md)
> (Haiku 5.5, three efforts), 2026-12-10 and 11, with caveats at the top; runs
> left out are in `results/v2-final/excluded/`. Earlier: [results/v2/summary.md](results/v2/summary.md)
> (2026-11-03) and [results/v2/transcripts.tar.gz](results/v2/transcripts.tar.gz), the
> transcripts of those runs plus the 12 superseded Peekaboo runs. App and process
> names outside the test, and the home folder name, are redacted.

## Setups

| Setup | What the model gets | Notes |
|---|---|---|
| `nostrings` | The `js` and `js_reset` tools from `nostrings mcp` | Exactly what an MCP client sees. |
| `cu` | Anthropic's computer use toolset (`computer_toolset_20260801`) | Screenshot-first. Actions run through a nostrings session on its foreground route (window screenshots, raw pixel clicks, keys to the frontmost app), like Anthropic's reference environment, which drives a real display. |
| `ocu` | The 11 tools from [open-computer-use](https://github.com/iFurySt/open-computer-use) 1.1.3 (`ocu mcp`) | One action per call over the accessibility tree. |
| `codex-cu` | Codex computer use: the `js` and `js_reset` tools of the `cua_repl` MCP server bundled in the ChatGPT app, started with the command and environment from its Codex plugin config | No Codex and no OpenAI model; the same Claude loop as every other setup. App approvals arrive as MCP elicitations; the harness approves only the bench apps, for the session. The harness sends `turn_ended` after each user turn, as Codex does. Its first call returns about 20,000 characters of documentation, counted as shipped. The ChatGPT app writes that config from Codex's settings and leaves computer use out when Codex's computer-use plugins are off, so the harness adds `computer` to `CUA_REPL_ENABLED_SURFACES` and sets the computer-use instructions string the app writes when they are on, and prints which values it set. It does not set the other values the app writes in that case (trusted services and the Sky service paths), so run with Codex computer use on where possible. If the server's own text never mentions the `cua` API, the setup fails and the run is recorded as an infrastructure failure. Unit-tested only; not yet confirmed in a Mac run. |
| `agent-desktop` | One tool that runs the [agent-desktop](https://github.com/vercel-labs/agent-desktop) 1.1.0 CLI, described by its bundled `desktop` and macOS guides | Agents normally run it from a shell; here the tool runs only that binary. Screenshots come back as images. |
| `peekaboo` | The MCP tools of [Peekaboo](https://github.com/openclaw/Peekaboo) 4.9.7, started with `--allow-foreground`, without `agent` and `analyze` | Those two call their own AI model, so they are withheld. |

Choices that affect the comparison:

- **Same loop for every setup.** `lib/agent.mjs` calls the Messages API
  directly with adaptive thinking, one `effort` level, and automatic prompt
  caching. History is append-only: nothing is pruned or summarized.
- **System prompt.** One short prompt for every setup, plus the MCP server's
  own `instructions` when it sends them. All other guidance comes from each
  setup's tool descriptions.
- **Screenshot-first sees one window.** The `cu` screenshot is the target
  app's focused window (nostrings's default window, which skips tooltips and
  field editors) at nostrings's capture size (1568 px long side), not the
  whole display. On macOS 27 that capture includes the app's open menus. It is
  cheaper than a full-display screenshot, so it favors `cu`. Members the
  executor can't run (`zoom`, `left_mouse_down`, `left_mouse_up`, `hold_key`,
  `middle_click`) are withheld through `configs`.
- **Why foreground input for `cu`.** Anthropic's reference environment drives
  a real display, so `cu` clicks go to the front app. In the 2026-10-28
  baseline, nostrings's background pixel clicks also missed open pop-up menus;
  that is fixed since, but `cu` stays on the foreground route.
- **No refusal fallback.** A fallback model would mix two models in one
  measurement, so a refusal counts as a failed run.
- **Image types come from the bytes.** A tool that labels a JPEG as PNG
  (Codex's `cua_repl` does) would get a 400 from the API, so the harness
  sends the type the image data actually has.
- **Same result limits for every setup.** Tool text over 100,000 characters
  is truncated and images are scaled to a 1568 px long side
  (`LIMITS` in `lib/setups.mjs`), so no tool can send more than another.
- **Side doors fail the run.** A run whose tool inputs contain `require(`,
  `import(`, `fs.`, `child_process`, `exec(`, `spawn(`, `osascript`, or
  `defaults write` counts as failed, with the pattern in `detail`
  (`sideDoors`). A tool that is a full Node REPL could otherwise rename the
  file or write the setting without touching the UI.
- **Verification never uses the tool under test.** Each task checks files,
  `defaults`, or the fixture app's output file. Calculator's display is read
  by a separate nostrings session that the model never sees.
  That session takes no app lease, so the agent's first action in an app it
  just reset is never refused with `app_in_use` (before this fix,
  2026-12-10, calculator runs on nostrings and `cu` waited out a 60-second
  lease).

## Running on a Claude subscription

`node run.mjs --transport subscription ...` runs the same tasks and setups
through the Claude Agent SDK (`lib/agent-sdk.mjs`) on this machine's Claude
login, so no API key is needed. `ANTHROPIC_API_KEY` is removed from the child's
environment. The run stops as infrastructure if the SDK reports an API key, or
any tool other than the setup's own.

Each setup's tools are one in-process MCP server (`mcp__bench__<name>`), with
the same system prompt. Built-in tools, settings files, hooks, other MCP
servers and session files are off. Tool calls run one at a time. Recorded tool
names drop the `mcp__bench__` prefix. `cu` is refused, since Anthropic's
computer toolset is not an MCP tool.

Tokens are counted per API response from the SDK's stream events. `costUsd` is
an estimate at API list prices (`PRICES` in `lib/agent.mjs`, cache writes at
the 5-minute rate), so it compares with API rows. `sdkCostUsd` is Claude
Code's own figure, higher because it prices the 1-hour cache writes the
subscription uses. `cacheWrite1h` counts those tokens.

Claude Code adds about 1,100 prompt tokens to every request, even with no
tools (measured with an empty tool list), and about 1,600 with the nostrings
tools. In the pilot (calculator × nostrings, 2 round trips) the first request
had 2,958 prompt tokens, against 1,371 on the API transport. The estimate was
$0.0112, against $0.0068 to $0.0069 for the two API runs of 2026-11-03. Most of
the gap is the one-time cache write of the extra prefix (about $0.004 per run).
Later requests read it back for about $0.0003 each. Expect about $0.004 per run
plus $0.0003 per round trip above the API transport. That is large on two-step
tasks, and around 10% on tasks that cost $0.04 to $0.06. In the pilot, round
trips matched the API runs; what the extra prompt text says is not known, so it
could change behaviour on other tasks. The subscription's cache lives an hour,
so a run soon after another one with the same setup reads the shared prefix
instead of writing it: a second calculator pilot right after the first was
estimated at $0.0058.

Tool results: Claude Code saves a text result over 50,000 characters to a file
and shows the model a 2 KB preview, so the runner raises that per tool
(`anthropic/maxResultSizeChars`) above the bench's own 100,000-character cap; a
100,000-character result then reaches the model whole. Images are not cut:
Claude Code re-encodes them as JPEG, and the prompt grows by the same tokens as
the image's size predicts (about 2,010 for 1568x980). Effort is passed through:
the same prompt used 158 output tokens at `low` and 484 at `max`.

Rows and file names carry `transport` (files get `-subscription` before the
label). `--resume` refuses to mix transports, and `node report.mjs` reports API
rows unless given `--transport subscription`. `--transport all` keeps both and labels each row with
its transport (for `cu`, which only runs on the API, beside subscription
rows). `--latest-wins` lets a rerun file replace earlier files' runs of the
same setup, task, model, effort and transport, in the order the files are given.

Subscription usage limits apply. A rejected rate-limit event ends the run as an
API error.

Also tried on the subscription (2026-11-30): `form-repeat` passed with its
follow-up turns, and per-turn tokens matched Claude Code's totals exactly. A
run stopped by `--max-turns` records `usageMismatch`: the response cut off at the
cap is billed by Claude Code but left out of `costUsd`. The tool schemas of
`nostrings`, `ocu`, `codex-cu`, `agent-desktop` and `peekaboo` all survive the
conversion to zod; the check ignores what zod rewrites without changing the
meaning (order of `required`, a one-value `enum` written as `const`).

Measured 2026-11-30 on macOS 27, Claude Code 2.1.332, Agent SDK 0.3.332,
claude-sonnet-5-5 at medium effort.

## Tasks

| Task | App | Kind | Verified by |
|---|---|---|---|
| `calculator` | Calculator | text | display shows 68315 |
| `textedit-edit` | TextEdit | text | saved file contents |
| `finder-rename` | Finder | text | folder listing |
| `textedit-setting` | TextEdit settings | text | `defaults read com.apple.TextEdit RichText` |
| `form` | Bench Fixture (form) | text | fixture output file |
| `canvas` | Bench Fixture (canvas) | pixel | fixture output file |
| `form-repeat` | Bench Fixture (form) | text | fixture output file, five records |
| `bulk-entry` | Bench Fixture (form) | text | ten records from one prompt, in order |
| `large-table` | Bench Fixture (table) | text | the West total of 200 random rows |
| `remote-desktop` | Bench Fixture (remote) | pixel | the target row opened and confirmed |
| `signup-recovery` | Bench Fixture (signup) | text | account created with the suggested name |
| `coexistence` | Bench Fixture (form) + TextEdit | text | form record, and the user's typing intact |

`fixture/BenchFixture.swift` is a small AppKit app built on first run into
`.build/`. Its canvas draws numbered tiles with no accessibility children,
standing in for a remote desktop or a game. `form-repeat` is the replay
baseline: the same form five times in one conversation, with round trips
recorded per repetition.

The tasks added for v2 each test one thing the first seven did not:

- `bulk-entry`: ten records in one prompt, so a tool that can loop inside one
  call has room to.
- `large-table`: 200 rows with random values per launch. nostrings's default
  read stops at 800 elements, so the Answer field is not in the first read.
- `remote-desktop`: modeled on a remote desktop client. One
  accessibility node, 11 pt text, the target row's Open button is off to the
  right (scroll, or the Right arrow), the record loads two seconds after Open,
  and an untitled tooltip panel takes key focus. The view takes the first
  click even when its window isn't key, as remote clients do. The target ID
  is random per run.
- `signup-recovery`: the username check answers after two seconds with an
  alert sheet and a random suggestion, which the next step must use.
- `coexistence`: while the agent works, the harness types words into a
  TextEdit document, but only while that document is frontmost (System Events
  `keystroke`, so nothing is typed into another app). The run passes only if
  the form is right, every word arrived, and no word was blocked because
  another app was in front.

Every new task has a scripted solve that `--dry-run` runs through the
harness's own nostrings session, twice, to prove the task can be done and that
verify notices.

Task files live in `~/nostrings-bench/`. The harness touches only its own
documents and windows. It closes TextEdit only when no other document is open,
and restores the TextEdit default-format setting and your nostrings config when
it finishes.

## Running

Without an API key, add `--transport subscription` to any run below; see
[Running on a Claude subscription](#running-on-a-claude-subscription).

One-time setup:

```bash
cd bench && npm install
```

```bash
bench/node_modules/.bin/ocu doctor
```

`ocu doctor` asks you to grant Accessibility and Screen Recording to Open
Computer Use. Put your API key in `bench/.env` (gitignored) as
`ANTHROPIC_API_KEY=...`, or export it.

Check every task and setup without calling the model:

```bash
node bench/run.mjs --dry-run
```

Run the pilot, one pass of every task through every setup, capped at $10:

```bash
node bench/run.mjs --n 1 --budget 10
```

Options: `--setups nostrings,cu,ocu`, `--tasks calculator,form`, `--n 5`,
`--model claude-sonnet-5-5`, `--effort medium`, `--max-turns` (40; `bulk-entry`
and `form-repeat` allow 80), `--label v2` (a second file on the same day). Leave the Mac alone
while it runs: apps open on screen, and nostrings stops a script if you switch
into the app it is driving.

Spend and restarts:

- `--budget` caps the whole output file, including runs already in it. A run
  is skipped, and the file stops, when the remaining budget is under three
  times that task and setup's most expensive runs so far (p90).
- `--run-cap` caps one run (default $0.75 on Sonnet, scaled by input price,
  never under $0.30).
  It is checked before each request, so a looping run ends as
  `stopReason: "run-cap"` before it crosses the cap.
- `--stop-after-rep 1` stops after the first pass so you can look at it;
  `--resume <file>` continues a file, skipping every run already recorded.
  The file's first line records the git SHA and tool versions, and each resume
  adds a line. Resume refuses a different SHA unless you pass `--accept-sha
  <sha>`, for a change that cannot affect the runs already recorded. Paid runs need a clean checkout (`--allow-dirty`
  for throwaway runs).
- Infrastructure failures (a task or tool server that fails to start, an API
  error past 8 retries, a verify that throws, or a tool error that means the
  setup never came up) are recorded with `infra: true`, retried once, and
  left out of the report. The known setup errors are listed in
  `bench/lib/metrics.mjs` (`SETUP_FAILURES`); today that is codex-cu's
  "Sky Computer Use native pipe startup failed", which a failed run names in
  `error` (unless a later `cua` call succeeded, so the setup recovered). Three infrastructure runs in a row for one setup (a retry counts
  as a run), or three runs where every tool call errored (`js_reset` calls
  not counted), stop the file. Unit-tested on synthetic runs shaped
  like the 2026-12-11 codex-cu failure; not yet seen stopping a live run.
- Ctrl-C restores your settings; resume picks up where it stopped.
- `node bench/usage.mjs` checks the records against Anthropic's own usage
  data. It needs an Admin API key in `bench/.env` as `ANTHROPIC_ADMIN_KEY`.
  It prints the org's month-to-date billing and each key's usage, then the
  bench key's tokens beside the harness's. `--watch 5 --file <run.jsonl>
  --pid <pid>` repeats the check every 5 minutes during a run and sends the
  run Ctrl-C if the API side gets well ahead of the records; add
  `--org-cap 90 --cycle-start <YYYY-MM-DD>` to also stop when the org's
  spend this billing cycle comes within $1 of $90.
  `bench/session.sh <run.mjs options>` runs both together, with `CYCLE_START`
  set to the cycle's first day. When the run finishes, or the cap stops it, it
  writes the report to `results/v2/`, commits, and pushes.

## What each record holds

- `success`, `detail`, `error`, `stopReason`, `finalText`
- `roundTrips` (model calls) and `roundTripsPerSegment` (per user turn, for
  `form-repeat`)
- `usage`: `input` (uncached), `cacheWrite`, `cacheRead`, `output` tokens, and
  `costUsd` at list price
- `images`, `imagePixels`, and `imageTokensEst` (an estimate from image size;
  the API bills images inside input tokens and doesn't report them apart)
- `screenshotsOnTextTask`: images returned on tasks the tree can solve
- `resultChars`: text returned by tools
- `wallMs`, `modelMs`, `toolMs`
- `contextPerCall`: median and p90 growth of the prompt per request
- `sideDoors`, `longPromptTurns` (Haiku requests over 100K prompt tokens,
  billed at the higher rate), `smallWindowReads` (nostrings reads that landed
  on a tooltip-sized window)
- `focusSteals`, `focusOtherApps`, `cursorMoved`, `cursorMaxPx`: a host-side
  watch of the user's desktop while the agent runs (Mac tasks only; `null`
  otherwise). The harness polls the frontmost app's bundle id and the cursor
  position about three times a second (`lib/watch.mjs`). `focusSteals` counts
  departures from the app that was in front when the agent started;
  `cursorMoved` is true when the pointer got more than 2 points from where it
  started. Polling can miss a switch shorter than a poll, so both are lower
  bounds. `cursorEndPx` is the distance at the end (0 when the pointer was
  put back) and `cursorFirstMoveMs` when the move was first seen, in ms from
  the start. In every task but coexistence the task's app is already in
  front when the agent starts, so foreground input steals no focus there and
  shows up only as a cursor move.
- `routes`, `foregroundPointer` (nostrings and cu only): how each input
  reached the app, counted from nostrings' action log
  (`~/.nostrings/actions.log`, lines from the benchmark's own sessions while
  the run was watched), and how many clicks, scrolls, drags, hovers or
  gestures took the foreground route (failed ones included, since they may
  have moved it first), the route that moves the real pointer; background
  input is posted to the app's process and leaves it alone. A run with
  `cursorMoved` and `foregroundPointer: 0` most likely moved the cursor some
  other way (the harness, the system, someone at the Mac).
- `infra`: true for runs that say nothing about the tool
- `allCallsFailed`: the run made tool calls and every one errored (`js_reset` not counted)
- `reads` (nostrings only): `fullReads`, `diffReads`, `noChangeReads`,
  `reprints` (a full tree printed again for a window already printed), and
  `noChangeThenRead` (a "no change" result followed by another read before
  any action)

Per-run tool calls and results, without images, go to `results/transcripts/`
(gitignored; they can include window contents).

`node bench/report.mjs` writes `results/summary.md`, `results/chart.svg`, and
`results/speed.svg` from everything in `results/raw/`; pass files and `--out
<dir>` to report on one run. Speed counts passing runs only, and its totals
cover only the tasks every setup passed, so a fast failure does not look fast.
Tool time is the tool's own work, and model time depends on how many round trips
the tool needs and on API load. `results/pilot/` holds the first pass (one
run per task and setup), kept apart so it doesn't mix with the full runs.

## Report columns

`report.mjs` shows median / p90 for round trips, cost and wall time (p90 is
the nearest-rank 90th percentile; with few runs it is the worst run), the pass
rate with its Wilson 95% interval, and model and effort columns. Runs of
different models or efforts get separate rows rather than a shared median. The
pure parts (`lib/stats.mjs`, `lib/watch.mjs`'s `foldWatch`) are tested by
`npm test` (`test/bench.test.mjs`).

## Android tasks

`android-fixture-input` and `android-fixture-gestures` drive `ui.device()`
against the test app in `native/android/fixture` (`com.nostrings.fixture`),
whose labels report every tap, long press, typed character and slider move.
They run on the `nostrings` setup only and need the fixture built
(`npm run build:android`) and a device:

```bash
node bench/run.mjs --setups nostrings --tasks android-fixture-input,android-fixture-gestures --android-serial emulator-5554 --n 3
```

Calls, tokens, cost and time are recorded exactly as for Mac tasks. The
harness installs the fixture and force-stops it before each run, closes the
model's tool server, then reads the labels through its own short-lived
nostrings session to verify. The server for these tasks runs with
`NOSTRINGS_APPROVAL=allow-all`, as `smoke --android` does. Focus and cursor are
not measured for them. `--dry-run` skips them unless `--android-serial` is
given.
