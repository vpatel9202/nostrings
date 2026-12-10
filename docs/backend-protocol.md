# Backend protocol

A backend is the native piece for one OS. The scripting layer talks to it with
JSON lines: one request `{"id", "method", "params"}` per line, one reply
`{"id", "result"}` or `{"id", "error": {"message", "code"}}`, and unsolicited
events `{"event": "escape"}`. On macOS the transport is the helper's Unix
socket; a new backend may use a socket, a named pipe, or stdio.

Per backend: the macOS helper uses global screen points and numeric pids. The
Android server (`native/android`, over `adb shell` stdio) uses pixels of the
phone's display, and its app handle in `pid` is the package name, an opaque
string to the scripting layer. It reports one window per app (the display,
`windowId` 0) and answers reads of an app that is not on screen with
`not_visible`. Everything below holds for both.

All coordinates are global screen points with a top-left origin. The
scripting layer owns the image-pixel mapping: it picks each window's image
size and converts targets to screen points before calling the backend. The
one place a backend sees image dimensions is `screenshot`, which receives the
`width` and `height` to capture at and must return an image of exactly that
size. A backend does not choose a scale of its own.

The backend enforces approval: every method that names a `pid` (or launches
an app) must pass the policy in `config.json` before it acts, and refuses with
a coded error otherwise. Methods that only read the app list or the backend's
own state are not gated: `hello`, `ping`, `permissions`, `listApps`,
`resolveApp`, `forget`, `cursor`. See `design.md` and `SECURITY.md`.

| Method | Params | Result |
|---|---|---|
| `hello` | `client` (name shown in dialogs and the menu) | `{version, platform, pid}` |
| `ping` | | `{version, platform, pid, background}` |
| `permissions` | `ask?` (`accessibility`, `screenRecording` or `inputMonitoring`), `probe?` | `{accessibility, screenRecording, escapeWatcher, inputMonitoring}` |
| `listApps` | | `[{name, bundleId, pid?, path?, running, active?}]`; `active` marks the app in front on the screen the user sees (Android: the top task's package on the phone's own display 0, never a hidden session display) |
| `resolveApp` | `query` (name, bundle id, `pid:N`, path) | one app |
| `launch` | `bundleId`, `path`, `name`, `activate` | the running app |
| `activate` | `pid` | |
| `isActive` | `pid` | `{active}` |
| `windows` | `pid` | `[{index, title, frame: [x,y,w,h], scale, focused, main, minimized, subrole?, windowId?}]` |
| `axTree` | `pid`, `window`, `maxNodes`, `maxDepth`, `maxText`, `menus` | `{window, nodes, truncated}` |
| `hitTest` | `pid`, `x`, `y` | `{index, role, actions, frame}` or `{}` |
| `elementFrame` | `pid`, `index` | `{frame}` |
| `actionNames` | `pid`, `index` | `{actions}` |
| `performAction` | `pid`, `index`, `action` | |
| `setValue` | `pid`, `index`, `value`, `attribute?` | |
| `focusElement` | `pid`, `index` | |
| `selectText` | `pid`, `index`, `start`, `length` | |
| `keys` | `pid`, `chords: [{key, mods}]`, input options | input result |
| `type` | `pid`, `text`, input options | input result |
| `insertText` | `pid`, `text`, input options | input result plus `{inserted}`; `exact_unavailable` when the focused element takes no inserted text |

`type` and `insertText` may carry `secretApps` (a list of bundle ids or
packages) and `anyField` (boolean): the host sets them, never a script, when
`text` is a secret from `app.typeSecret`. The backend then types only when
the target app is on the list and the focused element is a password field
(any focused text field with `anyField`), checked right before typing and
after the input route has made the window key; on the foreground route the
app must also be in front. Otherwise it fails with `not_secure_field` or
`denied` and types nothing. Android also checks the focused field's own
package, and its result leaves out `value`.
| `click` | `pid`, `x`, `y`, `button`, `count`, `mods`, input options | input result |
| `scroll` | `pid`, `x`, `y`, `dy`, `dx`, input options | input result |
| `drag` | `pid`, `path: [[x, y], ...]`, `button`, input options | input result |
| `move` | `pid` (for the gate), `x`, `y` | |
| `cursor` | `enabled`, `hide`, `x`, `y`, `windowId` | `{enabled}` |
| `makeKey` | `pid`, `windowId` | `{keyed}` |
| `screenshot` | `pid`, `windowId`, `width`, `height`, `format`, `quality` | `{data (base64), width, height, mimeType}` |
| `forget` | `pid` | |
| `menus` | `pid`, `path?`, `depth?` | `{items: [{index, title, shortcut?, disabled?, checked?, submenu?}]}` |
| `menuPress` | `pid`, `path` | `{title, route}` |
| `menuShortcut` | `pid`, `key`, `mods`, `dryRun?` | `{found, pressed, title?}` |
| `selectMenuItem` | `pid`, `index`, `path`, `context?` | `{title, route}` |
| `windowAction` | `pid`, `window`, `op` (move, resize, minimize, restore, raise, close, zoom, fullScreen), `x`, `y`, `width`, `height`, `on` | `{index}` |
| `appAction` | `pid`, `op` (quit, forceQuit, hide, unhide) | `{terminated?}` |
| `hover` | `pid`, `x`, `y`, input options | input result |
| `gesture` | `pid`, `x`, `y`, `kind` (magnify, rotate), `amount`, `ms`, input options | input result |
| `pasteStash` | `pid`, `op` (stash, restore), `text` | |
| `dropFiles` | `pid`, `x`, `y`, `paths` | `{route, ended}` |
| `open` | `target` (path or URL), `bundleId?`, `activate?` | the app that opened it |
| `displays` | | `[{index, displayId, frame, scale, main, name}]` |
| `allWindows` | `all?` | `[{windowId, pid, app, bundleId?, title?, frame, layer, onScreen}]` |
| `screenCapture` | `display`, `width`, `height`, `format`, `quality`, `region?` | like `screenshot` |
| `elementAtPoint` | `x`, `y` | `{pid, app, role, title, index, frame, value?}` |
| `menuExtras` | | `[{pid, app, index, title?, help?, id?, frame}]` |
| `systemKeys` | `chords` or `text` | |
| `clipboard` | `op` (read, write), `text?`, `files?` | `{text?, files?, image?, types}` |
| `approveSurface` | `key` (`macos:...`), `name`, `reason` | |

