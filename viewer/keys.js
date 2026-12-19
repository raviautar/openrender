// OpenRender keyboard preferences and the Keyboard shortcuts dialog (⌘/). Kept per browser: whether single-key
// shortcuts (V, T, N, [, ...) work, and whether layout guides show. The dialog lists only what works here.

import { icon, esc, store } from "./ui.js";

export const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const K = (s) => (IS_MAC ? s : s.replace(/⇧/g, "Shift+").replace(/⌥/g, "Alt+").replace(/⌘/g, "Ctrl+").replace("⌫", "Del"));
export const singleKeys = () => store("oa-single-keys") !== "off";
export const setSingleKeys = (on) => store("oa-single-keys", on ? "on" : "off");
export const guidesOn = () => store("oa-guides") !== "off";
export const setGuides = (on) => { store("oa-guides", on ? "on" : "off"); document.body.classList.toggle("no-guides", !on); };
document.body.classList.toggle("no-guides", !guidesOn());

// [group, [[name, keys...]]]; keys are shown as key caps, "or" between choices.
const DESIGN = [
  ["General", [["Undo", "⌘Z"], ["Redo", "⇧⌘Z"], ["Cut", "⌘X"], ["Copy", "⌘C"], ["Paste", "⌘V"], ["Delete", "⌫"], ["Select all", "⌘A"],
    ["Find", "⌘F"], ["Search every render", "⌘K"], ["Comment", "C"], ["Copy link", "⌥⌘L"], ["Copy as PNG", "⇧⌘C"], ["Keyboard shortcuts", "⌘/", "?"]]],
  ["Tools", [["Select", "V"], ["Hand", "H"], ["Text", "T"], ["Artboard", "A"], ["Sticky note", "S"], ["Pen", "P"], ["Rectangle", "R"],
    ["Ellipse", "O"], ["Line", "L"], ["Arrow", "⇧L"], ["Table", "⇧T"]]],
  ["Text", [["Edit or open what is selected", "↵"], ["Bold", "⌘B"], ["Italic", "⌘I"], ["Bigger text", "⇧⌘."], ["Smaller text", "⇧⌘,"],
    ["Next table cell", "⇥"]]],
  // These work on what is selected in an artboard, not on stickies and shapes.
  ["Inside an artboard", [["Underline", "⌘U"], ["Strikethrough", "⇧⌘X"], ["Link", "⇧⌘U"], ["Bulleted list", "⇧⌘8"], ["Numbered list", "⇧⌘7"],
    ["Copy properties", "⌥⌘C"], ["Paste properties", "⌥⌘V"], ["Scale", "K"], ["Wrap in flex", "⇧A"], ["Flip horizontal", "⇧H"],
    ["Flip vertical", "⇧V"], ["Swap fill and border", "⇧X"], ["Remove fill", "X"]]],
  ["Objects", [["Duplicate", "⌘D"], ["Group", "⌘G"], ["Ungroup", "⇧⌘G"], ["Lock or unlock", "⇧⌘L"], ["Bring to front", "]", "⌥⌘]"],
    ["Send to back", "[", "⌥⌘["], ["Bring forward", "⌘]"], ["Send backward", "⌘["], ["Move a little", "→"], ["Move more", "⇧→"],
    ["Align left", "⌥A"], ["Align horizontal centers", "⌥H"], ["Align right", "⌥D"],
    ["Align top", "⌥W"], ["Align vertical centers", "⌥V"], ["Align bottom", "⌥S"],
    ["Space out across", "⇧⌥H"], ["Space out down", "⇧⌥V"]]],
  ["View", [["Zoom in", "⌘+"], ["Zoom out", "⌘-"], ["Fit artboards", "⇧1"], ["Zoom to selection", "⇧2"], ["Zoom to 100%", "⌘0", "⇧0"],
    ["Hold, then click or drag to zoom", "Z"], ["Hold to move the view", "Space"], ["Next artboard", "N", "Page Down"],
    ["Previous artboard", "⇧N", "Page Up"], ["Layout guides", "⇧G"], ["Play (the selected artboard, if any)", "⌘↵"],
    ["Next or previous screen while playing", "→", "←"], ["Show or hide panels", "⌘\\"]]],
];
const WHITEBOARD = [
  ["General", [["Undo", "⌘Z"], ["Redo", "⇧⌘Z"], ["Copy", "⌘C"], ["Paste", "⌘V"], ["Duplicate", "⌘D"], ["Delete", "⌫"], ["Select all", "⌘A"],
    ["Find", "⌘F"], ["Search every render", "⌘K"], ["Comment", "C"], ["Copy link to item", "⌥⌘L"], ["Keyboard shortcuts", "⌘/", "?"]]],
  ["Tools", [["Select", "V"], ["Hand", "H"], ["Text", "T"], ["Section", "F"], ["Sticky note", "S"], ["Draw", "P"], ["Shape", "R"], ["Connector", "L"]]],
  ["Objects", [["Edit the words", "↵"], ["Group", "⌘G"], ["Ungroup", "⇧⌘G"], ["Lock or unlock", "⇧⌘L"], ["Move a little", "→"], ["Move more", "⇧→"],
    ["Next table cell", "⇥"]]],
  ["View", [["Zoom in", "⌘+"], ["Zoom out", "⌘-"], ["Fit the board", "⇧1"], ["Zoom to 100%", "⌘0", "⇧0"], ["Hold to move the view", "Space"],
    ["Next page", "Page Down"], ["Previous page", "Page Up"]]],
];

