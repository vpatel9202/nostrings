#!/bin/sh
# Beads from the 2026-12-09 competitor review (docs/competitors.md).
# Written in a cloud session, which can't push beads. Run once on the Mac:
#   sh docs/internal/bead-queue/2026-12-09-competitor-gaps.sh && bd dolt push
# then delete this file in the next commit. Check `bd list -l competitor-gap`
# first: if these exist already, don't run it again.
set -e
mk() { # priority type title description
  bd create "$3" -p "$1" -t "$2" -l competitor-gap -d "$4"
}

mk 2 task "iOS Simulator: drive iOS apps through Simulator.app's accessibility tree (spike)" \
"**What:** No iOS support. Most mobile competitors have it (mobile-mcp, Maestro, appium-mcp, ios-simulator-mcp, Leap MCP, Midscene, Droidrun; Claude Desktop has an iOS Simulator pane). Leap MCP reads the simulator through its accessibility tree, which the macOS backend may already reach.

**Spike:** with an iOS app open in Simulator.app, does \`ui.getApp('Simulator').getAXState()\` show the iOS app's elements, and do press/typeText/scroll work in the background? Compare with \`xcrun simctl\` for launch/install.

**Done when:** a short report in docs/internal/ says which actions work and what a backend would need; follow-up beads filed. See docs/competitors.md."

mk 2 feature "Windows backend (UI Automation)" \
"**What:** Windows is the most common platform gap: agent-desktop, cua-driver, Codex computer use, Windows-MCP (~7k stars), Terminator, Microsoft UFO, munim-computer-use. The plan is in docs/roadmap.md (PowerShell helper, UIA, SendInput/PostMessage, PrintWindow).

**Done when:** a Windows backend passes the backend conformance check and a smoke set on a Windows machine, docs updated. Split into phases before starting. See docs/competitors.md."

mk 2 feature "Report when an action had no visible effect" \
"**What:** computer-use-mcp re-reads the target after each mutating action and reports success, effect_not_verified, unsupported, or ambiguous (https://github.com/minghinmatthewlam/computer-use-mcp). nostrings actions return without saying whether anything changed, so an agent spends a read (or a round trip) to find out that a background click was dropped.

**Idea:** after press/click/typeText/setValue, compare a cheap fingerprint of the target (and window) and add a one-line notice only when nothing changed. Must not add a read to calls that didn't need one (docs/roadmap.md: 'Not doing').

**Done when:** a dropped background click in the fixture yields a notice; normal actions print nothing new; unit + smoke --macos checks; docs/api.md updated."

mk 2 feature "Type a secret the model never sees" \
"**What:** agent-desktop takes typed text on --stdin so secrets stay out of arguments; munim-computer-use has browser_request_credentials; computer-use-mcp gates typing into password fields. nostrings types whatever the script contains, so a password must pass through the model's context.

**Idea:** \`app.typeSecret(ref)\` where ref names a Keychain item or env var; the value goes from broker to backend and never into the runner or the action log. Ask-first on first use per item.

**Done when:** a smoke check types a Keychain item into the fixture's secure field; the value appears in no cell output, log, or error; SECURITY.md and docs/api.md updated."

mk 2 feature "Record a window to video or GIF during a script" \
"**What:** mobile-mcp, ios-simulator-mcp, appium-mcp, native-devtools-mcp, and cua can record the screen. nostrings can only take stills, so demos and bug evidence (standing rule 8: capture GIFs in the same run) need a separate tool.

**Idea:** \`app.record({path})\` / \`stop()\` using ScreenCaptureKit on the target window (macOS) and \`screenrecord\` on the session's display (Android), with GIF export.

**Done when:** a smoke check records 3 s of the fixture and the file plays; docs/api.md updated."

mk 3 feature "Same-app leases: stop two sessions interleaving in one app" \
"**What:** computer-use-mcp gives each session a per-app lease so two agents don't interleave inside one app. nostrings runs named sessions side by side with no global lock; check what happens when two sessions drive the same app at once.

**Done when:** behavior is tested and either documented as safe or a lease (with a clear error naming the holder) is added."

mk 3 feature "Android device tools: install, clear data, rotate, logs" \
"**What:** mobile-mcp has app install/uninstall/clear-data, orientation and fold, GPS, device logs and crash reports; appium-mcp similar. Check which of these the Android device handle already has, then add the missing ones that agents testing their own apps need most (install APK, clear data, logcat for a package, rotate).

**Done when:** each added call has a smoke --android check on the API 36 emulator and is in docs/api.md."

mk 3 feature "Run trace: one file per run with cells, reads, and screenshots" \
"**What:** Midscene writes an HTML replay report per run; Leap MCP keeps a SQLite evidence journal; cua-driver keeps a metadata-only action history; appium-mcp has OpenTelemetry. nostrings has ~/.nostrings/actions.log (actions only).

**Idea:** opt-in \`trace: true\` (config or session) writes a JSON-lines trace of each cell's code, result text, actions and any images, plus a static HTML viewer. Off by default; never records typeSecret values.

**Done when:** a traced smoke run produces a viewable trace; docs/cli.md and SECURITY.md updated."

mk 3 feature "Chromium/Electron: read and act on the DOM through DevTools" \
"**What:** native-devtools-mcp has 21 CDP tools for Chrome and Electron; Windows-MCP has a DOM mode. Electron apps' AX trees are often thin; a CDP route would give exact text and selectors. Needs the app started with a debugging port, so weigh approval and security (SECURITY.md) before building.

**Done when:** a design note decides yes/no; if yes, \`app.dom\` works on one Electron app with a smoke check."

mk 3 feature "Linux backend (AT-SPI)" \
"**What:** agent-desktop, cua-driver, computer-use-linux, lcu, and munim cover Linux. Plan in docs/roadmap.md (Python helper, AT-SPI, XTest; Wayland per compositor). Lower than Windows: fewer coding-agent users drive Linux desktop apps.

**Done when:** passes the conformance check on X11 Ubuntu; Wayland limits documented."

mk 3 feature "Record a user demonstration into a saved script" \
"**What:** Terminator records workflows that replay deterministically, with AI only for recovery (per its README, https://github.com/mediar-ai/terminator). nostrings saved scripts must be written by the agent.

**Idea:** \`nostrings record <name>\` watches AX notifications and input in one app and writes a draft saved script using element queries, not coordinates.

**Done when:** recording a Calculator sum produces a script that reruns with \`nostrings script\`; docs updated."

mk 3 task "Locked use: keep working while the Mac is locked?" \
"**What:** Codex computer use and open-computer-use can keep running on a locked Mac (Codex installs an authorization plug-in and briefly unlocks for trusted turns). nostrings now fails fast with \`locked\` (PR #78). Supporting it is a real security tradeoff and touches the maintainer's Mac, so it needs the maintainer's decision before any work (standing rule 3).

**Done when:** decided and recorded here; if yes, file the implementation bead."

mk 4 feature "Errors say whether a retry is safe" \
"**What:** agent-desktop errors carry error.disposition.retry (safe or not). nostrings error codes (not_responding, locked, stale_index, ...) leave the agent to guess whether a repeat could double an action. Add a retry hint to the error text for each code.

**Done when:** every documented error code has a retry hint in docs/api.md and in the thrown message; unit test."

mk 4 feature "Run Shortcuts by name" \
"**What:** AirMCP exposes Shortcuts and App Intents as a semantic route around the GUI. \`ui.shortcuts.run(name, input)\` via the \`shortcuts\` CLI would let an agent use a user's existing automations. Ask-first like other apps.

**Done when:** works on one shortcut with a smoke check; docs/api.md updated."

mk 4 feature "Find an image on screen (template matching)" \
"**What:** native-devtools-mcp has load_image/find_image. Useful for canvases and remote desktops where neither the AX tree nor app.ocr() finds an icon. Low priority: OCR covers most text cases.

**Done when:** \`app.findImage(path)\` returns frame and confidence on a fixture icon; docs/api.md updated."
