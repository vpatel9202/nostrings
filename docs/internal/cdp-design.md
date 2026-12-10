# Chromium/Electron DOM via DevTools (CDP): design note

Bead: "Chromium/Electron: read and act on the DOM through DevTools" (competitor-gap item 10).
Status: first decided option A (do not build); the maintainer chose option B on 2026-12-09, built as `app.dom` (see docs/api.md "Web pages through DevTools" and SECURITY.md).

## What we already have
The macOS helper sets AXManualAccessibility (Electron) and AXEnhancedUserInterface (Chrome)
on any Chromium process (`NostringsHelper.swift`, "Chromium and Electron accessibility"),
so web content in VS Code, Slack, Chrome etc. already shows up in the AX tree
(CHANGELOG entry "Chrome, Edge and Electron apps ... now show their web").
CDP would add exact DOM text, CSS selectors and JS eval, not first access to web content.

## How CDP can be reached (checked 2026-12-09)
1. **Launch flag** `--remote-debugging-port` / `--remote-debugging-pipe`. Needs the app started
   with the flag, so a running app must be quit and relaunched (unsaved state lost). Chrome 136+
   ignores these flags on the default profile (cookie theft via the port was being abused), so for
   Chrome it only works on a separate profile, not the user's real one.
   Source: https://developer.chrome.com/blog/remote-debugging-port
   No Electron fuse governs the port flag, so it works on most Electron apps.
2. **Chrome 144+ consent toggle**: user turns on chrome://inspect/#remote-debugging in their
   running Chrome and clicks Allow when an agent connects (Chrome DevTools MCP `--autoConnect`).
   No relaunch, real profile, user consent built in. Chrome only; docs say nothing about Electron.
   Source: https://developer.chrome.com/docs/devtools/agents/use-cases/auto-connect
3. **SIGUSR1 into an Electron main process** opens the Node inspector without relaunch, then
   `webContents.debugger` gives CDP. This is code injection into another vendor's app; blocked
   when the app disables the `nodeCliInspect` fuse (enabled by default).
   Source: https://electronjs.org/docs/latest/tutorial/fuses

## Security problems
- A `--remote-debugging-port` socket is unauthenticated: any local process can drive the app and
  read its cookies/tokens (Slack, Teams, Discord sessions) for as long as it runs.
- CDP bypasses what SECURITY.md promises today: per-app approval and "input stays in the approved
  app" are enforced inside Nostrings Helper. A CDP connection held by the broker is outside it,
  and `Runtime.evaluate` is arbitrary code in the app.
- Option 3 is the same pattern malware uses; shipping it would undercut the project's pitch.

## Options
A. **Don't build (recommended for now).** AX already covers web content; file a narrower bead for
   any specific thin-tree failure we actually hit. Close the bead with this note.
B. **Attach-only, opt-in.** nostrings never relaunches or opens a port. If the user started the
   app with a debug port themselves, or turned on Chrome 144's toggle, `app.dom` attaches to it.
   Broker owns the connection, the app must already be approved, CDP use is ask-first, read-only
   by default (DOM/text/query; no eval). Small (~1-2 days + Mac smoke on one Electron app).
   Adds no new exposure, but helps few users.
C. **nostrings relaunches the app with `--remote-debugging-pipe`** (no TCP port; only the parent
   holds the pipe) on explicit request (`app.relaunchWithDevtools()` + its own approval dialog).
   Most capable; kills the running app; Chrome default profile refused anyway; pipe support in
   Electron unverified. Largest change to the security story.

Decision: B (attach-only, opt-in, read-only), chosen by the maintainer.