const SLIDES = [
  ["General", [["Undo", "⌘Z"], ["Redo", "⇧⌘Z"], ["Cut", "⌘X"], ["Copy", "⌘C"], ["Paste", "⌘V"], ["Delete", "⌫"], ["Find", "⌘F"],
    ["Search every render", "⌘K"], ["Comment", "C", "⌥⌘M"], ["Copy link to slide", "⌥⌘L"], ["Ask agent", "⌘'"], ["Keyboard shortcuts", "⌘/", "?"]]],
  ["Tools", [["Add slide", "⌃M"], ["Text", "T"], ["Rectangle", "R"], ["Rounded rectangle", "⇧R"], ["Ellipse", "O"], ["Diamond", "D"],
    ["Line", "L"], ["Arrow", "⇧L"]]],
  ["Text", [["Bold", "⌘B"], ["Italic", "⌘I"], ["Underline", "⌘U"], ["Strikethrough", "⇧⌘X"], ["Bulleted list", "⇧⌘8"],
    ["Numbered list", "⇧⌘7"], ["Bigger text", "⇧⌘."], ["Smaller text", "⇧⌘,"]]],
  ["Objects", [["Edit the words", "↵"], ["Duplicate", "⌘D"], ["Group", "⌘G"], ["Ungroup", "⇧⌘G"], ["Lock or unlock", "⌘L"],
    ["Bring to front", "]"], ["Send to back", "["], ["Bring forward", "⌘]"], ["Send backward", "⌘["], ["Copy properties", "⌥⌘C"],
    ["Paste properties", "⌥⌘V"], ["Scale", "K"], ["Move a little", "→"], ["Move more", "⇧→"], ["Align left", "⌥A"],
    ["Align horizontal centers", "⌥H"], ["Align right", "⌥D"], ["Align top", "⌥W"], ["Align vertical centers", "⌥V"], ["Align bottom", "⌥S"]]],
  ["View", [["Next slide", "→", "↓", "Page Down"], ["Previous slide", "←", "↑", "Page Up"], ["Present", "⌘↵"], ["Present from the beginning", "⇧⌘↵"],
    ["Go to a slide while presenting", "1–9"], ["Zoom in", "⌘+"], ["Zoom out", "⌘-"], ["Fit the slide", "⌘0"], ["Zoom to selection", "⇧2"],
    ["Zoom to 100%", "⇧0"], ["Hold to move the view", "Space"], ["Show or hide the slide thumbnails", "⌘\\"]]],
];

