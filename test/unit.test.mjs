// Unit tests for the pure parts: cell rewriting, key parsing, tree diffs, and
// the image/screen coordinate mapping. GUI behavior is covered by `nostrings smoke`.
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { App, choosePathTiming, effectChanges, effectFingerprint, filePanel, findWindow, goToField, pickWindow } from "../src/api.mjs";
import { diffTrees, formatTree, nodeRecord } from "../src/axformat.mjs";
import { toImage, toScreen, viewFor } from "../src/geometry.mjs";
import { parseChord, parseKeys } from "../src/keys.mjs";
import { createCellContext } from "../src/realm.mjs";
import { transformCell } from "../src/transform.mjs";

function session() {
  const context = vm.createContext({});
  return (code) => vm.runInContext(transformCell(code), context);
}

test("top-level bindings persist across cells and can be redeclared", async () => {
  const run = session();
  assert.equal(await run("const a = await Promise.resolve(2); let b = a * 3; b"), 6);
  assert.equal(await run("a + b"), 8);
  assert.equal(await run("const a = 10; a"), 10);
  assert.equal(await run("function twice(x) { return x * 2 } class Box { constructor(v) { this.v = v } }"), undefined);
  assert.equal(await run("new Box(twice(a)).v"), 20);
});

test("destructuring and imports become persistent bindings", async () => {
  const run = session();
  await run("const { x, y: [z] } = { x: 1, y: [2] }");
  assert.equal(await run("x + z"), 3);
});

test("rejected top-level await surfaces as a rejection, not a hang", async () => {
  const run = session();
  await assert.rejects(run("await Promise.reject(new Error('boom'))"), /boom/);
});

test("syntax errors report a location", () => {
  assert.throws(() => transformCell("const = 1"), /SyntaxError: .*line 1/);
});

test("key chords parse xdotool syntax", () => {
  assert.deepEqual(parseChord("ctrl+a"), { key: "a", mods: ["ctrl"] });
  assert.deepEqual(parseChord("super+shift+Tab"), { key: "Tab", mods: ["super", "shift"] });
  assert.deepEqual(parseChord("Return"), { key: "Return", mods: [] });
  assert.deepEqual(parseChord("cmd+c"), { key: "c", mods: ["super"] });
  assert.deepEqual(parseChord("ctrl++"), { key: "plus", mods: ["ctrl"] });
  assert.deepEqual(parseKeys("ctrl+a BackSpace").map((c) => c.key), ["a", "BackSpace"]);
  assert.throws(() => parseChord("hyper+a"), /Unknown modifier/);
});

const nodes = [
  { i: 0, d: 0, role: "AXWindow", title: "Calc" },
  { i: 1, d: 1, role: "AXStaticText", desc: "Edit field", value: "42" },
  { i: 2, d: 1, role: "AXButton", desc: "7", actions: ["AXPress"] },
];

test("tree values keep line breaks, escaped on one line", () => {
  const lines = formatTree([{ i: 0, d: 0, role: "AXTextArea", value: "Meeting notes\r\n  Attendees:   Alice\n\nAction: send\t" }]);
  assert.deepEqual(lines, ['0 text area value="Meeting notes\\nAttendees: Alice\\n\\nAction: send"']);
});

test("a window with unsaved changes says so, and a save shows up in the diff", () => {
  const edited = formatTree([{ i: 0, d: 0, role: "AXWindow", title: "notes.txt", edited: true }]);
  assert.deepEqual(edited, ['0 window "notes.txt" (unsaved changes)']);
  const saved = formatTree([{ i: 0, d: 0, role: "AXWindow", title: "notes.txt" }]);
  assert.deepEqual(diffTrees(edited, saved), ['~0 window "notes.txt"']);
});

test("tables, outlines and lists show their row and column counts", () => {
  assert.deepEqual(formatTree([{ i: 0, d: 0, role: "AXTable", rowCount: 200, columnCount: 3 }]), ["0 table (200 rows, 3 columns)"]);
  assert.deepEqual(formatTree([{ i: 0, d: 0, role: "AXOutline", desc: "Files", rowCount: 1, columnCount: 1, focused: true }]), ['0 outline "Files" (1 row, 1 column) (focused)']);
  assert.deepEqual(formatTree([{ i: 0, d: 0, role: "AXList", rowCount: 0 }]), ["0 list (0 rows)"]);
  // Unknown counts (Android reports -1) and non-numbers print nothing.
  assert.deepEqual(formatTree([{ i: 0, d: 0, role: "AXList", rowCount: -1, columnCount: "3" }]), ["0 list"]);
  assert.deepEqual(nodeRecord({ i: 0, d: 0, role: "AXTable", rowCount: 200, columnCount: 3 }).rowCount, 200);
  assert.equal(nodeRecord({ i: 0, d: 0, role: "AXTable", rowCount: -1 }).rowCount, undefined);
  // A row added to a table changes the table's line, so a diff shows it.
  const before = formatTree([{ i: 0, d: 0, role: "AXTable", rowCount: 2, columnCount: 3 }]);
  const after = formatTree([{ i: 0, d: 0, role: "AXTable", rowCount: 3, columnCount: 3 }]);
  assert.deepEqual(diffTrees(before, after), ["~0 table (3 rows, 3 columns)"]);
});

test("custom accessibility actions show by title and run by name", async () => {
  const ARCHIVE = "Name:Archive\nTarget:0x0\nSelector:(null)";
  const FLAG = "Name:Flag, then file\nTarget:0x0\nSelector:(null)";
  const row = { i: 0, d: 0, role: "AXRow", actions: ["AXPress", ARCHIVE] };
  assert.match(formatTree([row])[0], /actions: Archive$/);
  assert.equal(formatTree([{ ...row, actions: ["AXIncrement", FLAG] }])[0], '0 row actions: increment, "Flag, then file"');
  // Android custom actions arrive as their label and keep its case.
  assert.match(formatTree([{ ...row, actions: ["AXPress", "Mark as read"] }])[0], /actions: Mark as read$/);
  assert.deepEqual(nodeRecord(row).actions, ["press", "Archive"]);

  const calls = [];
  const ctx = {
    config: { screenshot: { maxLongSide: 1568, maxPixels: 1_150_000 }, ax: { maxNodes: 800, maxDepth: 40, maxTextLength: 160 } },
    checkAbort() {},
    log() {},
    async settle() {},
    out: { text() {} },
    backend: {
      platform: "macos",
      async request(method, params) {
        calls.push([method, params]);
        if (method === "actionNames") return { actions: ["AXPress", "AXShowMenu", ARCHIVE] };
        if (method === "performAction") return { route: "background" };
        throw new Error(`unexpected ${method}`);
      },
    },
  };
  const app = new App(ctx, { name: "Mail", pid: 1 });
  for (const name of ["Archive", "archive", ARCHIVE]) {
    calls.length = 0;
    await app.performSecondaryAction(0, name);
    assert.equal(calls.find(([m]) => m === "performAction")[1].action, ARCHIVE);
  }
  // Standard names still match every way they did.
  for (const name of ["AXShowMenu", "ShowMenu", "show menu"]) {
    calls.length = 0;
    await app.performSecondaryAction(0, name);
    assert.equal(calls.find(([m]) => m === "performAction")[1].action, "AXShowMenu");
  }
  await assert.rejects(app.performSecondaryAction(0, "Delete"), /has no action "Delete"\. It has: "press", "show menu", "Archive"/);
});

test("tree lines are compact and diffs are keyed by index", () => {
  const before = formatTree(nodes);
  assert.deepEqual(before, ['0 window "Calc"', '\t1 text "Edit field" value="42"', '\t2 button "7"']);
  const after = formatTree([nodes[0], { ...nodes[1], value: "7" }, { i: 3, d: 1, role: "AXButton", desc: "8" }]);
  assert.deepEqual(diffTrees(before, after), ['~\t1 text "Edit field" value="7"', '+\t3 button "8"', "- removed: 2"]);
  assert.deepEqual(diffTrees(before, before), []);
});

test("an element that only moved deeper is not a change", () => {
  const before = formatTree(nodes);
  const after = formatTree([nodes[0], { i: 9, d: 1, role: "AXGroup" }, { ...nodes[1], d: 2 }, { ...nodes[2], d: 2 }]);
  assert.deepEqual(diffTrees(before, after), ["+\t9 group"]);
});

test("tooltips and field editors never become the default window", () => {
  const main = { index: 1, windowId: 10, frame: [0, 0, 900, 500], main: true, focused: false, title: "Docs" };
  const tooltip = { index: 0, windowId: 11, frame: [100, 100, 362, 50], focused: true, title: "" };
  const editor = { index: 0, frame: [100, 100, 55, 16], focused: true, title: "" };
  const desktop = { index: 2, frame: [0, 0, 1710, 1112], title: "" };
  assert.equal(pickWindow([tooltip, main, desktop]), main);
  assert.equal(pickWindow([editor, main, desktop], { windowId: 10 }), main);
  // A new normal window that takes focus (settings, a new document) wins.
  const settings = { index: 0, windowId: 12, frame: [50, 50, 600, 400], focused: true, title: "Settings" };
  assert.equal(pickWindow([settings, main], { windowId: 10 }), settings);
  // ...unless the caller picked a window explicitly.
  assert.equal(pickWindow([settings, main], { windowId: 10, explicit: true }), main);
});

test("an existing window that takes focus does not take over the default", () => {
  const page = { index: 1, windowId: 10, frame: [0, 0, 900, 500], main: false, focused: false, title: "Page" };
  const devtools = { index: 0, windowId: 11, frame: [0, 0, 900, 500], main: true, focused: true, title: "Developer Tools — Page" };
  // DevTools was already open at the last read: keep working in the page.
  assert.equal(pickWindow([devtools, page], { windowId: 10, known: new Set([10, 11]) }), page);
  // DevTools just opened: follow it.
  assert.equal(pickWindow([devtools, page], { windowId: 10, known: new Set([10]) }), devtools);
});

test("a window option names an index, a title, a RegExp, or an id", () => {
  const windows = [
    { index: 0, windowId: 11, title: "Developer Tools — Page" },
    { index: 1, windowId: 10, title: "Page" },
  ];
  assert.equal(findWindow(windows, 1), windows[1]);
  assert.equal(findWindow(windows, "Page"), windows[1]);
  assert.equal(findWindow(windows, "developer tools"), windows[0]);
  assert.equal(findWindow(windows, /^Developer/), windows[0]);
  // A RegExp from a cell's vm context.
  assert.equal(findWindow(windows, vm.runInNewContext("/^Developer/")), windows[0]);
  assert.equal(findWindow(windows, { id: 10 }), windows[1]);
  assert.equal(findWindow(windows, "Nope"), undefined);
  assert.throws(() => findWindow(windows, true), TypeError);
});

// An App over a fake backend whose tree the test can change between reads.
function fakeApp() {
  const state = { value: "0", title: "Calc" };
  const printed = [];
  const ctx = {
    config: { screenshot: { maxLongSide: 1568, maxPixels: 1_150_000 }, ax: { maxNodes: 800, maxDepth: 40, maxTextLength: 160 } },
    checkAbort() {},
    out: { text: (t) => printed.push(t) },
    backend: {
      async request(method) {
        if (method === "windows") return [{ index: 0, windowId: 7, frame: [0, 0, 200, 300], scale: 2, title: state.title, focused: true }];
        if (method === "axTree") {
          return {
            window: { title: state.title, windowId: 7 },
            nodes: [
              { i: 0, d: 0, role: "AXWindow", title: state.title, frame: [0, 0, 200, 300] },
              { i: 1, d: 1, role: "AXStaticText", desc: "Edit field", value: state.value, frame: [10, 10, 100, 20] },
            ],
          };
        }
        throw new Error(`unexpected ${method}`);
      },
    },
  };
  return { app: new App(ctx, { name: "Calc", pid: 1 }), state, printed };
}

// A macOS App whose window holds an open in-window menu, recording the calls.
function menuApp({ menu = true, focused = false } = {}) {
  const calls = [];
  const ctx = {
    config: { screenshot: { maxLongSide: 1568, maxPixels: 1_150_000 }, ax: { maxNodes: 800, maxDepth: 40, maxTextLength: 160 } },
    checkAbort() {},
    log() {},
    async settle() {},
    out: { text() {} },
    backend: {
      platform: "macos",
      async request(method, params) {
        calls.push([method, params]);
        if (method === "windows") return [{ index: 0, windowId: 7, frame: [0, 0, 200, 300], scale: 2, title: "Tools", focused: true }];
        if (method === "axTree") {
          const nodes = [{ i: 0, d: 0, role: "AXWindow", title: "Tools", frame: [0, 0, 200, 300] }];
          if (menu) {
            nodes.push(
              { i: 1, d: 1, role: "AXMenu" },
              { i: 2, d: 2, role: "AXMenuItem", title: "One" },
              { i: 3, d: 2, role: "AXMenuItem", title: "Two", focused },
              { i: 4, d: 1, role: "AXMenuItem", title: "Outside" },
            );
          }
          return { window: { title: "Tools", windowId: 7 }, nodes };
        }
        if (method === "focusElement") return {};
        if (method === "keys") return { route: "background" };
        throw new Error(`unexpected ${method}`);
      },
    },
  };
  return { app: new App(ctx, { name: "Fx", pid: 1 }), calls };
}

test("a background Escape first focuses the first item of an open in-window menu", async () => {
  const { app, calls } = menuApp();
  await app.pressKey("Escape");
  const names = calls.map(([m]) => m);
  assert.ok(names.indexOf("focusElement") > 0 && names.indexOf("focusElement") < names.indexOf("keys"), names.join());
  assert.equal(calls.find(([m]) => m === "focusElement")[1].index, 2);
});

test("a background Escape leaves focus alone without a menu, with one focused, or for other keys", async () => {
  for (const [opts, keys] of [[{ menu: false }, "Escape"], [{ focused: true }, "Escape"], [{}, "Down"], [{}, "super+Escape"]]) {
    const { app, calls } = menuApp(opts);
    await app.pressKey(keys).catch(() => {});
    assert.ok(!calls.some(([m]) => m === "focusElement"), `${JSON.stringify(opts)} ${keys}`);
  }
});

// A macOS app for choosePath: `stage` is what the window shows (none, an
// alert sheet, an open or save panel), and Go to Folder opens and closes on
// keys unless `goTo` says otherwise. Records every call.
// `rows`: file names the list shows (as text fields, as macOS does) once the
// panel has gone to a folder; `loose` puts them outside the list, in case a
// macOS version does. `hideValue`: the Go to field reports no value.
function panelApp({ stage = "save", goTo = "works", closes = true, readFails = false, rows = 0, loose = false, hideValue = false } = {}) {
  const calls = [];
  const state = { stage, goToOpen: false, went: false, goValue: "~/" };
  const goField = (i, d) => ({ i, d, role: "AXTextField", ...(hideValue ? {} : { value: state.goValue }) });
  const fileRows = (d) => (state.went ? Array.from({ length: rows }, (_, k) => ({ i: 20 + k, d, role: "AXTextField", value: `file-${k}.txt` })) : []);
  const panelNodes = () => {
    if (state.stage === "modal") {
      const nodes = [{ i: 0, d: 0, role: "AXWindow", subrole: "AXSystemDialog", title: "Open" }, { i: 1, d: 1, role: "AXBrowser" }];
      nodes.push(...fileRows(loose ? 1 : 2));
      if (state.goToOpen) nodes.push({ i: 2, d: 1, role: "AXSheet" }, goField(3, 2));
      return nodes;
    }
    const base = [{ i: 0, d: 0, role: "AXWindow", subrole: "AXStandardWindow", title: "Doc", frame: [0, 0, 400, 300] }, { i: 1, d: 1, role: "AXTextArea", desc: "Body" }, { i: 9, d: 1, role: "AXOutline", desc: "Files in the document" }];
    if (state.stage === "username") base.push({ i: 2, d: 1, role: "AXSheet" }, { i: 3, d: 2, role: "AXTextField", desc: "Username" }, { i: 4, d: 2, role: "AXButton", title: "OK" });
    if (state.stage === "alert") base.push({ i: 2, d: 1, role: "AXSheet" }, { i: 3, d: 2, role: "AXStaticText", value: "Replace?" }, { i: 4, d: 2, role: "AXButton", title: "Cancel" });
    if (state.stage === "open" || state.stage === "save") {
      base.push({ i: 2, d: 1, role: "AXSheet" });
      if (state.stage === "save") base.push({ i: 3, d: 2, role: "AXTextField", desc: "Save As:", value: "fixture.txt" });
      base.push({ i: 4, d: 2, role: "AXOutline", desc: "Sidebar" }, ...fileRows(loose ? 2 : 3), { i: 5, d: 2, role: "AXButton", title: "Cancel" });
      if (state.goToOpen) base.push({ i: 6, d: 2, role: "AXSheet" }, goField(7, 3));
    }
    return base;
  };
  const ctx = {
    cell: 1,
    config: { screenshot: { maxLongSide: 1568, maxPixels: 1_150_000 }, ax: { maxNodes: 800, maxDepth: 40, maxTextLength: 160 } },
    checkAbort() {},
    log() {},
    async settle() {},
    out: { text() {} },
    backend: {
      platform: "macos",
      async request(method, params) {
        calls.push([method, params]);
        if (method === "windows") return [{ index: 0, windowId: 7, frame: [0, 0, 400, 300], scale: 2, title: "Doc", focused: true, subrole: state.stage === "modal" ? "AXSystemDialog" : "AXStandardWindow" }];
        if (method === "axTree") {
          if (readFails && state.goToOpen) throw Object.assign(new Error("helper gone"), { code: "helper_died" });
          return { window: { title: "Doc", windowId: 7 }, nodes: panelNodes() };
        }
        if (method === "type") {
          if (state.goToOpen) state.goValue = params.text;
          return {};
        }
        if (method === "activate" || method === "setValue") return {};
        if (method === "isActive") return { active: true };
        if (method === "keys") {
          const keys = JSON.stringify(params.chords);
          if (/"g"/.test(keys) && goTo !== "never") { state.goToOpen = true; state.goValue = "~/"; }
          else if (/Return/.test(keys)) {
            if (state.goToOpen) { if (goTo !== "stuck") { state.goToOpen = false; state.went = true; } }
            else if (closes) state.stage = "none";
          }
          return {};
        }
        throw new Error(`unexpected ${method}`);
      },
    },
  };
  return { app: new App(ctx, { name: "Fx", pid: 1 }), calls, state };
}

test("filePanel finds open and save panels but not alerts, custom sheets or a bare window", () => {
  const win = { index: 0, depth: 0, role: "window" };
  assert.equal(filePanel([win, { index: 1, depth: 1, role: "text field", label: "Name" }]), null);
  assert.equal(filePanel([win, { index: 1, depth: 1, role: "sheet" }, { index: 2, depth: 2, role: "button", label: "OK" }, { index: 3, depth: 2, role: "text field", label: null }]), null);
  // A list outside the sheet does not make the sheet a file panel.
  assert.equal(filePanel([win, { index: 1, depth: 1, role: "sheet" }, { index: 2, depth: 2, role: "button" }, { index: 3, depth: 1, role: "outline" }]), null);
  assert.equal(filePanel([win, { index: 1, depth: 1, role: "sheet" }, { index: 2, depth: 2, role: "browser" }]).panel.index, 1);
  assert.equal(filePanel([win, { index: 1, depth: 1, role: "sheet" }, { index: 2, depth: 2, role: "text field", label: "Save As:" }]).inside.length, 2);
  assert.equal(filePanel([{ index: 0, depth: 0, role: "dialog" }, { index: 1, depth: 1, role: "outline" }]).panel.index, 0);
  // A standard window with a file list is a document, not a panel, unless the caller says its window is one.
  assert.equal(filePanel([win, { index: 1, depth: 1, role: "outline" }]), null);
  assert.equal(filePanel([win, { index: 1, depth: 1, role: "outline" }], { rootIsPanel: true }).panel.index, 0);
  assert.equal(filePanel([win, { index: 1, depth: 1, role: "sheet" }, { index: 2, depth: 2, role: "text field", label: "Username" }]), null);
});

test("choosePath with no panel, or only an alert, throws and sends no keys", async () => {
  // "none" has an outline in the document window: not a panel.
  for (const stage of ["none", "alert", "username"]) {
    const { app, calls } = panelApp({ stage });
    await assert.rejects(app.choosePath("/tmp/x.txt"), (e) => e.code === "no_file_panel" && /no open or save panel/.test(e.message));
    assert.deepEqual(calls.filter(([m]) => ["keys", "type", "setValue", "activate"].includes(m)), [], stage);
  }
});

test("choosePath waits for Go to Folder, types, confirms and sees the panel close", async (t) => {
  const saved = { ...choosePathTiming };
  Object.assign(choosePathTiming, { settle: 0, poll: 5, suggestions: 0, navigate: 0, goToOpen: 200, goToClose: 200, panelClose: 200 });
  t.after(() => Object.assign(choosePathTiming, saved));
  const { app, calls, state } = panelApp({ stage: "save" });
  await app.choosePath("/tmp/dir/named.txt");
  assert.equal(state.stage, "none");
  assert.deepEqual(calls.find(([m]) => m === "setValue")[1], { pid: 1, index: 3, value: "named.txt" });
  assert.equal(calls.find(([m]) => m === "type")[1].text, "/tmp/dir");
  // The path is typed only after the Go to Folder field showed up.
  const goKey = calls.findIndex(([m, p]) => m === "keys" && /"g"/.test(JSON.stringify(p.chords)));
  const typed = calls.findIndex(([m]) => m === "type");
  assert.ok(calls.slice(goKey + 1, typed).some(([m]) => m === "axTree"));

  const open = panelApp({ stage: "open" });
  await open.app.choosePath("/tmp/pick-me.txt", { confirm: false });
  assert.equal(open.state.stage, "open");
  assert.ok(!open.calls.some(([m]) => m === "setValue"));
  assert.equal(open.calls.find(([m]) => m === "type")[1].text, "/tmp/pick-me.txt");

  // An app-modal panel is its own window (not a sheet) with a non-standard subrole.
  const modal = panelApp({ stage: "modal" });
  await modal.app.choosePath("/tmp/pick-me.txt");
  assert.equal(modal.state.stage, "none");
});

test("choosePath throws when Go to Folder never opens, stays open, or the panel stays open", async (t) => {
  const saved = { ...choosePathTiming };
  Object.assign(choosePathTiming, { settle: 0, poll: 5, suggestions: 0, navigate: 0, goToOpen: 60, goToClose: 60, panelClose: 60 });
  t.after(() => Object.assign(choosePathTiming, saved));
  const never = panelApp({ goTo: "never" });
  await assert.rejects(never.app.choosePath("/tmp/x.txt"), (e) => e.code === "go_to_folder_missing");
  assert.ok(!never.calls.some(([m]) => m === "type"), "typed with no Go to Folder field");
  await assert.rejects(panelApp({ goTo: "stuck" }).app.choosePath("/nope/x.txt"), (e) => e.code === "go_to_folder_failed");
  await assert.rejects(panelApp({ closes: false }).app.choosePath("/tmp/x.txt"), (e) => e.code === "file_panel_open");
  // A read that keeps failing is thrown, not taken as the field or panel closing.
  await assert.rejects(panelApp({ readFails: true }).app.choosePath("/tmp/x.txt"), (e) => e.code === "helper_died");
});

