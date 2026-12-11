# Changelog

## Unreleased

- Bench harness: a run where codex-cu's service never started ("Sky Computer
  Use native pipe startup failed") counts as infrastructure, not a failed
  task, and three infrastructure runs in a row (retries included) stop that
  setup. A successful `js_reset` no longer hides a run where every real call
  failed. The 2026-12-11 codex-cu run spent 36 runs this way (ns-008).
- README benchmark: new numbers from the 2026-12-10/11 run (nostrings 0.7.0,
  Sonnet 5.5 on five setups, plus a Haiku 5.5 effort sweep). Codex `cua_repl`
  is out of this run (its service failed to start). Bench harness: the oracle
  session takes no app lease (it made nostrings wait out `app_in_use`), and
  `report.mjs` gains `--transport all` and `--latest-wins`. Broker takes a
  host-side `leaseSeconds` override (internal).
- macOS: the action log names the `foreground` route for input that went to
  the system (it used to leave the route out), so a log shows which clicks
  moved the real pointer. The benchmark records those routes per run
  (`routes`, `foregroundPointer`) next to its cursor watch, plus when the
  cursor first moved and whether it was put back.
- macOS: an input request (`click`, `scroll`, `drag`, `hover`, `gesture`,
  `keys`, `type`, `insertText`) that Escape or Stop interrupts before it sent
  any input now fails with `cancelled` instead of answering ok. A background
  scroll stopped while the helper was still making the window key used to
  look like it ran ("1 ran, scroll events 0"). Once some input went out the
  request answers as before. A trackpad swipe now also stops sending on a
  cancel. New smoke check: "a scroll stopped before it sent anything answers
  cancelled, not ok". Type-checked in CI; not yet run on a Mac.

