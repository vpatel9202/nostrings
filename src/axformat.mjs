// Turns a backend's accessibility node list into compact text, and diffs it
// against the previous read so repeat reads cost a few lines, not a tree.
//
// Node shape from a backend: {i, d, role, subrole?, title?, value?, desc?,
// help?, placeholder?, id?, frame?: [x,y,w,h] screen points, actions?,
// focused?, selected?, disabled?, settable?, edited? (a window with unsaved changes),
// rowCount?, columnCount? (a table, outline or list's row and column counts)}

const ROLE_NAMES = {
  AXStaticText: "text",
  AXTextField: "text field",
  AXTextArea: "text area",
  AXSecureTextField: "secure text field",
  AXButton: "button",
  AXCheckBox: "checkbox",
  AXRadioButton: "radio button",
  AXPopUpButton: "pop up button",
  AXMenuButton: "menu button",
  AXComboBox: "combo box",
  AXScrollArea: "scroll area",
  AXScrollBar: "scroll bar",
  AXSplitGroup: "split group",
  AXSplitter: "splitter",
  AXGroup: "group",
  AXWindow: "window",
  AXSheet: "sheet",
  AXToolbar: "toolbar",
  AXTabGroup: "tab group",
  AXTable: "table",
  AXOutline: "outline",
  AXRow: "row",
  AXColumn: "column",
  AXCell: "cell",
  AXList: "list",
  AXImage: "image",
  AXLink: "link",
  AXSlider: "slider",
  AXMenuBar: "menu bar",
  AXMenuBarItem: "menu bar item",
  AXMenu: "menu",
  AXMenuItem: "menu item",
  AXWebArea: "web area",
  AXHeading: "heading",
  AXProgressIndicator: "progress indicator",
  AXValueIndicator: "value indicator",
  AXDisclosureTriangle: "disclosure triangle",
  AXIncrementor: "stepper",
  AXLayoutArea: "layout area",
  AXUnknown: "element",
};

const SUBROLE_NAMES = {
  AXCloseButton: "close button",
  AXMinimizeButton: "minimize button",
  AXZoomButton: "zoom button",
  AXFullScreenButton: "full screen button",
  AXSearchField: "search field",
  AXStandardWindow: "window",
  AXDialog: "dialog",
  AXToggle: "toggle",
  AXSwitch: "switch",
  AXTabButton: "tab",
};