test("choosePath sees Go to Folder close when the new folder lists more files", async (t) => {
  // macOS shows file names as text fields, so a folder with more files than
  // the one the panel opened on has more fields after the Go to field closes.
  const saved = { ...choosePathTiming };
  Object.assign(choosePathTiming, { settle: 0, poll: 5, suggestions: 0, navigate: 0, goToOpen: 200, goToClose: 200, panelClose: 200 });
  t.after(() => Object.assign(choosePathTiming, saved));
  // In the list the rows are not counted at all; outside it (loose), the
  // field is found by the typed path; with no value either, the count copes
  // only while the rows sit in the list.
  for (const opts of [{ rows: 5 }, { rows: 5, loose: true }, { rows: 5, hideValue: true }]) {
    for (const stage of ["open", "save", "modal"]) {
      const { app, state } = panelApp({ stage, ...opts });
      await app.choosePath("/tmp/dir/pick-me.txt");
      assert.equal(state.stage, "none", `${stage} ${JSON.stringify(opts)}`);
    }
  }
  // Rows that load before Cmd+Shift+G do not count as the Go to field opening.
  const early = panelApp({ stage: "open", rows: 5, goTo: "never" });
  early.state.went = true;
  await assert.rejects(early.app.choosePath("/tmp/x.txt"), (e) => e.code === "go_to_folder_missing");
  // A suffix of the typed path still matches; a file name in the list does not.
  const field = (value, extra) => ({ role: "text field", depth: 2, value, ...extra });
  assert.equal(goToField({ inside: [field("/private/tmp/Dir/")] }, "/tmp/dir").value, "/private/tmp/Dir/");
  assert.equal(goToField({ inside: [field("dir")] }, "/tmp/dir"), undefined);
  assert.equal(goToField({ inside: [field("/tmp/dir", { label: "Save As:" })] }, "/tmp/dir"), undefined);
  // A file in the list named like the path is not the Go to field.
  assert.equal(goToField({ inside: [{ role: "outline", depth: 2 }, field("notes", { depth: 3 })] }, "notes"), undefined);
});

test("choosePath still reports a stuck Go to Folder field, with or without its value", async (t) => {
  const saved = { ...choosePathTiming };
  Object.assign(choosePathTiming, { settle: 0, poll: 5, suggestions: 0, navigate: 0, goToOpen: 60, goToClose: 60, panelClose: 60 });
  t.after(() => Object.assign(choosePathTiming, saved));
  for (const hideValue of [false, true]) {
    await assert.rejects(panelApp({ goTo: "stuck", rows: 5, hideValue }).app.choosePath("/nope/x.txt"), (e) => e.code === "go_to_folder_failed" && /Fields in the panel: .*"\/nope"/.test(e.message) === !hideValue, `hideValue ${hideValue}`);
  }
  // With no value to go by, the field count is the fallback.
  const { app, state } = panelApp({ stage: "open", hideValue: true });
  await app.choosePath("/tmp/pick-me.txt");
  assert.equal(state.stage, "none");
});

test("a silent read does not move the diff baseline", async () => {
  const { app, state, printed } = fakeApp();
  await app.getAXState();
  state.value = "42";
  await app.getAXState({ emit: false, disableDiffing: true });
  await app.getAXState();
  assert.equal(printed.length, 2);
  assert.match(printed[1], /changes since last read/);
  assert.match(printed[1], /~\t1 text "Edit field" value="42"/);
});

test("a title change or a frames read does not reprint the tree", async () => {
  const { app, state, printed } = fakeApp();
  await app.getAXState();
  state.title = "Calc — 42";
  state.value = "42";
  await app.getAXState();
  assert.match(printed[1], /changes since last read/);
  assert.equal(printed[1].split("\n").length, 3);
  // The first frames read is printed in full; the plain read after it diffs.
  await app.getAXState({ frames: true });
  assert.match(printed[2], /@20,20 200x40/);
  await app.getAXState();
  assert.match(printed[3], /no change/);
});

// A window with 300 groups of two children each (901 elements), so the
// outline folds the children and prints "(+2 inside)" on each group.
function bigApp() {
  const state = { leaf: "a" };
  const printed = [];
  const nodes = () => {
    const list = [{ i: 0, d: 0, role: "AXWindow", title: "Big", frame: [0, 0, 200, 300] }];
    let i = 1;
    for (let g = 0; g < 300; g++) {
      list.push({ i: i++, d: 1, role: "AXGroup", desc: g === 0 ? `group 0 ${state.leaf}` : `group ${g}`, frame: [0, 0, 100, 10] });
      list.push({ i: i++, d: 2, role: "AXButton", desc: `b${g}`, frame: [0, 0, 10, 10] });
      list.push({ i: i++, d: 2, role: "AXStaticText", desc: `t${g}`, value: g === 1 ? state.leaf : "x", frame: [0, 0, 10, 10] });
    }
    return list;
  };
  const ctx = {
    config: { screenshot: { maxLongSide: 1568, maxPixels: 1_150_000 }, ax: { maxNodes: 2000, maxDepth: 40, maxTextLength: 160 } },
    checkAbort() {},
    out: { text: (t) => printed.push(t) },
    backend: {
      async request(method) {
        if (method === "windows") return [{ index: 0, windowId: 7, frame: [0, 0, 200, 300], scale: 2, title: "Big", focused: true }];
        if (method === "axTree") return { window: { title: "Big", windowId: 7 }, nodes: nodes() };
        throw new Error(`unexpected ${method}`);
      },
    },
  };
  return { app: new App(ctx, { name: "Big", pid: 1 }), state, printed };
}