The macOS-only methods without a `pid` ask under a `macos:` key instead:
`screenCapture`, `allWindows` and `elementAtPoint` (`macos:screen`),
`menuExtras` and `systemKeys` (`macos:system`; `systemKeys` also asks for the
app in front), `clipboard` (`macos:clipboard`), `open` (the app that handles
the target, plus `macos:files` for files), `dropFiles` (`macos:files` and the
target app). `click` takes `holdMs` to keep the button down. A `hitTest` on an
element of another app returns `{foreign, pid, app, bundleId, role}` only.
`axTree` of an app with no windows reads its other children and reports
window index `-1`.

`cursor` draws the agent cursor (a decoration; clients ignore its failures).
`move` moves the real pointer. `makeKey` makes a window key inside its app
without activating the app. `forget` drops the element table kept for `pid`.
The scripting layer does not call `move`, `makeKey`, or `forget` today; a
port may leave them out. `format` is `png` or `jpeg`; `quality` is 0 to 1.

`ping.background` reports which private functions the macOS helper found, as
booleans: `postEventRecord`, `postToPid`, `setWindowLocation`,
`setIntegerField`, `processSerialNumber`. Background input needs
`postEventRecord`, `setIntegerField`, and `processSerialNumber`.
`nostrings doctor` prints this; it is informational. Clients decide to fall
back from the error codes below, not from `ping`.

`permissions` returns `inputMonitoring` (listening for key events, which
Escape-to-stop needs on macOS) next to `accessibility` and `screenRecording`.
`ask` names the one permission to prompt for; without it nothing is
prompted. On macOS a check reads Screen Recording with
`CGPreflightScreenCaptureAccess` only; `probe: true` also asks
ScreenCaptureKit, which catches a grant that a long-running process has not
seen yet but shows the Screen Recording prompt when there is no grant, so
only a caller that means to prompt passes it. Never prompt for two at once: macOS shows one privacy prompt at a
time and drops one that arrives while another is open. `escapeWatcher` says
whether an Escape watcher is running.

`axTree` nodes are flat, in depth-first order, one object per element:

| Field | Meaning |
|---|---|
| `i` | element index, stable for the session; actions name elements by it |
| `d` | depth below the window (the window is 0) |
| `role` | the platform role (`AXButton`); the scripting layer maps it to words |
| `subrole`, `title`, `desc`, `value`, `help`, `placeholder`, `id` | optional text |
| `frame` | `[x, y, w, h]` in global screen points, if on screen |
| `actions` | action names `performAction` accepts |
| `settable`, `focused`, `selected`, `disabled` | optional booleans |
| `rowCount`, `columnCount` | optional whole numbers on a table, outline, grid or list: all its rows, not only those on screen |

## Checking a backend

`nostrings conformance` runs the core of this contract against a backend and
prints PASS or FAIL per check: hello, ping, permissions, listApps, resolveApp
(and its `not_found`), launch, windows, axTree, elementFrame (and
`stale_index`), and screenshot size. `--input` adds an Escape key press and
a click. A new backend started as a command that speaks JSON lines on stdio:

```bash
nostrings conformance --command "python3 my_backend.py" --app gnome-calculator
nostrings conformance --command "node test/fake-backend.mjs" --app Fake   # the reference fake
nostrings conformance --android --serial emulator-5554                    # the Android server
nostrings conformance                                                     # the macOS helper
```

[test/fake-backend.mjs](../test/fake-backend.mjs) is the smallest backend
that passes: one fake app, one window, three elements. Start a port from its
shape.

## Background input

`keys`, `type`, `click`, `scroll`, and `drag` take `mode: "background"` with
the target `windowId` (from `windows`) to deliver input without activating
the app or moving the user's pointer. `windowLocation: "screen"` switches the
event location from window-local to screen coordinates. Without `mode`, input
goes out on the foreground route: the client activates the app first. A
background result is `{route, focusRestored}`, where `route` is `background`
or `background-skylight` (Chromium and Electron apps), and `focusRestored` is
true if the target took focus and the backend gave it back to the user's app.

