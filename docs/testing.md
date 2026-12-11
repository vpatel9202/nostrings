# Testing

nostrings has two kinds of tests. Unit tests cover the pure parts and run
anywhere. The smoke test drives real apps through the real MCP server and
helper, so it runs only on macOS with the helper built and permissions granted.
Nothing in the smoke test is mocked.

## What has been run for real on macOS 27 (Apple silicon)

- `nostrings smoke` over MCP: one batched call types `6*7=` and reads `42`;
  the binding persists to the next call; index clicks compute `7+1=8` and
  the read comes back as a diff; a pixel click lands on the `9` key; the
  screenshot is 460x816, the same space as clicks; `js_reset` drops bindings.
- Claude Code (headless) attached through `nostrings mcp`: two calls, the
  second reusing the first call's binding.
- `nostrings smoke --full` with Firefox frontmost the whole time: background
  keys in Calculator; in TextEdit, a pixel click placed the caret, a drag
  selected a line, a scroll moved the view; the frontmost app never changed.
- The approval dialog and Escape to stop a script. (Terminal used to be
  refused outright; since 2026-11-19 it is ask first.)
- `nostrings smoke --macos`, 2026-12-10 on macOS 27.2, twice (once with
  `NOSTRINGS_TRACE=1`): 63 of 70 pass both times. New checks that pass: hung
  app reported as `not_responding`, SwiftUI custom action and list row count,
  `choosePath` with no panel, the 3 `typeSecret` checks. Failing both times:
  the effect check (a label click reads as changed), the open and save panel
  checks (Go to Folder stays open), full screen and the 2 checks after it
  (AXFullScreen error -25200), and the 40-scroll burst (no scroll event).
- `nostrings smoke --macos`, 2026-11-19: all 51 checks pass (37 earlier that day) on the fixture
  app (below). By hand the same day: Control Center read through
  `ui.menuExtra("Control Center")`, Notification Center through
  `ui.notifications()`, Chrome page content after the first read, VS Code
  Insiders' full tree (about 3,700 elements), background typing in Chrome's
  address bar. Approval: under `allow-all` an unlisted app (Stickies) opened
  without a dialog, an ask-first app (Script Editor) showed one, and an
  unanswered one (Automator) denied after 121 s without launching it.
  `pressKey("super+shift+p")` opened VS Code's Command Palette in the
  background through its menu. `ui.spotlight("Chess")` opened Chess twice.

- 2026-11-24, after the cell realm was hardened (no `fetch`, `Buffer`, `URL`
  or string `eval` in cells): `nostrings smoke` passed 7 of 7 and `smoke --macos`
  51 of 51. `nostrings init` from a reset state (`tccutil reset Accessibility`;
  Screen Recording needed `sudo tccutil reset ScreenCapture`) showed the
  Accessibility prompt, then a Screen Recording prompt, one at a time; Quit &
  Reopen was declined; `smoke --macos` passed 51 of 51 right after. The saved
  scripts `calc` (`expr=12*34` gave 408) and `textedit-note` ran; TextEdit
  autocorrected "nostrings" to "No strings" (beads `ns-2h2`).