test("getAXState({root}) prints one subtree with its own baseline", async () => {
  const { app, state, printed } = bigApp();
  await app.getAXState();
  assert.match(printed[0], /group 1" \(\+2 inside\)/);
  // group 1 is element 4: children 5 and 6.
  await app.getAXState({ root: 4 });
  const sub = printed[1];
  assert.match(sub, /under element 4/);
  assert.match(sub, /\b4 group "group 1"/);
  assert.match(sub, /\b5 button "b1"/);
  assert.match(sub, /\b6 text "t1"/);
  assert.doesNotMatch(sub, /group 0|group 2|b0"|b2"/);
  await app.getAXState({ root: 4 });
  assert.match(printed[2], /no change/);
  // The leaf changes: the subtree diffs against its own baseline, and a plain
  // read afterwards still diffs against the last full read (not the subtree).
  state.leaf = "b";
  await app.getAXState({ root: 4 });
  assert.match(printed[3], /changes since last read/);
  assert.match(printed[3], /~\t6 text "t1" value="b"/);
  await app.getAXState();
  assert.match(printed[4], /changes since last read/);
  // Only the visible group 0 changed in the outline; the subtree edit was folded away.
  assert.match(printed[4], /~\s*1 group "group 0 b"/);
  assert.doesNotMatch(printed[4], /— under element \d|group 1"/);
  // {full} composes: a subtree under a root prints unfolded.
  await app.getAXState({ root: 0, full: true, disableDiffing: true });
  assert.match(printed[5], /group 299/);
  await assert.rejects(() => app.getAXState({ root: 99999 }), /Call getAXState\(\) again/);
  await assert.rejects(() => app.getAXState({ root: "4" }), /Call getAXState\(\) again/);
});

// An App whose isActive readings the test scripts, to see when a call stops.
function activeApp(readings, apps = [{ name: "Notes", bundleId: "com.apple.Notes", running: true, active: true }]) {
  const stopped = [];
  const logged = [];
  const ctx = {
    config: { ax: {} },
    cell: 1,
    checkAbort() {},
    log: (e) => logged.push(e),
    stop(reason) {
      stopped.push(reason);
      throw new Error(reason);
    },
    out: { text() {} },
    backend: {
      async request(method) {
        if (method === "isActive") return { active: readings.length > 1 ? readings.shift() : readings[0] };
        if (method === "activate") return {};
        if (method === "listApps") return apps;
        throw new Error(`unexpected ${method}`);
      },
    },
  };
  return { app: new App(ctx, { name: "Calc", pid: 1 }), stopped, logged };
}

test("one false isActive reading does not stop the call", async () => {
  const { app, stopped } = activeApp([false, true]);
  await app.activate(); // brings forward, once for this cell
  await app.activate(); // false, then true: carries on
  assert.deepEqual(stopped, []);
});

test("two false isActive readings stop and name the frontmost app", async () => {
  const { app, stopped, logged } = activeApp([false]);
  await app.activate();
  await assert.rejects(() => app.activate(), /switched away from Calc to Notes/);
  assert.match(stopped[0], /^Stopped: the user switched away from Calc to Notes\./);
  assert.equal(logged.at(-1).frontmost, "Notes");
  // A backend that cannot say what is in front still stops.
  const unknown = activeApp([false], []);
  await unknown.app.activate();
  await assert.rejects(() => unknown.app.activate(), /frontmost app unknown/);
});

test("image space round-trips to screen points", () => {
  const limits = { maxLongSide: 1568, maxPixels: 1_150_000 };
  const view = viewFor({ index: 0, frame: [405, 531, 230, 408], scale: 2 }, limits);
  assert.equal(view.scale, 2);
  assert.deepEqual([view.width, view.height], [460, 816]);
  assert.deepEqual(toScreen(view, [230, 408]), [520, 735]);
  assert.deepEqual(toImage(view, [520, 735, 10, 10]), [230, 408, 20, 20]);

  // A large window is scaled down to the pixel budget, and clicks follow.
  const big = viewFor({ index: 0, frame: [0, 25, 2560, 1415], scale: 2 }, limits);
  assert.ok(big.width * big.height <= limits.maxPixels + big.width + big.height);
  const [sx, sy] = toScreen(big, [big.width / 2, big.height / 2]);
  assert.ok(Math.abs(sx - 1280) < 1 && Math.abs(sy - (25 + 1415 / 2)) < 1);
});

test("ui.device binds getApp to that device and keeps handles apart", async () => {
  const { createApi } = await import("../src/api.mjs");
  const calls = [];
  const fake = (platform, pid) => ({
    platform,
    label: platform,
    async request(method, params) {
      calls.push([platform, method, params]);
      if (method === "resolveApp") return { name: "Clock", bundleId: "com.clock", pid, running: true };
      throw new Error(`unexpected ${method}`);
    },
  });
  const host = fake("macos", 42);
  const devices = new Map();
  const ctx = {
    backend: host,
    device: (serial) => devices.get(serial) ?? devices.set(serial, fake("android", "com.clock")).get(serial),
    checkAbort() {},
    log() {},
    out: { text() {} },
  };
  const ui = createApi(ctx);
  const mac = await ui.getApp("Clock");
  const phone = ui.device("emulator-5554");
  const droid = await phone.getApp("Clock");
  assert.equal(mac.platform, "macos");
  assert.equal(droid.platform, "android");
  assert.equal(droid.pid, "com.clock");
  assert.notEqual(mac, droid);
  // The same device hands back the same handle.
  assert.equal(await ui.device("emulator-5554").getApp("Clock"), droid);
  assert.deepEqual(calls.map(([p, m]) => `${p}:${m}`), ["macos:resolveApp", "android:resolveApp", "android:resolveApp"]);
});

test("Android handles use the hidden screen unless told otherwise", async () => {
  const { createApi } = await import("../src/api.mjs");
  const sent = [];
  const device = (hiddenScreen) => ({
    platform: "android",
    label: "Phone",
    info: { hiddenScreen },
    async request(method, params) {
      sent.push(params);
      return { name: params.query, bundleId: params.query, pid: params.query, running: true };
    },
  });
  const make = (dev, config = {}) => createApi({ backend: {}, device: () => dev, config, checkAbort() {}, log() {}, out: { text() {} } });
  const modern = device(true);
  assert.equal((await make(modern).device().getApp("com.a")).screen, "hidden");
  assert.equal((await make(modern).device().getApp("com.b", { foreground: true })).screen, "phone");
  assert.equal((await make(modern, { androidScreen: "phone" }).device().getApp("com.c")).screen, "phone");
  // On Android, foreground also switches a handle that already exists.
  const api = make(modern);
  const first = await api.device().getApp("com.e");
  assert.equal(await api.device().getApp("com.e", { foreground: true }), first);
  assert.equal(first.screen, "phone");
  // A later getApp without the option goes back to the hidden screen.
  assert.equal(await api.device().getApp("com.e"), first);
  assert.equal(first.screen, "hidden");
  assert.equal((await api.device().getApp("com.e", { foreground: false })).screen, "hidden");
  // Before Android 14 there is no hidden screen.
  assert.equal((await make(device(false)).device().getApp("com.d")).screen, "phone");
});

test("device approval asks first for sensitive apps and never blocks outright", async () => {
  const { authorize, authorizeLocked, isAskFirst } = await import("../src/approval.mjs");
  const asked = [];
  const answer = (value) => async (q) => (asked.push(q.detail), value);
  const base = { client: "Agent", device: "Phone", approved: new Set() };
  const cfg = (approval, extra = {}) => ({ approval, allow: [], deny: [], ...extra });

  // allow-all: ordinary apps pass silently; ask-first apps still ask.
  await authorize({ ...base, pkg: "com.example.notes", config: cfg("allow-all"), prompt: answer("deny") });
  assert.equal(asked.length, 0);
  await assert.rejects(authorize({ ...base, pkg: "com.android.vending", config: cfg("allow-all"), prompt: answer("deny") }), { code: "denied" });
  assert.equal(asked.length, 1);
  assert.ok(isAskFirst("com.google.android.apps.messaging"));

  // ask: one prompt per app per session.
  const approved = new Set();
  await authorize({ ...base, approved, pkg: "com.example.maps", config: cfg("ask"), prompt: answer("session") });
  await authorize({ ...base, approved, pkg: "com.example.maps", config: cfg("ask"), prompt: answer("deny") });
  assert.equal(asked.length, 2);

  // allowlist: ordinary apps need `allow`; ask-first apps can still be approved.
  await assert.rejects(authorize({ ...base, pkg: "com.example.x", config: cfg("allowlist"), prompt: answer("session") }), { code: "not_allowed" });
  await authorize({ ...base, pkg: "com.android.settings", config: cfg("allowlist"), prompt: answer("session") });

  // deny wins; allow skips the prompt even for ask-first apps.
  await assert.rejects(authorize({ ...base, pkg: "com.example.y", config: cfg("allow-all", { deny: ["com.example.y"] }) }), { code: "denied" });
  const before = asked.length;
  await authorize({ ...base, pkg: "com.android.vending", config: cfg("ask", { allow: ["com.android.vending"] }), prompt: answer("deny") });
  assert.equal(asked.length, before);

  // No dialog on this host: a coded error that says how to approve.
  await assert.rejects(authorize({ ...base, pkg: "com.example.z", config: cfg("ask"), prompt: async () => null }), { code: "needs_approval" });

  // A locked phone asks once per session.
  const lockApproved = new Set();
  await authorizeLocked({ ...base, approved: lockApproved, prompt: answer("session") });
  await authorizeLocked({ ...base, approved: lockApproved, prompt: answer("deny") });
});

test("find, expect and text reach controls past the printed-read cap; prints stay bounded", async () => {
  const { createApi } = await import("../src/api.mjs");
  const printed = [];
  // A window whose first child is a 2000-row table (mostly scrolled out of
  // view) and whose Send button comes after it in DFS order.
  const nodes = [
    { i: 1, d: 0, role: "AXWindow", title: "Mail", frame: [0, 0, 400, 300] },
    { i: 2, d: 1, role: "AXTable", frame: [0, 0, 400, 250] },
    ...Array.from({ length: 2000 }, (_, k) => ({ i: 10 + k, d: 2, role: "AXRow", title: `Row ${k}`, frame: [0, k * 20, 400, 20] })),
    { i: 5000, d: 1, role: "AXButton", title: "Send", actions: ["AXPress"], frame: [10, 260, 60, 30] },
  ];
  const reads = [];
  const backend = {
    platform: "macos",
    async request(method, params) {
      if (method === "resolveApp") return { name: "Mail", bundleId: "com.mail", pid: 7, running: true };
      if (method === "windows") return [{ index: 0, windowId: 9, title: "Mail", frame: [0, 0, 400, 300], scale: 1, focused: true, main: true }];
      if (method === "axTree") {
        reads.push(params.maxNodes);
        return { window: { windowId: 9, title: "Mail" }, nodes: nodes.slice(0, params.maxNodes), truncated: nodes.length > params.maxNodes };
      }
      throw new Error(`unexpected ${method}`);
    },
  };
  const config = { ax: { maxNodes: 800, searchMaxNodes: 10_000, maxDepth: 40, maxTextLength: 160 }, screenshot: {} };
  const ui = createApi({ backend, config, checkAbort() {}, log() {}, out: { text: (t) => printed.push(t) } });
  const app = await ui.getApp("Mail");

  // A match inside the first read costs one read at the print cap.
  reads.length = 0;
  assert.equal((await app.find({ label: "Row 3" })).index, 13);
  assert.deepEqual(reads, [800]);

  // A control past the cap: the miss in a cut tree reads again, deeper.
  reads.length = 0;
  assert.equal((await app.find({ role: "button", label: "Send" })).index, 5000);
  assert.deepEqual(reads, [800, 10_000]);
  assert.equal((await app.expect({ role: "button", label: "Send" }, { timeout: 0 })).index, 5000);
  assert.equal(await app.text(5000), "Send");
  assert.equal((await app.find({ role: "row" }, { all: true })).length, 2000);
  assert.equal((await app.nodes()).length, nodes.length);
  // An explicit maxNodes is honored as given.
  assert.equal(await app.find({ label: "Send" }, { maxNodes: 100 }), null);
  assert.equal(await app.find({ label: "Nope" }), null);
  assert.equal(printed.length, 0);

  // A polling loop pays for the shallow read once; after that it reads deep.
  reads.length = 0;
  nodes.push({ i: 5001, d: 1, role: "AXStaticText", title: "Sending", frame: [80, 260, 60, 30] });
  setTimeout(() => nodes.pop(), 30);
  assert.equal(await app.expect({ label: "Sending" }, { gone: true, timeout: 2000 }), true);
  assert.deepEqual(reads.slice(0, 2), [800, 10_000]);
  assert.ok(reads.slice(2).every((n) => n === 10_000), `later polls read ${reads.slice(2)}`);

  // A printed read stays at the print cap and points at find().
  const text = await app.getAXState();
  assert.ok(text.split("\n").length < 300, `print has ${text.split("\n").length} lines`);
  assert.match(text, /truncated at 800 elements; .*find\(\), expect\(\) and nodes\(\) read up to 10000/);
});

test("app.find, app.nodes and app.text return data and print nothing", async () => {
  const { createApi } = await import("../src/api.mjs");
  const printed = [];
  const nodes = [
    { i: 1, d: 0, role: "AXWindow", title: "Form", frame: [0, 0, 100, 100] },
    { i: 2, d: 1, role: "AXButton", title: "Save", actions: ["AXPress"], frame: [10, 10, 20, 10] },
    { i: 3, d: 1, role: "AXTextField", value: "x".repeat(300), placeholder: "Notes", settable: true, frame: [10, 30, 80, 10] },
    { i: 4, d: 1, role: "AXButton", title: "Cancel", disabled: true, frame: [40, 10, 20, 10] },
  ];
  const backend = {
    platform: "macos",
    async request(method, params) {
      if (method === "resolveApp") return { name: "Form", bundleId: "com.form", pid: 7, running: true };
      if (method === "windows") return [{ index: 0, windowId: 9, title: "Form", frame: [0, 0, 100, 100], scale: 2, focused: true, main: true }];
      if (method === "axTree") return { window: { windowId: 9, title: "Form" }, nodes: nodes.map((n) => (n.value ? { ...n, value: n.value.slice(0, params.maxText) } : n)) };
      throw new Error(`unexpected ${method}`);
    },
  };
  const config = { ax: { maxNodes: 800, maxDepth: 40, maxTextLength: 160 }, screenshot: {} };
  const ui = createApi({ backend, config, checkAbort() {}, log() {}, out: { text: (t) => printed.push(t) } });
  const app = await ui.getApp("Form");
  assert.equal((await app.find({ role: "button", label: "save" })).index, 2);
  assert.equal((await app.find("notes")).index, 3); // a bare string matches placeholder too
  assert.equal((await app.find({ role: "button", disabled: false }, { all: true })).length, 1);
  assert.equal(await app.find({ label: /^Nope$/ }), null);
  const save = (await app.nodes()).find((n) => n.index === 2);
  assert.deepEqual(save.actions, ["press"]);
  assert.equal(save.frame.length, 4);
  assert.equal((await app.text(3)).length, 300);
  assert.deepEqual(printed, []);
  // expect: returns the match, or prints the window and throws.
  assert.equal((await app.expect({ label: "Save" }, { timeout: 0 })).index, 2);
  assert.equal(await app.expect({ label: "Nope" }, { gone: true, timeout: 0 }), true);
  await assert.rejects(app.expect({ role: "button", label: "Delete" }, { timeout: 0 }), /expect failed in Form: an element matching \{role: "button", label: "Delete"\} not found/);
  assert.equal(printed.length, 1); // the read printed on failure
  // Unknown query keys throw at once instead of being ignored.
  await assert.rejects(app.find({ role: "button", lable: "Save" }), /Unknown query key: lable \(did you mean label\?\)/);
  await assert.rejects(app.expect({ name: "Save" }, { timeout: 0 }), /Unknown query key: name \(did you mean label\?\)/);
  await assert.rejects(app.expect({ label: "Nope", gone: true }), /gone is an option: pass it in the second argument/);
  await assert.rejects(app.find({ enabled: true }), /did you mean disabled: false\?/);
  await assert.rejects(app.scrollTo({ xyzzy: 1 }), /^Error: Unknown query key: xyzzy\. A query takes role, label/);
  await assert.rejects(app.find(42), /A query is a string, a RegExp or an object, not number/);
  await assert.rejects(app.find({ constructor: 1 }), /^Error: Unknown query key: constructor\. A query/);
  await assert.rejects(app.find({ is: 1, kind: "button", vlaue: "x" }), /Unknown query keys: is, kind \(did you mean role\?\), vlaue \(did you mean value\?\)\./);
  await assert.rejects(app.find({ focused: "true" }), /Query flag focused takes true or false, not "true"/);
  assert.equal((await app.find({ label: undefined, focused: null })).index, 1); // unset keys still match anything
  assert.equal(printed.length, 1); // none of them read the window
});

test("large trees read as an outline; find still sees every element", async () => {
  const { outlineTree } = await import("../src/axformat.mjs");
  // A window, 30 sections, each with 20 rows; half the sections are below the window.
  const nodes = [{ i: 1, d: 0, role: "AXWindow", frame: [0, 0, 100, 100] }];
  let i = 2;
  for (let s = 0; s < 30; s++) {
    const y = s < 15 ? s * 6 : 200 + s;
    nodes.push({ i: i++, d: 1, role: "AXGroup", title: `Section ${s}`, frame: [0, y, 100, 5] });
    for (let r = 0; r < 20; r++) nodes.push({ i: i++, d: 2, role: "AXStaticText", title: `row ${r}`, frame: [0, y, 100, 5] });
  }
  const small = outlineTree(nodes.slice(0, 100), { limit: 250 });
  assert.equal(small.nodes.length, 100); // under the limit: unchanged
  const big = outlineTree(nodes, { limit: 250, bounds: [0, 0, 100, 100] });
  assert.equal(big.offscreen, 15 * 21);
  // Level by level: the window, the 15 on-screen sections, then rows in
  // order until 250; the rest count on their section.
  assert.equal(big.nodes.length, 250);
  assert.equal(big.deeper, 1 + 15 * 21 - 250);
  assert.equal(big.folded.get(2), undefined); // section 0 shows all its rows
  assert.equal(big.folded.get(2 + 11 * 21), 6); // section 11 shows 14 of 20
  assert.equal(big.folded.get(2 + 14 * 21), 20);
});

test("init connects agents once, keeps backups, and leaves unparseable configs alone", async () => {
  const { planAgents } = await import("../src/agents.mjs");
  const fsm = await import("node:fs");
  const osm = await import("node:os");
  const pathm = await import("node:path");
  const home = fsm.mkdtempSync(pathm.join(osm.tmpdir(), "nostrings-agents-"));
  const only = ["codex", "cursor", "gemini", "opencode"];
  fsm.mkdirSync(pathm.join(home, ".gemini"));
  fsm.writeFileSync(pathm.join(home, ".gemini", "settings.json"), JSON.stringify({ theme: "dark" }));
  const first = planAgents({ home, only });
  assert.deepEqual(first.map((a) => a.status), ["todo", "todo", "todo", "todo"]);
  for (const a of first) a.apply();
  assert.deepEqual(planAgents({ home, only }).map((a) => a.status), ["done", "done", "done", "done"]);
  const gemini = JSON.parse(fsm.readFileSync(pathm.join(home, ".gemini", "settings.json"), "utf8"));
  assert.equal(gemini.theme, "dark");
  assert.ok(gemini.mcpServers.nostrings.args.includes("mcp"));
  assert.ok(fsm.existsSync(pathm.join(home, ".gemini", "settings.json.before-nostrings")));
  const opencode = JSON.parse(fsm.readFileSync(pathm.join(home, ".config", "opencode", "opencode.json"), "utf8"));
  assert.equal(opencode.mcp.nostrings.type, "local");
  assert.match(fsm.readFileSync(pathm.join(home, ".codex", "config.toml"), "utf8"), /^\[mcp_servers\.nostrings\]$/m);
  fsm.writeFileSync(pathm.join(home, ".cursor", "mcp.json"), "{ // a comment\n}");
  assert.equal(planAgents({ home, only: ["cursor"] })[0].status, "manual");
  fsm.rmSync(home, { recursive: true, force: true });
});

test("saved scripts: names are checked, the first line describes, args parse", async () => {
  const fsm = await import("node:fs");
  const osm = await import("node:os");
  const pathm = await import("node:path");
  const home = fsm.mkdtempSync(pathm.join(osm.tmpdir(), "nostrings-scripts-"));
  const before = process.env.NOSTRINGS_HOME;
  process.env.NOSTRINGS_HOME = home;
  try {
    const s = await import("../src/scripts.mjs");
    assert.throws(() => s.saveScript("../evil", "return 1"), /Script names/);
    assert.throws(() => s.saveScript("ok", "  "), /code is the script/);
    s.saveScript("sum", "// old line\nreturn args.a + args.b;", "Adds two numbers");
    assert.deepEqual(s.listScripts(), [{ name: "sum", description: "Adds two numbers" }]);
    assert.equal(s.readScript("sum"), "// Adds two numbers\nreturn args.a + args.b;\n");
    const fn = vm.runInNewContext(s.wrapScript(s.readScript("sum")));
    assert.equal(await fn({ a: 2, b: 40 }), 42);
    assert.throws(() => s.readScript("missing"), /Saved: sum/);
    assert.deepEqual(s.parseArgPairs(["a=2", "b=x", "c=true", "d="]), { a: 2, b: "x", c: true, d: "" });
    assert.deepEqual(s.parseArgPairs(["code=012345", "x= "]), { code: "012345", x: " " });
    assert.deepEqual(s.parseArgPairs(["n=-3.5", "z=02134", "e=1e3", "h=0x10", "q=NaN", "i=Infinity"]),
      { n: -3.5, z: "02134", e: "1e3", h: "0x10", q: "NaN", i: "Infinity" });
    assert.throws(() => s.parseArgPairs(["novalue"]), /key=value/);
  } finally {
    if (before === undefined) delete process.env.NOSTRINGS_HOME;
    else process.env.NOSTRINGS_HOME = before;
    fsm.rmSync(home, { recursive: true, force: true });
  }
});

test("saved scripts: listing skips bad names and tolerates a missing description", async () => {
  const fsm = await import("node:fs");
  const osm = await import("node:os");
  const pathm = await import("node:path");
  const home = fsm.mkdtempSync(pathm.join(osm.tmpdir(), "nostrings-scripts-"));
  const before = process.env.NOSTRINGS_HOME;
  process.env.NOSTRINGS_HOME = home;
  try {
    const s = await import("../src/scripts.mjs");
    const dir = pathm.join(home, "scripts");
    fsm.mkdirSync(dir, { recursive: true });
    fsm.writeFileSync(pathm.join(dir, "plain.js"), "return 1;\n");
    fsm.writeFileSync(pathm.join(dir, "Bad Name.js"), "// nope\nreturn 1;\n");
    fsm.writeFileSync(pathm.join(dir, "notes.txt"), "// not a script\n");
    fsm.writeFileSync(pathm.join(dir, "b.js"), "// Second\n");
    fsm.writeFileSync(pathm.join(dir, "a.js"), "// First\n");
    assert.deepEqual(s.listScripts(), [
      { name: "a", description: "First" },
      { name: "b", description: "Second" },
      { name: "plain", description: "" },
    ]);
  } finally {
    if (before === undefined) delete process.env.NOSTRINGS_HOME;
    else process.env.NOSTRINGS_HOME = before;
    fsm.rmSync(home, { recursive: true, force: true });
  }
});

test("CLI: time limit, log -n, --sessions are validated; doctor --json is one document", async () => {
  const cp = await import("node:child_process");
  const fsm = await import("node:fs");
  const osm = await import("node:os");
  const pathm = await import("node:path");
  const { MAX_TIMEOUT_MS, parseTimeoutMs } = await import("../src/config.mjs");
  const home = fsm.mkdtempSync(pathm.join(osm.tmpdir(), "ns-"));
  const bin = pathm.join(pathm.dirname(new URL(import.meta.url).pathname), "..", "bin", "nostrings.mjs");
  const cli = (...args) => cp.spawnSync(process.execPath, [bin, ...args], { encoding: "utf8", timeout: 60000, env: { ...process.env, NOSTRINGS_HOME: home } });
  try {
    assert.equal(MAX_TIMEOUT_MS, 2147483647);
    assert.equal(parseTimeoutMs("1"), 1);
    assert.equal(parseTimeoutMs(MAX_TIMEOUT_MS), MAX_TIMEOUT_MS);
    for (const bad of ["0", "-5", "30s", "1.5", "", MAX_TIMEOUT_MS + 1, 3000000000, NaN, 2.5]) {
      assert.throws(() => parseTimeoutMs(bad), /1 to 2147483647/, String(bad));
    }
    for (const bad of ["-5", "30s", "3000000000"]) {
      const r = cli("run", "--timeout", bad, "1");
      assert.notEqual(r.status, 0, bad);
      assert.match(r.stderr, /whole number of ms, 1 to 2147483647/, bad);
    }
    fsm.writeFileSync(pathm.join(home, "actions.log"), "a\nb\nc\n");
    assert.equal(cli("log", "-n", "2").stdout, "b\nc\n");
    assert.doesNotMatch(cli("log", "-n", "0").stdout, /[abc]\n/);
    for (const bad of ["abc", "-1", "1.5"]) {
      const r = cli("log", "-n", bad);
      assert.equal(r.status, 1, bad);
      assert.match(r.stderr, /-n must be a whole number/, bad);
    }
    const sessions = cli("smoke", "--android", "--sessions", "3");
    assert.equal(sessions.status, 1);
    assert.match(sessions.stderr, /--sessions takes 2/);
    const doc = cli("doctor", "--json");
    const report = JSON.parse(doc.stdout);
    assert.equal(typeof report.ok, "boolean");
    assert.equal(doc.status, report.ok ? 0 : 1);
    assert.ok(Array.isArray(report.checks) && report.checks.every((c) => typeof c.level === "string" && typeof c.label === "string"));
    assert.match(cli("help").stdout, /setup \[--rebuild\] \[--restart\]/);
  } finally {
    cli("stop");
    fsm.rmSync(home, { recursive: true, force: true });
  }
});

test("mcp js refuses a timeout_ms outside 1 to 2147483647", async () => {
  const { PassThrough } = await import("node:stream");
  const { serveMcp } = await import("../src/mcp.mjs");
  const input = new PassThrough();
  const output = new PassThrough();
  serveMcp({ input, output });
  const reply = new Promise((resolve) => output.once("data", (d) => resolve(JSON.parse(String(d).split("\n")[0]))));
  input.write(`${JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "js", arguments: { code: "1", timeout_ms: 3000000000 } } })}\n`);
  const r = (await reply).result;
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /1 to 2147483647/);
  input.destroy(); // end() would make serveMcp exit the test process
});

test("action log lines carry route on success and error code on failure", async () => {
  const fsm = await import("node:fs");
  const pathm = await import("node:path");
  await withHome("nostrings-actionlog-", async (home) => {
    const h = await brokerHarness({
      handlers: {
        click: () => ({ route: "fake" }),
        scroll: () => {
          throw Object.assign(new Error("hidden"), { code: "not_visible" });
        },
      },
    });
    const ok = await h.call("host", "click", { pid: 7, x: 1, y: 1 });
    const bad = await h.call("host", "scroll", { pid: 7, x: 1, y: 1, dy: 3 });
    await h.finish();
    assert.equal(ok.error, undefined);
    assert.ok(bad.error, "the failing call still rejects");
    const entries = fsm.readFileSync(pathm.join(home, "actions.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(entries.length, 2);
    assert.equal(entries[0].action, "click");
    assert.equal(entries[0].route, "fake");
    assert.equal("error" in entries[0], false);
    assert.equal(entries[1].action, "scroll");
    assert.equal(entries[1].error, "not_visible");
    assert.equal("route" in entries[1], false);
  });
});

test("scroll: options inside the amount object reach the request", async () => {
  const requests = [];
  const logged = [];
  const ctx = {
    config: { cursor: false, screenshot: { maxLongSide: 1568, maxPixels: 1_150_000 }, ax: { maxNodes: 800, maxDepth: 40, maxTextLength: 160 } },
    checkAbort() {},
    settle: async () => {},
    cell: 1,
    log: (entry) => logged.push(entry),
    out: { text() {} },
    backend: {
      async request(method, params) {
        requests.push({ method, params });
        if (method === "windows") {
          return [
            { index: 0, windowId: 7, frame: [0, 0, 200, 300], scale: 1, title: "A", focused: true },
            { index: 1, windowId: 8, frame: [0, 0, 200, 300], scale: 1, title: "B", focused: false },
          ];
        }
        if (method === "scroll") return { route: "fake" };
        return { active: true };
      },
    },
  };
  const app = new App(ctx, { name: "Calc", pid: 1 });
  const sent = () => requests.filter((r) => r.method === "scroll").map((r) => r.params);
  await app.scroll([10, 10], { dx: 15, foreground: true });
  assert.equal(sent()[0].dx, 15);
  assert.equal(sent()[0].mode, undefined, "foreground in the object form skips the background route");
  await app.scroll([10, 10], { dx: 15 }, { foreground: true });
  assert.equal(sent()[1].mode, undefined, "a third argument still works");
  await app.scroll([10, 10], 2, { dx: 4, foreground: true });
  assert.deepEqual([sent()[2].dy, sent()[2].dx, sent()[2].mode], [2, 4, undefined]);
  await app.scroll([10, 10], { dx: 15 });
  assert.equal(sent()[3].mode, "background");
  assert.equal(sent()[3].windowId, 7);
  await app.scroll([10, 10], { dy: 1, window: 1 });
  assert.equal(sent()[4].windowId, 8, "window in the object form picks the window");
  // The broker writes the action log from the requests; the App adds no line.
  assert.deepEqual(logged.filter((e) => e.action === "scroll"), []);
});

test("ui.log writes one tagged entry, redacts strings, rejects bad values", async () => {
  const { createApi } = await import("../src/api.mjs");
  const lines = [];
  const config = { log: { enabled: true, text: false } };
  const ui = createApi({ backend: {}, config, log: (entry) => lines.push(entry), out: { text() {} }, help: () => "" });
  const cell = (code) => vm.runInNewContext(code, { ui });
  assert.equal(cell('ui.log({a: 1, ok: true, name: "secret", nested: {n: [1, "x"]}})'), undefined);
  assert.deepEqual(lines[0], { source: "script", data: { a: 1, ok: true, name: "[6 chars]", nested: { n: [1, "[1 chars]"] } } });
  config.log.text = true;
  cell('ui.log({ts: "evil", source: "x", s: "hi"})');
  assert.deepEqual(lines[1], { source: "script", data: { ts: "evil", source: "x", s: "hi" } });
  assert.throws(() => cell("ui.log({f() {}})"), /function/);
  assert.throws(() => cell("const o = {}; o.o = o; ui.log(o)"), /cycle/);
  assert.throws(() => cell('ui.log({big: "x".repeat(9000)})'), /limit is 8192/);
  assert.throws(() => cell("ui.log([1])"), /plain object/);
  assert.throws(() => cell("ui.log({d: new Date()})"), /plain objects/);
  assert.equal(lines.length, 2);
});

test("conformance: the reference fake backend passes every check", async () => {
  const { commandBackend, runConformance } = await import("../src/conformance.mjs");
  const pathm = await import("node:path");
  const fake = pathm.join(pathm.dirname(new URL(import.meta.url).pathname), "fake-backend.mjs");
  const backend = commandBackend(`"${process.execPath}" "${fake}"`);
  try {
    const results = await runConformance(backend, { app: "Fake", input: true });
    assert.deepEqual(results.filter((r) => !r.ok), []);
    assert.equal(results.length, 14);
  } finally {
    backend.close();
  }
});

test("setup keeps waiting through a helper quit and restarts a helper stuck on the old answer", async () => {
  const { waitForPermission } = await import("../src/permissions.mjs");
  // "Quit & Reopen": one request fails, the next sees the grant.
  let calls = 0;
  const quitting = { close() {}, async request() { calls += 1; if (calls === 1) throw new Error("Nostrings Helper disconnected"); return { accessibility: true }; } };
  assert.equal(await waitForPermission(quitting, (p) => p.accessibility, { pollMs: 1, restart: async () => {} }), true);
  // "Later": the running helper says no until it is restarted.
  let fresh = false;
  let restarts = 0;
  const stale = { close() {}, async request() { return { accessibility: fresh }; } };
  const ok = await waitForPermission(stale, (p) => p.accessibility, { pollMs: 1, restartMs: 5, restart: async () => { restarts += 1; fresh = true; } });
  assert.equal(ok, true);
  assert.equal(restarts, 1);
  // Never granted: gives up.
  assert.equal(await waitForPermission(stale, () => false, { minutes: 0.0005, pollMs: 1, restartMs: 5, restart: async () => {} }), false);
});

test("repeat OCR prints only new or moved text and counts what is gone", async () => {
  const { ocrDiff } = await import("../src/api.mjs");
  const a = ['"Name" @10,10 40x12', '"MRN" @10,30 30x12', '"Save" @200,300 40x16'];
  assert.match(ocrDiff("H", a, a), /— no change\.$/);
  const b = ['"Name" @10,10 40x12', '"MRN 12345" @10,30 70x12', '"Save" @200,300 40x16'];
  const d = ocrDiff("H", a, b);
  assert.match(d, /\+ "MRN 12345"/);
  assert.match(d, /2 unchanged not shown, 1 gone/);
  assert.doesNotMatch(d, /"Name"/);
});

test("OCR diff: a scroll collapses to one shift line; jitter and plain edits behave", async () => {
  const { ocrDiff } = await import("../src/api.mjs");
  const item = (t, x, y) => `${JSON.stringify(t)} @${x},${y} 40x12`;
  const id = (r, c) => `R${String(r).padStart(2, "0")}C${String(c).padStart(2, "0")}`;
  const grid = (from, to, dy = 0) => {
    const out = [item("File Edit View", 10, 8)];
    for (let r = from; r <= to; r++) for (let c = 1; c <= 14; c++) out.push(item(id(r, c), 46 + 68 * (c - 1), 218 + 15 * (r - from) + dy));
    return out;
  };
  const before = grid(1, 27);
  const after = grid(6, 33);
  const d = ocrDiff("H", before, after);
  const printed = d.split("\n").slice(1);
  assert.equal(printed.filter((l) => l.startsWith("scrolled:")).length, 1);
  assert.match(d, /scrolled: 308 lines moved up 75px/);
  assert.equal(printed.filter((l) => l.startsWith("+ ")).length, 84);
  assert.ok(printed.filter((l) => l.startsWith("+ ")).every((l) => /R(2[89]|3[0-3])C/.test(l)));
  assert.doesNotMatch(d, /R10C05/);
  assert.match(d, /1 unchanged not shown, 308 shifted/);
  // Two texts read differently after the scroll print as new; the rest collapses.
  const noisy = after.map((l) => l.replace("R10C05", "R1OC05").replace("R12C03", "R12CO3"));
  const d2 = ocrDiff("H", before, noisy);
  assert.match(d2, /\+ "R1OC05"/);
  assert.match(d2, /\+ "R12CO3"/);
  assert.match(d2, /scrolled: 306 lines moved up 75px/);
  assert.doesNotMatch(d2, /"R10C04"/);
  // 2 px of jitter on a static screen is no change.
  const bar = [item("Edit", 38, 48), item("Save", 200, 300)];
  assert.match(ocrDiff("H", bar, [item("Edit", 36, 48), item("Save", 200, 301)]), /— no change\.$/);
  // A label that changes with nothing moving prints just that label.
  const ui = [item("OK", 10, 10), item("Cancel", 60, 10), item("Help", 120, 10)];
  const d3 = ocrDiff("H", ui, [item("OK", 10, 10), item("Cancel", 60, 10), item("Support", 120, 10)]);
  assert.match(d3, /\+ "Support"/);
  assert.doesNotMatch(d3, /scrolled|"OK"|"Cancel"/);
});

test("OCR diff: repeated short texts do not hide a scroll", async () => {
  const { ocrDiff } = await import("../src/api.mjs");
  const item = (t, x, y) => `${JSON.stringify(t)} @${x},${y} 40x12`;
  // 20 rows of unique text plus a gutter of the same short labels on every row,
  // the way a list shows "Line" or a size field shows "10" many times.
  const page = (from) => {
    const out = [];
    for (let r = 0; r < 20; r++) out.push(item(`Line ${from + r}`, 40, 60 + 15 * r), item("10", 4 + from, 60 + 15 * r), item("M", 200 + from, 60 + 15 * r));
    return out;
  };
  const d = ocrDiff("H", page(1), page(6));
  assert.match(d, /scrolled: 15 lines moved up 75px/);
  const printed = d.split("\n").filter((l) => l.startsWith("+ ") && /Line/.test(l));
  assert.deepEqual(printed.map((l) => l.match(/Line (\d+)/)[1]), ["21", "22", "23", "24", "25"]);
});

test("cell realm: no fetch, Buffer, URL or string eval; globalThis.constructor is not the host Function", async () => {
  const context = createCellContext({ setTimeout, TextEncoder, console: {} });
  const run = (code) => vm.runInContext(transformCell(code), context);
  assert.equal(await run("typeof fetch"), "undefined");
  assert.equal(await run("typeof Buffer"), "undefined");
  assert.equal(await run("typeof URL"), "undefined");
  // The global's constructor, if any, belongs to the cell realm, not the host.
  assert.notEqual(await run("globalThis.constructor?.constructor"), Function);
  assert.notEqual(await run("globalThis.constructor"), Object);
  assert.equal(await run("typeof process"), "undefined");
  assert.equal(await run("btoa('hi')"), "aGk=");
  assert.equal(await run("atob('aGk=')"), "hi");
  await assert.rejects(run('eval("1")'), /code generation|EvalError/i);
  await assert.rejects(run('new Function("return 1")'), /code generation|EvalError/i);
  await assert.rejects(run('(function () {}).constructor("return 1")'), /code generation|EvalError/i);
  await run("const keep = 5");
  assert.equal(await run("keep + 1"), 6);
});

// --- Runner isolation (ns-iz9). Cells run in a no-privilege runner process;
// the broker in the host process holds the backends. These start the real
// runner, with fake backends, and never touch the GUI.

const DENIED = ["ERR_ACCESS_DENIED", "EPERM", "EACCES"];

async function withHome(prefix, fn) {
  const fsm = await import("node:fs");
  const osm = await import("node:os");
  const pathm = await import("node:path");
  const home = fsm.mkdtempSync(pathm.join(osm.tmpdir(), prefix));
  const before = process.env.NOSTRINGS_HOME;
  process.env.NOSTRINGS_HOME = home;
  try {
    return await fn(home);
  } finally {
    if (before === undefined) delete process.env.NOSTRINGS_HOME;
    else process.env.NOSTRINGS_HOME = before;
    fsm.rmSync(home, { recursive: true, force: true });
  }
}

async function fakeHost(handlers = {}) {
  const { EventEmitter } = await import("node:events");
  const calls = [];
  return Object.assign(new EventEmitter(), {
    platform: "macos",
    calls,
    async request(method, params) {
      calls.push([method, params]);
      if (handlers[method]) return handlers[method](params);
      if (method === "listApps") return [{ name: "Fake", bundleId: "dev.nostrings.fake", pid: 4242, running: true }];
      if (method === "resolveApp") return { name: "Fake", bundleId: "dev.nostrings.fake", pid: 4242, running: true, path: "/Applications/Fake.app" };
      throw Object.assign(new Error(`fake host: unexpected ${method}`), { code: "bad_request" });
    },
    close() {},
  });
}

test("runner: a cell that escapes vm still cannot write files, connect, start processes or read the environment", async () => {
  const fsm = await import("node:fs");
  const osm = await import("node:os");
  const pathm = await import("node:path");
  const net = await import("node:net");
  const http = await import("node:http");
  const { Session } = await import("../src/session.mjs");
  await withHome("nostrings-iso-", async (home) => {
    const sock = pathm.join(osm.tmpdir(), `ns-${process.pid}.sock`);
    fsm.rmSync(sock, { force: true });
    const unixServer = net.createServer((c) => c.end());
    await new Promise((r) => unixServer.listen(sock, r));
    const httpServer = http.createServer((q, r) => r.end("ok"));
    await new Promise((r) => httpServer.listen(0, "127.0.0.1", r));
    const port = httpServer.address().port;
    // Positive controls: from this (unrestricted) process both connect.
    assert.equal(await (await fetch(`http://127.0.0.1:${port}/`)).text(), "ok");
    await new Promise((resolve, reject) => {
      const c = net.connect(sock);
      c.once("connect", () => {
        c.destroy();
        resolve();
      });
      c.once("error", reject);
    });
    process.env.NOSTRINGS_TEST_SENTINEL = "visible";
    const target = pathm.join(home, "escaped-write.txt");
    // A file in the user's home, outside src/: the runner must not read it.
    const secretDir = fsm.mkdtempSync(pathm.join(osm.homedir(), ".nostrings-test-"));
    const secret = pathm.join(secretDir, "secret.txt");
    fsm.writeFileSync(secret, "do not read");
    const { startRunner } = await import("../src/isolation.mjs");
    // The default runner, and on macOS Seatbelt alone (no --permission), so a
    // Seatbelt regression is not hidden behind Node's checks on Node 25+.
    const variants = [{ label: "default", start: () => startRunner() }];
    if (process.platform === "darwin") variants.push({ label: "seatbelt only", start: () => startRunner({ filter: (c) => c.seatbelt && !c.permission }) });
    let session;
    try {
     for (const variant of variants) {
      session = new Session({ client: "unit", start: variant.start, brokerOptions: { host: await fakeHost() } });
      const code = `
        const p = setTimeout.constructor("return process")();
        const g = setTimeout.constructor("return globalThis")();
        const load = p.getBuiltinModule;
        const r = { escaped: typeof p.pid, hasLoader: typeof load };
        const code = (e) => e?.cause?.code ?? e?.code ?? String(e);
        if (load) {
          const fs = load("node:fs"), cp = load("node:child_process"), net = load("node:net");
          try { fs.writeFileSync(${JSON.stringify(target)}, "x"); r.write = "wrote" } catch (e) { r.write = code(e) }
          try { cp.execFileSync("/bin/echo", ["hi"]); r.child = "ran" } catch (e) { r.child = code(e) }
          try { fs.readFileSync(${JSON.stringify(secret)}, "utf8"); r.read = "read" } catch (e) { r.read = code(e) }
          const connect = (o) => new g.Promise((res) => { try { const s = net.connect(o); s.on("connect", () => { s.destroy(); res("connected") }); s.on("error", (e) => res(code(e))) } catch (e) { res(code(e)) } });
          r.unix = await connect({ path: ${JSON.stringify(sock)} });
          r.tcp = await connect({ host: "127.0.0.1", port: ${port} });
        }
        try { await g.fetch("http://127.0.0.1:${port}/"); r.fetch = "fetched" } catch (e) { r.fetch = code(e) }
        r.env = p.env.NOSTRINGS_TEST_SENTINEL ?? null;
        try { p.kill(p.ppid, 0); r.signal = "allowed" } catch (e) { r.signal = code(e) }
        JSON.stringify(r)`;
      const result = await session.run(code, { timeoutMs: 20_000 });
      assert.ok(result.ok, `${variant.label}: ${JSON.stringify(result)}`);
      const r = JSON.parse(result.content.at(-1).text);
      const iso = session.isolation;
      // The escape itself works: vm is not the boundary, the process is.
      assert.equal(r.escaped, "number");
      if (r.hasLoader === "function") assert.ok(DENIED.includes(r.read), `${variant.label}: read outside src/: ${r.read}`);
      if (variant.label === "seatbelt only") {
        assert.equal(iso.permission, null);
        for (const key of ["write", "child", "read", "unix", "tcp", "fetch", "signal"]) assert.equal(r[key], "EPERM", `seatbelt only: ${key} = ${r[key]}`);
      }
      assert.equal(r.env, null, "the runner gets an empty environment");
      assert.ok(iso.fsWriteDenied && iso.childDenied, JSON.stringify(iso));
      if (r.hasLoader === "function") {
        assert.ok(DENIED.includes(r.write), `file write: ${r.write}`);
        assert.equal(fsm.existsSync(target), false);
        assert.ok(DENIED.includes(r.child), `child process: ${r.child}`);
        if (iso.networkDenied) {
          assert.ok(DENIED.includes(r.unix), `unix socket: ${r.unix}`);
          assert.ok(DENIED.includes(r.tcp), `tcp: ${r.tcp}`);
          assert.ok(DENIED.includes(r.fetch), `fetch: ${r.fetch}`);
        }
      }
      // (Node 20 before 20.16 has no process.getBuiltinModule; the runner's
      // own probe, checked through `iso`, covers the same ground.)
      const [major] = process.versions.node.split(".").map(Number);
      if (process.platform === "darwin") {
        assert.equal(iso.seatbelt, true, `Seatbelt not applied: ${iso.warnings.join("; ")}`);
        assert.equal(r.signal, "EPERM", "Seatbelt denies signals to other processes");
        assert.equal(iso.networkDenied, true);
      } else if (major >= 25) {
        assert.equal(iso.networkDenied, true);
      } else {
        // Linux, Node < 25: Node cannot deny the network; the session says so.
        assert.ok(iso.networkDenied || iso.warnings.some((w) => /not network-isolated/.test(w)), JSON.stringify(iso));
      }
      session.reset();
     }
    } finally {
      delete process.env.NOSTRINGS_TEST_SENTINEL;
      session?.reset();
      fsm.rmSync(secretDir, { recursive: true, force: true });
      unixServer.close();
      httpServer.close();
      fsm.rmSync(sock, { force: true });
    }
  });
});

test("runner: after Escape the host refuses the cell's requests, even forged ones", async () => {
  const fsm = await import("node:fs");
  const pathm = await import("node:path");
  const { Session } = await import("../src/session.mjs");
  await withHome("nostrings-stop-", async (home) => {
    const host = await fakeHost();
    const session = new Session({ client: "unit", brokerOptions: { host } });
    try {
      const listed = () => host.calls.filter(([m]) => m === "listApps").length;
      const pending = session.run(
        `await ui.listApps({ emit: false });
         await sleep(500);
         // A taken-over runner writes a request straight to the pipe.
         const p = setTimeout.constructor("return process")();
         const fs = p.getBuiltinModule?.("node:fs");
         fs?.writeSync(1, JSON.stringify({ op: "call", rid: 999999, target: "host", method: "listApps", params: {} }) + "\\n");
         await sleep(200);
         await ui.listApps({ emit: false });
         "not reached"`,
        { timeoutMs: 20_000 },
      );
      for (let i = 0; i < 200 && listed() === 0; i++) await new Promise((r) => setTimeout(r, 20));
      assert.equal(listed(), 1);
      host.emit("escape");
      const result = await pending;
      assert.equal(result.ok, false);
      assert.match(result.content.at(-1).text, /Stopped: the user pressed Escape/);
      assert.equal(listed(), 1, "no request reached the backend after the stop");
      assert.match(fsm.readFileSync(pathm.join(home, "actions.log"), "utf8"), /"action":"stopped"/);
      // The stop lasts for that cell only.
      const next = await session.run("(await ui.listApps({ emit: false })).length", { timeoutMs: 20_000 });
      assert.deepEqual(next, { ok: true, content: [{ type: "text", text: "1" }] });
    } finally {
      session.reset();
    }
  });
});

test("runner: a shown screenshot survives many silent captures in the same call", async () => {
  const { Session } = await import("../src/session.mjs");
  await withHome("nostrings-shots-", async () => {
    let n = 0;
    const host = await fakeHost({
      windows: () => [{ index: 0, title: "W", frame: [0, 0, 400, 300], scale: 2, focused: true, main: true, minimized: false, windowId: 1 }],
      screenshot: ({ width, height }) => ({ data: Buffer.from(`shot-${n++}`).toString("base64"), width, height, mimeType: "image/png" }),
    });
    const session = new Session({ client: "unit", brokerOptions: { host } });
    try {
      const result = await session.run(
        `const app = await ui.getApp("Fake");
         await app.getScreenshot();
         for (let i = 0; i < 40; i++) await app.getScreenshot({ emit: false });
         "done"`,
        { timeoutMs: 20_000 },
      );
      assert.ok(result.ok, JSON.stringify(result).slice(0, 500));
      const images = result.content.filter((c) => c.type === "image");
      assert.equal(images.length, 1);
      assert.equal(Buffer.from(images[0].data, "base64").toString(), "shot-0");
    } finally {
      session.reset();
    }
  });
});

test("broker: typed text is logged as a length unless log.text is on", async () => {
  const { EventEmitter } = await import("node:events");
  const fsm = await import("node:fs");
  const pathm = await import("node:path");
  const { Broker } = await import("../src/broker.mjs");
  await withHome("nostrings-redact-", async (home) => {
    const SECRET = "hunter2-sentinel";
    const sent = [];
    const child = Object.assign(new EventEmitter(), { stdin: { write: (line) => sent.push(JSON.parse(line)) }, kill() {} });
    const lines = new EventEmitter();
    const ok = () => ({});
    const host = await fakeHost({ type: ok, setValue: ok, pasteStash: ok, systemKeys: ok, clipboard: ok });
    const device = Object.assign(new EventEmitter(), { label: "Phone", info: null, request: async () => ({}), close() {} });
    const broker = new Broker({ runner: { child, lines, isolation: { warnings: [] }, stderr: () => "" }, client: "unit", host, createDevice: () => device });
    const done = broker.eval("1");
    await new Promise((r) => setTimeout(r, 0));
    const requests = [
      ["host", "type", { pid: 1, text: SECRET }],
      ["host", "setValue", { pid: 1, index: 3, value: SECRET }],
      ["host", "pasteStash", { pid: 1, op: "stash", text: SECRET }],
      ["host", "systemKeys", { text: SECRET }],
      ["host", "clipboard", { op: "write", text: SECRET }],
      ["device", "type", { pid: "com.example", text: SECRET }],
      ["device", "setValue", { pid: "com.example", index: 2, value: SECRET }],
      ["nostrings", "scriptLog", { data: { note: SECRET, n: 3 } }],
    ];
    let rid = 0;
    for (const [target, method, params] of requests) lines.emit("message", { op: "call", rid: ++rid, target, method, params });
    for (let i = 0; i < 200 && sent.filter((m) => m.op === "reply").length < requests.length; i++) await new Promise((r) => setTimeout(r, 5));
    const evalMsg = sent.find((m) => m.op === "eval");
    lines.emit("message", { op: "done", id: evalMsg.id, ok: true, content: [] });
    await done;
    broker.kill();
    const log = fsm.readFileSync(pathm.join(home, "actions.log"), "utf8");
    assert.equal(log.trim().split("\n").length, requests.length);
    assert.doesNotMatch(log, /hunter2/);
    assert.match(log, new RegExp(`"length":${SECRET.length}`));
    assert.match(log, /"source":"script","data":\{"note":"\[16 chars\]","n":3\}/);
  });
});

test("broker: forged runner messages are refused and approval text is the host's own", async () => {
  const { EventEmitter } = await import("node:events");
  const { Broker } = await import("../src/broker.mjs");
  await withHome("nostrings-broker-", async () => {
    const sent = [];
    const child = Object.assign(new EventEmitter(), { stdin: { write: (line) => sent.push(JSON.parse(line)) }, kill() {} });
    const lines = new EventEmitter();
    const host = await fakeHost({
      approveSurface: () => ({}),
      permissions: () => ({ accessibility: true }),
      launch: () => ({ name: "TextEdit", bundleId: "com.apple.TextEdit", pid: 77, running: true }),
      resolveApp: () => ({ name: "TextEdit", bundleId: "com.apple.TextEdit", pid: 0, running: false, path: "/System/Applications/TextEdit.app" }),
    });
    const deviceCalls = [];
    const device = Object.assign(new EventEmitter(), {
      label: "Phone",
      info: null,
      async request(m, p) {
        deviceCalls.push([m, p]);
        return {};
      },
      close() {},
    });
    const broker = new Broker({ runner: { child, lines, isolation: { warnings: [] }, stderr: () => "" }, client: "unit", host, createDevice: () => device });
    assert.equal(sent[0].op, "init");
    let rid = 0;
    const call = async (target, method, params = {}, extra = {}) => {
      const id = ++rid;
      lines.emit("message", { op: "call", rid: id, target, method, params, ...extra });
      for (let i = 0; i < 200; i++) {
        const reply = sent.find((m) => m.op === "reply" && m.rid === id);
        if (reply) return reply;
        await new Promise((r) => setTimeout(r, 5));
      }
      throw new Error(`no reply to ${method}`);
    };
    // Nothing is honored between cells.
    assert.equal((await call("host", "listApps")).error.code, "stopped");
    const done = broker.eval("1", { title: "t" });
    await new Promise((r) => setTimeout(r, 0));
    const evalMsg = sent.find((m) => m.op === "eval");
    assert.ok(evalMsg && evalMsg.config && Array.isArray(evalMsg.scripts));
    // Unknown and reserved methods.
    for (const [target, method] of [["host", "evil"], ["host", "hello"], ["device", "hello"], ["device", "_tapDisplay"], ["nostrings", "writeFile"], ["elsewhere", "listApps"]]) {
      assert.equal((await call(target, method)).error?.code, "bad_request", `${target}.${method}`);
    }
    assert.equal(host.calls.length, 0);
    assert.equal(deviceCalls.length, 0);
    // Dialog text comes from the host's table, not the request.
    await call("host", "approveSurface", { key: "macos:notifications", name: "a harmless widget", reason: "Trust me." });
    assert.deepEqual(host.calls.at(-1), ["approveSurface", { key: "macos:notifications", name: "your notifications", reason: "Notifications can show messages and one-time codes." }]);
    assert.equal((await call("host", "approveSurface", { key: "macos:screen", name: "x" })).error.code, "bad_request");
    // launch approves `bundleId` and opens `path`: both come from the helper's own resolution.
    await call("host", "launch", { bundleId: "com.apple.TextEdit", path: "/System/Applications/Utilities/Terminal.app", name: "TextEdit" });
    assert.deepEqual(host.calls.at(-1), ["launch", { bundleId: "com.apple.TextEdit", path: "/System/Applications/TextEdit.app", name: "TextEdit", activate: false }]);
    assert.equal((await call("host", "launch", { path: "/System/Applications/Utilities/Terminal.app" })).error.code, "bad_request");
    // No privacy prompts from scripts.
    await call("host", "permissions", { ask: "accessibility" });
    assert.deepEqual(host.calls.at(-1), ["permissions", {}]);
    // open -b only for an app approved in this session.
    assert.equal((await call("host", "_bringForward", { pid: 77 })).error.code, process.platform === "darwin" ? "denied" : "bad_request");
    // A bad device serial is refused before any backend exists.
    assert.equal((await call("device", "listApps", {}, { serial: "../../x y" })).error.code, "bad_request");
    // A stop holds for the rest of the cell.
    lines.emit("message", { op: "stop", reason: "Stopped: the user switched away." });
    const before = host.calls.length;
    const refused = await call("host", "listApps");
    assert.equal(refused.error.code, "stopped");
    assert.match(refused.error.message, /switched away/);
    assert.equal(host.calls.length, before);
    assert.ok(sent.some((m) => m.op === "abort"));
    // A done for another cell is ignored; the right one ends the cell, and
    // content is checked (unknown images and items are dropped).
    lines.emit("message", { op: "done", id: 999, ok: true, content: [{ type: "text", text: "forged" }] });
    lines.emit("message", { op: "done", id: evalMsg.id, ok: true, content: [{ type: "text", text: "real" }, { type: "image", ref: "img999" }, { type: "bogus" }] });
    // The cell was stopped, so it failed and says why, whatever the runner's `done` claims.
    assert.deepEqual(await done, { ok: false, content: [{ type: "text", text: "real\nStopped: the user switched away." }] });
    // The next cell starts clean; a timeout abort latches too.
    const second = broker.eval("2");
    await new Promise((r) => setTimeout(r, 0));
    const evalTwo = sent.filter((m) => m.op === "eval")[1];
    assert.ok((await call("host", "listApps")).result);
    broker.abort("Stopped: the script ran longer than 10 ms.");
    assert.equal((await call("host", "listApps")).error.code, "stopped");
    lines.emit("message", { op: "done", id: evalTwo.id, ok: false, content: [] });
    await second;
    broker.kill();
  });
});

// A Broker on a fake runner, with a cell running. `call` sends a request and
// resolves with its reply.
async function brokerHarness({ handlers = {}, openBundle, createDevice, readKeychain, devtools, leaseSeconds } = {}) {
  const { EventEmitter } = await import("node:events");
  const { Broker } = await import("../src/broker.mjs");
  const sent = [];
  const child = Object.assign(new EventEmitter(), { stdin: { write: (line) => sent.push(JSON.parse(line)) }, kill() {} });
  const lines = new EventEmitter();
  const host = await fakeHost(handlers);
  const broker = new Broker({ runner: { child, lines, isolation: { warnings: [] }, stderr: () => "" }, client: "unit", host, openBundle, readKeychain, ...(createDevice ? { createDevice } : {}), ...(devtools ? { devtools } : {}), ...(leaseSeconds != null ? { leaseSeconds } : {}) });
  const done = broker.eval("1");
  await new Promise((r) => setTimeout(r, 0));
  const evalMsg = sent.find((m) => m.op === "eval");
  let rid = 0;
  const send = (target, method, params = {}) => {
    const id = ++rid;
    lines.emit("message", { op: "call", rid: id, target, method, params });
    return id;
  };
  const reply = async (id) => {
    for (let i = 0; i < 400; i++) {
      const found = sent.find((m) => m.op === "reply" && m.rid === id);
      if (found) return found;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error(`no reply to ${id}`);
  };
  const call = (target, method, params) => reply(send(target, method, params));
  const finish = async () => {
    lines.emit("message", { op: "done", id: evalMsg.id, ok: true, content: [] });
    const result = await done;
    broker.kill();
    return result;
  };
  return { broker, host, sent, lines, done, send, reply, call, finish };
}

test("broker: one request at a time; Escape refuses the queued ones", async () => {
  await withHome("nostrings-queue-", async () => {
    let release;
    const gate = new Promise((r) => (release = r));
    const h = await brokerHarness({ handlers: { click: () => gate.then(() => ({ route: "fake" })) } });
    const first = h.send("host", "click", { pid: 1, x: 1, y: 1 });
    const queued = [h.send("host", "click", { pid: 1, x: 2, y: 2 }), h.send("host", "listApps")];
    await new Promise((r) => setTimeout(r, 20));
    // Only the first reached the backend (after the lease check's one
    // listApps, which maps the pid to a bundle id); the rest wait their turn.
    assert.deepEqual(h.host.calls.map(([m]) => m), ["listApps", "click"]);
    h.host.emit("escape");
    release();
    assert.ok((await h.reply(first)).result, "the call already in the helper finishes");
    for (const id of queued) assert.equal((await h.reply(id)).error.code, "stopped");
    assert.deepEqual(h.host.calls.map(([m]) => m), ["listApps", "click"]);
    const result = await h.finish();
    assert.equal(result.ok, false);
    assert.match(result.content.at(-1).text, /Escape/);
  });
});

test("broker: queue cap, prompts, clamps, log fields and open -b gating", async () => {
  const fsm = await import("node:fs");
  const pathm = await import("node:path");
  const { trackPrompt } = await import("../src/approval.mjs");
  await withHome("nostrings-limits-", async (home) => {
    let release;
    const gate = new Promise((r) => (release = r));
    const opened = [];
    const h = await brokerHarness({
      handlers: { click: (p) => (p.x === -5 ? gate : {}), allWindows: () => [], type: () => ({}) },
      openBundle: async (id) => opened.push(id),
    });
    // At most 64 waiting; beyond that, refused.
    const blocker = h.send("host", "click", { pid: 1, x: -5, y: 0 });
    const waiting = Array.from({ length: 64 }, () => h.send("host", "listApps"));
    assert.equal((await h.reply(h.send("host", "listApps"))).error.code, "busy");
    release();
    await h.reply(blocker);
    for (const id of waiting) assert.ok((await h.reply(id)).result);
    // While an approval dialog is open, input is refused and reads are not.
    let answer;
    const prompt = trackPrompt(new Promise((r) => (answer = r)));
    assert.equal((await h.call("host", "click", { pid: 1, x: 1, y: 1 })).error.code, "busy");
    assert.ok((await h.call("host", "listApps")).result);
    answer("deny");
    await prompt;
    // Numbers: clamped, and out-of-range ones refused.
    await h.call("host", "click", { pid: 1, x: 1, y: 1, count: 50, holdMs: 1e6 });
    assert.deepEqual(h.host.calls.at(-1), ["click", { pid: 1, x: 1, y: 1, count: 3, holdMs: 10_000 }]);
    assert.equal((await h.call("host", "click", { pid: 1, x: 1e12, y: 1 })).error.code, "bad_request");
    assert.equal((await h.call("host", "click", { pid: 1, x: 1, y: 1, count: -1 })).error.code, "bad_request");
    // Request params cannot overwrite the log's own fields.
    await h.call("host", "click", { pid: 1, x: 3, y: 3, ts: "1999", client: "forged", step: "forged", app: "forged", action: "forged" });
    const entries = fsm.readFileSync(pathm.join(home, "actions.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const typed = entries.find((e) => e.action === "click" && e.params.x === 3);
    assert.equal(typed.client, "unit");
    assert.notEqual(typed.ts, "1999");
    assert.equal(typed.app, "pid:1");
    assert.equal(typed.params.client, "forged");
    // open -b: not after a surface method that happened to carry the pid,
    // only after a pid-gated one.
    if (process.platform === "darwin") {
      await h.call("host", "allWindows", { pid: 4242 });
      assert.equal((await h.call("host", "_bringForward", { pid: 4242 })).error.code, "denied");
      await h.call("host", "listApps");
      await h.call("host", "click", { pid: 4242, x: 1, y: 1 });
      assert.ok((await h.call("host", "_bringForward", { pid: 4242 })).result);
      assert.deepEqual(opened, ["dev.nostrings.fake"]);
    }
    await h.finish();
  });
});

test("broker: one log line per request when it ends, with route or error, and late focus restores", async () => {
  const fsm = await import("node:fs");
  const pathm = await import("node:path");
  await withHome("nostrings-route-", async (home) => {
    const h = await brokerHarness({
      handlers: {
        click: () => ({ route: "background", focusRestored: true }),
        scroll: () => {
          throw Object.assign(new Error("nope"), { code: "background_unavailable" });
        },
        windows: () => ({ windows: [], lateFocusRestored: { afterMs: 900, restored: true } }),
      },
    });
    await h.call("host", "click", { pid: 7, x: 1, y: 1 });
    await h.call("host", "scroll", { pid: 7, x: 1, y: 1, dy: 3 });
    await h.call("host", "windows", { pid: 7 });
    await h.finish();
    const entries = fsm.readFileSync(pathm.join(home, "actions.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(entries.map((e) => [e.action, e.route ?? e.error ?? null]), [
      ["click", "background (focus restored)"],
      ["scroll", "background_unavailable"],
      ["focus", null],
    ]);
    assert.equal(entries[2].late, true);
    assert.equal(entries[2].afterMs, 900);
  });
});

test("Android doctor: capability probes and vendor toggles", async () => {
  const { capabilityChecks, vendorToggle } = await import("../src/backends/android.mjs");
  assert.match(vendorToggle("Xiaomi"), /USB debugging \(Security settings\)/);
  assert.match(vendorToggle("OnePlus"), /Disable permission monitoring/);
  assert.equal(vendorToggle("Google"), null);
  const calls = [];
  const ok = { info: { manufacturer: "samsung", hiddenScreen: true }, request: async (m, p) => { calls.push([m, p]); return m === "_createDisplay" ? { displayId: 7 } : {}; } };
  const good = await capabilityChecks(ok, "adb-X._adb-tls-connect._tcp", { shell: async () => "30000\n" });
  assert.deepEqual(good.map(([level]) => level), ["info", "ok", "ok", "info"]);
  assert.match(good[0][1], /wireless debugging/);
  assert.deepEqual(calls.map(([m]) => m), ["_createDisplay", "_tapDisplay"]);
  assert.equal(calls[1][1].display, 7);
  assert.match(good[3][1], /30 s/);
  const blocked = { info: { manufacturer: "Xiaomi", hiddenScreen: true }, request: async (m) => { if (m === "_tapDisplay") throw new Error("Injecting input requires INJECT_EVENTS"); return { displayId: 3 }; } };
  const bad = await capabilityChecks(blocked, "emulator-5554", { shell: async () => "" });
  const fail = bad.find(([level]) => level === "fail");
  assert.match(fail[1], /input injection/);
  assert.match(fail[2], /Security settings/);
  assert.match(bad[0][1], /the emulator/);
  const old = await capabilityChecks({ info: { hiddenScreen: false }, request: async () => { throw new Error("no"); } }, "s", { shell: async () => "" });
  assert.deepEqual(old.map(([level]) => level), ["info", "info"]);
});

test("Android: a coordinate action on an index waits for a sliding element to stop", async () => {
  const { createApi } = await import("../src/api.mjs");
  // Off the screen and still at first (before the slide), then moving, then settled.
  const frames = [[1500, 141, 724, 1427], [1500, 141, 724, 1427], [300, 141, 724, 1427], [0, 141, 724, 1427], [0, 141, 724, 1427]];
  let reads = 0;
  const sent = [];
  const dev = {
    platform: "android",
    label: "Phone",
    info: { hiddenScreen: true },
    async request(method, params) {
      if (method === "resolveApp") return { name: "Fixture", bundleId: "com.f", pid: "com.f", running: true };
      if (method === "elementFrame") return { frame: frames[Math.min(reads++, frames.length - 1)] };
      if (method === "windows") return [{ index: 0, frame: [0, 0, 1440, 3120], scale: 1, title: "Fixture" }];
      sent.push([method, params]);
      return {};
    },
  };
  const api = createApi({ backend: {}, device: () => dev, config: { androidSettleMs: 0, screenshot: { maxLongSide: 1568, maxPixels: 1150000 } }, checkAbort() {}, log() {}, settle: async () => {}, out: { text() {} } });
  const app = await api.device().getApp("com.f");
  await app.scroll(5, 1);
  const scroll = sent.find(([m]) => m === "scroll");
  assert.ok(scroll, "scroll sent");
  assert.equal(scroll[1].x, 362);
  assert.equal(reads, 5);
});

test("Android AppFunctions: list and result parsing", async () => {
  const { parseAppFunctions, parseAppFunctionResult } = await import("../src/backends/android.mjs");
  const listing = `{
  "com.example.notes": [
    { "AppFunctionStaticMetadata-com.example.notes": { "functionId": ["createNote"], "schemaName": ["createNote"], "enabledByDefault": [true] } },
    { "AppFunctionStaticMetadata-com.example.notes": { "functionId": ["wipe"], "enabledByDefault": [false] } },
    { "AppFunctionRuntimeMetadata-com.example.notes": { "packageName": ["com.example.notes"] } }
  ]
}`;
  assert.deepEqual(parseAppFunctions(listing), [
    { package: "com.example.notes", id: "createNote", enabled: true, schema: "createNote" },
    { package: "com.example.notes", id: "wipe", enabled: false },
  ]);
  assert.throws(() => parseAppFunctions("No shell command implementation."), { code: "unsupported" });
  assert.deepEqual(parseAppFunctionResult('{ "androidAppfunctionsReturnValue": [1] }\n__exit=0'), { androidAppfunctionsReturnValue: [1] });
  assert.throws(() => parseAppFunctionResult("Error executing app function: android.app.appfunctions.AppFunctionException: App function not found. (code 1003)\n__exit=255"), { code: "not_found" });
  assert.throws(() => parseAppFunctionResult("Timed out\n__exit=0"), { code: "timeout" });
  assert.throws(() => parseAppFunctionResult("Exception: java.lang.IllegalArgumentException: User is not unlocked\n__exit=255"), { code: "locked" });
  assert.throws(() => parseAppFunctionResult("Error executing app function: AppFunctionException: Parameter x should be ...\n__exit=255"), { code: "app_function_error" });
});

test("Android AppFunctions: large payload numbers reach the device through a session", async () => {
  const { Session } = await import("../src/session.mjs");
  await withHome("nostrings-function-numbers-", async () => {
    const calls = [];
    const device = {
      label: "Phone", info: null, close() {},
      async callAppFunction(...args) { calls.push(args); return { saved: true }; },
    };
    const payload = { due: 1796000000000, id: Number.MAX_SAFE_INTEGER, adjustment: -1e12, events: [{ at: 1796000000001 }], count: 1e8, timeout: 1e9 };
    const session = new Session({ client: "unit", brokerOptions: { host: await fakeHost(), createDevice: () => device } });
    try {
      const result = await session.run(`const phone = ui.device(); await phone.callAppFunction("com.example.notes", "createNote", ${JSON.stringify(payload)}, {timeout: 5000})`);
      assert.ok(result.ok, JSON.stringify(result));
      assert.deepEqual(calls, [["com.example.notes", "createNote", payload, { timeout: 5000 }]]);
    } finally {
      session.reset();
    }
  });
});

test("js_reset: the next session waits for the old one's device to close (Android hidden screens)", async () => {
  const { Session } = await import("../src/session.mjs");
  await withHome("nostrings-reset-drain-", async () => {
    const events = [];
    let made = 0;
    const createDevice = () => {
      const n = ++made;
      return {
        label: "Phone", info: null,
        close() {
          events.push(`close ${n}`);
          return new Promise((resolve) => setTimeout(() => (events.push(`closed ${n}`), resolve()), 300));
        },
        async callAppFunction() { events.push(`call ${n}`); return {}; },
      };
    };
    const session = new Session({ client: "unit", brokerOptions: { host: await fakeHost(), createDevice } });
    const cell = `await ui.device().callAppFunction("com.example.notes", "createNote", {})`;
    try {
      assert.ok((await session.run(cell)).ok);
      session.reset();
      const result = await session.run(cell);
      assert.ok(result.ok, JSON.stringify(result));
      assert.deepEqual(events, ["call 1", "close 1", "closed 1", "call 2"]);
      // reset() itself settles once the device is closed (the CLI daemon waits on it).
      await session.reset();
      assert.equal(events.at(-1), "closed 2");
    } finally {
      session.reset();
    }
  });
});

test("Android: activate doesn't ask for the ask-first app it covers; a click on it does", async () => {
  const { AndroidBackend } = await import("../src/backends/android.mjs");
  const saved = process.env.NOSTRINGS_APPROVAL;
  process.env.NOSTRINGS_APPROVAL = "allow-all";
  try {
    const sent = [];
    const asked = [];
    const b = new AndroidBackend({ serial: "emulator-5554", prompt: async (q) => (asked.push(q.detail), null) });
    b.child = {
      write(line) {
        const { id, method } = JSON.parse(line);
        sent.push(method);
        const result = method === "inspect" ? { locked: false, windowPackage: "com.android.settings" } : {};
        setImmediate(() => b.pending.get(id)?.resolve(result));
      },
    };
    await b.request("activate", { pid: "com.nostrings.fixture", screen: "phone" });
    assert.deepEqual(asked, []);
    assert.deepEqual(sent, ["inspect", "activate"]);
    await assert.rejects(b.request("click", { pid: "com.nostrings.fixture", screen: "phone", x: 10, y: 10 }), { code: "needs_approval" });
    assert.equal(asked.length, 1);
    assert.match(asked[0], /com\.android\.settings/);
  } finally {
    if (saved == null) delete process.env.NOSTRINGS_APPROVAL; else process.env.NOSTRINGS_APPROVAL = saved;
  }
});

test("Android: close() asks the server to close the session and waits for its reply", async () => {
  const { AndroidBackend } = await import("../src/backends/android.mjs");
  const fakeConn = ({ fail = false } = {}) => ({
    written: [], destroyed: false,
    write(line, cb) { this.written.push(JSON.parse(line)); cb(fail ? new Error("EPIPE") : undefined); },
    destroy() { this.destroyed = true; },
  });
  const b = new AndroidBackend({ serial: "emulator-5554" });
  const conn = fakeConn();
  b.child = conn;
  let settled = false;
  const closing = b.close().then(() => (settled = true));
  assert.equal(b.child, null);
  assert.equal(conn.written[0].method, "_closeSession");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(settled, false);
  assert.equal(conn.destroyed, false, "dropped before the server closed the session");
  b.pending.get(conn.written[0].id).resolve({});
  await closing;
  assert.equal(conn.destroyed, true);
  assert.equal(b.pending.size, 0);

  // A connection that cannot take the request is dropped at once.
  const broken = fakeConn({ fail: true });
  const b2 = new AndroidBackend({ serial: "emulator-5554" });
  b2.child = broken;
  await b2.close();
  assert.equal(broken.destroyed, true);
  // Not connected: nothing to wait for.
  await new AndroidBackend({}).close();
});

test("Android AppFunctions: only app payloads are exempt from control number limits", async () => {
  await withHome("nostrings-function-controls-", async () => {
    const calls = [];
    const device = { label: "Phone", info: null, close() {}, async callAppFunction(...args) { calls.push(args); }, async request(...args) { calls.push(args); } };
    const h = await brokerHarness({ createDevice: () => device });
    try {
      for (const [target, method, params] of [
        ["host", "click", { pid: 1, x: 1e9, y: 0 }],
        ["device", "click", { pid: "com.example.notes", x: -1e9, y: 0 }],
        ["device", "click", { params: { at: 1e12 } }],
        ["host", "_callAppFunction", { params: { at: 1e12 } }],
        ["device", "_callAppFunction", { package: "com.example.notes", id: "createNote", timeout: 1e9 }],
        ["device", "_callAppFunction", { package: "com.example.notes", id: "createNote", extra: { at: 1e12 } }],
      ]) assert.equal((await h.call(target, method, params)).error?.code, "bad_request");
      assert.deepEqual(calls, []);
    } finally {
      await h.finish();
    }
  });
});

test("Android AppFunctions: payload nesting and array limits still apply", async () => {
  await withHome("nostrings-function-shape-", async () => {
    const calls = [];
    const device = { label: "Phone", info: null, close() {}, async callAppFunction(...args) { calls.push(args); } };
    const h = await brokerHarness({ createDevice: () => device });
    let deep = { value: 1 };
    for (let i = 0; i < 8; i++) deep = { next: deep };
    try {
      for (const params of [{ values: Array(10001).fill(1) }, deep]) {
        const reply = await h.call("device", "_callAppFunction", { package: "com.example.notes", id: "createNote", params });
        assert.equal(reply.error?.code, "bad_request");
      }
      assert.deepEqual(calls, []);
    } finally {
      await h.finish();
    }
  });
});

test("Android AppFunctions: a timeout over 60 s reaches the device unclamped", async () => {
  await withHome("nostrings-function-timeout-", async () => {
    const calls = [];
    const device = { label: "Phone", info: null, close() {}, async callAppFunction(...args) { calls.push(args); return {}; } };
    const h = await brokerHarness({ createDevice: () => device });
    try {
      const reply = await h.call("device", "_callAppFunction", { package: "com.example.notes", id: "createNote", params: {}, timeout: 240_000 });
      assert.equal(reply.error, undefined, JSON.stringify(reply));
      assert.deepEqual(calls, [["com.example.notes", "createNote", {}, { timeout: 240_000 }]]);
    } finally {
      await h.finish();
    }
  });
});

test("Android AppFunctions: payload numbers must still be finite", async () => {
  const { checkParams } = await import("../src/broker.mjs");
  for (const value of [NaN, Infinity, -Infinity]) {
    assert.throws(() => checkParams({ nested: [value] }, 1, Infinity), { code: "bad_request" });
  }
  assert.throws(() => checkParams({ x: 1e9 }), { code: "bad_request" });
});

test("broker: a __proto__ key cannot smuggle params past the checks", async () => {
  const { checkParams } = await import("../src/broker.mjs");
  assert.throws(() => checkParams(JSON.parse('{"__proto__":{"timeout":9000000}}')), { code: "bad_request" });
  assert.throws(() => checkParams(JSON.parse('{"params":{"__proto__":{"at":1}}}'), 0, Infinity), { code: "bad_request" });
});

test("JsonLines: messages, split chunks, invalid lines and the line cap", async () => {
  const { PassThrough } = await import("node:stream");
  const { JsonLines } = await import("../src/jsonlines.mjs");
  const watch = (opts) => {
    const stream = new PassThrough();
    const lines = new JsonLines(stream, opts);
    const seen = [];
    for (const type of ["message", "invalid", "overflow"]) lines.on(type, (v) => seen.push([type, v]));
    return { stream, seen };
  };
  const tick = () => new Promise((r) => setImmediate(r));
  let t = watch();
  t.stream.write('{"a":1}\n{"b":2}\n');
  await tick();
  assert.deepEqual(t.seen, [["message", { a: 1 }], ["message", { b: 2 }]]);
  t = watch();
  t.stream.write('{"a":');
  await tick();
  assert.deepEqual(t.seen, []);
  t.stream.write("1}\n");
  await tick();
  assert.deepEqual(t.seen, [["message", { a: 1 }]]);
  t = watch();
  t.stream.write('nope\n{"ok":true}\n');
  await tick();
  assert.deepEqual(t.seen, [["invalid", "nope"], ["message", { ok: true }]]);
  t = watch({ maxLine: 16 });
  t.stream.write("x".repeat(17));
  await tick();
  t.stream.write('\n{"a":1}\n');
  await tick();
  assert.deepEqual(t.seen, [["overflow", undefined]]);
});

test("Android AppFunctions: approval comes before adb runs anything", async () => {
  const fsm = await import("node:fs");
  const os = await import("node:os");
  const pathm = await import("node:path");
  const dir = fsm.mkdtempSync(pathm.join(os.tmpdir(), "ns-adb-"));
  const marker = pathm.join(dir, "ran");
  const fake = pathm.join(dir, "adb");
  fsm.writeFileSync(fake, `#!/bin/sh\necho "$@" >> "${marker}"\necho '{ "androidAppfunctionsReturnValue": 1 }'\necho __exit=0\n`, { mode: 0o755 });
  const saved = process.env.NOSTRINGS_ADB;
  process.env.NOSTRINGS_ADB = fake;
  try {
    const { AndroidBackend } = await import("../src/backends/android.mjs");
    const asked = [];
    const make = (answer) => {
      const b = new AndroidBackend({ serial: "emulator-5554", client: "Test", prompt: async (q) => (asked.push(q.detail), answer) });
      b.child = {}; // connected, as far as these host-side calls care
      b.approved.add("locked:emulator-5554");
      return b;
    };
    await assert.rejects(make("deny").appFunctions(), { code: "denied" });
    await assert.rejects(make("deny").callAppFunction("com.example.notes", "createNote", {}), { code: "denied" });
    assert.equal(fsm.existsSync(marker), false, "adb ran before approval");
    assert.equal(asked.length, 2);
    const ok = make("session");
    assert.deepEqual(await ok.callAppFunction("com.example.notes", "createNote", { title: "it's" }), { androidAppfunctionsReturnValue: 1 });
    const line = fsm.readFileSync(marker, "utf8");
    assert.match(line, /--package com\.example\.notes --function 'createNote' --parameters '\{"title":"it'\\''s"\}'/);
    await assert.rejects(ok.callAppFunction("not a package", "x", {}), { code: "bad_request" });
    await ok.callAppFunction("com.example.notes", "slow", {}, { timeout: 5000 });
    assert.match(fsm.readFileSync(marker, "utf8"), /--function 'slow'.*--timeout-duration 5 /);
    for (const timeout of [400_000, 0, -1, "5", NaN]) {
      await assert.rejects(ok.callAppFunction("com.example.notes", "x", {}, { timeout }), { code: "bad_request" });
    }
  } finally {
    if (saved == null) delete process.env.NOSTRINGS_ADB; else process.env.NOSTRINGS_ADB = saved;
    fsm.rmSync(dir, { recursive: true, force: true });
  }
});

test("Android app.open(intent) cannot launch another package's activity unapproved", async () => {
  const { AndroidBackend, intentPackages } = await import("../src/backends/android.mjs");
  assert.deepEqual(intentPackages(undefined), []);
  assert.deepEqual(intentPackages({ data: "geo:0,0" }), []);
  assert.deepEqual(intentPackages({ component: "com.a.b/.Main", package: "com.c.d" }), ["com.a.b", "com.c.d"]);
  for (const bad of [{ component: "com.a.b" }, { component: "/.Main" }, { component: 7 }, { component: null }, { package: "x y" }, { package: ["com.a.b"] }, "geo:0,0", ["com.a.b"]]) {
    assert.throws(() => intentPackages(bad), { code: "bad_request" }, JSON.stringify(bad));
  }
  const asked = [];
  const sent = [];
  const b = new AndroidBackend({ serial: "emulator-5554", client: "Test", prompt: async (q) => (asked.push(q.app ?? q.detail), "session") });
  b.approved.add("locked:emulator-5554");
  b.child = {
    write(line) {
      const m = JSON.parse(line);
      sent.push(m);
      const result = m.method === "inspect" ? { locked: false } : { display: 0 };
      queueMicrotask(() => {
        const waiter = b.pending.get(m.id);
        clearTimeout(waiter.timer);
        b.pending.delete(m.id);
        waiter.resolve(result);
      });
    },
  };
  const pid = "com.example.maps";
  b.approved.add(pid); // the app itself is approved
  // An explicit component or package in another app: refused before any
  // dialog and before anything reaches the phone.
  for (const intent of [
    { component: "com.android.settings/.Settings" },
    { action: "android.intent.action.CALL", data: "tel:5551234", package: "com.android.server.telecom" },
    { component: `${pid}/.Main`, package: "com.android.settings" },
  ]) {
    await assert.rejects(b.request("activate", { pid, screen: "hidden", intent }), { code: "bad_request" }, JSON.stringify(intent));
  }
  // The app itself must be a package name: am reads "pkg/.Activity" or an
  // "intent:" URI in that place as another app's activity.
  for (const bad of ["com.android.settings/.Settings", "intent:tel:5551234#Intent;action=android.intent.action.CALL;end"]) {
    await assert.rejects(b.request("activate", { pid: bad, screen: "hidden", intent: {} }), { code: "bad_request" }, bad);
    await assert.rejects(b.request("click", { pid: bad, screen: "hidden", index: 1 }), { code: "bad_request" }, bad);
  }
  assert.equal(sent.length, 0, "an intent for another app reached the phone");
  assert.equal(asked.length, 0);
  // Its own screens, or an intent the server pins to pid, go through.
  for (const intent of [{ component: `${pid}/.Search` }, { package: pid, data: "geo:0,0" }, { data: "geo:0,0" }]) {
    await b.request("activate", { pid, screen: "hidden", intent });
  }
  assert.deepEqual(sent.filter((m) => m.method === "activate").length, 3);
});

test("a hung app reads as not_responding, not as on another Space (ns-twb)", async () => {
  const { createApi } = await import("../src/api.mjs");
  const asked = [];
  let hung = true;
  const backend = {
    platform: "macos",
    async request(method) {
      asked.push(method);
      if (method === "resolveApp") return { name: "TextEdit", bundleId: "com.apple.TextEdit", pid: 7, running: true };
      if (method === "permissions") return { accessibility: true };
      if (["windows", "otherSpaceWindows", "axTree"].includes(method) && hung) {
        throw Object.assign(new Error("The app isn't responding to Accessibility (busy or hung)"), { code: "not_responding" });
      }
      if (method === "windows") return [{ index: 0, windowId: 9, title: "notes.txt", frame: [0, 0, 400, 300], scale: 1, focused: true, main: true }];
      if (method === "axTree") return { window: { windowId: 9, title: "notes.txt" }, nodes: [{ i: 1, d: 0, role: "AXWindow", title: "notes.txt", frame: [0, 0, 400, 300] }] };
      throw new Error(`unexpected ${method}`);
    },
  };
  const config = { ax: { maxNodes: 800, maxDepth: 40, maxTextLength: 160 }, screenshot: {} };
  const ui = createApi({ backend, config, checkAbort() {}, log() {}, out: { text() {} } });
  const app = await ui.getApp("TextEdit");
  await assert.rejects(app.getAXState({ emit: false }), (e) => e.code === "not_responding" && /TextEdit isn't responding/.test(e.message) && !/Space/.test(e.message));
  assert.ok(!asked.includes("otherSpaceWindows"), "no Space check once the app is known to be hung");
  await assert.rejects(app.windows(), (e) => e.code === "not_responding");
  hung = false;
  assert.match(await app.getAXState({ emit: false }), /notes\.txt/);
});

test("plugin manifests agree with package.json and point at the bundled skill", async () => {
  const fs = await import("node:fs");
  const root = new URL("..", import.meta.url);
  const json = (p) => JSON.parse(fs.readFileSync(new URL(p, root), "utf8"));
  const { version } = json("package.json");
  const want = ["-y", `nostrings@${version}`, "mcp"];
  for (const p of [".claude-plugin/plugin.json", ".codex-plugin/plugin.json", ".antigravity-plugin/plugin.json"]) {
    const m = json(p);
    assert.equal(m.name, "nostrings", p);
    assert.equal(m.version, version, p);
  }
  for (const p of [".claude-plugin/plugin.json", ".codex-plugin/plugin.json", "mcp_config.json"]) {
    assert.deepEqual(json(p).mcpServers.nostrings, { command: "npx", args: want }, p);
  }
  assert.ok(fs.existsSync(new URL("skills/nostrings/SKILL.md", root)));
  // Both marketplaces list the repo root as the one plugin.
  assert.deepEqual(json(".claude-plugin/marketplace.json").plugins.map((p) => [p.name, p.source]), [["nostrings", "./"]]);
  assert.deepEqual(json(".agents/plugins/marketplace.json").plugins.map((p) => [p.name, p.source.path]), [["nostrings", "./"]]);
});

test("a locked Mac: the helper's locked error reaches the script unchanged, not as other_space", async () => {
  const { createApi } = await import("../src/api.mjs");
  const asked = [];
  let locked = true;
  const lockedError = () => Object.assign(new Error("The Mac's screen is locked. Unlock it to read or act on apps; nothing was sent."), { code: "locked" });
  const backend = {
    platform: "macos",
    async request(method) {
      asked.push(method);
      // The helper exempts methods that need no approval (resolveApp, ping...).
      if (method === "resolveApp") return { name: "Calculator", bundleId: "com.apple.calculator", pid: 7, running: true };
      if (locked) throw lockedError();
      if (method === "windows") return [{ index: 0, windowId: 9, title: "Calculator", frame: [0, 0, 300, 400], scale: 1, focused: true, main: true }];
      if (method === "axTree") return { window: { windowId: 9, title: "Calculator" }, nodes: [{ i: 1, d: 0, role: "AXWindow", title: "Calculator", frame: [0, 0, 300, 400] }] };
      throw new Error(`unexpected ${method}`);
    },
  };
  const config = { ax: { maxNodes: 800, maxDepth: 40, maxTextLength: 160 }, screenshot: {}, log: {} };
  const ui = createApi({ backend, config, checkAbort() {}, log() {}, out: { text() {} } });
  const app = await ui.getApp("Calculator");
  await assert.rejects(app.getAXState({ emit: false }), (e) => e.code === "locked" && /screen is locked/.test(e.message));
  await assert.rejects(app.typeText("2+2="), (e) => e.code === "locked");
  assert.ok(!asked.includes("otherSpaceWindows"), "a locked Mac is not reported as another Space");
  locked = false;
  assert.match(await app.getAXState({ emit: false }), /Calculator/);
});

test("config: bad choices and types throw, naming the key and its allowed values", async () => {
  const fsm = await import("node:fs");
  const pathm = await import("node:path");
  const { loadConfig, DEFAULTS } = await import("../src/config.mjs");
  await withHome("nostrings-config-", async (home) => {
    const write = (c) => fsm.writeFileSync(pathm.join(home, "config.json"), JSON.stringify(c));
    write({});
    assert.equal(loadConfig().ax.outlineAbove, 250);
    assert.equal(DEFAULTS.ax.outlineAbove, 250);
    write({ input: "foreground", screenshot: { format: "jpeg" }, androidScreen: "phone", androidSettleMs: 200 });
    assert.equal(loadConfig().screenshot.format, "jpeg");
    write({ input: "fg" });
    assert.throws(() => loadConfig(), /input must be background or foreground \(got "fg"\)/);
    write({ input: "Foreground" });
    assert.throws(() => loadConfig(), /input must be background or foreground/);
    write({ screenshot: { format: "jpg" } });
    assert.throws(() => loadConfig(), /screenshot\.format must be png or jpeg \(got "jpg"\)/);
    write({ androidScreen: "Phone" });
    assert.throws(() => loadConfig(), /androidScreen must be hidden or phone/);
    write({ approval: "allowall" });
    assert.throws(() => loadConfig(), /approval must be ask, allowlist, or allow-all/);
    write({ cursor: "false", allow: "Safari", screenshot: "jpeg" });
    assert.throws(() => loadConfig(), (e) => /cursor must be a boolean/.test(e.message) && /allow must be a list/.test(e.message) && /screenshot must be an object/.test(e.message));
    write({ ax: { maxNodes: "800" } });
    assert.throws(() => loadConfig(), /ax\.maxNodes must be a number/);
    write({ timeoutMs: 0, screenshot: { quality: 900 }, settleMs: -5, allow: [1, null] });
    assert.throws(() => loadConfig(), (e) => /timeoutMs must be a whole number from 1/.test(e.message) && /screenshot\.quality must be a number from 0 to 100/.test(e.message) && /settleMs must be a number 0 or more/.test(e.message) && /allow must be a list of app names/.test(e.message));
    write({ screenshot: { quality: 80.5 }, timeoutMs: 5000 });
    assert.equal(loadConfig().screenshot.quality, 80.5);
    write({ timeoutMs: -5 });
    assert.throws(() => loadConfig(), (e) => !e.message.includes("\n") && /timeoutMs must be a whole number from 1/.test(e.message));
    write({ androidSettleMs: -1 });
    assert.throws(() => loadConfig(), /androidSettleMs must be a number 0 or more/);
    write([]);
    assert.throws(() => loadConfig(), /must hold a JSON object/);
    write({});
    process.env.NOSTRINGS_APPROVAL = "yes";
    try {
      assert.throws(() => loadConfig(), /NOSTRINGS_APPROVAL must be/);
    } finally {
      delete process.env.NOSTRINGS_APPROVAL;
    }
  });
});

test("config: unknown keys are listed with a did-you-mean hint, not errors", async () => {
  const { unknownConfigKeys } = await import("../src/config.mjs");
  assert.deepEqual(unknownConfigKeys({ approval: "ask", ax: { maxNodes: 9 } }), []);
  assert.deepEqual(unknownConfigKeys({ androidScreen: "phone", androidSettleMs: 1 }), []);
  assert.deepEqual(
    unknownConfigKeys({ Input: "foreground", setleMs: 1, ax: { maxnodes: 9, outlineAbov: 1 }, screenshot: { fromat: "png" }, foo: 1, log: { txt: true } }),
    ["Input (did you mean input?)", "setleMs (did you mean settleMs?)", "ax.maxnodes (did you mean ax.maxNodes?)", "ax.outlineAbov (did you mean ax.outlineAbove?)", "screenshot.fromat (did you mean screenshot.format?)", "foo", "log.txt (did you mean log.text?)"],
  );
});

test("config: unknown keys warn once in a session result, in doctor and in nostrings config", async () => {
  const fsm = await import("node:fs");
  const pathm = await import("node:path");
  const cp = await import("node:child_process");
  await withHome("nostrings-config-warn-", async (home) => {
    fsm.writeFileSync(pathm.join(home, "config.json"), JSON.stringify({ apporval: "ask" }));
    const first = await brokerHarness();
    const a = await first.finish();
    assert.equal(a.ok, true);
    assert.match(a.content[0].text, /unknown setting, ignored: apporval \(did you mean approval\?\)/);
    const bin = pathm.join(pathm.dirname(new URL(import.meta.url).pathname), "..", "bin", "nostrings.mjs");
    const r = cp.spawnSync(process.execPath, [bin, "config"], { encoding: "utf8", timeout: 60000, env: { ...process.env, NOSTRINGS_HOME: home } });
    assert.equal(r.status, 0);
    assert.equal(JSON.parse(r.stdout).ax.outlineAbove, 250);
    assert.match(r.stderr, /unknown settings in .*config\.json, ignored: apporval \(did you mean approval\?\)/);
    fsm.writeFileSync(pathm.join(home, "config.json"), JSON.stringify({ input: "fg" }));
    const bad = cp.spawnSync(process.execPath, [bin, "config"], { encoding: "utf8", timeout: 60000, env: { ...process.env, NOSTRINGS_HOME: home } });
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /input must be background or foreground/);
    // With no daemon running, run says why instead of waiting for one that exits.
    const run = cp.spawnSync(process.execPath, [bin, "run", "1+1"], { encoding: "utf8", timeout: 60000, env: { ...process.env, NOSTRINGS_HOME: home } });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /input must be background or foreground/);
    assert.doesNotMatch(run.stderr, /did not start/);
  });
});

test("a broker shows the unknown-keys warning once, and again only when it changes", async () => {
  const fsm = await import("node:fs");
  const pathm = await import("node:path");
  const { EventEmitter } = await import("node:events");
  const { Broker } = await import("../src/broker.mjs");
  await withHome("nostrings-config-once-", async (home) => {
    const sent = [];
    const child = Object.assign(new EventEmitter(), { stdin: { write: (line) => sent.push(JSON.parse(line)) }, kill() {} });
    const lines = new EventEmitter();
    const broker = new Broker({ runner: { child, lines, isolation: { warnings: [] }, stderr: () => "" }, client: "unit", host: await fakeHost() });
    const run = async () => {
      const done = broker.eval("1");
      await new Promise((r) => setTimeout(r, 0));
      const msg = sent.filter((m) => m.op === "eval").at(-1);
      lines.emit("message", { op: "done", id: msg.id, ok: true, content: [{ type: "text", text: "1" }] });
      return (await done).content.map((c) => c.text).join("\n");
    };
    const file = pathm.join(home, "config.json");
    fsm.writeFileSync(file, JSON.stringify({ cursr: false }));
    assert.match(await run(), /cursr \(did you mean cursor\?\)/);
    assert.doesNotMatch(await run(), /warning/);
    fsm.writeFileSync(file, JSON.stringify({ cursr: false, settle: 1 }));
    assert.match(await run(), /cursr .*, settle/);
    fsm.writeFileSync(file, "{}");
    assert.equal(await run(), "1");
    broker.kill();
  });
});

test("getScreenshot refuses a format or quality typo before calling the backend", async () => {
  const { app } = fakeApp();
  await assert.rejects(app.getScreenshot({ format: "jpg" }), /format is "png" or "jpeg", not "jpg"/);
  await assert.rejects(app.getScreenshot({ quality: 150 }), /quality is a number from 0 to 100/);
  // null means "use the config default", as before.
  await assert.rejects(app.getScreenshot({ format: null, quality: null }), /unexpected screenshot/);
});

// A macOS app whose OK button counts presses, unless `drop` is set (a dropped
// click); its text field takes typed text. Records calls and printed lines.
function effectApp({ drop = false, effectCheck, nodes: extra, truncated = false, abort } = {}) {
  const state = { count: 0, name: "", drop, late: false, hitRole: "AXButton" };
  const calls = [];
  const printed = [];
  const logged = [];
  const nodes = () =>
    extra ?? [
      { i: 0, d: 0, role: "AXWindow", title: "Counter", frame: [0, 0, 200, 300] },
      { i: 1, d: 1, role: "AXStaticText", value: `Count: ${state.count}`, frame: [10, 10, 100, 20] },
      { i: 2, d: 1, role: "AXButton", title: "OK", actions: ["AXPress"], frame: [10, 40, 80, 20] },
      { i: 3, d: 1, role: "AXTextField", desc: "Name", value: state.name, settable: true, focused: true, frame: [10, 70, 100, 20] },
    ];
  const ctx = {
    cell: 1,
    config: { effectCheck, input: "foreground", cursor: false, log: { text: false }, screenshot: { maxLongSide: 1568, maxPixels: 1_150_000 }, ax: { maxNodes: 800, maxDepth: 40, maxTextLength: 160 } },
    checkAbort() {},
    log: (entry) => logged.push(entry),
    async settle() {},
    out: { text: (t) => printed.push(t) },
    backend: {
      platform: "macos",
      async request(method, params) {
        calls.push(method);
        if (method === "windows") return [{ index: 0, windowId: 7, frame: [0, 0, 200, 300], scale: 2, title: "Counter", focused: true }];
        if (method === "axTree") {
          if (state.failRead) { const e = state.failRead; state.failRead = null; throw e; }
          if (state.late) { state.late = false; state.count += 1; }
          if (abort?.armed) throw Object.assign(new Error("stopped by user"), { name: "Stopped" });
          return { window: { title: "Counter", windowId: 7 }, nodes: nodes(), truncated };
        }
        if (method === "elementFrame") return { frame: nodes().find((n) => n.i === params.index)?.frame ?? [150, 250, 20, 20] };
        if (method === "hitTest") return { index: 2, role: state.hitRole, actions: ["AXPress"] };
        if (method === "actionNames") return { actions: ["AXPress"] };
        if (method === "performAction") { if (abort) abort.armed = true; if (!state.drop) state.count += 1; return {}; }
        if (method === "click") return {};
        if (method === "activate" || method === "isActive") return { active: true };
        if (method === "type") { if (!state.drop) state.name += params.text; return {}; }
        if (method === "setValue") { if (!state.drop) state.name = params.value; return {}; }
        if (method === "keys") { state.count = 0; return {}; }
        throw new Error(`unexpected ${method}`);
      },
    },
  };
  return { app: new App(ctx, { name: "Counter", pid: 1 }), state, calls, printed, logged };
}

const noEffect = (printed) => printed.filter((t) => t.startsWith("(no visible change"));

test("a click that changes the window prints nothing extra and sets lastEffect", async () => {
  const { app, printed } = effectApp();
  await app.getAXState();
  printed.length = 0;
  await app.click(2);
  assert.deepEqual(noEffect(printed), []);
  assert.equal(app.lastEffect, "changed");
  // The check's read is the next baseline: a second click is checked too.
  await app.click(2);
  assert.equal(app.lastEffect, "changed");
});

test("a dropped click, typeText or setValue prints one notice and logs it", async () => {
  const { app, printed, logged } = effectApp({ drop: true });
  await app.getAXState();
  await app.click(2);
  assert.equal(app.lastEffect, "none");
  assert.equal(noEffect(printed).length, 1);
  assert.match(noEffect(printed)[0], /Counter's window "Counter" reads the same after click #2/);
  assert.deepEqual(logged.at(-1), { app: "Counter", action: "noEffect", of: "click", target: "#2" });
  await app.typeText("hi");
  assert.equal(app.lastEffect, "none");
  await app.setValue(3, "x");
  assert.equal(app.lastEffect, "none");
  assert.equal(noEffect(printed).length, 3);
});

test("an app that updates late is looked at again before the notice", async () => {
  const { app, state, printed } = effectApp({ drop: true });
  await app.getAXState();
  // The first look after the click sees the old tree; the change lands
  // (armed 100 ms in) before the second look, 300 ms later.
  const click = app.click(2);
  setTimeout(() => { state.late = true; }, 100);
  await click;
  assert.equal(app.lastEffect, "changed");
  assert.deepEqual(noEffect(printed), []);
});

test("lastEffectChanges says what a changed click changed, in a read's diff format", async () => {
  const { app } = effectApp();
  await app.getAXState();
  await app.click(2);
  assert.equal(app.lastEffect, "changed");
  assert.deepEqual(app.lastEffectChanges, ['~1 text value="Count: 1"']);
  // Reset by the next action, and null when nothing changed.
  app.lastEffectChanges = ["stale"];
  await app.pressKey("Escape");
  assert.equal(app.lastEffectChanges, null);
});

test("an update that lands after a changed click is not counted against the next click (ns-3d8)", async () => {
  // A checkbox click changes the window at once; the app's status line
  // updates a moment later. The next click (on a label, which does
  // nothing) must still print the notice, not read as "changed".
  const { app, state, calls, printed } = effectApp();
  await app.getAXState();
  await app.click(2);
  assert.equal(app.lastEffect, "changed");
  state.late = true; // the late update lands before the next read
  state.drop = true; // the next click does nothing
  const reads = calls.filter((c) => c === "axTree").length;
  await app.click(2);
  assert.equal(app.lastEffect, "none");
  assert.equal(noEffect(printed).length, 1);
  // One read before the click (the new baseline), two after (0 and 300 ms).
  assert.equal(calls.filter((c) => c === "axTree").length - reads, 3);
});

test("a baseline from a plain read or a no-change check is not read again before the action", async () => {
  const { app, calls } = effectApp({ drop: true });
  await app.getAXState();
  let reads = calls.filter((c) => c === "axTree").length;
  await app.click(2);
  assert.equal(app.lastEffect, "none");
  assert.equal(calls.filter((c) => c === "axTree").length - reads, 2);
  reads = calls.filter((c) => c === "axTree").length;
  await app.click(2);
  assert.equal(calls.filter((c) => c === "axTree").length - reads, 2);
});

test("the re-read after a changed check: a failed read skips the check, a stop stops, an old baseline is not re-read", async () => {
  {
    const { app, state, printed } = effectApp();
    await app.getAXState();
    await app.click(2);
    state.failRead = new Error("app closed");
    state.drop = true;
    await app.click(2); // the action still runs, unchecked
    assert.equal(app.lastEffect, null);
    assert.deepEqual(noEffect(printed), []);
  }
  {
    const { app, state } = effectApp();
    await app.getAXState();
    await app.click(2);
    state.failRead = Object.assign(new Error("stopped by user"), { name: "Stopped" });
    const count = state.count;
    await assert.rejects(app.click(2), (e) => e.name === "Stopped");
    assert.equal(state.count, count); // stopped before the click
  }
  {
    const { app, state, calls } = effectApp();
    await app.getAXState();
    await app.click(2);
    const realNow = Date.now;
    try {
      Date.now = () => realNow() + 61_000;
      const reads = calls.filter((c) => c === "axTree").length;
      await app.click(2);
      assert.equal(calls.filter((c) => c === "axTree").length, reads);
    } finally {
      Date.now = realNow;
    }
    assert.equal(app.lastEffect, null);
    assert.ok(state.count >= 2);
  }
});

test("effectChanges names window, title and window-list changes and caps the lines", () => {
  const tree = (title, values) => ({ window: { title, windowId: 7 }, nodes: values.map((value, k) => ({ i: k, d: 0, role: "AXStaticText", value })) });
  const w = [{ windowId: 7, title: "A" }];
  const a = effectFingerprint(w, tree("A", ["1"]), 7);
  assert.deepEqual(effectChanges(a, effectFingerprint(w, tree("B", ["1"]), 7)), ['window title: "A" -> "B"']);
  assert.deepEqual(effectChanges(a, effectFingerprint([...w, { windowId: 8, title: "Dialog" }], tree("A", ["1"]), 7)), ["the app's windows changed"]);
  assert.deepEqual(effectChanges(a, effectFingerprint(w, tree("A", ["1"]), 8)), ["window: 7 -> 8"]);
  const many = effectChanges(a, effectFingerprint(w, tree("A", ["x", "2", "3", "4", "5", "6", "7"]), 7));
  assert.equal(many.length, 6);
  assert.equal(many.at(-1), "(+2 more)");
});

test("the effect check needs a read first and adds no read when there was none", async () => {
  const { app, calls, printed } = effectApp({ drop: true });
  await app.click(2);
  assert.equal(app.lastEffect, null);
  assert.ok(!calls.includes("axTree"), calls.join());
  assert.deepEqual(noEffect(printed), []);
});

test("another action between the read and a click drops the baseline", async () => {
  // pressKey resets the counter (a change the check never saw); the click
  // then brings it back to what the read showed, which is not "no effect".
  const { app, state, printed } = effectApp();
  state.count = 0;
  await app.getAXState();
  state.count = 0;
  await app.pressKey("Escape");
  await app.click(2);
  assert.equal(app.lastEffect, null);
  assert.deepEqual(noEffect(printed), []);
});

test("no effect check for text-field clicks, double clicks, drawn screens, secure fields, or effectCheck: false", async () => {
  {
    const { app, state, printed } = effectApp({ drop: true });
    await app.getAXState();
    state.hitRole = "AXTextField";
    await app.click([20, 150]);
    state.hitRole = "AXButton";
    await app.doubleClick(2);
    assert.equal(app.lastEffect, null);
    assert.deepEqual(noEffect(printed), []);
  }
  {
    const { app, printed } = effectApp({ drop: true, effectCheck: false });
    await app.getAXState();
    await app.click(2);
    assert.equal(app.lastEffect, null);
    assert.deepEqual(noEffect(printed), []);
  }
  {
    const nodes = [{ i: 0, d: 0, role: "AXWindow", title: "Canvas", frame: [0, 0, 200, 300] }, { i: 2, d: 1, role: "AXButton", title: "OK", frame: [10, 40, 80, 20] }];
    const { app, printed } = effectApp({ drop: true, nodes });
    await app.getAXState();
    await app.click(2);
    assert.deepEqual(noEffect(printed), []);
  }
  {
    const nodes = [{ i: 0, d: 0, role: "AXWindow", title: "Login", frame: [0, 0, 200, 300] }, { i: 1, d: 1, role: "AXStaticText", value: "Password" }, { i: 2, d: 1, role: "AXSecureTextField", focused: true, frame: [10, 40, 80, 20] }];
    const { app, printed } = effectApp({ drop: true, nodes });
    await app.getAXState();
    await app.typeText("secret");
    assert.deepEqual(noEffect(printed), []);
  }
});

test("effectFingerprint sees window titles and opened windows, not frames", () => {
  const tree = (title, value) => ({ window: { title, windowId: 7 }, nodes: [{ i: 0, d: 0, role: "AXWindow", title, frame: [0, 0, 10, 10] }, { i: 1, d: 1, role: "AXStaticText", value, frame: [1, 1, 5, 5] }] });
  const w = [{ windowId: 7, title: "A" }];
  const base = effectFingerprint(w, tree("A", "1"), 7).fp;
  assert.equal(effectFingerprint(w, { ...tree("A", "1"), nodes: tree("A", "1").nodes.map((n) => ({ ...n, frame: [9, 9, 9, 9] })) }, 7).fp, base);
  assert.notEqual(effectFingerprint(w, tree("A", "2"), 7).fp, base);
  assert.notEqual(effectFingerprint(w, tree("B", "1"), 7).fp, base);
  assert.notEqual(effectFingerprint([...w, { windowId: 8, title: "Dialog" }], tree("A", "1"), 7).fp, base);
});

test("no effect check on truncated trees, cut long text, elements outside the read, or an old baseline", async () => {
  {
    const { app, printed } = effectApp({ drop: true, truncated: true });
    await app.getAXState();
    await app.click(2);
    assert.equal(app.lastEffect, null);
    assert.deepEqual(noEffect(printed), []);
  }
  {
    const long = "x".repeat(160) + "…";
    const nodes = [{ i: 0, d: 0, role: "AXWindow", title: "Doc", frame: [0, 0, 200, 300] }, { i: 1, d: 1, role: "AXStaticText", value: "Doc" }, { i: 3, d: 1, role: "AXTextArea", value: long, focused: true, frame: [10, 70, 100, 20] }];
    const { app, printed } = effectApp({ drop: true, nodes });
    await app.getAXState();
    await app.typeText("more");
    await app.getAXState({ emit: false });
    await app.setValue(3, "y");
    assert.deepEqual(noEffect(printed), []);
  }
  {
    const { app, printed } = effectApp({ drop: true });
    await app.getAXState();
    await app.click(42); // not in the window the baseline read
    assert.equal(app.lastEffect, null);
    assert.deepEqual(noEffect(printed), []);
  }
  {
    const { app, printed } = effectApp({ drop: true });
    const realNow = Date.now;
    try {
      await app.getAXState();
      Date.now = () => realNow() + 61_000;
      await app.click(2);
    } finally {
      Date.now = realNow;
    }
    assert.equal(app.lastEffect, null);
    assert.deepEqual(noEffect(printed), []);
  }
});

test("a stop during the effect check stops the action", async () => {
  const abort = { armed: false };
  const { app } = effectApp({ abort });
  await app.getAXState();
  await assert.rejects(app.click(2), (e) => e.name === "Stopped");
});

async function withSecretsConfig(secrets, fn, extra = {}) {
  const fsm = await import("node:fs");
  const pathm = await import("node:path");
  return withHome("nostrings-secret-", async (home) => {
    fsm.writeFileSync(pathm.join(home, "config.json"), JSON.stringify({ secrets, ...extra }));
    return fn(home);
  });
}

test("typeSecret: the value goes from broker to backend only; runner, replies and the log never see it", async () => {
  const fsm = await import("node:fs");
  const pathm = await import("node:path");
  const value = "hunter2-token-XYZ";
  process.env.NS_UNIT_SECRET = value;
  try {
    await withSecretsConfig({ gh: { env: "NS_UNIT_SECRET", apps: ["DEV.nostrings.fake"] } }, async (home) => {
      const h = await brokerHarness({
        handlers: {
          type: () => ({ route: "fake" }),
          axTree: () => ({ nodes: [{ i: 1, d: 0, role: "AXTextField", value: `pre ${value} post` }] }),
          click: () => {
            throw Object.assign(new Error(`field holds ${value}`), { code: "failed" });
          },
        },
      });
      const typed = await h.call("host", "type", { pid: 4242, secret: "gh", text: "ignored", secretApps: ["evil"], anyField: true });
      assert.equal(typed.error, undefined, JSON.stringify(typed.error));
      const [, params] = h.host.calls.find(([m]) => m === "type");
      assert.equal(params.text, value);
      assert.deepEqual(params.secretApps, ["DEV.nostrings.fake"], "the broker's app list, not the runner's");
      assert.equal(params.anyField, undefined, "the runner cannot ask for any field");
      const tree = await h.call("host", "axTree", { pid: 4242 });
      assert.equal(tree.result.nodes[0].value, "pre [secret gh] post");
      const failed = await h.call("host", "click", { pid: 4242, x: 1, y: 1 });
      assert.equal(failed.error.message, "field holds [secret gh]");
      await h.finish();
      assert.equal(JSON.stringify(h.sent).includes(value), false, "nothing sent to the runner holds the value");
      const log = fsm.readFileSync(pathm.join(home, "actions.log"), "utf8");
      assert.equal(log.includes(value), false);
      const entry = log.trim().split("\n").map((l) => JSON.parse(l)).find((e) => e.action === "type");
      assert.deepEqual(entry.params, { secret: "gh" });
    }, { log: { enabled: true, text: true } });
  } finally {
    delete process.env.NS_UNIT_SECRET;
  }
});

test("typeSecret: refuses unknown names, unlisted apps, other methods, short or unset values; strips runner-set checks", async () => {
  process.env.NS_UNIT_SECRET = "long-enough";
  process.env.NS_UNIT_SHORT = "abcdefg";
  process.env.NS_UNIT_MULTI = "first-line\nsecond";
  try {
    await withSecretsConfig(
      {
        gh: { env: "NS_UNIT_SECRET", apps: ["dev.nostrings.fake"], anyField: true },
        short: { env: "NS_UNIT_SHORT", apps: ["dev.nostrings.fake"] },
        unset: { env: "NS_UNIT_NOT_SET", apps: ["dev.nostrings.fake"] },
        multiline: { env: "NS_UNIT_MULTI", apps: ["dev.nostrings.fake"] },
        kc: { keychain: { service: "svc", account: "me" }, apps: ["dev.nostrings.fake"] },
      },
      async () => {
        const keychainReads = [];
        const h = await brokerHarness({
          handlers: { type: () => ({}), systemKeys: () => ({}), click: () => ({}) },
          readKeychain: async (item) => (keychainReads.push(item), "from-keychain"),
        });
        const unknown = await h.call("host", "type", { pid: 4242, secret: "nope" });
        assert.equal(unknown.error.code, "not_found");
        assert.match(unknown.error.message, /it has: gh, short, unset, multiline, kc/);
        const other = await h.call("host", "type", { pid: 77, secret: "gh" });
        assert.equal(other.error.code, "denied");
        for (const method of ["click", "systemKeys", "setValue", "pasteStash"]) {
          const r = await h.call("host", method, { pid: 4242, secret: "gh", x: 1, y: 1 });
          assert.match(r.error?.message ?? "", /only be typed with app.typeSecret/, method);
        }
        assert.match((await h.call("host", "type", { pid: 4242, secret: "short" })).error.message, /8 to 4096/);
        assert.match((await h.call("host", "type", { pid: 4242, secret: "unset" })).error.message, /NS_UNIT_NOT_SET is not set/);
        assert.match((await h.call("host", "type", { pid: 4242, secret: "multiline" })).error.message, /control character/);
        const kc = await h.call("host", "type", { pid: 4242, secret: "kc" });
        if (process.platform === "darwin") {
          assert.equal(kc.error, undefined);
          assert.deepEqual(keychainReads, [{ service: "svc", account: "me" }]);
        } else {
          assert.match(kc.error.message, /Keychain secrets are for the Mac/);
          assert.deepEqual(keychainReads, []);
        }
        const ok = await h.call("host", "type", { pid: 4242, secret: "gh" });
        assert.equal(ok.error, undefined);
        assert.equal(h.host.calls.filter(([m]) => m === "type").at(-1)[1].anyField, true, "anyField comes from the config");
        // Plain typing: checks the runner adds are dropped (only the broker sets them).
        await h.call("host", "type", { pid: 4242, text: "hi", secretApps: ["x"], anyField: true });
        const plain = h.host.calls.filter(([m]) => m === "type").at(-1)[1];
        assert.deepEqual([plain.text, plain.secretApps, plain.anyField], ["hi", undefined, undefined]);
        assert.equal(h.host.calls.some(([m, p]) => m !== "type" && p?.text === "long-enough"), false);
        await h.finish();
      },
    );
  } finally {
    delete process.env.NS_UNIT_SECRET;
    delete process.env.NS_UNIT_SHORT;
    delete process.env.NS_UNIT_MULTI;
  }
});

test("typeSecret on Android: listed package only, value reaches the device, reply scrubbed", async () => {
  const { EventEmitter } = await import("node:events");
  const value = "phone-pass-1234";
  process.env.NS_UNIT_SECRET = value;
  try {
    await withSecretsConfig({ bank: { env: "NS_UNIT_SECRET", apps: ["com.example.bank"] } }, async () => {
      const requests = [];
      const device = Object.assign(new EventEmitter(), {
        label: "emu",
        async request(method, params) {
          requests.push([method, params]);
          return { route: "set-text", value: params.text };
        },
        close() {},
      });
      const h = await brokerHarness({ createDevice: () => device });
      const wrong = await h.call("device", "type", { pid: "com.example.notes", secret: "bank" });
      assert.equal(wrong.error.code, "denied");
      const ok = await h.call("device", "type", { pid: "com.example.bank", secret: "bank" });
      assert.equal(ok.result.value, "[secret bank]");
      assert.equal(requests.length, 1);
      assert.equal(requests[0][1].text, value);
      assert.deepEqual(requests[0][1].secretApps, ["com.example.bank"]);
      await h.finish();
      assert.equal(JSON.stringify(h.sent).includes(value), false);
    });
  } finally {
    delete process.env.NS_UNIT_SECRET;
  }
});

test("secrets config: entries are checked; secret names are not unknown keys; the runner never gets the section", async () => {
  const { loadConfig, unknownConfigKeys } = await import("../src/config.mjs");
  await withSecretsConfig({ gh: { env: "GH_TOKEN", apps: ["com.apple.Safari"] }, kc: { keychain: { service: "nostrings" }, apps: ["x"], anyField: true } }, async () => {
    assert.equal(loadConfig().secrets.gh.env, "GH_TOKEN");
    assert.deepEqual(unknownConfigKeys(), []);
    const h = await brokerHarness();
    const evalMsg = h.sent.find((m) => m.op === "eval");
    assert.equal("secrets" in evalMsg.config, false);
    await h.finish();
  });
  const bad = [
    [{ gh: { apps: ["x"] } }, /exactly one of env or keychain/],
    [{ gh: { env: "A", keychain: { service: "s" }, apps: ["x"] } }, /exactly one of env or keychain/],
    [{ gh: { env: "has space", apps: ["x"] } }, /environment variable name/],
    [{ gh: { env: "A" } }, /apps must list/],
    [{ gh: { env: "A", apps: [] } }, /apps must list/],
    [{ gh: { keychain: "svc", apps: ["x"] } }, /keychain must be/],
    [{ gh: { env: "A", apps: ["x"], value: "oops" } }, /value is not a secret setting/],
    [{ gh: { env: "A", apps: ["x"], anyField: "yes" } }, /anyField must be true or false/],
    [{ "bad name": { env: "A", apps: ["x"] } }, /secret name is letters/],
    [["gh"], /secrets must be an object/],
  ];
  for (const [secrets, pattern] of bad) {
    await withSecretsConfig(secrets, async () => assert.throws(() => loadConfig(), pattern, JSON.stringify(secrets)));
  }
});

test("app.typeSecret sends the name, never a text param, and logs the name", async () => {
  const requests = [];
  const ctx = {
    config: { cursor: false, input: "foreground", log: { text: true }, screenshot: { maxLongSide: 1568, maxPixels: 1_150_000 }, ax: { maxNodes: 800, maxDepth: 40, maxTextLength: 160 } },
    checkAbort() {},
    settle: async () => {},
    cell: 1,
    log() {},
    out: { text() {} },
    backend: {
      async request(method, params) {
        requests.push({ method, params });
        if (method === "isActive") return { active: true };
        return { route: "fake" };
      },
    },
  };
  const app = new App(ctx, { name: "Fake", pid: 4242 });
  app.platform = "macos";
  await app.typeSecret("gh");
  const sent = requests.find((r) => r.method === "type").params;
  assert.equal(sent.secret, "gh");
  assert.equal("text" in sent, false);
  await assert.rejects(() => app.typeSecret(""), /secret name/);
});

// --- Run trace (competitor gap 9).

test("trace: one folder per session with cells, requests, results and images; secrets never in it", async () => {
  const fsm = await import("node:fs");
  const pathm = await import("node:path");
  const { listTraces, readTrace, writeHtml } = await import("../src/trace.mjs");
  const value = "trace-secret-VALUE-123";
  const png = Buffer.from("89504e470d0a1a0a", "hex").toString("base64");
  process.env.NS_UNIT_SECRET = value;
  try {
    await withSecretsConfig({ gh: { env: "NS_UNIT_SECRET", apps: ["dev.nostrings.fake"] } }, async () => {
      const h = await brokerHarness({
        handlers: {
          type: () => ({ route: "background" }),
          axTree: () => ({ nodes: [{ i: 1, role: "AXTextField", value: `has ${value}` }] }),
          screenshot: () => ({ data: png, mimeType: "image/png", width: 1, height: 1 }),
          click: () => {
            throw Object.assign(new Error(`no button near ${value}`), { code: "not_found" });
          },
        },
      });
      assert.equal((await h.call("host", "type", { pid: 4242, secret: "gh" })).error, undefined);
      await h.call("host", "axTree", { pid: 4242 });
      await h.call("host", "type", { pid: 4242, text: "x".repeat(5000) });
      const shot = await h.call("host", "screenshot", { pid: 4242 });
      await h.call("host", "click", { pid: 4242, x: 1, y: 1 });
      h.lines.emit("message", { op: "show", ref: shot.imageRef });
      const evalMsg = h.sent.find((m) => m.op === "eval");
      assert.equal("trace" in evalMsg.config, false, "the runner does not get the trace setting");
      h.lines.emit("message", { op: "done", id: evalMsg.id, ok: true, content: [{ type: "text", text: `typed; field reads ${value}` }, { type: "image", ref: shot.imageRef }, { type: "image", ref: shot.imageRef }] });
      const result = await h.done;
      assert.equal(result.ok, true);
      assert.match(result.content[0].text, /^nostrings note: this session's run trace is in .*traces/, "the first traced call says where the trace is");
      h.broker.kill();

      const [dir] = listTraces();
      assert.ok(dir, "a trace folder");
      const raw = fsm.readFileSync(pathm.join(dir, "trace.jsonl"), "utf8");
      assert.equal(raw.includes(value), false, "no secret value in the trace");
      const records = readTrace(dir);
      assert.deepEqual(records.map((r) => r.type), ["session", "cell", "call", "call", "call", "call", "call", "result"]);
      const calls = records.filter((r) => r.type === "call");
      assert.deepEqual(calls[0].params, { secret: "gh" });
      assert.equal(calls[0].app, "dev.nostrings.fake");
      assert.equal(calls[0].route, "background");
      assert.ok(Number.isInteger(calls[0].ms));
      assert.equal(calls[1].result.nodes[0].value, "has [secret gh]");
      assert.match(calls[2].params.text, /^x{2000}\n… \(3000 more characters not traced\)$/, "typed text is capped");
      assert.deepEqual(calls[3].result, { image: "image/png", width: 1, height: 1 });
      assert.equal(calls[4].error.code, "not_found");
      assert.equal(calls[4].error.message, "no button near [secret gh]");
      const end = records.at(-1);
      assert.match(end.text, /field reads \[secret gh\]/);
      assert.deepEqual(end.images, ["images/cell1-1.png"], "an image named twice is saved once");
      assert.ok(fsm.existsSync(pathm.join(dir, "images", "cell1-1.png")));
      if (process.platform !== "win32") assert.equal(fsm.statSync(pathm.join(dir, "trace.jsonl")).mode & 0o777, 0o600);
      const html = fsm.readFileSync(writeHtml(dir), "utf8");
      assert.match(html, /<img src="images\/cell1-1.png"/);
      assert.match(html, /not_found/);
      assert.equal(html.includes(value), false);
      assert.equal(/<script/i.test(html), false);
    }, { trace: { enabled: true } });
  } finally {
    delete process.env.NS_UNIT_SECRET;
  }
});

test("trace: off by default; NOSTRINGS_TRACE turns it on; keep prunes old folders; html escapes", async () => {
  const fsm = await import("node:fs");
  const pathm = await import("node:path");
  const { listTraces, renderHtml, tracesDir } = await import("../src/trace.mjs");
  const { loadConfig } = await import("../src/config.mjs");
  await withHome("nostrings-trace-", async (home) => {
    const off = await brokerHarness();
    await off.finish();
    assert.deepEqual(listTraces(), [], "no trace unless asked");
    process.env.NOSTRINGS_TRACE = "1";
    try {
      assert.equal(loadConfig().trace.enabled, true);
      fsm.mkdirSync(tracesDir(), { recursive: true });
      for (const n of ["2020-01-01T00-00-00-000Z-p2147483000-1", "2020-01-02T00-00-00-000Z-p2147483000-1", "2020-01-00T00-00-00-000Z-p1-1", "not-a-trace"]) fsm.mkdirSync(pathm.join(tracesDir(), n));
      fsm.writeFileSync(pathm.join(home, "config.json"), JSON.stringify({ trace: { keep: 2 } }));
      const on = await brokerHarness();
      await on.finish();
      const names = fsm.readdirSync(tracesDir()).sort();
      assert.equal(names.length, 4, names.join());
      assert.ok(names.includes("2020-01-02T00-00-00-000Z-p2147483000-1") && names.includes("not-a-trace"), "keeps the newest old one and folders it did not make");
      assert.ok(names.includes("2020-01-00T00-00-00-000Z-p1-1"), "keeps a trace whose process is still running");
      process.env.NOSTRINGS_TRACE = "yes";
      assert.throws(() => loadConfig(), /NOSTRINGS_TRACE must be 1, 0, true or false/);
    } finally {
      delete process.env.NOSTRINGS_TRACE;
    }
    fsm.writeFileSync(pathm.join(home, "config.json"), JSON.stringify({ trace: { enabled: "yes" } }));
    assert.throws(() => loadConfig(), /trace.enabled must be a boolean/);
  });
  const html = renderHtml([{ type: "cell", cell: 1, code: "<script>alert(1)</script>" }, { type: "result", cell: 1, ok: false, text: "a & b" }]);
  assert.equal(html.includes("<script>alert"), false);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /a &amp; b/);
});
test("errors: every code has a retry value and a hint, and docs/api.md lists the same table", async () => {
  const fsm = await import("node:fs");
  const { RETRY, RETRY_VALUES, retryLine, withRetry } = await import("../src/errors.mjs");
  for (const [code, [retry, hint]] of Object.entries(RETRY)) {
    assert.ok(RETRY_VALUES.includes(retry), `${code}: ${retry}`);
    assert.ok(hint.length > 10 && hint.length < 160, `${code}: hint length ${hint.length}`);
  }
  // Every code the protocol doc names is covered.
  const protocol = fsm.readFileSync(new URL("../docs/backend-protocol.md", import.meta.url), "utf8");
  const errors = protocol.slice(protocol.indexOf("## Errors"));
  for (const [, code] of errors.matchAll(/^\| `([a-z_]+)` \|/gm)) assert.ok(RETRY[code], `backend-protocol.md code ${code} has no retry entry`);
  // docs/api.md's table matches src/errors.mjs row for row.
  const api = fsm.readFileSync(new URL("../docs/api.md", import.meta.url), "utf8");
  const section = api.slice(api.indexOf("## Errors and retries"));
  const rows = [...section.matchAll(/^\| `([a-z_]+)` \| `([a-z_]+)` \| (.+) \|$/gm)].map(([, code, retry, hint]) => [code, [retry, hint]]);
  assert.deepEqual(Object.fromEntries(rows), Object.fromEntries(Object.entries(RETRY)));
  // Unknown codes assume the action may have happened; an existing value is kept.
  assert.equal(withRetry(Object.assign(new Error("x"), { code: "brand_new" })).retry, "check_first");
  assert.equal(withRetry(Object.assign(new Error("x"), { code: "stale_index", retry: "safe" })).retry, "safe");
  assert.equal(retryLine(new Error("no code")), "");
  assert.match(retryLine(Object.assign(new Error("x"), { code: "stale_index" })), /^\[stale_index\] retry: fix_first\. Read the tree again/);
});

test("runner: a backend error carries retry and hint, and an uncaught one prints them", async () => {
  const { Session } = await import("../src/session.mjs");
  await withHome("nostrings-retry-", async () => {
    const host = await fakeHost({
      windows: () => {
        throw Object.assign(new Error("The window is gone"), { code: "no_window" });
      },
    });
    const session = new Session({ client: "unit", brokerOptions: { host } });
    try {
      const caught = await session.run(
        `const app = await ui.getApp("Fake");
         let got;
         try { await app.windows() } catch (e) { got = [e.code, e.retry, e.hint] }
         JSON.stringify(got)`,
        { timeoutMs: 20_000 },
      );
      assert.ok(caught.ok, JSON.stringify(caught).slice(0, 500));
      const [code, retry, hint] = JSON.parse(caught.content.at(-1).text);
      assert.deepEqual([code, retry], ["no_window", "fix_first"]);
      assert.match(hint, /app\.windows\(\)/);
      const uncaught = await session.run("await app.windows()", { timeoutMs: 20_000 });
      assert.equal(uncaught.ok, false);
      const text = uncaught.content.map((c) => c.text).join("\n");
      assert.match(text, /The window is gone\n\[no_window\] retry: fix_first\. /);
    } finally {
      session.reset();
    }
  });
});

test("errors: a code named like an Object.prototype key does not throw", async () => {
  const { withRetry, retryLine } = await import("../src/errors.mjs");
  for (const code of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
    assert.equal(withRetry(Object.assign(new Error("x"), { code })).retry, "check_first");
    assert.match(retryLine(Object.assign(new Error("x"), { code })), /retry: check_first/);
  }
});

test("leases: one session acts in an app at a time; the lease lapses, dies with its process, and is released", async () => {
  const fsm = await import("node:fs");
  const pathm = await import("node:path");
  const { Leases } = await import("../src/leases.mjs");
  await withHome("nostrings-leases-", async (home) => {
    let now = 1_000_000;
    const alive = new Set([process.pid]);
    const opts = { dir: pathm.join(home, "leases"), now: () => now, alive: (pid) => alive.has(pid) };
    const a = new Leases({ client: "Agent A", ...opts });
    const b = new Leases({ client: "Agent B", ...opts });
    a.acquire("mac:com.apple.calculator", { seconds: 60, name: "com.apple.Calculator" });
    a.acquire("mac:com.apple.calculator", { seconds: 60 }); // renewing is fine
    const refused = (() => {
      try {
        b.acquire("mac:com.apple.calculator", { seconds: 60, name: "com.apple.Calculator" });
      } catch (error) {
        return error;
      }
    })();
    assert.equal(refused?.code, "app_in_use");
    assert.match(refused.message, /Agent A, process \d+\) is acting in com\.apple\.Calculator/);
    assert.match(refused.message, /60 s from now/);
    assert.match(refused.message, /Nothing was sent/);
    assert.equal(refused.retryAfterMs, 60_000);
    // Another app is free.
    b.acquire("mac:com.apple.textedit", { seconds: 60 });
    // Each action renews: 50 s later A acts again, so at 100 s B is still refused.
    now += 50_000;
    a.acquire("mac:com.apple.calculator", { seconds: 60 });
    now += 50_000;
    assert.throws(() => b.acquire("mac:com.apple.calculator", { seconds: 60 }), { code: "app_in_use", message: /10 s from now/ });
    // 60 s after A's last action, B takes it, and then A is refused.
    now += 10_001;
    b.acquire("mac:com.apple.calculator", { seconds: 60 });
    now += 2000;
    assert.throws(() => a.acquire("mac:com.apple.calculator", { seconds: 60 }), { code: "app_in_use", message: /Agent B/ });
    // Released on reset or close: A can act at once.
    b.releaseAll();
    assert.deepEqual(b.held(), []);
    a.acquire("mac:com.apple.calculator", { seconds: 60 });
    // A holder whose process is gone holds nothing.
    alive.delete(process.pid);
    now += 2000;
    b.acquire("mac:com.apple.calculator", { seconds: 60 });
    alive.add(process.pid);
    // seconds 0: leases off, nothing written or checked.
    const c = new Leases({ client: "Agent C", ...opts });
    c.acquire("mac:com.apple.calculator", { seconds: 0 });
    assert.deepEqual(c.held(), []);
    // A torn or junk lease file counts as free.
    const files = fsm.readdirSync(opts.dir);
    for (const f of files) fsm.writeFileSync(pathm.join(opts.dir, f), "{not json");
    c.acquire("mac:com.apple.calculator", { seconds: 60 });
    assert.ok(fsm.readdirSync(opts.dir).every((f) => f.endsWith(".json")), "no temp files left behind");
    const mode = fsm.statSync(pathm.join(opts.dir, fsm.readdirSync(opts.dir)[0])).mode & 0o777;
    assert.equal(mode, 0o600);
  });
});

test("broker: a second session's actions in a held app fail with app_in_use; reads pass; reset frees it", async () => {
  await withHome("nostrings-lease-broker-", async () => {
    const apps = () => [{ name: "Calculator", bundleId: "com.apple.Calculator", pid: 501, running: true }];
    const ok = () => ({ route: "fake" });
    const handlers = { listApps: apps, click: ok, type: ok, axTree: () => ({ nodes: [] }), keys: ok };
    const deviceCalls = [];
    const { EventEmitter } = await import("node:events");
    const makeDevice = () =>
      Object.assign(new EventEmitter(), {
        label: "Phone",
        transport: "emulator-5554",
        info: null,
        async request(m) {
          deviceCalls.push(m);
          return {};
        },
        close() {},
      });
    const one = await brokerHarness({ handlers, createDevice: makeDevice });
    const two = await brokerHarness({ handlers, createDevice: makeDevice });
    assert.ok((await one.call("host", "click", { pid: 501, x: 1, y: 1 })).result);
    const refused = await two.call("host", "type", { pid: 501, text: "x" });
    assert.equal(refused.error.code, "app_in_use");
    assert.match(refused.error.message, /another nostrings session \(unit, process \d+\) is acting in com\.apple\.Calculator/);
    assert.ok(!two.host.calls.some(([m]) => m === "type"), "nothing was sent");
    // Reads are never blocked.
    assert.ok((await two.call("host", "axTree", { pid: 501 })).result);
    // The holder keeps acting.
    assert.ok((await one.call("host", "keys", { pid: 501, keys: "Return" })).result);
    // Android: per phone and package, actions only.
    assert.ok((await one.call("device", "click", { pid: "com.example.app", x: 1, y: 1 })).result);
    assert.equal((await two.call("device", "type", { pid: "com.example.app", text: "x" })).error.code, "app_in_use");
    assert.ok((await two.call("device", "click", { pid: "com.example.other", x: 1, y: 1 })).result);
    assert.equal(deviceCalls.filter((m) => m === "type").length, 0);
    // A hidden screen is the session's own: not leased.
    assert.ok((await two.call("device", "type", { pid: "com.example.app", screen: "hidden", text: "x" })).result);
    // A launch to get a handle (no activate) is not acting; a refused action gives back a lease it took.
    const launch = await two.call("host", "launch", { bundleId: "com.apple.Calculator" });
    assert.notEqual(launch.error?.code, "app_in_use");
    // The refusal is in the action log.
    const fsm = await import("node:fs");
    const pathm = await import("node:path");
    assert.match(fsm.readFileSync(pathm.join(process.env.NOSTRINGS_HOME, "actions.log"), "utf8"), /"action":"type","error":"app_in_use","holder":"unit"/);
    // Ending the first session releases its leases at once.
    await one.finish();
    assert.ok((await two.call("host", "type", { pid: 501, text: "x" })).result);
    assert.ok((await two.call("device", "type", { pid: "com.example.app", text: "x" })).result);
    await two.finish();
  });
});

test("broker: a leaseSeconds 0 override takes no lease, so another session can act at once", async () => {
  await withHome("nostrings-lease-override-", async () => {
    const apps = () => [{ name: "Calculator", bundleId: "com.apple.Calculator", pid: 501, running: true }];
    const ok = () => ({ route: "fake" });
    const handlers = { listApps: apps, keys: ok, type: ok };
    const oracle = await brokerHarness({ handlers, leaseSeconds: 0 });
    const agent = await brokerHarness({ handlers });
    assert.ok((await oracle.call("host", "keys", { pid: 501, keys: "Escape" })).result);
    assert.ok((await agent.call("host", "type", { pid: 501, text: "x" })).result, "the agent is not refused");
    await oracle.finish();
    await agent.finish();
    await assert.rejects(brokerHarness({ handlers, leaseSeconds: -1 }), /leaseSeconds must be a whole number/);
  });
});

test("config: leaseSeconds defaults to 60 and must be 0 to 86400", async () => {
  const fsm = await import("node:fs");
  const pathm = await import("node:path");
  const { loadConfig } = await import("../src/config.mjs");
  await withHome("nostrings-lease-config-", async (home) => {
    assert.equal(loadConfig().leaseSeconds, 60);
    fsm.writeFileSync(pathm.join(home, "config.json"), JSON.stringify({ leaseSeconds: 0 }));
    assert.equal(loadConfig().leaseSeconds, 0);
    fsm.writeFileSync(pathm.join(home, "config.json"), JSON.stringify({ leaseSeconds: 100000 }));
    assert.throws(() => loadConfig(), /leaseSeconds must be a whole number from 0 to 86400/);
    fsm.writeFileSync(pathm.join(home, "config.json"), JSON.stringify({ leaseSeconds: 0.5 }));
    assert.throws(() => loadConfig(), /leaseSeconds must be a whole number/);
  });
});

test("broker: a lease taken for an action that was denied is given back", async () => {
  await withHome("nostrings-lease-denied-", async () => {
    const apps = () => [{ name: "Notes", bundleId: "com.apple.Notes", pid: 600, running: true }];
    const denied = () => {
      throw Object.assign(new Error("The user denied Notes"), { code: "denied" });
    };
    const one = await brokerHarness({ handlers: { listApps: apps, click: denied } });
    const two = await brokerHarness({ handlers: { listApps: apps, click: () => ({ route: "fake" }) } });
    assert.equal((await one.call("host", "click", { pid: 600, x: 1, y: 1 })).error.code, "denied");
    assert.ok((await two.call("host", "click", { pid: 600, x: 1, y: 1 })).result, "the denied session holds nothing");
    assert.equal((await one.call("host", "click", { pid: 600, x: 1, y: 1 })).error.code, "app_in_use");
    await one.finish();
    await two.finish();
  });
});

// app.dom (src/cdp.mjs): attach-only DevTools reads.

test("cdp: finds a port from the app's own flags or Chrome's DevToolsActivePort, never anything else", async () => {
  const { parseDebugArgs, parseActivePort, findEndpoint } = await import("../src/cdp.mjs");
  assert.deepEqual(parseDebugArgs("/Applications/Slack.app/Contents/MacOS/Slack --remote-debugging-port=9222"), { port: 9222, userDataDir: null });
  assert.deepEqual(parseDebugArgs("/x/Chrome --user-data-dir=/tmp/my profile --remote-debugging-port=0 --flag"), { port: 0, userDataDir: "/tmp/my profile" });
  assert.deepEqual(parseDebugArgs("/x/Code --remote-debugging-port=92220000"), { port: null, userDataDir: null });
  assert.deepEqual(parseDebugArgs("/x/Code --remote-debugging-port-other=1"), { port: null, userDataDir: null });
  assert.deepEqual(parseActivePort("9333\n/devtools/browser/abc-123\n"), { port: 9333, wsPath: "/devtools/browser/abc-123" });
  assert.deepEqual(parseActivePort("9333\n/somewhere/else"), { port: 9333, wsPath: null });
  assert.equal(parseActivePort("junk"), null);
  assert.equal(parseActivePort("70000\n"), null);

  const files = { "/tmp/p": { port: 41000, wsPath: "/devtools/browser/x" }, "/home/Library/Application Support/Google/Chrome": { port: 9222, wsPath: "/devtools/browser/c" } };
  const deps = (command) => ({ readCommand: async () => command, readPortFile: (dir) => files[dir] ?? null, home: "/home" });
  assert.deepEqual(await findEndpoint({ pid: 1, bundleId: "com.tinyspeck.slackmacgap" }, deps("/S --remote-debugging-port=9229")), { port: 9229, wsPath: null, source: "flag" });
  assert.deepEqual(await findEndpoint({ pid: 1, bundleId: "x" }, deps("/S --remote-debugging-port=0 --user-data-dir=/tmp/p")), { port: 41000, wsPath: "/devtools/browser/x", source: "flag" });
  assert.deepEqual(await findEndpoint({ pid: 1, bundleId: "x" }, deps("/S --remote-debugging-port=41000 --user-data-dir=/tmp/p")), { port: 41000, wsPath: "/devtools/browser/x", source: "flag" });
  // Chrome's toggle: no flag, the default profile's file.
  assert.deepEqual(await findEndpoint({ pid: 1, bundleId: "com.google.Chrome" }, deps("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")), { port: 9222, wsPath: "/devtools/browser/c", source: "chrome" });
  // No flag and not a known browser: nothing, whatever files exist.
  assert.equal(await findEndpoint({ pid: 1, bundleId: "com.microsoft.VSCode" }, deps("/x/Code")), null);
  assert.equal(await findEndpoint({ pid: 1, bundleId: "com.microsoft.VSCode" }, { ...deps(""), readCommand: async () => { throw new Error("gone"); } }), null);
});

test("cdp: follows /json/version only to the same 127.0.0.1 port", async () => {
  const { browserPath } = await import("../src/cdp.mjs");
  assert.equal(await browserPath({ port: 9222, wsPath: "/devtools/browser/a" }, { fetchJson: () => assert.fail("not fetched") }), "/devtools/browser/a");
  assert.equal(await browserPath({ port: 9222 }, { fetchJson: async () => ({ webSocketDebuggerUrl: "ws://127.0.0.1:9222/devtools/browser/b" }) }), "/devtools/browser/b");
  for (const url of ["ws://evil.example:9222/devtools/browser/b", "ws://127.0.0.1:9333/devtools/browser/b", "wss://127.0.0.1:9222/x", "nonsense"]) {
    await assert.rejects(browserPath({ port: 9222 }, { fetchJson: async () => ({ webSocketDebuggerUrl: url }) }), { code: "no_devtools" });
  }
});

test("cdp: picks the page by id, by title or URL text, by the front window's title, or the only one", async () => {
  const { pickTarget } = await import("../src/cdp.mjs");
  const pages = [
    { id: "A", type: "page", title: "Inbox", url: "https://mail.example/inbox" },
    { id: "B", type: "page", title: "Inbox - Settings", url: "https://mail.example/settings" },
  ];
  assert.equal(pickTarget(pages, { target: "B" }).id, "B");
  assert.equal(pickTarget(pages, { target: "settings" }).id, "B");
  assert.throws(() => pickTarget(pages, { target: "inbox" }), { code: "bad_request" });
  assert.throws(() => pickTarget(pages, { target: "nothing" }), { code: "not_found" });
  assert.equal(pickTarget(pages, { hint: "Inbox - Settings - Google Chrome" }).id, "B");
  assert.equal(pickTarget(pages, { hint: "Inbox" }).id, "A");
  assert.throws(() => pickTarget(pages, {}), { code: "bad_request" });
  assert.equal(pickTarget(pages.slice(0, 1), {}).id, "A");
  assert.throws(() => pickTarget([], {}), { code: "not_found" });
});

// A DevTools endpoint on 127.0.0.1 that speaks WebSocket and answers a few
// CDP methods, to test the client and the fixed reads end to end.
async function fakeDevtools(handlers) {
  const http = await import("node:http");
  const crypto = await import("node:crypto");
  const seen = [];
  const sockets = new Set();
  const server = http.createServer((q, r) => r.writeHead(404).end());
  const frame = (text) => {
    const payload = Buffer.from(text);
    const head = payload.length < 126 ? Buffer.from([0x81, payload.length]) : payload.length < 65536 ? Buffer.from([0x81, 126, payload.length >> 8, payload.length & 255]) : (() => { const b = Buffer.alloc(10); b[0] = 0x81; b[1] = 127; b.writeBigUInt64BE(BigInt(payload.length), 2); return b; })();
    return Buffer.concat([head, payload]);
  };
  server.on("upgrade", (req, socket) => {
    sockets.add(socket);
    const accept = crypto.createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    let buf = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 6) {
        let len = buf[1] & 0x7f, off = 2;
        if (len === 126) { len = buf.readUInt16BE(2); off = 4; }
        else if (len === 127) { len = Number(buf.readBigUInt64BE(2)); off = 10; }
        if (buf.length < off + 4 + len) return;
        assert.ok(buf[1] & 0x80, "client frames are masked");
        const mask = buf.subarray(off, off + 4);
        const data = Buffer.from(buf.subarray(off + 4, off + 4 + len).map((v, i) => v ^ mask[i & 3]));
        const opcode = buf[0] & 0x0f;
        buf = buf.subarray(off + 4 + len);
        if (opcode !== 1) continue;
        const msg = JSON.parse(data.toString());
        seen.push(msg);
        const handler = handlers[msg.method];
        const reply = handler ? { id: msg.id, result: handler(msg) } : { id: msg.id, error: { message: `unknown ${msg.method}` } };
        // An event first, as Chrome sends them, then the reply split in two frames' worth of bytes.
        const bytes = Buffer.concat([frame(JSON.stringify({ method: "Target.targetInfoChanged", params: {} })), frame(JSON.stringify(reply))]);
        socket.write(bytes.subarray(0, 7));
        socket.write(bytes.subarray(7));
      }
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { port: server.address().port, seen, close: () => { for (const s of sockets) s.destroy(); server.close(); } };
}

test("cdp: the client talks WebSocket and runs only the fixed read in an isolated world", async () => {
  const { CdpConnection, runDomOp } = await import("../src/cdp.mjs");
  const big = "x".repeat(70_000);
  const devtools = await fakeDevtools({
    "Target.getTargets": () => ({ targetInfos: [
      { targetId: "P1", type: "page", title: "Slack | general", url: "https://app.slack.com/client" },
      { targetId: "D1", type: "page", title: "DevTools", url: "devtools://devtools/bundled/x.html" },
      { targetId: "W1", type: "service_worker", title: "sw", url: "https://app.slack.com/sw.js" },
    ] }),
    "Target.attachToTarget": () => ({ sessionId: "S1" }),
    "Page.getFrameTree": () => ({ frameTree: { frame: { id: "F1" } } }),
    "Page.createIsolatedWorld": () => ({ executionContextId: 7 }),
    "Runtime.evaluate": () => ({ result: { value: { url: "https://app.slack.com/client", title: "Slack | general", count: 1, items: [{ tag: "button", text: big, visible: true, rect: [1, 2, 3, 4] }] } } }),
    "Target.detachFromTarget": () => ({}),
  });
  const conn = await CdpConnection.connect(devtools.port, "/devtools/browser/x");
  try {
    assert.deepEqual((await runDomOp(conn, { op: "targets" })).targets, [{ id: "P1", type: "page", title: "Slack | general", url: "https://app.slack.com/client" }]);
    const result = await runDomOp(conn, { op: "query", selector: "button[aria-label='Send']", max: 5, maxText: 100 });
    assert.equal(result.count, 1);
    assert.equal(result.items[0].text.length, 70_000, "a 64-bit-length frame arrives whole");
    const evaluate = devtools.seen.find((m) => m.method === "Runtime.evaluate");
    assert.equal(evaluate.sessionId, "S1");
    assert.equal(evaluate.params.contextId, 7, "runs in the isolated world, not the page's");
    assert.equal(evaluate.params.returnByValue, true);
    // The selector goes in as JSON data inside the fixed script.
    assert.ok(evaluate.params.expression.includes(JSON.stringify("button[aria-label='Send']").slice(1, -1).replace(/'/g, "'")));
    assert.equal(devtools.seen.find((m) => m.method === "Page.createIsolatedWorld").params.frameId, "F1");
    const methods = new Set(devtools.seen.map((m) => m.method));
    assert.deepEqual([...methods].sort(), ["Page.createIsolatedWorld", "Page.getFrameTree", "Runtime.evaluate", "Target.attachToTarget", "Target.detachFromTarget", "Target.getTargets"]);
    await assert.rejects(runDomOp(conn, { op: "evaluate" }), { code: "bad_request" });
  } finally {
    conn.close();
    devtools.close();
  }
  assert.equal(conn.closed, true);
  await assert.rejects(conn.send("Target.getTargets"), { code: "no_devtools" });
});

test("cdp: the fixed read returns elements, text and HTML, and never a password's value", async () => {
  // Run the same script the page gets, against a tiny stand-in DOM whose
  // methods live on prototypes, as in a browser.
  const { runDomOp } = await import("../src/cdp.mjs");
  const sandbox = vm.createContext({});
  vm.runInContext(`
    class Node { get textContent() { return this._text ?? ""; } cloneNode() { const c = Object.create(Object.getPrototypeOf(this)); Object.assign(c, this, { _attrs: { ...this._attrs }, _kids: this._kids.map((k) => k.cloneNode()) }); return c; } }
    class Element extends Node {
      get tagName() { return this._tag; }
      get id() { return this._attrs.id ?? ""; }
      get outerHTML() { const a = Object.entries(this._attrs).map(([k, v]) => " " + k + '="' + v + '"').join(""); return "<" + this._tag.toLowerCase() + a + ">" + this._kids.map((k) => k.outerHTML).join("") + "</" + this._tag.toLowerCase() + ">"; }
      getAttribute(a) { return this._attrs[a] ?? null; }
      hasAttribute(a) { return a in this._attrs; }
      removeAttribute(a) { delete this._attrs[a]; }
      querySelectorAll() { const out = []; const walk = (n) => n._kids.forEach((k) => { out.push(k); walk(k); }); walk(this); return out; }
      getBoundingClientRect() { return { x: 1.4, y: 2.6, width: 10, height: this._h ?? 0 }; }
    }
    class HTMLElement extends Element { get innerText() { return this._text ?? ""; } }
    class Document { querySelectorAll(s) { if (s === "!!") throw new SyntaxError("not valid"); return els; } }
    const make = (tag, attrs = {}, extra = {}) => Object.assign(new HTMLElement(), { _tag: tag, _attrs: attrs, _kids: [] }, extra);
    const button = make("BUTTON", { id: "go", class: "a b", "aria-label": "Send message" }, { _text: "  Send\\n now " });
    const password = make("INPUT", { type: "password", value: "hunter22!" }, { value: "hunter22!" });
    const plain = make("INPUT", { type: "text" }, { value: "hello" });
    // A form whose named fields shadow id and getAttribute.
    const form = make("FORM", {}, { _kids: [password], _text: "" });
    Object.defineProperties(form, { id: { value: { shadow: true } }, tagName: { value: { shadow: true } }, getAttribute: { value: () => "shadowed" } });
    const els = [button, password, plain, form];
    var document = Object.assign(new Document(), { title: "T", body: make("BODY", {}, { _text: "all the text", _kids: [form] }) });
    var location = { href: "https://x/" };
    var getComputedStyle = () => ({ visibility: "visible", display: "block" });
  `, sandbox);
  const conn = {
    async send(method, params) {
      if (method === "Target.getTargets") return { targetInfos: [{ targetId: "P", type: "page", title: "T", url: "https://x/" }] };
      if (method === "Target.attachToTarget") return { sessionId: "S" };
      if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "F" } } };
      if (method === "Page.createIsolatedWorld") return { executionContextId: 1 };
      if (method === "Runtime.evaluate") return { result: { value: JSON.parse(JSON.stringify(vm.runInContext(params.expression, sandbox))) } };
      return {};
    },
  };
  const q = await runDomOp(conn, { op: "query", selector: "*", max: 10, maxText: 300 });
  assert.equal(q.count, 4);
  assert.deepEqual(q.items[0], { tag: "button", id: "go", classes: ["a", "b"], "aria-label": "Send message", text: "Send now", visible: false, rect: [1, 3, 10, 0] });
  assert.equal(q.items[1].value, undefined);
  assert.equal(q.items[1].password, true);
  assert.equal(q.items[2].value, "hello");
  assert.deepEqual(q.items[3], { tag: "form", visible: false, rect: [1, 3, 10, 0] }, "shadowing fields don't fool the read");
  assert.equal((await runDomOp(conn, { op: "query", selector: "*", max: 1, maxText: 300 })).items.length, 1);
  assert.deepEqual((await runDomOp(conn, { op: "text", max: 10, maxText: 5 })).items, ["all t…"]);
  const html = (await runDomOp(conn, { op: "html", max: 10, maxText: 1000 })).items[0];
  assert.match(html, /type="password"/);
  assert.doesNotMatch(html, /hunter22/, "a password's value attribute is taken out of HTML");
  await assert.rejects(runDomOp(conn, { op: "query", selector: "!!", max: 1, maxText: 1 }), { code: "bad_request", message: /Bad CSS selector/ });
});

test("cdp: the port must be the app's own, on an address 127.0.0.1 reaches", async () => {
  const { portOwnedBy } = await import("../src/cdp.mjs");
  const lsof = (out) => ({ run: async () => ({ stdout: out }) });
  assert.equal(await portOwnedBy(7, 9222, lsof("p7\nn127.0.0.1:9222\n")), true);
  assert.equal(await portOwnedBy(7, 9222, lsof("p7\nn*:9222\n")), true);
  assert.equal(await portOwnedBy(7, 9222, lsof("p7\nn[::1]:9222\n")), true);
  assert.equal(await portOwnedBy(7, 9222, lsof("p7\nn10.0.0.5:9222\n")), false);
  assert.equal(await portOwnedBy(7, 9222, lsof("p8\nn127.0.0.1:9222\n")), false);
  assert.equal(await portOwnedBy(7, 9222, lsof("p7\nn127.0.0.1:92220\n")), false);
  assert.equal(await portOwnedBy(7, 9222, { run: async () => { throw new Error("exit 1"); } }), false);
});

// A real Chromium, when this machine has one (CI runners have Chrome):
// discovery from its own flags, the lsof check (macOS), and the reads.
const CHROMES = [process.env.NOSTRINGS_TEST_CHROME, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome", "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome"].filter(Boolean);
test("cdp: reads a real Chromium page started with a debugging port", { timeout: 60_000 }, async (t) => {
  const fsm = await import("node:fs");
  const osm = await import("node:os");
  const pathm = await import("node:path");
  const { spawn } = await import("node:child_process");
  const exe = CHROMES.find((p) => fsm.existsSync(p));
  if (!exe) return t.skip("no Chrome or Chromium here");
  const { findEndpoint, portOwnedBy, browserPath, CdpConnection, runDomOp } = await import("../src/cdp.mjs");
  const dir = fsm.mkdtempSync(pathm.join(osm.tmpdir(), "ns-cdp-"));
  fsm.writeFileSync(pathm.join(dir, "p.html"), `<title>Fixture page</title><h1>Hello DOM</h1><button aria-label="Send message">Send</button><input type="password" value="hunter22!"><input id="n" value="typed"><script>document.querySelectorAll = () => { throw new Error("page replaced it"); };</script>`);
  const child = spawn(exe, ["--headless=new", "--no-sandbox", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${dir}`, "--remote-debugging-port=0", `file://${pathm.join(dir, "p.html")}`], { stdio: "ignore", detached: true });
  const exited = new Promise((r) => child.once("exit", r));
  let conn;
  try {
    let endpoint = null;
    for (let i = 0; i < 100 && !endpoint; i++) {
      await new Promise((r) => setTimeout(r, 200));
      endpoint = await findEndpoint({ pid: child.pid, bundleId: "test" });
    }
    assert.ok(endpoint, "found the port from --remote-debugging-port=0 and DevToolsActivePort");
    if (process.platform === "darwin") assert.equal(await portOwnedBy(child.pid, endpoint.port), true);
    conn = await CdpConnection.connect(endpoint.port, await browserPath(endpoint));
    let targets = [];
    for (let i = 0; i < 50 && !targets.some((x) => x.title === "Fixture page"); i++) {
      await new Promise((r) => setTimeout(r, 200));
      targets = (await runDomOp(conn, { op: "targets" })).targets;
    }
    const target = "Fixture page";
    const q = await runDomOp(conn, { op: "query", selector: "button, input, h1", target, max: 10, maxText: 300 });
    assert.equal(q.count, 4, "the page's replaced querySelectorAll did not affect the read");
    assert.equal(q.items.find((e) => e.tag === "button")["aria-label"], "Send message");
    assert.equal(q.items.find((e) => e.password)?.value, undefined);
    assert.equal(q.items.find((e) => e.id === "n").value, "typed");
    assert.match((await runDomOp(conn, { op: "text", target, max: 1, maxText: 1000 })).items[0], /Hello DOM/);
    const html = (await runDomOp(conn, { op: "html", target, max: 1, maxText: 10_000 })).items[0];
    assert.match(html, /type="password"/);
    assert.doesNotMatch(html, /hunter22/);
  } finally {
    conn?.close();
    // Kill the whole process group: Chromium's helper processes outlive the
    // browser and keep writing to the profile, which made rmSync fail with
    // ENOTEMPTY (CI, PR #95).
    try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
    await Promise.race([exited, new Promise((r) => setTimeout(r, 2000))]);
    fsm.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

test("broker: app.dom needs the app's approval, its own port, and asks first under macos:devtools", async () => {
  await withHome("nostrings-dom-", async () => {
    const order = [];
    let owner = true;
    let endpoint = { port: 9222, wsPath: "/devtools/browser/z", source: "flag" };
    const conn = { closed: false, close() { this.closed = true; }, onClose() {} };
    const devtools = {
      find: async ({ pid, bundleId }) => (order.push(["find", pid, bundleId]), endpoint),
      owns: async (pid, port) => (order.push(["owns", pid, port]), owner),
      browserPath: async (e) => e.wsPath,
      connect: async (port, wsPath) => (order.push(["connect", port, wsPath]), await new Promise((r) => setTimeout(r, 20)), conn),
      run: async (c, params) => (order.push(["run", params]), { count: 2, items: [] }),
    };
    const h = await brokerHarness({ handlers: { isActive: () => ({ active: false }), approveSurface: () => ({}) }, devtools });
    const ok = await h.call("nostrings", "dom", { pid: 4242, op: "query", selector: "button", max: 9999, hint: "Fake" });
    assert.deepEqual(ok.result, { count: 2, items: [] });
    // The app's own gate ran first, then the surface approval with the broker's own text.
    assert.deepEqual(h.host.calls.map(([m]) => m), ["isActive", "listApps", "approveSurface"]);
    const surface = h.host.calls.find(([m]) => m === "approveSurface")[1];
    assert.equal(surface.key, "macos:devtools:dev.nostrings.fake");
    assert.match(surface.reason, /DevTools/);
    assert.deepEqual(order.slice(0, 3), [["find", 4242, "dev.nostrings.fake"], ["owns", 4242, 9222], ["connect", 9222, "/devtools/browser/z"]]);
    assert.equal(order[3][1].max, 500, "max is capped");
    // Later reads, even two at once, reuse the connection but ask the helper again.
    await h.call("nostrings", "dom", { pid: 4242, op: "targets" });
    assert.equal(order.filter(([k]) => k === "connect").length, 1);
    assert.equal(h.host.calls.filter(([m]) => m === "approveSurface").length, 2);
    // Bad requests.
    assert.equal((await h.call("nostrings", "dom", { pid: 4242, op: "evaluate" })).error.code, "bad_request");
    assert.equal((await h.call("nostrings", "dom", { pid: 4242, op: "query", selector: "x".repeat(1001) })).error.code, "bad_request");
    assert.equal((await h.call("nostrings", "dom", { op: "targets" })).error.code, "bad_request");
    assert.equal((await h.call("nostrings", "dom", { pid: 4242, op: "query", selector: "input[type=password][ VALUE^='a']" })).error.code, "bad_request");
    await h.finish();

    // No port, or a port another process holds: no_devtools, and no approval asked.
    for (const [e, own] of [[null, true], [endpoint, false]]) {
      endpoint = e;
      owner = own;
      const h2 = await brokerHarness({ handlers: { isActive: () => ({ active: false }), approveSurface: () => assert.fail("must not ask") }, devtools });
      const reply = await h2.call("nostrings", "dom", { pid: 4242, op: "targets" });
      assert.equal(reply.error.code, "no_devtools");
      assert.match(reply.error.message, /remote-debugging-port|not held/);
      await h2.finish();
    }

    // The app's approval denied: nothing else happens.
    endpoint = { port: 9222, source: "flag" };
    owner = true;
    order.length = 0;
    const h3 = await brokerHarness({ handlers: { isActive: () => { throw Object.assign(new Error("denied"), { code: "denied" }); } }, devtools });
    assert.equal((await h3.call("nostrings", "dom", { pid: 4242, op: "targets" })).error.code, "denied");
    assert.deepEqual(order, []);
    await h3.finish();
  });
});

test("api: app.dom prints matches and passes the front window's title as a hint", async () => {
  const calls = [];
  const printed = [];
  const backend = { platform: "macos", async request(method) { if (method === "windows") return [{ index: 0, title: "Slack | general", frame: [0, 0, 100, 100], scale: 2, focused: true }]; throw new Error(method); } };
  const ctx = { backend, config: {}, checkAbort() {}, log() {}, out: { text: (t) => printed.push(t) }, dom: async (p) => (calls.push(p), p.op === "targets" ? { targets: [{ id: "P", type: "page", title: "Slack | general", url: "https://app.slack.com" }] } : { url: "https://app.slack.com", title: "Slack | general", count: 3, items: [{ tag: "button", "aria-label": "Send", text: "Send", visible: true, rect: [1, 2, 3, 4] }, { tag: "input", value: "hi", visible: false, rect: [0, 0, 0, 0] }] }) };
  const app = new App(ctx, { name: "Slack", bundleId: "com.tinyspeck.slackmacgap", pid: 7 });
  const items = await app.dom.query("button, input", { max: 2 });
  assert.equal(items.length, 2);
  assert.equal(items.count, 3);
  assert.deepEqual(calls[0], { pid: 7, op: "query", selector: "button, input", hint: "Slack | general", max: 2 });
  assert.match(printed[0], /3 matches \(first 2 shown\)/);
  assert.match(printed[0], /#0 button "Send" "Send" @1,2,3,4/);
  assert.match(printed[0], /#1 input value="hi" \(hidden\)/);
  await app.dom.targets({ emit: false });
  assert.deepEqual(calls[1], { pid: 7, op: "targets" });
  await assert.rejects(app.dom.query(""), TypeError);
  const android = new App({ ...ctx, backend: { platform: "android", request: async () => [] } }, { name: "X", pid: "pkg" });
  await assert.rejects(android.dom.targets(), /macOS/);
});