const DOC = [
  ["General", [["Keyboard shortcuts", "⌘/", "?"], ["Undo", "⌘Z"], ["Redo", "⇧⌘Z", "⌘Y"], ["Select all", "⌘A"], ["Find", "⌘F"],
    ["Search every render", "⇧⌘K"], ["To the toolbar, or the table’s or chart’s menu, and back", "F6", "⌥F10"],
    ["Close a menu, a card or a comment", "Esc"]]],
  ["Insert while typing", [["A block: table, chart, diagram, list…", "/"], ["A date, person, tab or render", "@"], ["An emoji by name", ":"]]],
  ["Text", [["Bold", "⌘B"], ["Italic", "⌘I"], ["Underline", "⌘U"], ["Strikethrough", "⇧⌘X", "⇧⌘S"], ["Code", "⌘E"], ["Link", "⌘K"],
    ["Open the link", "⌥↵"]]],
  ["Blocks", [["Normal text", "⌥⌘0"], ["Heading 1 to 6", "⌥⌘1–6"], ["Fold or open the section", "⌥⌘↵"], ["Numbered list", "⇧⌘7"],
    ["Bulleted list", "⇧⌘8"], ["Checklist", "⇧⌘9"], ["Tick the item, or open the toggle", "⌘↵"], ["Quote", "⇧⌘B"], ["Code block", "⌥⌘C"],
    ["New line in the same block", "⇧↵"], ["Indent", "⇥", "⌘]"], ["Outdent", "⇧⇥", "⌘["]]],
  ["Tables, charts and diagrams", [["Next cell, or a new row from the last", "⇥"], ["Cell before", "⇧⇥"], ["Change the chart or diagram", "↵"],
    ["Delete the chart or diagram", "⌫"]]],
  ["Comments", [["Comment on what is selected", "⌥⌘M"], ["Post the comment", "↵"], ["New line in a comment", "⇧↵"]]],
];
// A doc you can only read.
const DOC_READ = [["General", [["Keyboard shortcuts", "⌘/", "?"], ["Select all", "⌘A"], ["Find", "⌘F"], ["Search every render", "⌘K"]]]];

const SHEET = [
  ["General", [["Undo", "⌘Z"], ["Redo", "⇧⌘Z", "⌘Y"], ["Cut", "⌘X"], ["Copy", "⌘C"], ["Paste", "⌘V"], ["Paste the values only", "⇧⌘V"], ["Find", "⌘F"],
    ["Search every render", "⌘K"], ["Comment on the cell", "⌥⌘M"], ["Keyboard shortcuts", "⌘/"]]],
  ["Format", [["Bold", "⌘B"], ["Italic", "⌘I"], ["Underline", "⌘U"]]],
  ["Cells", [["Change the cell", "↵", "F2"], ["Done, and down or right", "↵", "⇥"], ["New line in the cell", "⌥↵"], ["Leave the cell as it was", "Esc"],
    ["Clear", "⌫"], ["Fill down", "⌘D"], ["Fill right", "⌘R"], ["A date, person or render", "@"], ["Fix a reference in a formula ($A$1)", "F4"]]],
  ["Moving and selecting", [["To the edge of the data", "⌘→"], ["Select more", "⇧→"], ["Start or end of the row", "Home", "End"], ["To A1", "⌘Home"],
    ["A screen down or up", "Page Down", "Page Up"], ["The whole row", "⇧Space"], ["The whole column", "⌃Space"], ["Select all", "⌘A"]]],
];
const DASH = [
  ["Tools", [["Select", "V"], ["Pencil, to change words", "E"], ["Close a comment or put the pencil down", "Esc"]]],
  ["General", [["Print or save as PDF", "⌘P"], ["Post a comment", "⌘↵"], ["Search every render", "⌘K"], ["Keyboard shortcuts", "⌘/", "?"]]],
];
const SYSTEM = [
  ["Values", [["Save what is typed", "↵"], ["Leave it as it was", "Esc"]]],
  ["General", [["Post a comment", "⌘↵"], ["Search every render", "⌘K"], ["Keyboard shortcuts", "⌘/", "?"]]],
];

const MOD_NAMES = { "⇧": "Shift", "⌥": "Alt", "⌘": "Ctrl", "⌃": "Ctrl" };
function caps(k) {
  if (/^(Space|Page Down|Page Up|Home|End|1–9|Esc|F[246])$/.test(k)) return `<kbd class="wide">${esc(k)}</kbd>`;
  const mods = [], rest = [];
  for (const c of k) (MOD_NAMES[c] ? mods : rest).push(c);
  const parts = [...mods.map((m) => (IS_MAC ? m : MOD_NAMES[m])), rest.join("")];
  return parts.map((p) => `<kbd>${esc(p)}</kbd>`).join("");
}