- 2026-11-24, macOS 27.0.1, Firefox 160.0.1, beads ns-e8r, ns-4zc, ns-wat,
  ns-2h2, ns-mlj, ns-078. With TextEdit frontmost and the frontmost app
  sampled every 50 ms (`lsappinfo`, not an AppKit osascript loop: an
  `osascript` that loads AppKit and spins a run loop became frontmost itself
  after about 2 s), each step of the reported Firefox sequence ran alone in a
  new window: `menu("File > New Window")`, `focus` and `setValue` on the
  address bar, `pressKey("Return")`, `super+l`, `super+t`, typing a URL,
  `super+alt+k` (undocked DevTools), AXPress on Console Settings, Escape, a
  raw click on the page, `window(i).raise()` of a back window, and
  `app.open(url)`. None changed the frontmost app on the current helper (the
  report predates matching windows by AX window number). The guard added for
  late activations was checked on the fixture: without it the fixture made
  itself frontmost about 1.1 s after its secondary window opened; with it the
  frontmost app never changed, and the smoke check failed with the guard
  turned off and passed with it on. The whole Firefox sequence then ran again
  with TextEdit frontmost throughout and every step reporting a route.
  `about:preferences#privacy` read in the background with its content
  (429 elements, the "Find in Settings" field), whether it was typed into the
  address bar or opened with `app.open` (which loads it in an unselected
  tab). A background Escape left the DevTools Console Settings menu open
  (opened by AXPress, also with `Down` first); pressing the button again
  closed it. Bead ns-wat, later the same day, on a throwaway Firefox profile
  (a separate process, DevTools in its own window): the menu is a `menu` in
  the DevTools window's tree, not a native pop-up window, and a foreground
  Escape left it open too; focusing its first item with `focus(index)` and
  then sending Escape closed it. `pressKey("Escape")` now does that step in the
  background, and the menu was closed 0.5 s later in 10 of 10 tries (it stayed
  open in 3 of 3 background tries without the step). `typeText("nostrings example 0123 ")` into TextEdit in the
  background gave `Nostrings example 0123 `; with `{exact: true}`, the text
  landed as given (with a `\n` between two runs). `permissions` without `ask`
  no longer runs the ScreenCaptureKit probe; with the grants in place
  `doctor` reported Screen Recording granted. `claude -p` (Claude Code
  2.1.327) with a temporary `--mcp-config`, `--strict-mcp-config` and
  `--allowedTools mcp__nostrings__js` opened Calculator, computed 2+2, printed
  `4` and exited 0. A first version of the guard also undid nostrings' own
  `activate()` right after a background action (seen as an extra late
  restore near the foreground `dropFiles` check); bringing an app forward now
  ends the watch, and a background menu press followed by `activate()` left
  the fixture frontmost for 3.5 s. Final runs: `nostrings smoke` 7 of 7;
  `smoke --macos` 53 of 54 once (the sampler caught the fixture in front for
  one 67 ms sample before the guard reverted it; the check now allows a
  switch undone within 300 ms), then 54 of 54 twice, each with one late
  restore in `actions.log`. A clean-state retest of the Screen Recording
  prompt (`sudo tccutil reset ScreenCapture`) was not run.

The Grok, OpenCode, and Codex configs in `agents.md` follow each client's
documented MCP format but have not been exercised end to end yet.

## Unit tests

```bash
npm test    # node --test test/ (Node 22+: node --test test/unit.test.mjs)
```

`test/unit.test.mjs` needs only Node. It checks:

- cell rewriting: top-level bindings persist across cells and can be
  redeclared; destructuring and imports become bindings; a rejected top-level
  `await` rejects instead of hanging; syntax errors report a line.
- key parsing: xdotool chords, modifier aliases, and unknown modifiers.
- tree text: compact lines, and diffs keyed by element index (`~`, `+`,
  removed).
- image space: window pixels round-trip to screen points, and large windows
  are scaled to the pixel budget.
- `init`'s agent configs: each JSON or TOML config gets the server once, a
  second run changes nothing, other settings and a backup survive, and a
  config with comments is left alone.
- saved scripts: names are checked, the description line is kept, `args`
  parse, a script returns a value.
- the backend contract: `nostrings conformance` passes all 14 checks against
  `test/fake-backend.mjs`.

## Conformance check

`nostrings conformance` checks a backend against
[backend-protocol.md](backend-protocol.md). Run so far (2026-11-19):

- `test/fake-backend.mjs`: 14 of 14 with `--input`, also in the unit tests.
- The Android server on the API 36 emulator (`--android --serial
  emulator-5554`, target Clock): 12 of 12.

## Smoke test

```bash
nostrings smoke
```

Starts `nostrings mcp` as a client would and works on Calculator. It prints one
`PASS` or `FAIL` line per check and exits 0 only if all pass. Calculator's
state changes during the run. The first time, macOS may ask to approve
Calculator for "nostrings smoke"; run `nostrings allow Calculator TextEdit`
first to skip the dialogs. Checks:

1. MCP handshake: the server is named `nostrings` and lists two tools.
2. A batched call types `6*7=` and the read shows `42`.
3. The binding persists to the next call; clicking by element index computes
   `7+1=8`; the read is a diff ("changes since last read").