function roleName(node) {
  if (node.subrole && SUBROLE_NAMES[node.subrole]) return SUBROLE_NAMES[node.subrole];
  if (ROLE_NAMES[node.role]) return ROLE_NAMES[node.role];
  return node.role
    .replace(/^AX/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase();
}

function quote(text) {
  // Scroll positions and sliders report floats like 0.1851851791143417.
  if (/^-?\d+\.\d{4,}$/.test(text)) text = String(Number(Number(text).toFixed(3)));
  // Keep line breaks (JSON escapes them, so the node stays one line); agents editing text need them.
  const tidy = text.replace(/\r\n?/g, "\n").replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").trim();
  return JSON.stringify(tidy);
}

// Actions that are implied by the role or covered by click()/scroll().
const QUIET_ACTIONS = new Set([
  "AXPress",
  // Nearly every element has it (on Android, every long-clickable view);
  // rightClick() and longPress() still reach it.
  "AXShowMenu",
  "AXRaise",
  "AXCancel",
  "AXConfirm",
  "AXScrollLeftByPage",
  "AXScrollRightByPage",
  "AXScrollUpByPage",
  "AXScrollDownByPage",
]);

// An action as agents see it. Standard actions ("AXShowMenu") read as
// "show menu". macOS custom actions arrive as "Name:Archive\nTarget:0x0\n
// Selector:(null)" and read as their title, "Archive"; Android custom actions
// already arrive as their label. Custom titles keep their case.
export function actionName(action) {
  const custom = /^Name:([^\n]*)/.exec(action);
  if (custom) return custom[1].trim();
  if (!action.startsWith("AX")) return action.trim();
  return action.replace(/^AX/, "").replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
}

// One name in a printed "actions:" list; a title with a comma is quoted.
function actionLabel(action) {
  const name = actionName(action);
  return /[,"]/.test(name) ? JSON.stringify(name) : name;
}

// Ids that name nothing: macOS's auto-generated "_NS:123" ids. (The Android
// server leaves out framework ids such as android:id/text1.)
function genericId(id) {
  return /^_NS:/.test(id);
}

// A row or column count a backend reported: a whole number, else null
// (Android reports -1 for unknown).
function count(n) {
  return Number.isInteger(n) && n >= 0 ? n : null;
}

// "200 rows, 3 columns" for a table, outline or list, so an agent knows its
// size without paging through it; "" when the backend reported neither.
function sizeText(node) {
  const rows = count(node.rowCount);
  const columns = count(node.columnCount);
  const parts = [];
  if (rows != null) parts.push(`${rows} row${rows === 1 ? "" : "s"}`);
  if (columns != null) parts.push(`${columns} column${columns === 1 ? "" : "s"}`);
  return parts.join(", ");
}

// One node as data for scripts (app.nodes, app.find): the same role name,
// label and flags a read prints, and the frame in image pixels.
export function nodeRecord(node, { toImage } = {}) {
  const role = roleName(node);
  const record = { index: node.i, role, label: node.title ?? node.desc ?? null, depth: node.d };
  if (node.title && node.desc && node.desc !== node.title) record.desc = node.desc;
  if (node.value != null) record.value = node.value;
  if (node.placeholder) record.placeholder = node.placeholder;
  if (node.id) record.id = node.id;
  if (node.help) record.help = node.help;
  if (count(node.rowCount) != null) record.rowCount = node.rowCount;
  if (count(node.columnCount) != null) record.columnCount = node.columnCount;
  for (const flag of ["focused", "selected", "disabled", "edited"]) if (node[flag]) record[flag] = true;
  if (node.settable && /text|combo|slider|search/.test(role)) record.settable = true;
  record.actions = (node.actions ?? []).map(actionName).filter(Boolean);
  if (node.frame) record.frame = (toImage ? toImage(node.frame) : node.frame).map((v) => Math.round(v));
  return record;
}

// One node as one line, without indentation. `toImage` maps a screen-point
// frame to image pixels when frames are requested.
export function nodeLine(node, { toImage } = {}) {
  const parts = [String(node.i), roleName(node)];
  const label = node.title ?? node.desc;
  if (label) parts.push(quote(label));
  if (node.title && node.desc && node.desc !== node.title) parts.push(`desc=${quote(node.desc)}`);
  if (node.value != null && node.value !== label) parts.push(`value=${quote(node.value)}`);
  if (node.placeholder) parts.push(`placeholder=${quote(node.placeholder)}`);
  if (node.id && !genericId(node.id)) parts.push(`id=${node.id}`);
  if (node.help && node.help !== label) parts.push(`help=${quote(node.help)}`);
  const size = sizeText(node);
  if (size) parts.push(`(${size})`);
  const flags = [];
  if (node.focused) flags.push("focused");
  if (node.selected) flags.push("selected");
  if (node.disabled) flags.push("disabled");
  if (node.edited) flags.push("unsaved changes");
  if (node.settable && /text|combo|slider|search/.test(roleName(node))) flags.push("settable");
  if (flags.length) parts.push(`(${flags.join(", ")})`);
  const extra = (node.actions ?? []).filter((a) => !QUIET_ACTIONS.has(a)).map(actionLabel).filter(Boolean);
  if (extra.length) parts.push(`actions: ${extra.join(", ")}`);
  if (toImage && node.frame) {
    const [x, y, w, h] = toImage(node.frame).map((v) => Math.round(v));
    parts.push(`@${x},${y} ${w}x${h}`);
  }
  return parts.join(" ");
}

export function formatTree(nodes, options = {}) {
  return nodes.map((node) => `${"\t".repeat(node.d)}${nodeLine(node, options)}`);
}

// Diffs two formatted trees keyed by element index. Lines are compared
// without indentation, so a change to any attribute shows as "~" but an
// element that only moved deeper (wrapped in a new container) does not.
export function diffTrees(previous, next) {
  const key = (line) => line.trimStart().split(" ", 1)[0];
  const before = new Map(previous.map((line) => [key(line), line.trimStart()]));
  const nextKeys = new Set();
  const out = [];
  for (const line of next) {
    const k = key(line);
    nextKeys.add(k);
    const old = before.get(k);
    if (old === undefined) out.push(`+${line}`);
    else if (old !== line.trimStart()) out.push(`~${line}`);
  }
  const removed = [...before.keys()].filter((k) => !nextKeys.has(k)).map(Number).sort((a, b) => a - b);
  if (removed.length) out.push(`- removed: ${ranges(removed)}`);
  return out;
}

function ranges(numbers) {
  const parts = [];
  let start = numbers[0];
  let prev = start;
  for (const n of numbers.slice(1).concat([NaN])) {
    if (n === prev + 1) {
      prev = n;
      continue;
    }
    parts.push(start === prev ? `${start}` : `${start}-${prev}`);
    start = prev = n;
  }
  return parts.join(", ");
}

// A large tree as an outline, so a read stays a few thousand tokens: first
// elements outside the window go (bounds [x, y, w, h] in the same space as
// the frames), then, while it is still over `limit`, the tree is shown level
// by level: whole levels while they fit, then the first elements of the next
// level that still fit. Everything left out counts on its nearest shown
// ancestor's line as "(+N inside)". Lines keep their indices, so diffs
// between two outlines still work.
export function outlineTree(nodes, { limit = 250, bounds } = {}) {
  if (nodes.length <= limit) return { nodes, folded: new Map(), offscreen: 0, deeper: 0 };
  let kept = nodes;
  let offscreen = 0;
  if (bounds) {
    const [bx, by, bw, bh] = bounds;
    const inside = (f) => !f || (f[0] < bx + bw && f[0] + f[2] > bx && f[1] < by + bh && f[1] + f[3] > by && f[2] > 0 && f[3] > 0);
    kept = nodes.filter((n) => inside(n.frame));
    offscreen = nodes.length - kept.length;
  }
  const folded = new Map();
  if (kept.length <= limit) return { nodes: kept, folded, offscreen, deeper: 0 };
  // Parent of each node, from depth and document order.
  const parent = new Map();
  const stack = [];
  for (const n of kept) {
    while (stack.length && stack.at(-1).d >= n.d) stack.pop();
    parent.set(n, stack.at(-1) ?? null);
    stack.push(n);
  }
  const shown = new Set();
  let budget = limit;
  const maxDepth = Math.max(...kept.map((n) => n.d));
  for (let level = Math.min(...kept.map((n) => n.d)); level <= maxDepth && budget > 0; level++) {
    const candidates = kept.filter((n) => n.d === level && (parent.get(n) === null || shown.has(parent.get(n))));
    for (const n of candidates.slice(0, budget)) shown.add(n);
    budget -= Math.min(budget, candidates.length);
  }
  let deeper = 0;
  for (const n of kept) {
    if (shown.has(n)) continue;
    deeper++;
    let up = parent.get(n);
    while (up && !shown.has(up)) up = parent.get(up);
    if (up) folded.set(up.i, (folded.get(up.i) ?? 0) + 1);
  }
  return { nodes: kept.filter((n) => shown.has(n)), folded, offscreen, deeper };
}