// A read-only design: only the keys that look, move the view or copy out; the rest would only say "Read-only".
const READ_ONLY_KEEP = { General: ["Copy", "Select all", "Find", "Search every render", "Comment", "Copy link", "Copy as PNG", "Keyboard shortcuts"], Tools: ["Select", "Hand"] };
export const readOnlyDesignKeys = () => DESIGN.flatMap(([g, rows]) => g === "View" ? [[g, rows]]
  : READ_ONLY_KEEP[g] ? [[g, rows.filter(([name]) => READ_ONLY_KEEP[g].includes(name))]] : []);

const CODE = [
  ["Code", [["Save now", "⌘S"], ["Undo", "⌘Z"], ["Redo", "⇧⌘Z"], ["Find and replace", "⌘F"], ["Leave the editor with Tab", "Esc Tab"], ["Keyboard shortcuts", "⌘/", "?"]]],
  ["Render", [["Comment", "C"], ["Zoom a drawing", "+", "-"], ["Fit a drawing", "0"], ["Leave full screen", "Esc"]]],
];
const LISTS = { design: DESIGN, whiteboard: WHITEBOARD, slides: SLIDES, code: CODE, doc: DOC, sheet: SHEET, data: DASH, "design-system": SYSTEM };

// The key that opens the list: ⌘/, or ? while nobody types and nothing else is open (a menu, a dialog, Play, the show, an
// old version). A doc listens itself (doc-keys.js); in a sheet a ? goes in the cell, and the field that takes the grid's
// keys is no field to type in.
export function asksShortcuts(e, kind) {
  if (kind === "doc" || !LISTS[kind] || e.target.closest?.("input, textarea:not(.sx-sink), select, [contenteditable], dialog")) return false;
  const mod = e.metaKey || e.ctrlKey;
  if (e.key === "/" && mod) return true;
  return e.key === "?" && kind !== "sheet" && !mod && !e.altKey && !e.defaultPrevented && singleKeys()
    && !document.querySelector(".menu, .player, dialog[open], .play-open, .vh-viewing");
}

export function openShortcuts(kind = "design", { readOnly = false } = {}) {
  document.querySelector(".keys-dialog")?.close();
  const groups = readOnly && kind === "doc" ? DOC_READ : readOnly && kind === "design" ? readOnlyDesignKeys() : LISTS[kind];
  const d = document.createElement("dialog");
  d.className = "oa-dialog keys-dialog";
  d.setAttribute("aria-labelledby", "keys-title");
  const col = (gs) => gs.map(([g, rows]) => `<section><h3>${esc(g)}</h3>${rows.map(([name, ...keys]) =>
    `<div class="krow"><span>${esc(name)}</span><span class="kk">${keys.map(caps).join('<span class="or">or</span>')}</span></div>`).join("")}</section>`).join("");
  const half = kind === "doc" ? 3 : kind === "design" && !readOnly ? 4 : groups.length < 3 ? 1 : 2;
  d.innerHTML = `<div class="sh-head"><h2 id="keys-title">Keyboard shortcuts</h2><button type="button" class="icon-btn sh-close" aria-label="Close">${icon("x", 16)}</button></div>
    <div class="kcols"><div>${col(groups.slice(0, half))}</div><div>${col(groups.slice(half))}</div></div>
    ${kind === "sheet" ? "" : `<label class="kswitch"><span><strong>Single-key shortcuts</strong><span class="faint">${kind === "doc" || kind === "design-system" ? "? opens this list while you aren’t typing. Turn it off when it gets in the way." : "Tools and actions on one key, like V, T or [. Turn them off when they get in the way."}</span></span>
      <input type="checkbox" role="switch" ${singleKeys() ? "checked" : ""}></label>`}`;
  document.body.append(d);
  d.querySelector(".sh-close").addEventListener("click", () => d.close());
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  d.addEventListener("close", () => d.remove());
  d.querySelector(".kswitch input")?.addEventListener("change", (e) => setSingleKeys(e.target.checked));
  d.showModal();
  d.querySelector(".sh-close").focus();
  return d;
}