4. A pixel click at an element's `center()` presses the `9` key.
5. A screenshot is one image whose size equals `calc.view`, the pixel space
   clicks use.
6. `js_reset` drops the binding: `typeof calc` is `undefined`.
7. The frontmost app was the same before and after (checked with
   `osascript`; skipped if it cannot run).

```bash
nostrings smoke --full
```

Runs the checks above, then writes two temporary text files, opens them in
TextEdit without activating it (`open -g`), and checks raw mouse input in the
background:

1. A pixel click places the caret: typing `Y` lands at the start of the text.
2. A drag selects text: typing `Q` replaces the selection.
3. A scroll moves the view: a scroll bar's value changes on a 300-line file.

The frontmost-app check then covers these steps too. The two documents stay
open in TextEdit; close them without saving (the temp directory is printed).
For a meaningful result, keep some other app frontmost while it runs.

### Locked Mac (by hand)

A smoke test cannot unlock the Mac, so this one is manual. Lock with
Ctrl+Cmd+Q, then from another machine (ssh) or a delayed command:

```bash
sleep 10; nostrings run 'const c = await ui.getApp("Calculator"); await c.typeText("2+2="); await c.getAXState()'
```

It must fail within a second with code `locked` and a message saying the
screen is locked; after unlocking, Calculator's display must not show `4`
(nothing was typed), and the password field must be empty. `nostrings doctor`
run while locked must warn. Repeat with a second user switched in (fast user
switching). Not run yet: the check was added 2026-12-09 without a Mac.

### app.dom on an Electron app (by hand)

`app.dom` needs an app started with a debugging port, which a smoke test
must not do to the user's apps, so this one is manual. Quit VS Code (or
another Electron app), then `open -a "Visual Studio Code" --args
--remote-debugging-port=9333`, and:

```bash
nostrings run 'const c = await ui.getApp("Code"); await c.dom.targets(); await c.dom.query("a, button", {max: 10}); (await c.dom.text()).length'
```

