# nostrings API

Scripts run in one persistent JavaScript session. Top-level `const`, `let`,
`function`, `class`, and `await` persist until `js_reset` (MCP) or
`nostrings reset` (CLI). Redeclaring a name is allowed. `ui` is the entry
point; `cua` is an alias.

```js
const calc = await ui.getApp("Calculator");
await calc.pressKey("Escape");
await calc.typeText("12*3=");
await calc.getAXState();
```

## ui

- `ui.getApp(query, {activate, foreground})` returns an App handle. `query` is
  a display name, a bundle id, or `"pid:123"`. Launches the app if it is not
  running, without bringing it to the front unless `activate: true`.
  `foreground: true` makes every input to the handle use the foreground
  route; it takes effect only on the call that first creates the handle.
  The first action in each app may show an approval dialog to the user.
- `ui.listApps({installed, emit})` lists running apps (or installed ones too)
  and returns `[{name, bundleId, pid, running, active}]`. It prints the list
  unless `emit: false`.
- `ui.device(serial)` returns an Android device with the same `listApps`,
  `getApp` and `permissions`. `serial` is the ADB serial (`adb devices`);
  either the USB or the wireless serial names the same phone, and it may be
  left out when one device is connected. See [Android](#android).
- `ui.sleep(ms)` waits. Also available as `sleep(ms)`.
- `ui.permissions()` reports Accessibility and Screen Recording status.
- `help(topic)` prints this document, or the sections mentioning `topic`.
- `ui.log(obj)` appends `{source: "script", data: obj}` to the action log
  (`~/.nostrings/actions.log`, one JSON line, with the usual `ts`, `client`
  and `step`), for telemetry from a script; nothing is printed. `obj` must be
  plain JSON data (no functions or cycles) of at most 8 KB serialized, or it
  throws. Like typed text, strings are logged as `[N chars]` unless
  `log.text` is on in the config; numbers, booleans and keys are kept.
- `console.log(...)` and `nodeRepl.write(value)` add text to the result. The
  value of the last expression is added too, unless a read already printed it.

## Reading state

- `app.name`, `app.bundleId`, and `app.pid` identify the handle.
  `app.view` is `{window, width, height, scale, ...}` for the window last read
  (`null` before the first read); `scale` is image pixels per screen point.
- `app.getAXState({disableDiffing, frames, menus, window, maxNodes, maxDepth, emit})`
  returns the accessibility tree as text. The first read of a window is the
  full tree; later reads print only lines that changed (`~`), were added
  (`+`), or a list of removed indices. `disableDiffing: true` prints the full
  tree. `frames: true` appends `@x,y wxh` in image pixels. `menus: true` adds
  the menu bar. `window` picks a window: an index from `app.windows()`, a
  title (text it contains, any case, or a RegExp such as
  `/^Developer Tools/`), or `{id}` (its `windowId`). Indices follow the
  stacking order and change when focus moves between the app's windows, so
  name a window by title when the app has several. Actions take `window`
  too; after a read with `window`, later reads and actions stay in that
  window until another `window` is given.
  Without `window`, reads and actions use a normal window that just opened
  and took focus (a dialog, settings, a new document), else the window last
  used, else the main window; an existing window that comes forward (a
  DevTools window, one the user clicked) does not take over, and tooltips,
  popovers, and rename fields never do. Diffs compare against the last printed
  read of the same window; `{emit: false}` reads don't change that.
  `maxNodes` (default 800, `ax.maxNodes`) and `maxDepth` (default 40) bound
  a printed read; a truncated read says so. The tree is walked depth first,
  so in a very large window (a mail list, a long table) controls that come
  after the list can be past the cut and missing from the print. A tree over 250 elements (`ax.outlineAbove` in the
  config) prints as an outline: elements outside the window are left out,
  then the tree is shown level by level up to 250 lines, and each shown
  line that hides more ends in `(+N inside)`. A note under the read says
  what was left out. `find()`, `expect()`, `scrollTo()`, `text()` and
  `nodes()` are not printed, so they read up to 10000 elements
  (`ax.searchMaxNodes`) and see controls past a printed read's cut;
  `getAXState({full: true})` prints all that the read took.
  `getAXState({root: index})` prints only the element `index` and what is
  under it, with the same outline limit and diffing: copy the index from a
  folded `(+N inside)` line. Each root keeps its own diff baseline, so a
  later plain `getAXState()` still diffs against the last full read, and a
  repeat of the same `{root}` read says "no change". It works with `window`,
  `full`, `frames`, `menus`, and `disableDiffing`. An index that is not in
  the window now (stale, or in another window) throws; call `getAXState()`
  again for current indices.
- Line format: `<index> <role> "<label>" value="..." id=... help="..."
  (focused, selected, disabled, settable) actions: ...`. Indentation is depth.
  A document window with unsaved changes says `(unsaved changes)` on its line
  (macOS), and a save shows up in the next diff when it goes away.
  A table, outline or list says how many rows and columns it has:
  `12 table "Files" (200 rows, 3 columns)`, as the app reports it: macOS
  for tables, outlines and grids (`AXRowCount`, else the length of `AXRows`;
  columns may include hidden ones), Android for lists that carry collection
  info (a ListView on Android 14 to 16 reports -1, so its line has no count;
  API 37 reports it). A count can still miss rows an app has not loaded (a virtualized web
  table, a lazy list), and some lists report no row count, so the line
  shows only `(1 column)`. A row added or removed changes the line, so it
  shows in the next diff. Android run on CI emulators (API 34 to 37);
  macOS run on a SwiftUI list in the fixture (macOS 27.2).
  Quoted text is a JSON string: a line break in a value shows as `\n`, and
  runs of spaces and tabs become one space. Indices are stable for the life of the session, so a diff means what it says.
- `app.getScreenshot({window, format, quality, emit})` returns
  `{width, height, mimeType, data}` and adds the image to the result.
  `format` is `"png"` or `"jpeg"` and `quality` 0 to 100; anything else
  throws (default: the config's `screenshot` settings). Over the
  CLI the image is saved to a file and the path is printed. On macOS the image
  is the window's frame: the app's tooltips, popovers and menus over it show,
  but a part that hangs past the window's edge is cut off, and the app's other
  windows in front of it are left out.
- `app.getAXStateAndScreenshot(options)` does both.
- `app.find(query, {all, window})` looks elements up without printing
  anything. `query` is `{role, label, id, value, text}`, each a string
  (case-insensitive substring; `role` exact, as reads print it) or a RegExp,
  plus flags such as `{focused: true}`; a bare string matches `text` (label,
  value, placeholder or id). Any other key throws at once, with a hint
  (`Unknown query key: lable (did you mean label?)`), so a typo cannot make
  `find` or `expect` match the wrong element; options such as `all`, `gone`
  or `timeout` go in the second argument. Returns the first match or `null`,
  or every match with `{all: true}`. Each element is `{index, role, label, value, id,
  placeholder, focused, selected, disabled, settable, actions, depth,
  frame}`, plus `rowCount` and `columnCount` on a table or list, with `frame` as `[x, y, w, h]` in image pixels. Use it to act in
  the same call: `await app.click((await app.find({role: "button", label:
  "Save"})).index)`. It reads up to `ax.maxNodes` first, and only when that
  read was cut and has no match does it read again up to `ax.searchMaxNodes`
  (10000), so a lookup in a small window costs one read. `{maxNodes}` sets
  one limit and skips the second read.
- `app.expect(query, {timeout, gone, message})` checks a step inside a
  script: it waits up to `timeout` ms (default 3000) for an element matching
  `query` (or, with `{gone: true}`, for none) and returns it. If the check
  fails it prints a read of the window and throws, so one call can chain
  several steps and stop at the first that did not work:
  `await app.click(save.index); await app.expect({label: "Saved"});`.
- `app.scrollTo(query, {container, dy, max})` scrolls until an element
  matching `query` is fully in view and returns it, or `null` at the end of
  the content: one call instead of a read-scroll-read loop. It scrolls the
  largest list or scroll area unless `container` names one by index; on
  Android each step is about a page, elsewhere `dy` lines (default 5). A
  negative `dy` scrolls back. Labels match as substrings, so use a RegExp
  such as `/^Row 3$/` for an exact label.
- `app.nodes(options)` returns every element in that form (up to
  `ax.searchMaxNodes`, or `{maxNodes}`), and
  `app.text(index)` the full text of one; reads cut text at 160 characters.
  Neither prints nor changes what the next read diffs against.
- `app.ocr({window, languages, emit})` reads text from the window's
  screenshot on the host (macOS Vision) for screens the tree cannot describe
  (canvases, games, remote desktops; a read with two or fewer elements
  suggests it). Returns `[{text, confidence, frame}]` with the frame in
  image pixels, ready to click, and prints one line per text unless
  `{emit: false}`. A repeat call on the same window prints only text that is
  new or moved and a count of what is gone (`{disableDiffing: true}` prints
  everything); the returned array is always complete. Text within 2 px of
  where it was counts as unchanged, and after a scroll the lines that all
  moved by the same offset collapse into one line such as `scrolled: 308
  lines moved up 75px`, so mostly newly visible text prints. Text that OCR
  reads differently after the move (`O` for `0`, a row split in two) still
  prints: on a real remote desktop, a 15-line scroll of a text file printed
  45 lines instead of 66 (one of them the shift line, 12 newly visible rows). Use it instead of a
  screenshot whenever the question is "what does it say": it is text, so it
  costs far less. The first call builds the OCR tool with `swiftc` (about a
  minute); later calls take well under a second. OCR text can be wrong
  (`0` read as `O`).
- `app.windows()` lists windows with their frames and image size.
- `app.frame(index)` and `app.center(index)` give an element's rectangle or
  center in image pixels.
- Every read emits by default. Pass `{emit: false}` to only return the value.
- `app.waitForChange({timeout, window})` waits silently until the window
  differs from the last printed read (pixels after a screenshot, the tree
  after a tree read), then settles. Returns `{changed, ms}`; `changed: false`
  at the timeout (default 10000 ms). Use it after an action in an app that
  updates late. A blinking caret counts as a change in pixel mode.
- `app.settle({timeout, stableFor, window})` waits until two screenshots in a
  row match (ignoring a blinking caret) and returns `{stable, ms}`. Nothing is
  printed; read afterwards.

## Coordinates

A target is either an element index (a number) or `[x, y]` in **image
pixels** of the window: `(0, 0)` is the window's top-left corner, and the
space is exactly the screenshot's pixels. The scale is fixed by the window
size and display, so `frames`, `center`, screenshots, and clicks always
agree, even if no screenshot was taken. The header of each read prints the
image size. If the window is resized, read again before clicking by pixels.

## Actions

Input stays in the background: the app is not brought to the front, the
user's real cursor does not move, and a drawn agent cursor shows where each
action lands. If this macOS or an app can't take background input, nostrings
brings the app forward instead. `app.lastRoute` says how the last action got
there: `accessibility`, `menu`, `open`, `background`, `background-skylight`
(Chromium and Electron), `ax-insert (...)` (`typeText` with `exact`), or
`foreground`, with " (focus restored)" appended if the app took focus and
nostrings gave it back. Each action sets it, and `~/.nostrings/actions.log`
records it as `route`. An app that makes itself frontmost up to 2.5 s after
a background action (the test fixture does, a second after it opens a
window) is put back behind the user's app, unless the user just clicked
something or used Cmd+Tab; the next read says so in a `(focus: ...)` line.
Bringing an app forward on purpose (`activate`, foreground input) ends the
watch. Pass
`{foreground: true}` to `click`, `doubleClick`, `rightClick`, `pressKey`,
`typeText`, `scroll`, or `drag`, or `ui.getApp(name, {foreground: true})` for
every action, for apps that ignore background input (some Java, Tk, and game
windows).

- `app.click(target, {button, count, modifiers, raw, foreground})`. A plain
  left click on a button, checkbox, link, or menu item is pressed through
  accessibility. Anything else is a mouse click sent to the app's window.
  `raw: true` uses the mouse, except on an open menu's items in the
  background, which only accessibility reaches. A click on a menu item waits
  for the menu to close. `modifiers` is a list such as `["shift"]`.
- `app.doubleClick(target)`, `app.rightClick(target)`.
- **No-effect notice.** After `click`, `rightClick`, `typeText` or `setValue`,
  nostrings reads the window again silently and compares it with the last
  read: the window's tree as a read prints it, its title, and the app's
  windows. If they are the same, it looks once more after 300 ms (for apps
  that update late), then prints one line:
  `(no visible change: Fixture's window "Nostrings Fixture" reads the same after click #12 as before it. ...)`.
  The input may have been dropped, or it changed something a read doesn't
  show (a sound, another app, the caret). A change prints nothing extra.
  `app.lastEffect` is `"changed"`, `"none"`, or `null` when the action was
  not checked, and `actions.log` records a `noEffect` line. After
  `"changed"`, `app.lastEffectChanges` lists what changed, up to 5 lines in
  a read's diff format (`~12 checkbox "Subscribe" value=1`), and is `null`
  otherwise. The check needs
  a baseline: a plain `getAXState()` (printed or `{emit: false}`) or the
  previous check, at most 60 s old. Any other action of this handle in
  between (`pressKey`, `scroll`, a menu) drops the baseline, so the next
  click is not checked; a script that never reads pays nothing. Not
  checked: double clicks; clicks on text fields, web areas (they place the
  caret, which a read doesn't show) or menu bar items; an element index
  that the baseline read didn't hold (another window); typing into a
  password field or into a field whose text a read cuts at
  `ax.maxTextLength`; trees cut at `ax.maxNodes`; drawn screens (two
  elements or fewer). `"changed"` means the window differs from the
  baseline, which input from elsewhere (the user, another handle) can cause
  too. It costs one silent tree read per checked action, two when nothing
  changed; the latency has not been measured. After a `"changed"` check the
  next checked action reads the window once more before it runs (one more
  read), so an update the app makes a moment after the first action (an
  async status line) is less likely to be counted against the second; an
  update that lands later still can be. `"effectCheck": false` in the
  config turns it off. Unit-tested with fake backends. The `smoke --macos`
  check failed on 2026-12-10 (the label click read as `"changed"`, ns-3d8)
  and has not been re-run since this change; Android has not been run.
- `app.pressKey(keys, {repeat})`. xdotool syntax: `Return`, `Tab`, `Escape`,
  `BackSpace`, `Delete`, `Up`, `Page_Down`, `F5`, `super+a`, `shift+Tab`,
  `super+c` (super is Cmd on macOS). Select all is `super+a` on macOS, where
  `ctrl+a` moves to the start of the line, and `ctrl+a` on Android. Space-separated keys press in sequence:
  `"super+a BackSpace"`. Keys go to the app's key window.
- `app.typeText(text, {exact})`. Types literal text; `\n` presses Return and
  `\t` presses Tab. On macOS typed text goes through the app's text system,
  so its autocorrect, autocapitalization and autocomplete apply (TextEdit
  turns `nostrings` into `Nostrings` or `No strings`). `{exact: true}` inserts
  the text through accessibility into the focused element instead, so it
  lands as given (`lastRoute` starts with `ax-insert`); it fails with
  `exact_unavailable` when no text element has focus. Click or `focus()` the
  field first. `setValue` also sets text exactly, replacing the whole value.
- `app.typeSecret(name, {exact})` types a password or token the user named
  under `secrets` in `~/.nostrings/config.json`, without its value passing
  through your script or your context: the host reads it from an environment
  variable or the macOS Keychain and types it. Click or `focus()` the
  password field first. By default it goes only into a password field (Mac
  `AXSecureTextField`, Android password input) of an app listed for that
  secret; anything else fails with `not_secure_field` or `denied` and types
  nothing. On Android it replaces the field's text. The value is replaced by `[secret <name>]` in every read, OCR
  result, error and log line. If no secret fits, ask the user to add one
  (see SECURITY.md#secrets); do not ask them to paste the password to you.
  `{exact: true}` (macOS) inserts through accessibility as `typeText` does;
  password fields may refuse it (`exact_unavailable`).
- `app.scroll(target, dy = 3, {dx, foreground, window})` or
  `app.scroll(target, {dy, dx, foreground, window})`. Positive `dy` scrolls
  down, in lines (not pixels), at most 500 per axis per call; larger amounts
  are clamped. In the object form the keys other than `dy` and `dx` are
  options, as in the third argument.
- `app.drag(from, to)` or `app.drag([[x, y], [x, y], ...])`.
- `app.setValue(index, value)` sets a field's value directly. Finder file
  names refuse it (Finder would relabel without renaming); rename with a
  click on the item, `pressKey("Return")`, `pressKey("super+a")`,
  `typeText(name)`, `pressKey("Return")`, which works in the background.
  The field selects only the base name, so `super+a` (Cmd+A) selects it all
  first; `ctrl+a` moves to line start on macOS.
- `app.focus(index)` gives an element keyboard focus.
- `app.selectText(index, {start, length})` selects text in a field.
- `app.performSecondaryAction(index, name)` runs any accessibility action
  the element offers: a standard one such as `"Show Menu"` or `"Increment"`,
  or a custom action the app defines, such as `"Archive"` on a mail row.
  Apps put custom actions (archive, flag, delete, reply) behind swipe gestures
  and hover buttons that a screenshot never shows; reads list them by title
  after `actions:` (`12 row "Lunch on Friday" actions: Archive, Flag`), and
  `nodes()`/`find()` return them in `actions`. Names match without case or
  spaces, so `"archive"`, `"show menu"` and `"AXShowMenu"` all work. On macOS
  a custom action is the `Name:Archive\nTarget:...` string AppKit reports; on
  Android it is the action's label.
- `app.listActions(index)` returns the element's raw action names
  (`"AXPress"`, `"Name:Archive\nTarget:0x0\nSelector:(null)"`).
- `app.activate()` brings the app to the front (rarely needed).

## macOS: menus, windows, files, and the rest of the Mac

Everything here works on the background route unless it says foreground.
`nostrings smoke --macos` checks each item on the Nostrings Fixture test app.

### Menus and pop-ups

- `app.menus(path, {depth, emit})` prints the menu bar, or one menu
  (`menus(["File"])`, `menus("Edit > Find")`), with each item's shortcut and
  `disabled` / `checked` flags, and returns the items.
- `app.menu(["File", "Export…"])` (or `"File > Export"`) presses a menu item
  through accessibility. Titles match without case or a trailing `…`.
  `lastRoute` is `menu`.
- `app.pressKey("super+s")` in the background first looks for the menu item
  with that shortcut and presses it (`lastRoute` says `menu "Save…"`): shortcut
  keys sent to a background app never reach its menus. Keys with no menu item
  go as keys. Electron apps fill in their menu shortcuts a few seconds after
  they launch; until then their shortcuts go as keys.
- `app.select(target, item)` opens a pop-up button or menu button and picks
  `item` (a title, or a path into a submenu) in one step, so the menu is open
  only for a moment and the user's typing never lands in it. `target` is an
  index, a point, or a `find()` query: `select({id: "color"}, "Blue")`.
- `app.contextMenu(target, item)` does the same with the element's context
  menu (what a right-click shows).
- Open pop-up and context menus show in reads, after the window.
- Firefox: the DevTools Console Settings menu is web content in the DevTools
  window, and opening it with a press leaves keyboard focus in the console
  input, so a plain Escape does not reach the menu (it stayed open in the
  background, and once in the foreground). A
  background `pressKey("Escape")` therefore first focuses the first item of an
  open in-window menu (a `menu` in the window's tree), then sends the key; it
  costs one extra read of the window. With the menu opened by a press and
  Escape sent, the menu was gone 0.5 s later in 10 of 10 tries on Firefox 160
  (one of them went out the foreground route, as Firefox had become frontmost
  by then). Only Escape
  does this; arrow keys and Return are sent as they are and were not retried.
  An undocked DevTools window has no File, Edit or other menus, so
  `menu("File > New Window")` fails while it is Firefox's front window;
  `window(i).raise()` a browser window first.

### Windows and apps

- `app.window(i)` (default: the window reads use) has `move(x, y)` and
  `resize(w, h)` in screen points, `minimize()`, `restore()` (also leaves
  full screen), `raise()`, `zoom()`, `fullScreen(on)`, and `close()`. None of
  them bring the app forward. When the full screen change fails while a
  sheet (a dialog or file panel) is open on the window, `fullScreen()` and
  `restore()` throw `sheet_open`: close the sheet first. (macOS appears to
  refuse full screen with a sheet open; not yet confirmed on a Mac.)
- `app.quit({force})`, `app.hide()`, `app.unhide()`. `quit` returns
  `{terminated: false}` when the app stays open to ask about unsaved changes;
  its sheet shows in the next read.
- `ui.quitLaunched()` quits the apps this session launched (not ones the
  user had open) and returns `{quit, left}`.
- A read says when windows opened or closed since the last one:
  `(windows: window 1 "Untitled" opened; "Find" closed)`.
- Form fields with a separate label (AppKit forms) are named by it:
  `text field "Name"`.
- An app with no windows (the Dock, a menu bar app) still reads: the read
  shows what it has outside windows, in the main display's space.
- Keys go to an open sheet (dialogs, save and open panels) while it is up.
- A window on a Space that is not showing (another desktop, or a full-screen
  window you switched away from) cannot be read; reads fail with
  `other_space`. `app.activate()` switches there, as a person would.
- An app that is busy or hung (it doesn't answer Accessibility within 2 s)
  fails reads, and actions that look up its window, with `not_responding`,
  so it is not mistaken for a windowless app or one on another Space. Wait
  and retry; quit it if it stays stuck. (`app.menu()` on a hung app still
  fails with its own menu-bar error.)
- On a locked Mac (or while another user's session is on screen), reads,
  screenshots and actions fail at once with `locked` and a message saying
  the screen is locked; nothing is typed or clicked, and no approval dialog
  opens behind the lock screen. The check runs when each request starts, so
  a long `typeText` or drag that began unlocked runs to its end. Where synthetic keys and clicks go behind
  the lock screen is untested, and the password field is one candidate, so
  nostrings does not try. Unlock the Mac and run the cell again. `nostrings doctor`
  warns while the Mac is locked. Not yet verified on a locked Mac (unit
  tests and a Swift type check only).
- SwiftUI controls (toggles, pickers, sliders, steppers, menus, lists) read
  and act like AppKit ones.
- Chromium browsers and Electron apps (Chrome, VS Code, Slack...) build their
  web accessibility tree only for assistive technology; the first read turns
  it on, so their pages and editors read like any other app.

### Pointer

- `app.hover(target)` moves the pointer onto a target for tooltips and hover
  menus. AppKit tracks the real pointer, so this uses the foreground route
  (the app comes forward and the real pointer moves); `{background: true}`
  tries without, which web content in Chromium apps notices.
- `app.press(target, {ms})` holds the button down (default 800 ms).
- `app.click(target, {button: "middle"})`.
- `app.pinch(target, {scale})` and `app.rotate(target, {degrees})` send
  trackpad gestures (magnify, rotate) in the background.
  `app.swipe(from, to)` sends a two-finger trackpad scroll from one point to
  another; browsers do not take it as back and forward, so use
  `pressKey("super+[")` and `super+]` for that.
- A background click on a window that is not key inside its app makes it key
  first, so the click is not spent focusing the window.

### Text, files, and the clipboard

- `app.paste(text)` pastes through the clipboard and puts the user's
  clipboard back: faster than `typeText` for long text, and any characters.
- `app.choosePath(path, {confirm})` fills in a showing open or save panel:
  it goes to the folder (Cmd+Shift+G), sets the file name in a save panel,
  and presses Open or Save unless `{confirm: false}`. Panels run in their own
  macOS process that takes no background keys, so this is foreground.
  It checks the panel before each step rather than typing blind: with no open
  or save panel showing it throws `no_file_panel` before any key; it waits up
  to 3 s for the Go to Folder field and throws `go_to_folder_missing` if it
  never shows; `go_to_folder_failed` means the field, found by the path
  typed into it, stayed open (the folder may not exist); `file_panel_open` means the panel was still up 3 s after
  confirming (a replace prompt, for example). A panel is a sheet, or its own
  window for an app-modal panel, that holds a file list or a Save As field.
  Open it and wait for it before calling: `await app.expect({role: "sheet"})`
  for a sheet.
- `app.dropFiles(target, paths)` drags files from this Mac onto a target, as a
  person would. Foreground: it uses the real pointer, then puts it back.
  Asks first (`macos:files`).
- `app.open(pathOrUrl)` opens a file or link in that app, in the background.
  Firefox loads it in a new tab that is not selected, so a read still shows
  the selected tab: click the new tab first.
- `ui.open(pathOrUrl, {app, activate})` opens it in the app that handles it
  (or `app`) and returns that app's handle. Files ask first (`macos:files`).
- `ui.clipboard.read()` returns `{text, files, image, types}`;
  `ui.clipboard.write(text)` or `write({files: [paths]})`. Asks first
  (`macos:clipboard`).

### The whole Mac

These are not one app, so each asks first under its own key.

- `ui.displays()`: `[{index, frame, scale, main, name}]` in screen points.
- `ui.windows({all})` prints and returns every window on screen, front to
  back, with its owner `{app, pid, bundleId, title, frame, layer}`. Use it
  to find a dialog you did not expect (a permission prompt, "downloaded from
  the internet") and `ui.getApp("pid:N")` its owner. (`macos:screen`)
- `ui.screenshot({display, format})` captures a whole display; `ui.ocr()`
  reads its text, each with `screen` coordinates. (`macos:screen`)
- `ui.menuExtras()` lists the menu bar's extras (Wi-Fi, battery, Control
  Center, the clock, third-party icons) left to right; `ui.menuExtra(query)`
  opens one and returns the app whose menu or panel opened: Control Center
  reads as toggles and sliders. (`macos:system`)
- `ui.notifications({keepOpen})` opens Notification Center, reads it
  (`[{app, title, body, when, stacked, index}]`, newest first) and closes it.
  The result's `center` handle acts on a notification by `index`.
  (`macos:notifications`)
- `ui.pressKey(keys)` and `ui.typeText(text)` go system-wide to whatever is
  in front: `super+space` (Spotlight), `ctrl+Up` (Mission Control),
  `super+shift+4`. `ui.spotlight(query, {open})` opens an app or file through
  Spotlight. (`macos:system`) Keys land in the app in front, so that app must
  be approved too, except for system hotkeys (Spotlight, Mission Control,
  screenshots, the app switcher) and while Spotlight's panel is open.
- The Dock is an app: `ui.getApp("Dock")`.

### Web pages through DevTools (Chromium and Electron)

The accessibility tree already shows web content in Chrome, Edge and Electron
apps (VS Code, Slack, Discord...). When it is too thin (no labels, text cut
short) and you need exact text, attributes or CSS selectors, `app.dom` reads
the page itself over the Chrome DevTools Protocol. It is read only, and it
only attaches to a debugging port the user opened: nostrings never relaunches
an app, adds a flag or opens a port.

The app must already have one of:
- been started with `--remote-debugging-port=<port>` (for example
  `open -a Slack --args --remote-debugging-port=9222`). Chrome 136 and later
  accept this only with a separate `--user-data-dir`, not your usual profile.
- Chrome 144 or later: remote debugging turned on at
  `chrome://inspect/#remote-debugging`. Chrome then asks the user to allow
  the connection.

Otherwise `app.dom` throws `no_devtools` (retry: `fix_first`) with these
steps. nostrings also checks that the port is held by that app's own process.
The first read asks first under `macos:devtools:<bundle id>` (after the app's
own approval), because a page can hold text the window does not show.

- `app.dom.targets()` prints and returns the pages it can read (windows,
  tabs, webviews): `[{id, type, title, url}]`.
- `app.dom.query(selector, {target, max, maxText})` returns elements that
  match a CSS selector (first 50; `max` up to 500), each
  `{tag, id, classes, role, name, aria-label, title, placeholder, href, type,
  data-testid, text, value, checked, disabled, visible, rect}`. `rect` is
  `[x, y, w, h]` in the page's CSS pixels, not screen points; to click, find
  the element in the accessibility tree by its text. A password field's value
  is never returned (it says `password: true`). The array's `count` is the
  total number of matches.
- `app.dom.text(selector?, options)` returns the rendered text (innerText) of
  the page's body, or of each match (up to 20,000 characters each; `maxText`).
- `app.dom.html(selector?, options)` returns outerHTML.

With several pages, nostrings reads the one whose title the app's front window
shows; pass `{target}` (an id from `targets()`, or text in a title or URL) to
pick another. Reads run in an isolated world, so the page's own scripts
neither see them nor change what they return. Each read is in the action log
(`action: "dom"`). Tested against Chromium on Linux (headless) with unit tests
for the macOS route; not yet run on a Mac with an Electron app.

## Saved scripts

A routine that worked can be saved and run again by name, from any session
or from a shell, with no model in the loop. Scripts are files in
`~/.nostrings/scripts/<name>.js` and never run unless something calls them.

- `ui.scripts.save(name, code, description)` saves `code` (a string) under
  `name` (a-z, 0-9, `-`, `_`). The description becomes the file's first line.
- `ui.scripts.list()` prints and returns `[{name, description}]`.
- `await ui.scripts.run(name, args)` runs one: its code sees `args` and the
  same `ui`, keeps its variables to itself, and `return`s a value.
- `ui.scripts.source(name)` returns the code, to read or change before saving
  again.
- From a shell: `nostrings scripts` lists them, `nostrings script <name>
  key=value ...` runs one in its own CLI session, and `nostrings scripts
  --examples` adds the [examples](../examples/README.md).

```js
ui.scripts.save("calc", `
const calc = await ui.getApp("Calculator");
await calc.pressKey("Escape");
await calc.typeText(args.expr + "=");
await calc.settle();
return (await calc.find({role: "text", label: "Edit field"}))?.value;
`, "Work out an expression in Calculator. args: expr");
await ui.scripts.run("calc", {expr: "12*34"});   // "408"
```

Check `ui.scripts.list()` before rebuilding a routine by hand, and offer to
save one once a multi-step task has worked.

## Approval and stopping

The first time a session touches an app, the user sees a dialog: Allow for
This Session, Always Allow, or Deny. Nothing is blocked: terminals, password
managers, System Settings and messaging apps always ask, even under
`allow-all`, unless the user runs `nostrings allow <app>`. A dialog nobody
answers denies after two minutes (`denied`). If a script
brought an app forward and the user switches away, the script stops with a
"Stopped: ..." message. Background scripts keep running while the user works in
other apps. Escape stops any script, but only when the user has granted Input
Monitoring. Do not continue GUI work until the user asks.
On the foreground route a script brings an app forward at most once per call.
Every action is appended to `~/.nostrings/actions.log` when it ends, with the
route it took (`background`, `accessibility`, `foreground`, ...) or the error
code it failed with (typed text is logged as a length only). Clicks, scrolls,
drags and hovers logged as `foreground` are the ones that moved the real
pointer.

### Several sessions, one app

Several sessions (two agents, or named CLI sessions) can run at once, but
only one acts in a given app at a time. A session's first action in an app
(a click, key, typed text, `activate`, a menu press) takes a lease on it,
and each later action renews it. Another session's action in that app then
fails with `app_in_use` before anything is sent; the message names the
holding session (its client name and process) and how many seconds remain.
Retrying is `safe`, and the refusal is in `actions.log`. Reads
(`getAXState`, `find`, screenshots, OCR) never take or check a lease, so a
second session can still watch, and neither does `ui.getApp` launching an
app without bringing it forward. An action that was refused or denied
gives back a lease it had just taken; a long action renews it when it ends.

The lease ends `leaseSeconds` (default 60) after the holder's last action,
at once when its session ends or resets (`js_reset`, `nostrings reset`,
the MCP client quitting), or when its process is gone. `"leaseSeconds": 0`
turns leases off. Apps are keyed by bundle id on the Mac. On Android only
apps on the phone's own screen are leased, by phone and package; a hidden
screen is the session's own already, and `callAppFunction` does not touch
the screen. System surfaces (the whole screen, the clipboard, global keys,
dropped files) are not leased, and foreground input goes to whatever app
is in front. Leases are files under `~/.nostrings/leases`.
They keep well-behaved sessions apart; they are not a security boundary.

## Android

Reads, screenshots, clicks, keys, typing, scrolling, swipes and long presses
work. On Android 14 (API 34) and later each app runs on its own **hidden
screen**: a private display only nostrings sees. The phone's own screen keeps
focus and shows what the user had open, the keyboard stays hidden, and the
hidden screen and everything on it close when the session ends. `lastRoute`
starts with `hidden screen`. `ui.device(...).getApp(name, {foreground: true})`
(or `"androidScreen": "phone"` in the config) works on the phone's own screen
instead, as on older Android versions.

Approval uses the same `approval`, `allow` and `deny` settings as macOS, with
a dialog on the Mac (zenity on Linux). Nothing is blocked outright: apps and
screens that can move money, read messages or codes, or change the phone's
settings (Play Store, Messages, Phone, Settings, wallets, password managers,
authenticators, Google sign-in, permission prompts) ask first even under
`allow-all`. A screen from one of them inside an approved app asks again
(when an action lands on it; `activate`, which covers whatever was on top,
does not ask for that), and acting on a locked phone asks once per session. `nostrings allow <package>`
skips the dialog. Without a dialog, the error code is `needs_approval`.

```js
const phone = ui.device();               // or ui.device("emulator-5554")
const clock = await phone.getApp("Clock");
await clock.activate();                  // brings it to the phone's screen
await clock.getAXState();
```

- The phone's whole screen is the app's one window (`window 0`). A read shows
  the app and anything on top of it: dialogs, sheets, the keyboard, system
  prompts. The status and navigation bars are left out.
- On a hidden screen, the first read or action of a handle opens the app
  there; no `activate()` is needed. If the app later closes (Back on its
  first screen, a crash), reads fail with `not_visible` until
  `app.activate()` opens it again. On the phone's own screen, `getApp`
  never launches or brings an app forward; call `app.activate()` first.
- A hidden screen opens only apps the user is not running. A second copy can
  take the user's: single-copy apps (Clock) move their task over, and others
  (Chrome) close the older one. So if the user has the app running,
  `activate()` fails with `open_on_phone` and changes nothing; ask the user
  to close it, or pass `{foreground: true}` to `getApp`, which also switches
  an existing handle. The screen is chosen by each `getApp` call: one without
  `foreground` returns the handle to the hidden screen. If nostrings itself
  opened the app on the phone's screen (it was not running before), that copy
  is stopped first, so the app restarts there and unsaved state is lost; an app
  the user had open is never stopped. Ending the session (`js_reset`) likewise
  stops the apps it opened on the phone's screen. While nostrings has a single-copy app on a hidden
  screen, the user opening it on the phone shows nothing until the session
  ends.
- Hidden-screen apps stay out of the phone's recent apps.
- Several nostrings sessions (agents, CLI sessions) can use one phone at the
  same time, each with its own hidden screens and element indices. One app
  can be open in only one session at a time, on a hidden screen or the
  phone's (opening it on the phone's screen would pull the other session's
  copy over); a second fails with `open_in_other_session`. On the phone's
  own screen, an app is held by one session at a time the same way as on
  the Mac (`app_in_use`, see "Several sessions, one app"). A session that
  switches its own handle to `{foreground: true}` brings its hidden copy to
  the phone's screen. Ending a session closes its hidden screens.
- If an app on a hidden screen moves itself to the phone's own screen (some
  sign-in and system screens might), nostrings stops with
  `moved_to_phone_screen` rather than follow it. (No app has been seen to do
  this in testing yet, so this check is untested.)
- `HomeScreen`, `Recents`, `Notifications` and `QuickSettings` act on the
  phone's own screen, so on a hidden screen they fail with
  `phone_screen_only`; `Back` works on both.
- While the agent works on a hidden screen, the phone stays awake (screen
  dimmed) until a minute after the last action: an asleep phone runs nothing
  on a hidden screen. A sleeping phone is woken.
- Opening an app on a hidden screen counts as using it: the phone's launcher
  may list it in its suggested apps.
- On the phone's own screen, a swipe-only lock screen is dismissed; a phone
  locked with a PIN, pattern or biometric fails with `locked` (the hidden
  screen works while locked, after the one-time approval).
- `query` is the app's label (`"Clock"`) or package (`"com.android.chrome"`).
- `phone.notifications({max, emit})` lists the notifications in the shade,
  newest first, as `[{app, package, title, text, subtext, when, ongoing}]`,
  and prints them unless `{emit: false}`: one-time codes, for one. It
  always asks first (approval key `android:notifications`; `nostrings allow
  android:notifications` skips the dialog, `nostrings revoke` restores it),
  and each read is logged.
- `phone.appFunctions({package})` lists the AppFunctions apps on the phone
  offer to agents (Android 16 and later, through the `cmd app_function`
  shell command, so a build that has it) as `[{package, id, enabled,
  schema}]`, and `phone.callAppFunction(pkg, id, params, {timeout})` runs
  one and returns the app's result document, a step with no screen at all
  (`timeout` in milliseconds, default 30000, at most 300000; a call over
  120 s also needs a longer script time limit, `timeout_ms`).
  Numbers inside `params` may be any finite JSON number, including epoch
  milliseconds; the app's schema decides their range. Integers are exact
  only up to 2^53, so send larger ids as strings. Payloads still have
  the broker's nesting and array-length limits.
  Listing asks once per session under the `ask` approval setting (key
  `android:appfunctions`; it shows which apps are installed); a call asks
  like opening that app, and once per session on a locked phone. Both are
  logged. Failures carry the app's own message with a code:
  `not_found`, `timeout`, `locked` (the service is not ready yet, for a
  minute or two after boot), or `app_function_error` (wrong `params`, for
  one). Each function's parameter names come from the app's schema, which the
  list does not print yet. Run on the API 37 emulator: 38 functions listed,
  Permission Manager's `getPermissionsDeviceState` returned its screens;
  Digital Wellbeing and launcher functions failed with their own errors.
- `phone.push(localPath, {to})` copies a file from this computer to the
  phone (default `/sdcard/Download/`; a `to` ending in `/` keeps the name)
  and returns `{path, bytes}`; apps' file and photo pickers list it right
  away. Scripts cannot read files otherwise, so each file asks first (once
  per session), and each copy is logged.
- `phone.open(url)` opens a link in the app that handles it (the user's
  default, else the first; a note lists the others) on that app's hidden
  screen and returns its handle; `{foreground: true}` uses the phone's own
  screen. `phone.open({action, data, type, component, categories,
  extras})` takes an intent instead, and `app.open(...)` sends one to a
  given app, to jump straight to a screen. Approval is the same as opening
  the app. `app.open` only opens that app's own screens: an intent whose
  `component` or `package` names another app throws `bad_request` (use
  `phone.open(intent)`, which asks for the app that handles it).
- A coordinate action on an element index (pinch, rotate, scroll, drag,
  long press, a tap with a count or on a right click) waits up to about 1.5 s
  for the element to be on the screen and hold still, so a screen that is
  still sliding in after a tap is not missed. It costs at least one 80 ms
  pause and two reads. A plain `click(index)` is pressed through
  accessibility and does not wait.
- `click(index)` presses the element through accessibility; `click([x, y])`
  taps. `rightClick` and `app.longPress(target, {ms})` press and hold.
  `app.swipe(from, to, {ms})` moves a finger without a long press first (pagers,
  sheets, pull to refresh); `drag` holds first, to pick up an item.
  `scroll(target, dy)` swipes about 48 dp per line.
  `app.pinch(target, {scale, ms, distance, angle})` moves two fingers apart
  (`scale` > 1 zooms in) or together, and `app.rotate(target, {degrees,
  ms})` twists them, around an element or point, for maps and photos.
- `typeText` puts text straight into the focused field (no keyboard, any
  characters), then falls back to key events for fields that refuse it.
  `lastRoute` says which: `set-text` or `keys`, after the screen
  (`hidden screen (set-text)`, `foreground (keys)`). Text longer than the
  field holds goes as keys, so a one-time-code row of one-digit boxes that
  moves focus on its own fills box by box: click the first box, then
  `typeText("123456")`. Any characters (accents, emoji, CJK) work in
  fields that take text directly, web page fields included; a field that
  refuses it takes only what the key map has, and other text fails with
  `bad_key`. The clipboard is never used: Android shows clipboard changes
  on the phone's screen.
- A button or checkbox with no name of its own is named by the text inside
  it (Compose apps put a control's text on child nodes), so
  `find({role: "button", label: "All contacts"})` works there too.
- Lists reuse row views as they scroll, so a row's index is tied to its
  position in the list: after a scroll, an index read before it that now
  shows another row fails with `stale_index` instead of acting on the wrong
  row. Read (or `find`) again after scrolling.
- Web content inside apps (WebView) reads with its HTML roles: heading,
  link, button, text field. `click(index)` on web content taps the
  element's center, since web content ignores accessibility clicks, and
  `lastRoute` says `touch`. Every read fetches fresh nodes; the system's
  cache misses web page updates.
- System keys for `pressKey`: `Back`, `HomeScreen`, `Recents`,
  `Notifications`, `QuickSettings`, `VolumeUp`, `VolumeDown`, `Menu`. `Home`
  and `End` move the text cursor.
- After each action nostrings waits until the app has sent no change events
  for 150 ms (at most 1.5 s), instead of a fixed pause: about 150-300 ms
  on the fixture, longer for screens that keep changing. A number in
  `androidSettleMs` (config) restores a fixed pause.
- `waitForChange()` after a tree read waits on the app's own change events
  instead of polling, so it notices a change within about 100 ms.
- The keyboard shows as one `window "keyboard"` line; pass
  `getAXState({keyboard: true})` to list its keys.
- Coordinates are image pixels as on macOS; the image is the screen scaled so
  its long side is at most 1568.
- Not on Android: the menu bar (`menus`), the drawn agent cursor, and a stop
  gesture on the phone. By code reading, not yet run: on the phone's own
  screen a script does not stop when the user switches apps, as it does on
  the Mac (on a hidden screen the user never shares the screen), and Escape
  on the Mac stops an Android script as it does a Mac one.
- Needs `adb`. The npm package includes the server, built in the release
  workflow from the tagged source; a git checkout builds it with
  `npm run build:android` (Android SDK and a JDK). The server runs over ADB with shell privileges and stops with the
  session. Only one automation tool can read the screen at a time; stop
  uiautomator, Appium or Maestro first.
- `nostrings doctor` lists connected devices and checks each one (the
  connection, a private display, a tap on it), naming the vendor setting that
  usually blocks a failed probe;
  `nostrings smoke --android` runs an end-to-end check with a test app.

## Errors and retries

An error with a `code` also has `retry` and `hint`. `retry` says whether
calling again is safe:

- `safe`: nothing changed; the same call may work after a short wait.
- `check_first`: the action may have happened, in whole or in part; read the
  screen before repeating it, so it is not done twice.
- `fix_first`: nothing changed, and the same call fails until the cause is
  fixed (the hint says how).
- `no`: don't retry. The user refused or stopped it, or the device can't
  do it; ask the user or take another route.

A script can branch on it (`catch (e) { if (e.retry === "safe") ... }`).
An error a cell does not catch prints one more line under its message:
`[stale_index] retry: fix_first. Read the tree again and use the new index.`
A code not in this table counts as `check_first`. Errors without a code
(syntax errors, `expect` failures, a script's own `throw`) have no `retry`.
"Nothing changed" holds for the one backend request that failed. A call made
of several steps (`choosePath`, `typeText` over several lines, foreground
input that first brings the app forward) may have done earlier steps, so
after a failed multi-step call, read before repeating it.

| Code | Retry | Hint |
|---|---|---|
| `denied` | `no` | The user or the deny list refused this app. Don't retry; ask the user. |
| `not_allowed` | `no` | The app is not on the allow list. Ask the user to run nostrings allow with the app's name. |
| `needs_approval` | `no` | No dialog could ask the user. Ask them, then they run the command in the message. |
| `stopped` | `no` | The user or a time limit stopped the call. Don't redo it unless the user asks. |
| `cancelled` | `no` | The call was stopped (Escape or Stop) before it ran or sent any input. Don't redo it unless the user asks. |
| `open_on_phone` | `no` | The user has this app open on the phone. Nothing changed; ask them to close it, or use {foreground: true}. |
| `open_in_other_session` | `no` | Another nostrings session has this app open. Wait for it to finish. |
| `unsupported` | `no` | This device can't do this. Take another route. |
| `hidden_unavailable` | `no` | Hidden screens need Android 14 or later. Use {foreground: true}. |
| `not_visible` | `safe` | The app or element is not on screen (starting, closed, or scrolled away). Wait, app.activate() or scroll, then retry. |
| `app_in_use` | `safe` | Another nostrings session is acting in this app; nothing was sent. Retry after the seconds in the message, or work in another app. |
| `busy` | `safe` | An approval dialog is open or too many requests are queued. Retry once it clears. |
| `activate_failed` | `safe` | Bringing an app forward twice does no harm. If it keeps failing, a modal dialog or another Space may be in the way. |
| `background_unavailable` | `safe` | nostrings falls back to foreground input by itself. |
| `background_unconfirmed` | `safe` | nostrings falls back to foreground input by itself. |
| `locked` | `fix_first` | The screen is locked. Wait for the user to unlock it. |
| `stale_index` | `fix_first` | Read the tree again and use the new index. |
| `no_window` | `fix_first` | The window is gone or not capturable. Check app.windows() and pick another. |
| `no_frame` | `fix_first` | The element is not on screen. Scroll it into view or use another element. |
| `not_found` | `fix_first` | Nothing matched. Check the name (ui.apps()) or the query. |
| `not_running` | `fix_first` | The app has quit. Open it again (app.activate()). |
| `permission` | `fix_first` | An OS permission is missing. Run nostrings doctor and ask the user to grant it. |
| `bad_key` | `fix_first` | Nothing was pressed. Fix the key name. |
| `bad_request` | `fix_first` | Fix the arguments. |
| `not_owned` | `fix_first` | That window belongs to another app. Use this app's window. |
| `outside_app` | `fix_first` | Nothing was sent: another window covers that point. Raise this app's window or use another point. |
| `other_space` | `fix_first` | The window is on another Space. app.activate() switches there. |
| `label_only` | `fix_first` | Nothing was renamed. Follow the steps in the message. |
| `phone_screen_only` | `fix_first` | This key acts on the phone's own screen. Use {foreground: true}. |
| `not_secure_field` | `fix_first` | Nothing was typed. Click the password field (with the app in front) first. |
| `no_file_panel` | `fix_first` | Nothing was typed. Open the file panel first. |
| `no_devtools` | `fix_first` | No usable DevTools port. The user must start the app with --remote-debugging-port or turn on Chrome's toggle. |
| `go_to_folder_missing` | `fix_first` | No path was typed. Read the tree to see what the panel shows. |
| `sheet_open` | `fix_first` | Full screen did not change. Close the sheet (dialog or file panel) on the window first. |
| `not_responding` | `check_first` | The app is busy or hung. Reads are safe to repeat after a wait; an action may still land, so read before repeating it. |
| `action_failed` | `check_first` | Apps sometimes report a failure for an action that worked. Read before repeating it. |
| `go_to_folder_failed` | `check_first` | The panel may be in another folder now. Read the tree before trying again. |
| `file_panel_open` | `check_first` | The file may already be saved or chosen, or a prompt is showing. Read the tree first. |
| `moved_to_phone_screen` | `check_first` | The app moved itself to the phone's screen. Read it before acting again. |
| `exact_unavailable` | `check_first` | Text with several lines may be partly inserted. Read the field, focus a text field, or use typeText(). |
| `timeout` | `check_first` | The call may still have run. Check its effect before repeating it. |
| `app_function_error` | `check_first` | The app reported an error; it may have done part of the work. Check before repeating. |
| `failed` | `check_first` | Unknown failure; the action may have happened. Read before repeating it. |
| `error` | `check_first` | Unknown failure; the action may have happened. Read before repeating it. |

## Known limits

- **Pop-up menus and your keyboard.** While a background app's pop-up menu is
  open, macOS menu tracking is system-wide, so what you type goes to that app.
  `app.select()` and `app.contextMenu()` open and pick in one step; prefer
  them to a click on the pop-up followed by a click on the item.
- **Hover in the background.** AppKit apps see hover only from the real
  pointer, so `hover()` is foreground by default.
- **Open and save panels.** They take no background keys; `choosePath()`
  brings the app forward.
- **Window controls during background typing.** A target window can show active
  window controls while it receives background keys, even though your app stays
  frontmost and keeps your keyboard.
- **One-node trees.** Remote desktops, canvases and games expose a single
  accessibility node, so work there runs on `ocr()` and pixel clicks.

## Tips

- Bind each app once and reuse the handle; define helpers in the session.
- Batch a whole step into one call: several actions, then one read.
- Pick the cheapest read that answers the question: `find`/`nodes`/`text`
  (data, nothing printed), then `getAXState()` (a text diff), then `ocr()`
  (text, diffed on repeat), and a screenshot last (an image costs the most).
- When a read shows one or two elements (remote desktops, virtual machines,
  canvases, games), the screen is drawn: read it with `app.ocr()` and click the centers
  of its frames. Take a screenshot only to judge layout or visuals.
- To collect a long list, loop scroll and `ocr({emit: false})` (or `find`)
  inside one call and return only the text you need, instead of one call per
  page.