The accessibility-only methods (`performAction`, `setValue`, `focusElement`,
`selectText`, `menuPress`, `menuShortcut`, `selectMenuItem`, `windowAction`,
`open`) take `guard: true` when the client means them as background actions;
their result then carries `focusRestored` too. After a guarded or background
action the macOS helper keeps watching for 2.5 s: if the target makes itself
frontmost and the user's input does not explain it (no mouse press in the
last second, no modifier change such as Cmd+Tab), it gives focus back once.
`activate`, foreground input, and `launch` or `open` with `activate: true`
end the watch. The next result about that `pid`, from any method,
carries `lateFocusRestored: {app, afterMs, restored, reason?}`.

A backend with no background route should answer `mode: "background"` with
`background_unavailable`; the client then falls back to foreground.

## Errors

Replies carry `{message, code}`. Codes the macOS helper uses:

| Code | Meaning |
|---|---|
| `denied` | On the `deny` list, the user chose Deny, nobody answered within two minutes, or the target is the helper's own dialogs. |
| `not_allowed` | `approval` is `allowlist` and the app is not on `allow`. |
| `background_unavailable` | The private functions background input needs are missing. |
| `background_unconfirmed` | The window could not be made key in the background. |
| `no_window` | No such window, or it is gone or not capturable. |
| `not_responding` | The app did not answer Accessibility in time (busy or hung; `kAXErrorCannotComplete` on its windows after the full 2 s timeout). |
| `locked` | The Mac's screen is locked, or another user's session is on screen (fast user switching). Every method except `hello`, `ping`, `permissions`, `listApps`, `resolveApp`, `displays`, `cursor`, `forget` and `pasteStash` restore fails with it, before the approval check; `ping` reports `locked: true`. Checked once per request. Not yet run on a locked Mac. |
| `no_frame` | The element has no on-screen frame. |
| `stale_index` | The element index is not in the table; read the tree again. |
| `action_failed` | An accessibility action or attribute write failed. |
| `sheet_open` | `windowAction` `fullScreen` or `restore`: the AXFullScreen write failed and the window has a sheet open (macOS appears not to change full screen until it closes; not yet confirmed on a Mac). |
| `activate_failed` | The app would not come forward. |
| `not_found` | No app matches the query, or it cannot be located to launch. |
| `not_running` | No running app has that `pid`. |
| `permission` | A needed OS permission (Screen Recording) is missing. |
| `bad_key` | A key name has no key code. |
| `bad_request` | A parameter is missing or invalid, or the method is unknown. |
| `exact_unavailable` | `insertText`: no focused element, or it does not take inserted text. |
| `not_secure_field` | `type`/`insertText` with `secretApps`: the focused element is not a password field (and `anyField` is not set), no field has focus, or on the foreground route the app is not in front. Nothing is typed. |
| `denied` | `type`/`insertText` with `secretApps`: the app (macOS) or the focused field's package (Android) is not on the list. Nothing is typed. |
| `not_owned` | `screenshot`: the `windowId` belongs to another app than `pid`. |
| `outside_app` | Foreground pointer input (`click`, `scroll`, `drag`, `move`, `hover`, `gesture`, `dropFiles`): a point is not on one of `pid`'s windows (the topmost window there belongs to another app, or there is none). |
| `cancelled` | The request was queued when the connection's work was cancelled, or it was an input request (`click`, `scroll`, `drag`, `hover`, `gesture`, `keys`, `type`, `insertText`) that a cancel stopped before it sent any input. |
| `failed` | Anything else. |

Clients act on `background_unavailable` and `background_unconfirmed` by
falling back to the foreground route; every other code is an error.
The scripting layer adds whether a retry is safe and a hint to each code
(`src/errors.mjs`, listed in api.md "Errors and retries"); a new code needs
an entry there, or it counts as `check_first`.

`cancel` (no params) is answered at once, ahead of queued requests: requests
this connection queued before it fail with `cancelled`, and the one running
stops posting presses, moves and scrolls (releases still go out). If it is
an input request and nothing went out before the stop (it was still making
the window key, say), it fails with `cancelled` too; once some input went
out it answers as usual. Escape,
Stop Running Scripts and the connection closing cancel the same way.

Node shape in `axTree`: `{i, d, role, subrole?, title?, value?, desc?, help?,
placeholder?, id?, frame?, actions?, focused?, selected?, disabled?,
settable?, edited?, rowCount?, columnCount?}` (`edited`: a window with
unsaved changes; `rowCount`/`columnCount`: a table or list's size, left out
when unknown). `i` must be stable for the same element for as long as the
backend runs. `role` uses the macOS AX names (`AXButton`, `AXTextField`, ...);
other backends map their native roles onto those.

Key names are xdotool keysyms after parsing (`Return`, `Tab`, `Page_Down`,
single characters); modifiers are `ctrl`, `shift`, `alt`, `super`, `fn`.