Expect two dialogs the first time (the app, then "web pages, through its
DevTools port"), the window listed by `targets()`, buttons with text and
rects, and a non-zero text length. Then quit and reopen the app without the
flag: the same call must fail with `no_devtools`. With Chrome 144+, turn on
chrome://inspect/#remote-debugging and run `targets()` on Chrome: Chrome
shows its own Allow prompt. Not run yet: added 2026-12-09 without a Mac.
On Linux the same code path (minus `lsof` at `/usr/sbin`) read a headless
Chromium page: targets, query (password value left out, a page that
replaced `document.querySelectorAll` did not affect the read), text, html,
and a bad selector.

## Android smoke test

```bash
npm run build:android                 # a git checkout only: the npm package includes both
nostrings smoke --android [--serial s] # --keep leaves the fixture installed
nostrings smoke --android --sessions 2 [--serial s]  # two sessions at once, see below
```

Installs a small test app (`com.nostrings.fixture`, built from
`native/android/fixture` without Gradle) for the run and removes it after.
Each control reports what it received in a label next to it. Over MCP, with
the fixture's approval skipped (ask-first apps and a locked phone still ask):

1. The device connects and the fixture's tree reads.
2. An index click and a pixel tap on the button both count.
3. A long press counts.
4. `typeText` fills the field; `pressKey("BackSpace")` deletes a character.
5. A `drag` moves the slider up; a `swipe` moves it back down.
6. `scroll` moves the list past its first row.
7. `app.open` with an intent naming another app's activity (Settings) throws
   `bad_request` and the fixture is still what reads; then the screenshot is
   in the same pixel space as clicks.
8. `Back` leaves the app, and the next read fails with `not_visible`. Then
   `phone.open("nostrings-fixture://open")` (a link only the fixture handles)
   opens the fixture through an intent pinned to it, and `Back` leaves again.
9. The code screen: `typeText("123456")` into the first of six one-digit
   boxes fills all six. The web screen (a WebView): the heading reads, the
   link and the Greet button work, and typed text reaches the page.
10. On the hidden screen (the default on Android 14+): `lastRoute` says
   `hidden screen`, the phone's top-focused display did not change, and on an
   emulator a hash of the phone's screen (status and navigation bars cropped)
   is the same before and after. On a physical phone the hash is reported,
   not checked, since the user may be using it. Only hashes are kept.
11. `js_reset` drops the binding.
12. `getApp(..., {foreground: true})` taps the fixture on the phone's own
    screen (it shows there for a moment, then `Back`).
13. With the fixture open on the phone's screen, `getApp(name)` without the
    option returns to the hidden screen, and so does a new `getApp` after
    `js_reset` (the copy nostrings opened on the phone is stopped). The new
    session waits until the server has closed the old session's hidden
    screens; before that wait it failed now and then with
    `open_in_other_session` (API 35 and 36 in CI).
14. On the hidden screen: the fixture's "Open on phone screen" button opens a
    second activity on display 0, and the next read raises
    `moved_to_phone_screen`.

Failure details print only the fixture's labels and error codes, never other
screen content. On an emulator, the phone's screen is first set to a static
settings page, since the home screen's app suggestions change after any
launch.

Passed (2026-11-18) on the API 34, 35, 36 and 37 emulators and on a Galaxy
S24 Ultra (One UI 9, Android 17) over wireless debugging. Alongside it, three
probes ran on each emulator (scripts not in the repo):
- The user has an app running on the phone's screen (the fixture with
  "user" typed in its focused field, Clock, Chrome): opening it on a hidden
  screen fails with `open_on_phone`, and the user's copy keeps its text, its
  place and focus. (Before this rule, Clock's task moved to the hidden screen
  and Chrome closed the user's tab task.)
- `kill -9` of the server removes every hidden screen and its tasks; top
  focus stays on the phone's screen.
- With the phone asleep, opening, reading, tapping and a screenshot on a
  hidden screen work (nostrings wakes it).

Emulator notes: a fresh boot can show a System UI "not responding" dialog,
and the Play Store image runs at a load average of 20 to 50 for several
minutes after boot. Both fail the smoke for reasons outside nostrings; wait,
or dismiss the dialog first.

### Two sessions on one phone

On the API 36 emulator, two CLI sessions ran at once through the per-phone
broker: one tapped and typed in the fixture, the other read Clock and took a
screenshot, each on its own hidden screen (displays 3 and 4), with the
phone's top focus on display 0 throughout. Opening the fixture from the
second session failed with `open_in_other_session`. Resetting one session
closed only its display; the other kept reading. After `nostrings stop` the
broker exited within its ten-second idle window, and no display, socket or
server was left.

Also on API 36:
- Both sessions injecting at once (A: drags with a hold, swipes, taps and
  long presses on the fixture; B: taps, swipes and keys in Clock for 15 s).
  Every drag and swipe landed (slider 94 and 6, four times each), A's
  counters held exactly its own taps (4) and long presses (4), B saw no
  errors, and top focus stayed on display 0. B ran at about 4.1 s a round
  next to A, against 3.1 s alone.
- A refused launch (`open_on_phone`) leaves no display behind, and another
  session can open the app once the user has closed it.
- Session A opening an app on the phone's screen while session B has it on
  a hidden screen is refused (`open_in_other_session`); before that guard,
  the launch moved B's task onto the phone's screen. B switching its own
  handle to `{foreground: true}` brings its copy over.
- `kill -9` of the broker mid-session: the server exits on end of input and
  its displays go; the session's next request starts a fresh broker (past
  the stale socket), a read says `not_visible`, and `activate()` reopens.
- A rebuilt server gets a fresh broker (the socket name carries a hash of
  the dex); before that, a session within an old broker's idle window got
  the old server.

On the Galaxy S24 Ultra (One UI 9, Android 17, wireless debugging), with
the phone dozing and its screen off at the start:
- `smoke --android` passes every check; nostrings woke the phone for both
  the hidden screen and the phone's-screen step.
- Two sessions at once, one per fixture package (`com.nostrings.fixture`
  and `com.nostrings.fixture2`, both built by `npm run build:android`): A
  dragged and swiped the slider (93 and 7, three times each) and tapped and
  long-pressed (3 and 3); B tapped six times and typed (`echo: bravO` after
  a BackSpace and a key). Each landed only on its own hidden screen, and
  top focus stayed on display 0.
