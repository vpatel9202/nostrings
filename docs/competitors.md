# Competitor review

Monthly review of computer-use tools for coding agents: what each does that
nostrings does not, and the bead filed for each gap worth closing. The
user-facing table is in [README › How it compares](../README.md#how-it-compares).

## 2026-12-09

**Method.** Each project's README, docs, and release notes, read on
2026-12-09 through a fetch service that served stored copies dated
2026-10-01 to 2026-12-07 (so a change made after a copy's date can be
missing). Nothing below was run; these are documented claims, not measured
results. Star counts are from those copies and are approximate. Compared
against nostrings at main `ca98b7b` (0.7.x plus PRs #64 to #81).

### What nostrings has that most of them don't

Checked against the same sources:

- **A script per step with persistent bindings.** Only Codex computer use
  (`cua_repl`), lcu (which runs Codex's runtime), and open-computer-use (a JS
  REPL since 1.0.0) share this shape. Every other tool is one tool call or
  CLI command per action, some with a fixed batch list.
- **Diffed text reads by default.** computer-use-mcp and macos-use also
  return diffs, but per action and alongside a screenshot or tree. No other
  tool found makes a text diff the default read.
- **Mac and Android in one session.** native-devtools-mcp and
  OpenComputerUse cover both, as separate tool calls; neither shares
  variables between devices in one script.
- **Saved scripts that rerun with no model.** Maestro flows, Terminator
  workflows, and OpenComputerUse recipes are the nearest; recipes still call
  a model to pick elements.
- **No vendor app or account.** Codex computer use and lcu need the ChatGPT
  app; Claude Code's built-in needs a Pro, Max, or Ultra plan (Team and
  Enterprise in beta).

### Tools reviewed

Named in the README before this review:

| Tool | Stars | What it has that nostrings lacks | Source |
|---|---|---|---|
| Claude Code built-in | n/a | Terminal kept out of screenshots; per-category tiers (view-only browsers, click-only terminals); iOS Simulator pane in the Desktop app | [docs](https://code.claude.com/docs/en/computer-use) |
| Codex computer use | n/a | Locked use: tasks keep running on a locked Mac (opt-in, installs an authorization plug-in); Windows | [docs](https://learn.chatgpt.com/docs/computer-use.md) |
| lcu | ~2.2k | Codex's runtime on Linux and Windows; approvals managed with Touch ID; Chrome control through the official extension | [repo](https://github.com/amontlabs/lcu) |
| agent-desktop | ~27k | macOS, Windows, Linux; `--stdin` keeps typed secrets out of process arguments; errors say whether a retry is safe; post-action waits pinned to the original window | [repo](https://github.com/vercel-labs/agent-desktop) |
| Peekaboo | ~5.4k | An Inspector app for the UI tree; Spaces commands; visual Q&A through local or remote models | [repo](https://github.com/openclaw/Peekaboo) |
| open-computer-use | ~2.9k | Locked use on macOS; experimental Linux and Windows | [repo](https://github.com/iFurySt/open-computer-use) |
| computer-use-mcp | ~46 | Each mutating action re-reads and reports whether the effect happened (`effect_not_verified`); per-app leases so two agents don't interleave in one app; confirmation gate before typing into password fields | [repo](https://github.com/minghinmatthewlam/computer-use-mcp) |
| cua / cua-driver | ~32k | macOS, Windows, Linux; a `bounded` mode that limits the agent to a reviewed tool manifest, fixed at launch; encrypted metadata-only action history with query tools; macOS and Linux VMs (Lume, Spaces) | [repo](https://github.com/trycua/cua) |
| native-devtools-mcp | ~140 | Chrome/Electron through CDP (21 tools); image template matching; on-demand screen recording; binary checksum `verify` | [repo](https://github.com/sh3ll3x3c/native-devtools-mcp) |
| OpenComputerUse | small | iOS; private Xvfb display per Linux session; HTTP API with per-device keys | [repo](https://github.com/IAmJSD/OpenComputerUse) |
| mobile-mcp | ~11k | iOS simulator and real devices; app install, uninstall, clear data; rotate and fold; GPS; device logs and crash reports; screen recording; sessions export to Mobilewright tests | [repo](https://github.com/mobile-next/mobile-mcp) |

Found by search for this review:

| Tool | Platforms | Stars | What it has that nostrings lacks | Source |
|---|---|---|---|---|
| Windows-MCP (CursorTouch) | Windows | ~7k | UIA tree plus optional DOM mode; HTTP transport with auth; tool allow and block lists | [repo](https://github.com/CursorTouch/Windows-MCP) |
| MacOS-MCP (CursorTouch) | macOS | ~240 | launchd service; streamable HTTP with bearer auth to drive a remote Mac | [repo](https://github.com/CursorTouch/MacOS-MCP) |
| macos-use (mediar-ai) | macOS | ~330 | Overlay that blocks stray user input during a run; click by label | [site](https://macos-use.dev/) |
| Terminator (mediar-ai) | Windows | ~1.7k | YAML/JSON workflows with jumps, fallbacks, partial runs and dry run; workflow recording | [repo](https://github.com/mediar-ai/terminator) |
| Leap MCP | macOS, iOS Simulator | new | iOS Simulator through its accessibility tree; SQLite evidence journal of observations and failure screenshots | [repo](https://github.com/gignit/leap-mcp) |
| munim-computer-use | macOS, Windows, Linux | small | Credential entry kept out of the model's context; per-site allow/ask/block rules for the browser | [repo](https://github.com/munimtechnologies/munim-computer-use) |
| computer-use-linux | Linux | ~740 | AT-SPI tree with paged reads; Wayland and X11 | [repo](https://github.com/agent-sh/computer-use-linux) |
| Maestro | Android, iOS, web | ~16k | YAML flows with built-in waits, written by an agent and replayed without one | [repo](https://github.com/mobile-dev-inc/maestro) |
| Midscene.js | web, Android, iOS, desktop | ~16k | Vision-only reads; HTML replay report per run with per-step cost | [repo](https://github.com/web-infra-dev/midscene) |
| appium-mcp | Android, iOS | ~510 | Real iOS devices; locator generation; test-code export; OpenTelemetry tracing | [repo](https://github.com/appium/appium-mcp) |
| ios-simulator-mcp | iOS Simulator | ~2.2k | Simulator video recording; paste-mode typing for non-ASCII | [repo](https://github.com/joshuayoes/ios-simulator-mcp) |
| Droidrun | Android, iOS | ~9.8k | Natural-language agent with a vision-only mode | [repo](https://github.com/droidrun/droidrun) |
| Microsoft UFO | Windows, Linux, Android | ~10k | Multi-device task graphs run in parallel | [repo](https://github.com/microsoft/UFO) |
| Agent S | Windows, macOS, Linux | ~13k | Screenshot agent with a grounding model; not a tool for coding agents | [repo](https://github.com/simular-ai/Agent-S) |
| AirMCP | macOS | small | Shortcuts and App Intents as a semantic route around the GUI; emergency-stop file | [repo](https://github.com/heznpc/airmcp) |

Archived since the last review, so dropped: UI-TARS-desktop (2026-11-09)
and macos-automator-mcp (2026-09-13).

### Gaps, ranked

Each is queued as a bead in
[internal/bead-queue/2026-12-09-competitor-gaps.sh](internal/bead-queue/2026-12-09-competitor-gaps.sh)
(label `competitor-gap`). Rank weighs how many competitors have it, how much
it changes what an agent can do, and cost.

| # | Gap | Pri | Who has it |
|---|---|---|---|
| 1 | iOS Simulator through Simulator.app's accessibility tree (spike) | P2 | mobile-mcp, Maestro, appium-mcp, ios-simulator-mcp, Leap, Midscene, Droidrun, Claude Desktop |
| 2 | Report when an action had no visible effect (done: no-effect notice, `app.lastEffect`) | P2 | computer-use-mcp |
| 3 | Type a secret the model never sees (done: `app.typeSecret`, Mac check pending) | P2 | agent-desktop, munim, computer-use-mcp (gate) |
| 4 | Errors say whether a retry is safe (done: `e.retry` and `e.hint`, docs/api.md "Errors and retries") | P2 | agent-desktop |
| 5 | Windows backend (epic: largest cost on the list) | P2 | agent-desktop, cua, Codex, Windows-MCP, Terminator, UFO, munim |
| 6 | Record a window to video or GIF during a script | P3 | mobile-mcp, ios-simulator-mcp, appium-mcp, native-devtools-mcp, cua |
| 7 | Same-app leases across sessions (done: `app_in_use`, `leaseSeconds`; Mac check pending) | P3 | computer-use-mcp |
| 8 | Android device tools: install, clear data, rotate, logs | P3 | mobile-mcp, appium-mcp |
| 9 | Run trace: one file per run with cells, reads and screenshots (done: `trace.enabled`, `nostrings trace`, Mac check pending) | P3 | Midscene, Leap, cua, appium-mcp |
| 10 | Chromium/Electron DOM through DevTools | P3 | native-devtools-mcp, Windows-MCP, munim |
| 11 | Linux backend | P3 | agent-desktop, cua, computer-use-linux, lcu |
| 12 | Record a user demonstration into a saved script | P3 | Terminator |
| 13 | Locked use (security tradeoff: maintainer decides) | P3 | Codex, open-computer-use |
| 14 | Run Shortcuts by name | P4 | AirMCP |
| 15 | Image template matching | P4 | native-devtools-mcp |

Already covered, so no bead: OCR (`app.ocr`), clipboard, `doctor --json`,
saved scripts, stale-element errors, background input, a drawn agent cursor,
a menu-bar item, Escape to stop a script, and per-app allow/deny lists.
Already tracked, so no new bead: a remote HTTP gateway (ns-c3z, analysis
only, nothing built).