- Security (Android): `app.open(intent)` no longer opens another app's
  screen. The approval covered only the app it was called on, but an intent
  naming another app's `component` or `package` launched that app's activity
  unasked (an ask-first app included). Such an intent now throws
  `bad_request` on the computer before anything reaches the phone, and the
  server on the phone refuses it as a backstop; `phone.open(intent)` still
  opens it, asking for the app that handles it. The app's own name must now
  be a package name too (`am` read `pkg/.Activity` or an `intent:` URI there
  as another app's activity), and an intent pinned to the app is passed with
  `am start -p`: as `am`'s final argument the package ended option parsing,
  so extras were likely dropped (read in AOSP `Intent.parseCommandArgs`, not
  run). Found by code review. Unit tested; `smoke --android` checks the
  refusal and a `phone.open(link)` through the pinned intent. The server's
  own refusal is compiled in CI but no test reaches it past the host's.

- No-effect check: after a `"changed"` check, the next checked action
  reads the window again before it runs, so an update the app makes a
  moment after the first action (an async status line) is less likely to
  make the second read as "changed". New `app.lastEffectChanges`: what a
  `"changed"` action changed, up to 5 lines in a read's diff format. The
  `smoke --macos` label check (failed on 2026-12-10, ns-3d8) now clicks the
  label once before the checked click, because a background pointer click
  can make the fixture's window key, and the fixture no longer puts
  `window.key` in its status line; the check prints what changed and the
  click's route. Unit-tested; the Mac re-run is
  pending, so the cause of the failure is not confirmed.

- Android: `activate` on the phone's own screen no longer asks for approval
  of the ask-first app it is about to cover (Settings, say); only actions
  that land on such a screen ask. Before, `getApp(..., {foreground: true})`
  over Settings failed with `needs_approval` where no dialog could ask (CI
  API 35).

- Android: after `js_reset`, the next session starts once the phone's server
  has closed the old session's apps on its hidden screen (at most 8 s).
  Before, the new session's first `getApp` could fail now and then with
  `open_in_other_session` (seen in CI on API 35 and 36).

- `app.choosePath` no longer throws `go_to_folder_failed` when Go to Folder
  did close (bead ns-ltx; both panel checks in the 2026-12-10 `smoke
  --macos` run). It told the field had closed by counting text fields in the
  panel, but the panel lists file names as text fields, so going to a folder
  with more files looked like the field was still there. Fields inside the
  file list no longer count, and the field is found by the path typed into
  it (case-insensitive; `/private/var/...` matches `/var/...`). The error
  now lists the panel's fields, and `smoke --macos` closes a panel a failed
  open check left up so the save check is not failed by it. Unit tested with a
  fake panel; not yet run on a Mac.
- `smoke --macos`: the "burst of 40 scrolls, then stop" check now stops the
  burst once the first scroll event reaches the fixture (up to 3 s), not
  after a fixed 400 ms, and prints how long that took. In the 2026-12-10 run
  the first background scroll was still making the window key when the stop
  came, so it posted nothing but answered "ok" ("1 ran, scroll events 0";
  bead ns-2sk). A save panel sheet left open by the failed check before it
  likely slowed that step; the smoke now closes leftover sheets earlier
  (ns-xhe). Inferred from the run's output; not yet run on a Mac.
- macOS: `app.window().fullScreen()` and `restore()` throw the new code
  `sheet_open` when the change fails while a sheet (a dialog or file panel)
  is open on the window, instead of only "Setting AXFullScreen failed
  (AXError -25200)". When the write fails for another reason and the state
  is still wrong 1 s later, the helper presses the window's full screen
  button and waits up to 3 s for the change. `smoke --macos`
  closes a sheet left open by a failed panel check before its full-screen
  checks (bead ns-xhe). The cause is inferred from the 2026-12-10 run, where
  the save panel check failed just before; not yet run on a Mac.
- `app.dom` (macOS): read a Chromium or Electron app's web pages through
  DevTools when the accessibility tree is too thin: `targets()`,
  `query(selector)` (tag, text, attributes, value, visibility, rect),
  `text()` and `html()`. Attach only and read only: it uses a debugging port
  the user opened (`--remote-debugging-port`, or Chrome 144+'s
  chrome://inspect toggle), checks that the app's own process holds it,
  and asks first under `macos:devtools:<bundle id>`. Scripts send a CSS
  selector; the broker sends a fixed read run in an isolated world. New
  error code `no_devtools`. Design in docs/internal/cdp-design.md. Tested
  against headless Chromium on Linux and with unit tests; not yet run on a
  Mac with an Electron app.
- Android: typing into a web page field no longer falls back to key events
  when the WebView applies the text late. Non-ASCII text failed with "no key
  on the virtual keyboard"; for ASCII text the same race would type it twice
  (not observed). The server
  now re-checks the field for up to 1 s. When typing does fail, the error
  says why (no focused field, not editable, or the field did not take the
  text). Found and verified on CI emulators, API 34 to 37.
- `smoke --android` passes on API 34, 35 and 37 CI emulators (bead
  ns-0bq.6): display 0 is parked on a screen that holds still, the web page
  gets time to draw, and ListView's missing row count on API 34 to 36 is
  reported, not failed. The emulator workflow now runs API 37 and runs on
  pull requests that touch Android code. Details in docs/testing.md.
- Sessions no longer interleave in one app. A session's first action in an
  app takes a lease on it (bundle id on the Mac; phone and package for
  apps on an Android phone's own screen), renewed by each action; another
  session's action there fails with `app_in_use` (retry: `safe`) naming
  the holder and the seconds left, before anything is sent, and logs the
  refusal. Reads, and `ui.getApp` launching an app in the background, are
  never blocked. The lease ends `leaseSeconds` (default 60, a whole
  number; `0` turns it off) after the last action, when the session resets
  or ends, or when its process exits. Leases are files under
  `~/.nostrings/leases`. Unit-tested across two brokers with fake
  backends; not yet run with two agents on a Mac or phone.

- Run traces: with `"trace": {"enabled": true}` in the config or
  `NOSTRINGS_TRACE=1`, each session writes `~/.nostrings/traces/<start>/`
  with `trace.jsonl` (each call's code; every request with params, timing,
  route, a short result or its size, or the error; stops; and the text the
  agent got) and the images it got. `nostrings trace` writes a static
  `index.html` for the newest trace (or a named one); `--list` lists them.
  `trace.keep` (default 20) deletes the oldest folders of finished
  sessions; a trace stops at 256 MB. `typeSecret` values are scrubbed as in
  replies. Off by default. Unit-tested on Linux with fake backends, plus an
  end-to-end run through the real runner and the page rendered in
  Chromium; not yet run with `smoke --macos` on a Mac.
- Errors say whether a retry is safe. Every coded error now carries
  `e.retry` (`safe`, `check_first`, `fix_first` or `no`) and a one-line
  `e.hint`, and an uncaught one prints `[code] retry: ... hint` under its
  message, so an agent can tell a refused call (`stale_index`: nothing
  happened, read again) from one that may already have acted
  (`action_failed`, `not_responding`: read before repeating). The table is
  in docs/api.md ("Errors and retries"); unknown codes count as
  `check_first`. Unit-tested with a fake backend; the macOS and Android
  backends are unchanged, since the hints are added in the script layer.

- No-effect notice: after a `click`, `rightClick`, `typeText` or `setValue`,
  nostrings reads the window again without printing it and compares it with
  the last read. If nothing changed (checked twice, 300 ms apart), one line
  says `(no visible change: ...)`, so an agent does not assume a dropped
  click worked. `app.lastEffect` is `"changed"`, `"none"` or `null`, and
  `actions.log` gets a `noEffect` line. It runs only after a plain read or
  an earlier check (at most 60 s old), skips cases a read can't show
  (double clicks, text-field and web-area clicks, menu bar items, password
  fields, text cut at `ax.maxTextLength`, truncated trees, drawn screens),
  and costs one silent tree read per checked action. `"effectCheck": false`
  turns it off. The JS code is shared by macOS and Android; unit-tested
  with fake backends only, the `smoke --macos` check and Android are not
  yet run.
- `app.typeSecret(name)` types a password or token without it entering the
  agent's context. Secrets are named in the config under `secrets`, each
  read from an environment variable or the macOS Keychain and limited to the
  apps listed for it. The script sends only the name; the host reads the
  value and Nostrings Helper (or the Android server) types it only into a
  password field of a listed app, checked right before typing, unless the
  entry sets `"anyField": true`. Every reply, error and action log line has
  the value replaced by `[secret <name>]`. Values must be 8+ characters on
  one line; low-entropy secrets and listed browsers have limits described
  in SECURITY.md#secrets. The
  helper changed: run `nostrings setup`. Unit-tested and type-checked in CI;
  its 3 `smoke --macos` checks pass on a Mac (macOS 27.2); the Android
  path is not yet run on a device.

- Config typos are no longer ignored. A word setting outside its choices
  (`"input": "fg"`, `"screenshot": {"format": "jpg"}`, `androidScreen`) or a
  value of the wrong type or out of range (`"cursor": "false"`,
  `"timeoutMs": 0`) is now an error naming the
  key and what it takes; before, `input` and `screenshot.format` quietly
  fell back to the default. Unknown keys are ignored with a warning and a
  did-you-mean hint (`ax.maxnodes (did you mean ax.maxNodes?)`), shown in
  the first script result of a session, by `nostrings config` and by
  `nostrings doctor`. `getScreenshot({format: "jpg"})` and
  `ui.screenshot()` throw instead of returning a PNG. A config with a
  wrong-type value that happened to work before now fails; the message
  says which key to fix.
- `ax.outlineAbove` (default 250) is now in the defaults, so
  `nostrings config` shows it, and `docs/cli.md` documents it along with
  `androidScreen`, `androidSettleMs`, `nostrings conformance`,
  `smoke --android` and every CLI flag.
- macOS focus guard: giving focus back now checks for about 300 ms that the
  user's app is in front and sets it again if not. One set could lose to the app's activation still
  in progress, which left the app in front although the guard reported a
  restore (the `smoke --macos` focus check failed in 3 of 9 runs on
  2026-11-30, ns-pp8). If it still fails, the next read says focus was left
  with the app instead of claiming a restore. The helper changed: run
  `nostrings setup`. Type-checked in CI; not yet run on a Mac.
- nostrings installs as a plugin in Claude Code, Codex and Antigravity: one
  command brings the MCP server (`npx -y nostrings@X.Y.Z mcp`, pinned to the
  release) and the skill. The repository root is the plugin and its own
  marketplace; see docs/agents.md#plugins. On a Mac, `npx -y nostrings@<version> setup`
  still has to run once for the permissions, and the missing-helper error now
  names that command. `npm run version:bump` also updates the plugin
  manifests. Installed from GitHub and listed with Claude Code 2.1.340 and
  Codex CLI 0.174.0 on Linux; Antigravity and a GUI run on a Mac through the
  plugin are untested.
- A locked Mac, or one showing another user's session, fails reads,
  screenshots and actions at once with `locked` and a message saying the
  screen is locked, instead of sending keys and clicks behind the lock
  screen (where they could reach the password field) or waiting two minutes
  on an approval dialog nobody can see. `ping` and
  `nostrings doctor` report it. Detection uses the session's
  `CGSSessionScreenIsLocked` flag (undocumented) and the public
  `kCGSessionOnConsoleKey`. The helper changed: run `nostrings setup`.
  Unit-tested and type-checked; not yet run on a locked Mac.
- Tables, outlines and lists show their size in reads, for example
  `12 table "Files" (200 rows, 3 columns)`, and `nodes()`/`find()` records
  carry `rowCount` and `columnCount`. The count includes rows scrolled out
  of view, so an agent can tell whether it has seen every row without
  paging or printing them all. On macOS (tables, outlines, grids) the
  helper changed: run `nostrings setup`. On Android it comes from the
  list's collection info, so the server changed too. Unit-tested; the new
  `smoke --macos` and `smoke --android` checks have not run yet.
- `app.choosePath()` no longer types into the app when no open or save panel
  is showing: it throws `no_file_panel` before sending any key. It waits up to
  3 s for the Go to Folder field instead of a fixed 900 ms, so a slow sheet no
  longer gets the path in the panel's name field, and it throws when the field
  stays open (`go_to_folder_failed`) or the panel is still up after
  confirming (`file_panel_open`) instead of reporting success.
- A macOS app that is busy or hung (it doesn't answer Accessibility within
  2 s) fails reads, and actions that look up its window, with
  `not_responding` and a message naming
  it, instead of `other_space`. A hung app looked windowless, so its
  on-screen windows were reported as on another Space; one run spent 22
  round trips on that wrong lead. The helper changed: run `nostrings setup`.
- Custom accessibility actions, such as Archive on a mail row, show in reads
  by title (`actions: Archive`) and in `nodes()`/`find()` results, and
  `performSecondaryAction(index, "Archive")` runs them. On macOS they were
  left out of reads and could only be run by passing AppKit's raw
  `Name:Archive\nTarget:0x0\nSelector:(null)` string. Android custom actions
  keep their label's case in reads (they were lowercased).
- `find`, `expect`, `scrollTo` and `menuExtra` throw on a query key they do
  not know, with a did-you-mean hint, instead of ignoring it: `{lable: "Save"}`
  used to match every element, so `expect` passed on the wrong one. A script
  that relied on an ignored key now fails at that call. A flag such as
  `focused` must be `true` or `false`: `{focused: "true"}` matched nothing.
- `find()`, `expect()`, `scrollTo()`, `text()` and `nodes()` reach controls
  past the 800-element cut of a printed read. The tree is walked depth first,
  so in a large window (a long list or table) a button after the list was cut
  off and `find()` returned `null` for a control on screen. A lookup now reads
  again up to 10000 elements (`ax.searchMaxNodes`) when the first read was cut
  and has no match; printed reads keep the 800 cap and their note now says
  that `find()` reads further (#71).
- The `js` MCP tool text names `app.select()`, `app.contextMenu()` and
  `app.menu()`, so agents pick pop-up items in one step instead of a click,
  a read and a second click (#68).
- Android AppFunctions accept large finite numbers in their `params`, such
  as epoch-millisecond timestamps and ids. GUI control number limits and
  payload nesting/array-length limits still apply (#63).
- `phone.callAppFunction()` timeouts over 60000 ms are honored up to the
  documented 300000; the broker used to cut them to 60000 without saying so.
- The broker refuses a request param named `__proto__`, which could set the
  checked object's prototype and slip a value past the clamps.
- Breaking: `phone.callAppFunction()` `timeout` is now in milliseconds like every
  other timeout (default 30000, at most 300000; it was seconds). A value that
  is not a positive number or is over the cap is refused with `bad_request`
  instead of being clamped (#46).
- Reads keep line breaks in values, titles and labels, shown as `\n` inside
  the quoted string, so multi-line text no longer reads as one line (#37).
- macOS scrolls of more than 10 lines go out 10 lines per wheel event: 500
  lines take about 1.2 s instead of about 15 s, over the same distance (2
  points per line on the Nostrings Fixture). Up to 10 lines is unchanged (#43).
- macOS window captures stay window-sized while the app shows a tooltip,
  popover or menu that sticks out past the window. Before, the capture took in
  the pop-up and shrank everything to fit, so OCR frames, screenshots and pixel
  clicks were off until it closed (ns-vnf, #47). A pop-up's part past the
  window's edge is now cut off.
- Reads show `(unsaved changes)` on a macOS document window that has them
  (the dot in its close button), so one read after a save shows whether it
  worked (ns-g3m).
- The `js` tool, docs and skill say select all is `super+a` on macOS (where
  `ctrl+a` goes to line start) and `ctrl+a` on Android. The tool's example
  listed `ctrl+a`, and agents used it in Finder's rename field (#9).

## 0.7.0 (2026-11-24)

- Nostrings Helper keeps an approved app's requests to that app (ns-csj): a
  screenshot must name one of its own windows (`not_owned`), and foreground
  pointer input must land on one of its windows, topmost at that point
  (`outside_app`). Click count (3), hold time (10 s), scroll length and
  gesture duration are capped in the helper too.
- Escape, Stop Running Scripts, a timeout or a closed session now stop input
  inside the helper (ns-j23): each connection has a cancel generation, queued
  requests fail with `cancelled`, and the running one stops posting presses,
  moves and scrolls (releases still go out). The host sends `cancel` on every
  stop. `smoke --macos` gained three checks (57).

- Android: `activate()` right after the app was killed (force-stop, a crash)
  no longer takes its leftover window on the hidden screen for an open app
  and returns an empty screen; it starts the app again.
- macOS focus guard: after a background action the helper watches for 2.5 s
  and gives focus back once if the target app activated itself (not when the
  user clicked or pressed a modifier); a late restore is reported on the next
  read. Every action now sets `lastRoute`, and `actions.log` gets one line per
  action with its route or error (ns-e8r).
- `typeText(text, {exact: true})` inserts through Accessibility, so the app's
  autocorrect and text replacement don't change it; fails with
  `exact_unavailable` if no text element has focus (ns-2h2).
- `permissions` checks no longer fire the Screen Recording prompt; only an
  explicit ask or `probe: true` touches ScreenCaptureKit. Setup's reset hint
  says `sudo` for ScreenCapture (ns-mlj).
- `claude -p` with the MCP tool works headless (ns-078); Firefox
  `about:preferences` reads in the background (ns-4zc); background Escape does
  not close Gecko popup menus (documented, ns-wat).
- Scripts run in their own no-privilege process (`ns-iz9`, fixes `ns-tzn`).
  A cell that escapes the `vm` context reaches only the runner: no helper or
  phone connection, an empty environment, and under Node's permission model
  reads limited to nostrings' `src/`, no file writes, no child processes or
  workers. On macOS the runner also runs in a deny-default Seatbelt sandbox
  (no network or Unix sockets, no writes, no fork, no signals to other
  processes). The host process (MCP server or CLI daemon) now holds the
  backends and approvals and answers the runner's requests after checking
  them. Each layer is detected by starting the runner with it; when one
  cannot apply (`sandbox-exec` inside another sandbox, Node without the
  permission model, Node before 25 on Linux, where the network cannot be
  denied) the session's first result and `nostrings doctor` warn.
- Approval dialog text no longer comes from the script: `approveSurface`
  takes a key from a fixed table, and `launch` takes the app's path and name
  from the helper's own lookup of the bundle id (a script could have had one
  app approved and another launched). Scripts can no longer send `hello` or
  ask for macOS privacy prompts (`permissions` `ask`).
- Requests are honored only while a call runs, and after a stop (Escape, a
  timeout, the user switching away, a phone's server exiting) the host
  refuses the rest of that call's requests.
- The action log is written by the host from the requests it forwards. Its
  `action` is now the backend method (`click`, `type`, `systemKeys`,
  `screenCapture`, ...) with that request's parameters, in place of the
  script layer's own names and fields; typed text is still a length unless
  `log.text` is on.
- `nostrings doctor` reports the script runner's isolation.
- On macOS scripts run only inside the Seatbelt sandbox by default: if it
  cannot apply, the call fails with an error that says why. Set
  `"isolation": "best-effort"` in `config.json` to run anyway with a warning.
  Each new runner tries the strongest settings again.
- The host runs a call's requests one at a time (at most 64 waiting); after
  Escape or a stop the waiting ones are refused. While an approval dialog for
  a phone is open, only reads are allowed, and Deny is now that dialog's
  default button. Repeat counts and durations are clamped, and numbers out of
  range are refused.
- A call that was stopped always fails and ends with the reason.
- Action log entries nest the request's parameters under `params`.
  Overwriting a saved script is logged as `replaced`.

## 0.6.0 (2026-11-24)

- `getAXState({root: index})` prints only the subtree under one element, for
  example one whose outline line ends in `(+N inside)`. It keeps its own diff
  baseline, and a stale index throws.
- `nostrings script` arguments: only plain numbers and `true`/`false` are
  converted, so `012345`, `1e3` and blanks keep their exact text.
- The "user switched away" stop reads `isActive` again after 150 ms before
  stopping, and names the app that is in front in the message and the log.
- Finder rename hint (helper message, docs, skill) adds `pressKey("super+a")`
  after Return: the field selects only the base name.
- Skill and `js` tool text: retry a failed action in the background with
  `{window}` before `{foreground: true}`, and only for the step that needs it.
- `examples/notifications-digest.js` lists the Mac's notifications when no
  phone is connected.
- Android: `moved_to_phone_screen` also fires when an app opens a second
  activity on the phone's screen while its main one stays hidden.
- Bench: focus steals and cursor movement watched host-side, p90, Wilson
  intervals, model and effort columns, and two Android fixture tasks.
- `ui.log(obj)`: a script can append one JSON line, tagged `source: "script"`,
  to the action log (8 KB cap; strings follow `log.text`).
- Cells no longer get `fetch`, `Buffer`, `URL` or string `eval`/`new Function`,
  and `globalThis.constructor` no longer reaches the host `Function` (`atob`
  and `btoa` are available instead). Hardening only; `vm` is still not a
  security boundary (`ns-tzn`).
- `nostrings init`: one command from install to a working agent. On a Mac it
  offers the signing certificate, builds the helper and asks for each
  permission; it lists Android devices; it finds Claude Code, Codex CLI,
  Grok CLI, Cursor, Gemini CLI and OpenCode, shows the change for each and
  makes it when you say yes (idempotent, with a backup); then it offers a
  short real test. `--yes` accepts everything, `--android-only` skips the Mac.
- Saved scripts: `ui.scripts.save(name, code, description)`,
  `ui.scripts.list()`, `ui.scripts.run(name, args)` and `ui.scripts.source`.
  From a shell, `nostrings scripts` lists them and `nostrings script <name>
  key=value` reruns one with no model. Scripts live in `~/.nostrings/scripts`
  and never run unless called. `examples/` ships five, two of them using the
  Mac and the phone in one script (`nostrings scripts --examples`).
- `nostrings conformance` checks a backend against the protocol: a new port
  run as a command, the Android server, or the macOS helper.
  `test/fake-backend.mjs` is the smallest backend that passes.
- macOS: setup asks for one permission at a time. It used to fire the
  Accessibility and Screen Recording prompts together, and macOS dropped one.
  Input Monitoring is asked only with `setup --input-monitoring`, so no
  unanswered prompt sits in front of the first test. The helper's
  `permissions` request takes `ask` (one permission) in place of `prompt`.
  When macOS offers to quit and reopen the helper after a grant, either
  answer works: setup no longer stops with "Nostrings Helper disconnected",
  and a helper that keeps reporting the old answer is restarted so the grant
  shows.
- Fewer screenshots on drawn screens (remote desktops, canvases): a
  repeat `app.ocr()` on the same window prints only text that is new or
  moved. The tool description, skill, `help()` and recipes now rank reads by
  token cost and send agents to `app.ocr()` instead of screenshots when a
  read shows one or two elements, with a one-call recipe for pulling a long
  scrolling list. Before, the guidance for these screens taught screenshots.
- Docs: a new README, a porting guide in CONTRIBUTING, the axTree node
  fields in the protocol doc. Internal plans moved to `docs/internal` and
  out of the npm package.

## 0.5.1 (2026-11-19)

- Docs: the README, package description, MCP Registry entry, skill and MCP
  server instructions now say what shipped in 0.4.0: Android works
  (experimental) alongside macOS. The roadmap no longer lists shipped work as
  planned. `docs/agents.md` installs from npm.

## 0.5.0 (2026-11-19)

glovebox is now **nostrings**. Nothing else changed in this release.

- npm package `nostrings` (was `@vashp2029/glovebox`), command `nostrings`,
  MCP Registry name `io.github.vpatel9202/nostrings`, repo
  `vpatel9202/nostrings` (the old URLs redirect).
- In scripts, the global is `ui` (was `gb`): `ui.getApp("Calculator")`,
  `ui.device()`. `cua` still works.
- The helper is **Nostrings Helper.app** (`io.github.vpatel9202.nostrings.helper`),
  the state folder is `~/.nostrings`, and environment variables start with
  `NOSTRINGS_`. The Android server and test apps are `com.nostrings.*`.

### Upgrading from glovebox

macOS sees the renamed helper as a new app, so grant it again:

```bash
npm uninstall -g @vashp2029/glovebox
npm install -g nostrings
mkdir -p ~/.nostrings && cp ~/.glovebox/config.json ~/.nostrings/   # keeps your allow list
nostrings signing --create   # optional, as before
nostrings setup
claude mcp remove glovebox --scope user
claude mcp add --scope user nostrings -- nostrings mcp
```

Then delete `~/.glovebox` and the old grants:

```bash
for s in Accessibility ScreenCapture ListenEvent; do
  tccutil reset $s io.github.vpatel9202.glovebox.helper
done
```

On Android, `adb uninstall com.glovebox.fixture` and `com.glovebox.fixture2`
if you ran the smoke test.

## 0.4.1 (2026-11-19)

- Android: the npm package now includes the Android server and the two test
  apps, built in the release workflow from the tagged source with a pinned
  SDK. Android needs only `adb`; `npm run build:android` is for git checkouts.

## 0.4.0 (2026-11-19)

- macOS: nothing is blocked any more. Terminals, System Settings, password
  managers, messaging and scripting apps are ask first: they always show the
  dialog, even under `allow-all`, and `glovebox allow` skips it. An
  unanswered dialog denies after two minutes. `askFirst` in the config adds
  apps. The one refused target is the helper's own dialogs.
- macOS: menus (`app.menus`, `app.menu`), menu shortcuts that work on a
  background app, `app.select` and `app.contextMenu` (open and pick in one
  step, so the user's typing never lands in an open menu), window controls
  (`app.window(i).move/resize/minimize/restore/zoom/fullScreen/close`),
  `app.quit/hide/unhide`, `gb.quitLaunched()`, hover, press and hold, middle
  click, trackpad pinch and rotate, `app.paste`, `app.choosePath` for open
  and save panels, `app.dropFiles`, `app.open`, and window-opened notices in
  reads. Fields are named by their labels.
- macOS: Chrome, Edge and Electron apps (VS Code, Slack...) now show their web
  content and editors in reads.
- macOS: the rest of the Mac. `gb.windows`, `gb.screenshot` and `gb.ocr` for
  the whole screen, `gb.menuExtras`/`gb.menuExtra` for the menu bar and
  Control Center, `gb.notifications`, system-wide `gb.pressKey`/`gb.typeText`
  and `gb.spotlight`, `gb.clipboard`, `gb.open`, `gb.displays`. Each asks
  first under its own `macos:` key.
- macOS: a background click on a window that is not key makes it key first,
  so the click lands.
- `glovebox smoke --macos`: 51 checks on a new test app, Glovebox Fixture,
  including a SwiftUI window, full screen and Spaces.
- macOS: system-level keys press and release their modifiers, so a shortcut
  can no longer leave Ctrl or Cmd held down system-wide; typed text never
  inherits held modifiers. Ctrl+arrow (Spaces) works.
- macOS: a window on a Space that is not showing fails reads with
  `other_space`; `app.activate()` goes there. `app.swipe` sends a two-finger
  trackpad scroll.
- `glovebox signing --trust`: asks for the keychain password once, so helper
  rebuilds stop asking.
- Android (experimental): `gb.device()` drives Android phones and emulators
  over ADB with a shell-privileged server. Apps run on a hidden screen, so
  the user's screen is not touched (API 34+); the phone's own screen is the
  fallback. Reads, taps, keys, typing any characters (no clipboard), scroll,
  swipe, long press, pinch and rotate, web content inside apps, one-time-code
  fields, `phone.open`, `app.open`, `phone.notifications`, and `phone.push`.
  Several sessions can share one phone. Ask-first approval covers Android
  apps, notifications, and pushed files. `glovebox doctor` and
  `glovebox smoke --android` check a device. Tested on emulators API 34 to 37
  and a Galaxy S24.
- `app.find`, `app.nodes`, and `app.text`: silent lookups that print nothing.
- `app.scrollTo(query)` and `app.expect(query)` for checks inside a script.
- `app.ocr()` reads text from a screen the tree cannot describe (macOS Vision).
- Large trees print as an outline that folds deep branches.
- Reads hide "show menu" actions and ids that name nothing.

## 0.3.2 (2026-11-03)

- List glovebox in the official MCP Registry. No change to behavior.

## 0.3.1 (2026-11-03)

- Fix: the drawn agent cursor now glides to every action. Its animation never
  moved the window, so it froze after the first action, and launching the helper
  hidden could keep it from appearing at all.
- Add a demo to the README.

## 0.3.0 (2026-11-03)

- First npm release, as `@vashp2029/glovebox`. CI runs the unit tests on every
  push and pull request.
- A clearer error when the helper was built from different source than the
  running glovebox, including what a rebuild does to macOS permissions.
- Fix: a read with `{emit: false}` no longer becomes the diff baseline, so
  the next printed read shows every change since the last printed one.
  Before, changes made before a silent read never appeared in a diff.
- `app.waitForChange()` and `app.settle()`: wait silently for a late update
  instead of polling from the script.
- Fix: the default window ignores tooltips, popovers, and Finder's rename
  field, so reads and screenshots no longer land on a 50-pixel window.
- Fix: diffs survive a window title change, a `{frames: true}` read, and
  elements that only moved deeper, instead of reprinting the whole tree.
- Fix: a read that is also returned or passed to `console.log` prints once.
- Fix: a raw click on an open menu's item works in the background, and any
  click on a menu item waits for the menu to close before the next action.
- Fix: keys reach Finder's rename field in the background, and `setValue` on a
  Finder file name fails with the rename steps instead of only relabeling.
- Fix: horizontal background scroll sets the point and fixed-point deltas
  some apps read.
- `settleMs` is in the documented defaults; `npm test` works on Node 22;
  the npm package includes `SECURITY.md` and `CHANGELOG.md`.

## 0.2.0 (2026-10-27)

- Background input by default: keys, typing, clicks, drags, and scrolls reach
  an app without bringing it forward or moving the real cursor (private
  SkyLight event records and per-process events, with a foreground fallback).
- A drawn agent cursor shows where each action lands; Hide Agent Cursor in
  the menu-bar item, or `"cursor": false` in the config.
- `glovebox signing --create`: a local signing certificate so macOS keeps the
  helper's permissions across rebuilds.
- `glovebox setup` asks for one permission at a time and waits for each.
- `glovebox smoke --full` checks background click, drag, and scroll in TextEdit
  and that the frontmost app never changed.
- `input`, `foregroundApps`, and `cursor` config keys; `app.lastRoute`.

### Upgrading

If the helper was signed ad hoc (you did not run `glovebox signing --create`),
rebuilding it makes macOS treat it as a new app. Reset the old grants and run
setup again:

```bash
for s in Accessibility ScreenCapture ListenEvent; do
  tccutil reset $s io.github.vpatel9202.glovebox.helper
done
glovebox setup
```

## 0.1.0 (2026-10-27)

First release.

- One persistent JavaScript session, reachable over MCP (`js`, `js_reset`) and
  the CLI (`glovebox run`, backed by a daemon).
- macOS backend: Glovebox Helper.app (Swift, public APIs) with accessibility
  trees, stable element indices, diffs, window screenshots, keyboard and mouse
  input, and background key delivery.
- Image-pixel coordinates shared by screenshots, frames, and clicks.
- Per-app approval dialogs enforced in the helper, blocked-by-default apps,
  Escape to stop, and an action log.
