# nostrings

[![CI](https://github.com/vpatel9202/nostrings/actions/workflows/test.yml/badge.svg)](https://github.com/vpatel9202/nostrings/actions/workflows/test.yml)
[![npm](https://img.shields.io/npm/v/nostrings.svg)](https://www.npmjs.com/package/nostrings)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Platforms: macOS, Android](https://img.shields.io/badge/platforms-macOS%20%7C%20Android-lightgrey.svg)](#requirements-and-limits)

**Computer use for coding agents, with no strings attached.** Your agent
writes a few lines of JavaScript per step to drive your Mac apps and your
Android phone. It reads the accessibility tree as text diffs, not screenshots.
Input goes to apps in the background, so your mouse, keyboard and screen stay
yours. Many computer-use tools take one tool call per action and return a
screenshot or full tree each time; nostrings runs a whole step in one call
and, after the first read, prints only what changed.

![Someone browses Wikipedia in Safari while an agent works Calculator and types the result into TextEdit in the background](https://raw.githubusercontent.com/vpatel9202/nostrings/main/media/demo.gif)

Install it as a plugin, one command per agent:

```bash
claude plugin install nostrings --marketplace vpatel9202/nostrings   # Claude Code
codex plugin marketplace add vpatel9202/nostrings && codex plugin add nostrings@nostrings   # Codex
agy plugin install https://github.com/vpatel9202/nostrings          # Antigravity (untested)
```

The plugin brings the MCP server and the skill that teaches the agent the
loop. On a Mac, grant permissions once with `npx -y nostrings@0.7.0 setup`; Android
needs only `adb`. For any other agent, `npm install -g nostrings && nostrings
init` builds the Mac helper, asks for each permission, finds your agents
(Claude Code, Codex, Cursor, Gemini CLI, Grok CLI, OpenCode), shows the config
change for each and asks first, then runs a 20-second test.

## What a step looks like

One `js` tool call. The agent binds Calculator, types, and reads once:

```js
const calc = await ui.getApp("Calculator");
await calc.pressKey("Escape");
await calc.typeText("6*7=");
await calc.getAXState();
```

```
Calculator — window 0 "Calculator" — image 460x816 — changes since last read (~ changed, + added):
~					8 scroll area id=StandardInputView;value:42
~						9 text "Edit field" value="42"
```

On the next call `calc` is still bound, and the read shows only what changed.
The same session reaches your phone:

```js
const clock = await ui.device().getApp("Clock");   // Android, over adb
await clock.getAXState();
```

- **A script per step, not a tool call per click.** Bindings and helper
  functions persist across calls, so one call can click, type, loop, check and
  read.
- **Diffs, not screenshots.** The default read is the accessibility tree as
  text; later reads show only changes. When the tree is empty (remote
  desktops, canvases), `app.ocr()` reads the screen as text with clickable positions,
  also diffed, so even remote desktops rarely need an image.
- **Background by default.** Keys, clicks, drags and scrolls reach the app
  while you keep working in another one. On Android 14+ apps run on a hidden
  screen, so the phone's own screen is left alone.
- **Says when a click did nothing.** After a click, `typeText` or `setValue`,
  nostrings compares the window with the last read. If nothing changed, one
  line says so, so the agent does not assume the step worked. A change prints
  nothing extra. (New; unit-tested, not yet run on a Mac or phone.)
- **Hidden actions, one call.** Row actions that apps tuck behind swipes and
  hover buttons (archive, flag, delete) are accessibility actions. Reads list
  them by name and `app.performSecondaryAction(i, "Archive")` runs them, with
  no right-click menu or screenshot to find the button.
- **Web pages in Electron apps, when the tree is thin.** If you started an
  Electron app or Chrome with a debugging port, `app.dom.query("button")`
  reads its DOM: exact text, attributes, CSS selectors. Read only, asks
  first, and nostrings never opens a port itself. (New; tested on Chromium,
  not yet on a Mac.)
- **Mac and phone in one script.** A script can read a code from the phone's
  notifications and type it into a Mac app, with variables shared between
  the two.
- **Saved scripts.** Once a task works, the agent saves it, and you rerun it
  by name with no model at all: `nostrings script calc expr=1234*5678`.

In an [author-run test](#benchmark) of five setups on 12 macOS tasks with
Claude Sonnet 5.5, nostrings passed 36 of 36 runs at the lowest total cost,
$1.01 against $1.77 to $8.01, with the fewest round trips and 5 screenshots
against 60 to 657. Read the caveats before quoting it.

## Quickstart

Requires Node 20.10+. For the Mac side, also the Xcode command line tools
(`xcode-select --install`).

With Claude Code, Codex or Antigravity, install the plugin (commands at the
top, details in [docs/agents.md](docs/agents.md#plugins)), then on a Mac run
`npx -y nostrings@0.7.0 setup` once for the permissions. With any other agent:

```bash
npm install -g nostrings
nostrings init
```

Use one or the other on a Mac: both build the same helper, and two different
versions would each ask to rebuild it.

Then start a new agent session and ask:

> Use nostrings to open Calculator, work out 1234 * 5678, and tell me the result.

With a phone or emulator in `adb devices`:

> Use nostrings to open Clock on my phone and read the alarms.

**Android only?** `nostrings init --android-only` skips the Mac helper; Android
needs nothing but `adb`. **Prefer to do it by hand?** `nostrings setup`,
`nostrings doctor`, `nostrings smoke`, then
`claude mcp add --scope user nostrings -- nostrings mcp`. Every client's
config is in [docs/agents.md](docs/agents.md), and any agent that can run a
shell command can use `nostrings run` instead of MCP.

On a Mac, setup builds **Nostrings Helper.app** into `~/.nostrings/` and asks
you to turn it on under System Settings > Privacy & Security >
**Accessibility**, then **Screen & System Audio Recording**. The helper is its
own app, so one grant covers every agent and terminal. **Input Monitoring** is
optional (`nostrings setup --input-monitoring`) and only lets Escape stop a
script.

## Saved scripts

The part that keeps paying off. When a multi-step task works, the agent can
save it:

```js
ui.scripts.save("calc", `
const calc = await ui.getApp("Calculator");
await calc.pressKey("Escape");
await calc.typeText(args.expr + "=");
await calc.settle();
return (await calc.find({role: "text", label: "Edit field"}))?.value;
`, "Work out an expression in Calculator. args: expr");
```

From then on it is one call in any session, `await ui.scripts.run("calc",
{expr: "12*34"})`, or one command from any shell, with no model, tokens or
waiting on a reply:

```bash
nostrings script calc expr=12*34
nostrings scripts              # what you have saved
nostrings scripts --examples   # add the examples, including Mac + phone ones
```

Scripts are files in `~/.nostrings/scripts/` that you can read, edit and
share, and they never run unless called. See [examples/](examples/README.md).

## Benchmark

Twelve macOS tasks, five setups, three runs each, 2026-12-10 and 11, nostrings
0.7.0. Same model (Claude Sonnet 5.5, medium effort), prompt, and agent loop
for every setup; only the tool changes. Task prompts name no tool, and a
separate check that doesn't use the tool under test decides each result.

| Setup | Passed | Round trips | Images returned | Cost at list price |
|---|---|---|---|---|
| nostrings | 36/36 | 195 | 5 | $1.01 |
| Anthropic toolset, run by nostrings | 33/36 | 218 | 201 | $1.77 |
| agent-desktop | 36/36 | 352 | 60 | $3.90 |
| open-computer-use | 30/36 | 378 | 657 | $4.81 |
| Peekaboo | 35/36 | 454 | 207 | $8.01 |

![Median round trips and cost per task for each setup](bench/results/v2-final/chart.svg)

Codex computer use (`cua_repl`), in the [earlier run](bench/results/v2/summary.md),
is missing here: its service failed to start in all 36 runs.

With Claude Haiku 5.5 (two runs per task at low, medium and high effort),
nostrings passed 22, 20 and 22 of 24, the most or tied for the most at each
effort, and the Anthropic toolset passed 8 to 12 of 24.
[Haiku results](bench/results/v2-final/haiku/summary.md).

**Where nostrings did not win.** With Sonnet it was not cheapest on
`calculator` ($0.008 against $0.006) or `remote-desktop` ($0.093 against
$0.052); the Anthropic toolset was. It did not have the fewest round trips on
4 of the 12 tasks (on `coexistence` only against the Anthropic toolset's
failed runs), and was not the fastest on 7: the Anthropic toolset was
faster on six of those, and on `remote-desktop` it took 15 seconds against
nostrings's 35. agent-desktop also passed 36 of 36.

<details>
<summary><b>How much to trust this</b></summary>

- I wrote the tasks and ran the test, on one Mac. Several tasks
  (`bulk-entry`, `remote-desktop`, `coexistence`) were designed around things
  nostrings set out to do.
- With three runs per task, pass counts mean little: 36/36 has a 95% interval
  of 90 to 100%, and every other setup's interval overlaps it. The cost gap is the sturdier result,
  because it holds task by task: nostrings cost less than agent-desktop,
  open-computer-use and Peekaboo on all 12 tasks, and less than the Anthropic
  toolset on 10.
- The Anthropic toolset only runs on the API, so its cost is real. The other
  setups ran on a Claude subscription and their cost is an estimate at API
  list prices; that transport adds about 1,100 prompt tokens per request, which
  counts slightly against them.
- A harness bug made nostrings and the Anthropic toolset wait about a minute on
  `calculator`. Those cells, and the nostrings `remote-desktop` and
  `form-repeat` cells whose transcripts showed the same refusal, were rerun
  after the fix, and the table uses the reruns. A mouse-jiggler app was running during the test, which may have
  disturbed the setups that click with the real pointer.
- "Anthropic toolset" is Anthropic's API computer-use toolset, executed through
  nostrings's foreground route. It failed `coexistence` all three times because
  of that route, so that result doesn't describe a shipping product.
- Codex computer use (`cua_repl`) was in the 2026-11-03 run but not this one:
  its service failed to start in every run. agent-desktop ran through its CLI,
  not its MCP mode. Claude Code's built-in computer use was not in the test.
  Android was not part of the test.

Method, per-task numbers, and raw results: [bench/](bench/README.md) and
[bench/results/v2-final/summary.md](bench/results/v2-final/summary.md), with
caveats at the top. The earlier 2026-11-03 run, with Codex:
[bench/results/v2/summary.md](bench/results/v2/summary.md).

</details>

## Why not Claude Code's built-in computer use?

If it fits your setup, it is the easier choice: nothing to install, supported
by Anthropic, and it keeps your terminal out of screenshots. nostrings is for
the cases where it does not fit. From [Anthropic's docs](https://code.claude.com/docs/en/computer-use),
checked 2026-11-03:

| | Claude Code built-in | nostrings |
|---|---|---|
| Your other apps | Hidden while Claude works | Stay visible; input goes to the target app in the background |
| Default read | Downscaled screenshot | Accessibility text diff |
| Your phone | No | Android over adb (experimental) |
| Who can use it | Pro, Max, or Ultra through claude.ai; not Team, Enterprise, Bedrock, Google Cloud, or Foundry | Anyone; it never talks to a model or an account |
| Scripted runs | Not in `-p` mode | Saved scripts run with no model; the benchmark drove it unattended; `claude -p` with the nostrings MCP tool works (tested 2026-11-24) |
| Sessions | One at a time, enforced by a lock file | Named sessions run side by side; one session acts in an app at a time (an advisory lease), so two agents don't interleave input in one app |
| Remembering approvals | This session only | Allow for This Session or Always Allow |
| Browsers | View-only | Full control once you approve the browser, which is more power and more risk |

This compares documented behavior, not measured results.

## How it compares

Checked against each project's README and docs on 2026-11-03;
native-devtools-mcp, OpenComputerUse and mobile-mcp on 2026-11-19;
Windows-MCP, Maestro, and updates to open-computer-use and mobile-mcp on
2026-12-09; phone-harness on 2026-12-10. "—" means I could not confirm it from
those. More tools, and what each has that nostrings lacks:
[docs/competitors.md](docs/competitors.md).

| | Platforms | Actions per call | State between calls | Default read | Diffed reads | Background input | Needs |
|---|---|---|---|---|---|---|---|
| **nostrings** | macOS, Android (experimental) | many (one script) | persistent JS session | accessibility text | yes | yes | Xcode CLT to build the Mac helper; `adb` for Android |
| Claude Code built-in | macOS (CLI) | — | — | screenshot | — | no, hides other apps | Pro, Max, or Ultra |
| Codex computer use | macOS, Windows | many (one script) | persistent JS session | accessibility text | yes | yes on macOS | ChatGPT app and plugin |
| [lcu](https://github.com/amontlabs/lcu) | macOS (Apple silicon), Linux | as Codex; it runs Codex's runtime | as Codex | as Codex | as Codex | — | ChatGPT app installed |
| [agent-desktop](https://github.com/vercel-labs/agent-desktop) | macOS, Windows, Linux | one per command, plus `batch` | refs tied to a snapshot | accessibility tree JSON | — | yes | Homebrew or npm |
| [Peekaboo](https://github.com/openclaw/Peekaboo) | macOS 15+ | one per command | element IDs from a snapshot | screenshot or JSON UI map | — | yes | Homebrew or npm |
| [open-computer-use](https://github.com/iFurySt/open-computer-use) | macOS, Linux, Windows | one per MCP call; CLI has sequences | persistent JS REPL (since 1.0.0) | app state | — | — | npm |
| [computer-use-mcp](https://github.com/minghinmatthewlam/computer-use-mcp) | macOS 14+ | one per call | element IDs | screenshot and tree per action | — | yes | notarized binary |
| [cua-driver](https://github.com/trycua/cua) | macOS, Windows, Linux | — | — | — | — | yes | see its docs |
| [native-devtools-mcp](https://github.com/sh3ll3x3c/native-devtools-mcp) | macOS, Windows, Android, Chrome/Electron | one per call | — | — | — | yes on macOS (AX dispatch) | npm |
| [OpenComputerUse](https://github.com/IAmJSD/OpenComputerUse) | macOS, Linux, Windows, Android, iOS | one per call, plus step lists and recipes | session ids | — | — | yes | Homebrew or a binary |
| [mobile-mcp](https://github.com/mobile-next/mobile-mcp) | Android, iOS (no desktop) | one per call, plus a batch tool | — | accessibility tree | — | n/a | npm |
| [Windows-MCP](https://github.com/CursorTouch/Windows-MCP) | Windows | one per call | — | screenshot; UIA tree on request | — | — | see its docs |
| [Maestro](https://github.com/mobile-dev-inc/maestro) | Android, iOS, web | YAML flow | — | — | — | n/a | single CLI binary, MCP server built in |
| [phone-harness](https://github.com/phone-harness/phone-harness) | iPhone (through Mac iPhone Mirroring), Android, hosted phones (no desktop) | many (one Python script) | none, a new process per script | accessibility tree on Android, OCR on iPhone | no | yes on iPhone, except scrolls | uv and Python; macOS 15 and iOS 18 for iPhone |

**Pick something else if** you need Windows or Linux (agent-desktop, cua-driver,
lcu; Windows-MCP for Windows only), iOS (mobile-mcp, Maestro, OpenComputerUse; phone-harness for your own iPhone through iPhone Mirroring),
mobile test flows that run in CI (Maestro), a notarized binary with no build
step (computer-use-mcp), or want OpenAI's actual runtime and already have the
ChatGPT app (lcu).

## Safety

The first time a session touches an app, you get a dialog: Allow for This
Session, Always Allow, or Deny. Nothing is blocked outright. Terminals,
password managers, System Settings, messaging apps, and a few others always
ask, even under `allow-all`, unless you run `nostrings allow <bundle id>`; the
list is in [SECURITY.md](SECURITY.md#ask-first-apps). A script that had to bring
an app forward stops if you switch away. Scripts running in the background keep
going while you use other apps, and Escape stops any script if you grant Input
Monitoring. On Android, apps and screens that can move money, read messages
or codes, or change settings ask first in the same way, and so does reading
notifications. Every action is logged to `~/.nostrings/actions.log`. Turn on
run traces (`"trace": {"enabled": true}` or `NOSTRINGS_TRACE=1`) and each
session also records every call's code, requests, timing, result and images;
`nostrings trace` makes a page of it to debug or share a run
([cli.md](docs/cli.md#run-traces)).

Passwords and tokens never have to pass through the model: name them once
in the config (from an environment variable or the macOS Keychain, with the
apps they may go to) and the agent types them with `app.typeSecret("github")`.
The value goes only into a password field of a listed app and is scrubbed
from every read, error, and log line; limits (short secrets, browsers) and
what has been tested are in [SECURITY.md](SECURITY.md#secrets).

An approved app is approved for everything in it: allowing a browser lets the
agent use every site you are signed in to. nostrings does not screen page
content for prompt injection. Treat it like giving someone remote control of
that app. Details: [SECURITY.md](SECURITY.md).

## Requirements and limits

| Platform | Status |
|---|---|
| macOS | Works. Built for macOS 14+; tested only on macOS 27 (Apple silicon). |
| Android | Experimental. Hidden-screen sessions on Android 14+ (API 34); the phone's own screen below that. Tested on emulators API 34 to 37 and a Galaxy S24 Ultra (Android 17), over wireless debugging; see the [support matrix](docs/testing.md#android-support-matrix). |
| Windows | Planned (UI Automation). [Help wanted](#contributing). |
| Linux | Planned (AT-SPI; Wayland limited). [Help wanted](#contributing). |

- You build the Mac helper locally with the Xcode command line tools; there
  is no notarized binary yet.
- Background input on the Mac uses two private macOS calls, with a
  foreground fallback.
- Only Claude Code has been tested end to end, interactively and with
  `claude -p` (non-interactive, `--allowedTools mcp__nostrings__js`: it opened
  Calculator, computed 2+2, printed 4 and exited 0). The other clients'
  configs follow their documented formats.
- Known issue: while a background app's pop-up menu is open, macOS sends your
  keystrokes to that app ([details](docs/api.md#known-limits)).
- nostrings was called glovebox until 0.5.0
  ([upgrade notes](CHANGELOG.md#upgrading-from-glovebox)).

What has been run on real hardware, and how: [docs/testing.md](docs/testing.md).

## How it works

```
agent ──MCP stdio──▶ nostrings mcp ───────────┐
agent ──shell──▶ nostrings run ──▶ daemon ────┤
                                              ▼
            runner ◀──stdio──▶ broker (backends, approvals, action log)
   (persistent JS session; no files,            │
    network, sockets or processes)              │
                       ┌── Unix socket ─────────┴──────── adb ──┐
                       ▼                                        ▼
       Nostrings Helper.app (Swift: AX,       nostrings server on the phone
       CGEvent, ScreenCaptureKit, dialogs)    (Java, shell user: accessibility,
                                              input, hidden virtual displays)
```

Background input on the Mac uses two private macOS (SkyLight) functions,
looked up at runtime with a foreground fallback; `nostrings doctor` reports
which route you have. On Android, a small server runs with shell privileges
over ADB. It is a file pushed to the phone, not an installed app.
Everything else is public API. No OpenAI, Anthropic, or other vendor binaries.

## The API in one screen

- `ui.getApp(name)` launches or finds an app without stealing focus. `ui.listApps()`.
- `ui.device()` is an Android phone with the same `getApp` and app methods.
- `app.getAXState()` returns the accessibility tree as text; later reads are
  diffs. `{frames: true}` adds element boxes, `{disableDiffing: true}` the full tree.
- `app.find(query)`, `app.nodes()`, `app.text(i)` look things up silently;
  `app.expect(query)` checks a step inside a script.
- `app.click(target)`, `doubleClick`, `rightClick`, `scroll`, `scrollTo`,
  `drag`, `setValue`, `focus`, `selectText`, `menu(["File", "Export…"])`.
- `app.pressKey("ctrl+a")` uses xdotool names (`super` is Cmd). `app.typeText("text\n")`.
  `app.typeSecret("github")` types a configured password the model never sees.
- A click, `typeText` or `setValue` that leaves the window as it was prints
  `(no visible change: ...)`; `app.lastEffect` is `"changed"`, `"none"` or `null`,
  and `app.lastEffectChanges` lists what changed.
- Errors say whether a retry is safe: `e.retry` is `safe`, `check_first`
  (the action may have happened), `fix_first` or `no`, with a one-line `e.hint`.
- `app.getScreenshot()` is the only way to get an image; `app.ocr()` reads
  text from screens the tree cannot describe.
- `ui.scripts.save / list / run` for saved scripts; `ui.clipboard`,
  `ui.notifications()`, `ui.screenshot()` for the rest of the Mac.
- A target is an element index from the tree or `[x, y]` pixels in the
  window image, which is the screenshot's pixel space.

Full reference: [docs/api.md](docs/api.md), or `help()` inside a session.

## Contributing

The most wanted contributions are a **Windows** or **Linux** backend. A
backend is one native program that speaks JSON lines, and
`nostrings conformance` checks it without a Mac; start with
[Porting a backend](CONTRIBUTING.md#porting-a-backend). New
[example scripts](examples/README.md) are the easiest first pull request.
Questions and ideas go in
[Discussions](https://github.com/vpatel9202/nostrings/discussions).

## Docs

- [docs/api.md](docs/api.md): the scripting API, for agents and script authors.
- [docs/agents.md](docs/agents.md): attaching each MCP client or a shell-only agent.
- [docs/cli.md](docs/cli.md): every subcommand, flag, config key, and environment variable.
- [docs/recipes.md](docs/recipes.md) and [examples/](examples/README.md): scripts to copy.
- [docs/design.md](docs/design.md): decisions and their reasons.
- [docs/backend-protocol.md](docs/backend-protocol.md): the backend contract, for ports.
- [docs/testing.md](docs/testing.md): what has been run on real hardware.
- [docs/roadmap.md](docs/roadmap.md): planned work; nothing there is shipped.
- [docs/competitors.md](docs/competitors.md): monthly review of other computer-use tools and the gaps it found.
- [SECURITY.md](SECURITY.md), [CONTRIBUTING.md](CONTRIBUTING.md), [CHANGELOG.md](CHANGELOG.md).

## License

MIT