- Two sessions starting at the same moment share one broker, which exits
  ten seconds after both end, leaving no socket, display or package.

### Emulator run, 2026-11-19

After Phase 4 and the usability work, `smoke --android` (now also covering
the code screen, the web screen with `nostrings é 😀 日本` typed into it,
and pinch and rotate) passes on API 34, 35, 36 and 37. The run found:
- Typing right after tapping a web field failed on a freshly booted API 37
  emulator: the page gave the field focus late. typeText now waits up to
  1.5 s for a focused field.
- WebView 124 (API 35) exposes no HTML ids, so the smoke finds the web
  page's output line by its text.
- On API 37 (the Play Store image) the "phone's screen did not change"
  check failed in two runs out of three; when it fails, the smoke now
  reports the changed region.

### Emulator run, 2026-11-24

On the `gb_api36` emulator (API 36, serial `emulator-5554`, booted with
`-no-snapshot-save -no-audio -no-boot-anim`), after the cell realm was
hardened (no `fetch`, `Buffer`, `URL` or `eval` in cells):
- Baseline `smoke --android` passed all 20 checks unchanged.
- New check 21: the fixture's "Open on phone screen" button (the `Escape`
  activity) starts a second activity on display 0 with
  `ActivityOptions.setLaunchDisplayId(0)` while its main activity stays on the
  hidden screen. The next read now raises `moved_to_phone_screen`. Before, the
  error fired only when the hidden screen was empty; `appWindows` now also
  checks the phone's screen when the app's windows are still on the hidden one
  (`checkMoved`). `app.activate()` on the same app accepts what is on the
  phone's screen and clears the error (written, not run). With the check
  added, `smoke --android` passes all 21 checks.
- The new check force-stops the fixture before and after. (It once also had to
  pass `{foreground: false}`, because a `{foreground: true}` handle stayed on the
  phone's screen; ns-2fw fixed that.)
- `nostrings script notifications-digest serial=emulator-5554` printed three
  phone notifications (Digital Wellbeing, and two from Android System) and
  `{ mac: 0, phone: 3 }`. `nostrings script phone-open serial=emulator-5554
  url=https://example.com` opened Chrome, which showed its first-run screen
  ("Make Chrome your own", Add account to device / Use without an account)
  and returned `Chrome`; the page itself was not reached. Both ran through a
  daemon that may have been started from another checkout. The `Chrome` app was
  force-stopped afterward.
- `npm test`: 27 passed.

### Emulator run, 2026-11-24 (two sessions)

New repeatable check: `nostrings smoke --android --sessions 2 --serial s`
(14 checks, about a minute). It installs both fixture packages and starts
two separate `nostrings mcp` processes that share the per-phone broker.
Session A drives `com.nostrings.fixture` (4 taps, 4 long presses, 3 drags and
3 swipes on the slider, then types `alpha`) while session B drives
`com.nostrings.fixture2` (6 taps, then types `bravo`), each on its own hidden
screen. It checks that:
- both open on a hidden screen, each on its own virtual display;
- the two runs overlapped in time;
- each app's own labels hold exactly its session's counts, slider moves and
  text, and neither app's tree contains the other's text;
- top focus read from `dumpsys window` every 0.3 s stayed on display 0, and
  is on display 0 after;
- on an emulator, display 0 (status and navigation bars cropped) hashes the
  same before and after through two independent captures, `adb exec-out
  screencap` and the emulator console's `screenrecord screenshot` (the
  emulator writes its own PNG of the main display; nothing goes through
  nostrings' server). Both were checked to notice a change: the console
  capture differed after opening Settings;
- resetting A closes only A's display and B keeps reading;
- after both end, the broker exits within its idle window and leaves no
  socket, no server process on the phone, no virtual display and (without
  `--keep`) no fixture package. On a physical phone the display-0 hash is
  reported, not checked.

Run on the `gb_api34`, `gb_api35` and `gb_api36` AVDs and on
`Medium_Phone_API_37.0` (there is no `gb_api37`), one at a time, each booted
with `-no-snapshot-save -no-audio -no-boot-anim` and `--serial
emulator-5554`, waiting for boot and a load average under 3 first:

| API | two sessions | `smoke --android` (same boot, after it) |
|---|---|---|
| 34 | 14 of 14 | 23 of 23 |
| 35 | 14 of 14 | 18 of 23 |
| 36 | 14 of 14 | 23 of 23 |
| 37 | 14 of 14 | 21 of 23 |

What turned up:
- The first version parked the phone's screen on the Files app. Its empty
  state animates, and on API 37 display 0 differed in a 330 x 640 pixel box
  around that animation in 3 of 6 runs, by both captures; once it was the
  System UI "not responding" dialog (the Mac was busy, load average 6 to 13).
  Neither was nostrings. The check now parks the phone on Settings > About
  (started with `am`, which holds still) and waits until two captures agree.
  After the change it passed 14 of 14 in 3 of 3 extra runs on API 37 at load
  5 to 13, and in every matrix run above.
- The existing `smoke --android` fails on API 35 and 37 in this run, in checks
  the two-session check does not use: `{foreground: true}` ("did not come to
  the front" after 5 s) and the `moved_to_phone_screen` check (both start an
  app on display 0), the web screen's typing of `é 😀 日本` ("no key on the
  virtual keyboard"), and once the slider drag and the display-0 hash. On API
  35 with a fresh boot and no two-session run first, four checks failed (the
  same two start-on-display-0 checks, the web typing and the display-0 hash),
  so the two-session check does not cause them. A rerun on API 37, on a boot
  that had already run the two-session check several times, passed the
  foreground checks and failed the web typing and the display-0 hash. Not
  investigated further (the cause could be load or timing: the launch wait on
  display 0 is 5 s); on API 34 and 36 the same code passed 23 of 23.
- `npm test`: 45 passed.

### Physical phone run, 2026-11-25

On a physical test phone (Galaxy S24 Ultra, One UI 9, Android 17, API 37),
over wireless debugging only, with the phone unattended (screen timeout 30 s
and a lock screen, both left as they were):
- `nostrings doctor` now probes each capability without touching the
  phone's own screen: the connection type, a private display (the hidden
  screen flags), a tap on that display (input injection), and the screen
  timeout. All passed. When a probe fails, it names the vendor setting that
  usually blocks it (Xiaomi, OPPO and OnePlus, vivo, Huawei, Samsung Auto
  Blocker). Only the Samsung path ran, and no toggle was needed.
- `smoke --android` failed one check in every run, pinch (`scale: 1.00`).
  The gesture went out while the fixture's gesture screen was still sliding
  in from the right, so it hit nothing: the pad read `x 724` in a 724-pixel
  wide image right after the tap that opened it, and `x 0` a moment later.
  The emulators showed no such delay. Coordinate actions on an element index
  (pinch, rotate, scroll, drag, long press) now wait, up to about 1.5 s,
  until the element's center is on the screen and two reads 80 ms apart
  agree. Before the change the smoke passed 22 of 23 (only pinch failed);
  after it, pinch and rotate passed.
- Once the phone had locked itself, the checks on the phone's own screen
  (`{foreground: true}`, `moved_to_phone_screen`) failed with `locked`, as
  documented; they need someone to unlock it. In that run one hidden-screen
  check also failed: `getApp` after `js_reset` hit the 120 s script limit.
  The run before it hung for 120 s at the first connect, right after the
  phone had locked. Both waited on the Mac's "phone is locked" approval
  dialog, which asks once per session even under `allow-all`, with nobody
  there to answer; the action log shows `denied` for `activate` when each
  ended. Expected behaviour, not a hang in nostrings. Later, with the
  phone unlocked, three runs with the fix passed 23 of 23, 22 of 23 (the
  failing check was not captured) and 23 of 23. On the `gb_api36` emulator
  the fix passed 23 of 23 twice.
- `smoke --android --sessions 2` passed 12 of 12 checks twice: once with the
  phone awake, and once with it dozing behind the lock screen (`dumpsys
  power` said Dozing, the keyguard was showing). nostrings woke it, both
  sessions ran on hidden screens, and top focus stayed on display 0. On a
  physical phone the display-0 hash is reported, not checked; it did not
  change. Whether the phone sleeps again a minute after the last action could
  not be checked: another app on it holds the screen on.
- Not run: USB (the phone was on wireless debugging only), the adb reconnect
  and re-pair path (dropping the link could leave the phone unreachable with
  nobody there to pair it again), and other vendors.

### Emulator CI, 2026-11-25

`.github/workflows/android-emulator.yml` (run by hand for now) runs both Android smokes on
x86_64 `google_apis` emulators (API 34, 35 and 36) on Linux runners with
KVM, with animations off. First green-infrastructure run, all three APIs
alike: `--sessions 2` passed 14 of 14; `smoke --android` passed 21 of 23,
failing the web screen's typing of `é 😀 日本` ("no key on the virtual
keyboard") and "the phone's screen did not change". A first run also failed
`js_reset drops the binding` because a Linux host prints a "runner not
network-isolated" warning before the result; the check now skips warning
lines. Until those two are fixed the workflow runs only when started by
hand (`gh workflow run android-emulator.yml`).

### Emulator CI, 2026-12-09

The failures above (bead ns-0bq.6) reproduced on the CI emulators and were
fixed; `.github/workflows/android-emulator.yml` now also runs API 37
(`system-images;android-37.0;google_apis;x86_64`), runs on pull requests that
touch Android code, and is no longer informational, except API 36 (below). A failing check leaves
what it saw in `$NOSTRINGS_SMOKE_DUMP` (the web screen's tree, raw display-0
captures); the workflow prints it and uploads it as an artifact. Causes:
- Web typing of `é 😀 日本`: the WebView took the set-text action but applied
  it after the server's single 60 ms re-check, so typing fell through to key
  events, which have no key for those characters. (For ASCII text the same
  race would have typed it twice.) The server now re-checks for up to 1 s.
- "The phone's screen did not change": the single-session smoke parked
  display 0 on the Files app, whose empty state drew late (the
  "No items" art appeared between the two captures on API 36) and, on API
  37, re-rendered its text a few pixels differently. It now parks on
  Settings > About and waits for two equal captures, as the two-session
  smoke already did, then goes to the home screen before the phone-screen
  checks (Settings is ask-first; one check's action asked for approval).
- The list's row count (new with table counts, #77): ListView on API 34, 35
  and 36 reports a row and column count of -1 (AOSP change "Use -1 for
  ListView CollectionInfo"), so reads show no count there; API 37 reports
  200. The smoke prints an `info` line instead of failing on 34 to 36.
- On API 36 the fixture's WebView renderer crashed once per boot
  (`Renderer process crash detected (code -1)`, no low-memory kill in
  logcat), which by default takes the app down with it. The fixture now
  reloads the page once, and the smoke waits up to 20 s for the page's
  heading and dumps the tree when it is missing. In 2 of 3 runs the heading
  was still missing after a 10 s wait although the next check (link, typing,
  button) passed, so API 36 stays informational in CI until that is
  understood.
- The `{foreground: true}` and `moved_to_phone_screen` failures from the
  2026-11-24 Mac run did not reproduce in any CI run.

Results (one session, then two at once, same boot): API 34, 35 and 37 passed
every check in 3 runs in a row; API 36 passed in 1 of 3, failing only "web
content reads" after the renderer crash.

### Emulator CI, 2026-12-10

API 34 failed once (run 48451650568, PR #99) at "drag moves the slider":
the drag came back `failed`, then every read said `not_visible` until the
next check pressed Back. The log could not say why: the smoke kept only the
error's code line, and the workflow printed no event log or broker log.
It did not reproduce: API 34 then passed 13 one-session runs in a row over
two cold boots (runs 48458405296 and 48462473892). Since then:
- A failing smoke cell reports its message as well as its code, and the
  first one on an emulator saves where the fixture's activities, windows
  and displays were (`<pid>-first-failure-state.txt` in `$NOSTRINGS_SMOKE_DUMP`).
- The workflow prints the device broker's log (server starts and stops), the
  fixture's lines from the event log, and input-dispatch errors.
- By hand, the workflow takes `apis` (a JSON list) and `repeat` (one-session
  runs per emulator, stopping at the first failure), for flake hunts:
  `gh workflow run android-emulator.yml -f apis='[34]' -f repeat=8`.

### Emulator CI, 2026-12-11

API 36 is no longer informational: every API 36 job from run 48448048233
(2026-12-10) to run 48698933726 (2026-12-11) passed, 15 in a row, after the
fixes above and in PR #98. The fixture's WebView renderer still crashes once
per boot on that image (logcat `Renderer process (…) crash detected (code -1)`
in run 48698933726), but the reload and the smoke's 20 s heading wait now
cover it: "web content reads" passed in all 15. The crash's cause is still
unknown. With that, bead ns-0bq.6 (API 35 and 37 failures) meets its
acceptance criteria and is queued for closing, and the workflow fails on any
API. Emulator infrastructure failures (for example "emulator-5554 is not
connected") now fail the workflow too; re-run those.

### Android support matrix

What has run, per device and Android version. Hidden-screen sessions need
Android 14 (API 34); below that, sessions use the phone's own screen.

| Device | Android (API) | Link | `smoke --android` | `--sessions 2` | Notes |
|---|---|---|---|---|---|
| Emulator `gb_api34` | 14 (34) | emulator | 23 of 23 | 14 of 14 | |
| Emulator `gb_api35` | 15 (35) | emulator | 18 of 23 | 14 of 14 | Mac run 2026-11-24; the web typing and display-0 failures were fixed in PR #87, and the google_apis image passes every check in CI since PR #98. The 2026-11-24 launch-wait failure did not reproduce in CI; a `needs_approval` failure of the same check was fixed in PR #98 |
| Emulator `gb_api36` | 16 (36) | emulator | 23 of 23 | 14 of 14 | the development target |
| Emulator `Medium_Phone_API_37.0` | 17 (37) | emulator | 21 of 23 | 14 of 14 | Play Store image, heavy load after boot (Mac run 2026-11-24); the google_apis image passes every check in CI since PR #87 |
| Galaxy S24 Ultra, One UI 9 | 17 (37) | wireless debugging | with the fix: 23, 22, 23 of 23 unlocked; locked: phone-screen checks fail | 12 of 12, also locked and dozing | USB not run |
| Android 11 and 13 | 11 (30), 13 (33) | | not run | | phone's own screen only |
| Pixel, Xiaomi, OPPO or OnePlus | | | not run | | no device |

## macOS capability test

```bash
nostrings smoke --macos [--keep]
```

Builds Nostrings Fixture (`native/macos/fixture`, ad hoc signed into
`~/.nostrings`) and drives it over MCP. The fixture logs every event it gets to
`~/.nostrings/fixture.log`, and each check reads that log, so no model is
involved. Checks, in order: labeled form fields; web content; menu bar and
submenu items; a menu shortcut in the background; `select` on a pop-up;
`contextMenu`; checkbox; typing accents, emoji and CJK; `paste` (the clipboard
is kept in the helper and put back); `typeText` with `{exact: true}` into the
notes text view, and its `exact_unavailable` error with no text field
focused; typing into and clicking web content; press and hold; double, right
and middle click; scroll; pinch and rotate; window move, resize, minimize and
restore; a new window and the read's notice; a new window plus a secondary
window whose app activates itself a second later, with the frontmost app
sampled every 50 ms for 3 s (any switch must be undone within 300 ms, the
user's app must be in front at the end, and the next read must say focus was
given back); a sheet; an alert; hide and unhide; each SwiftUI control in the fixture's
SwiftUI window; the fixture's Hang for 10 Seconds menu item, after which a
read must fail with `not_responding` within 4 s and work again once the app
answers; then a check that the frontmost app never changed. The last checks use the foreground route on purpose: drop a file,
hover, an open panel, a save panel, then a whole-screen screenshot, the
window list, menu bar extras, full screen and Spaces (`other_space`, then
`activate` and `restore`), a check that no modifier key is left held down,
and quitting the app. `--keep` leaves the
fixture running. The fixture never writes files.
