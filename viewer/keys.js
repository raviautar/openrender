// OpenRender keyboard preferences and the Keyboard shortcuts dialog (⌘/). Kept per browser: whether single-key
// shortcuts (V, T, N, [, ...) work, and whether layout guides show. The tables below are both the list people see and what
// the pages' key handlers ask.

import { icon, esc, store } from "./ui.js";

export const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const K = (s) => (IS_MAC ? s : s.replace(/⇧/g, "Shift+").replace(/⌥/g, "Alt+").replace(/[⌘⌃]/g, "Ctrl+").replace("⌫", "Del"));
export const singleKeys = () => store("oa-single-keys") !== "off";
export const setSingleKeys = (on) => store("oa-single-keys", on ? "on" : "off");
export const guidesOn = () => store("oa-guides") !== "off";
export const setGuides = (on) => { store("oa-guides", on ? "on" : "off"); document.body.classList.toggle("no-guides", !on); };
document.body.classList.toggle("no-guides", !guidesOn());

// One table per type: what people read in the list is what the pages' own key handlers ask (pressed(), below), so a key
// that isn't here does nothing and one that is here has a handler (test/keys.test.mjs presses them all).
// [group, [[id, name, ...keys]]]. A key is written as people see it: ⌘ is Ctrl off a Mac, ⌃ is Ctrl everywhere,
// "Arrows" any of the four, "⌘1–6" one of a run. Rows with the same key are for different moments: an arrow moves what
// is selected, and goes to the next slide when nothing is.
const AREAS = [["area", "Next area: top bar, page, panel, tools", "F6", "⌘F6"], ["areaBack", "Previous area", "⇧F6", "⇧⌘F6"]];
const ALWAYS = [["find", "Find", "⌘F"], ["search", "Search every render", "⌘K", "⇧⌘K"]];
const HELP = ["help", "Keyboard shortcuts", "⌘/"];
// ? as well where a ? typed on the page goes nowhere else (not in a sheet, where it goes in the cell).
const HELP_Q = [...HELP, "?"];
const FULL = ["full", "Full screen, and back", "⇧⌘F"];
const UNDO = [["undo", "Undo", "⌘Z"], ["redo", "Redo", "⇧⌘Z", "⌘Y"]];
const COMMENT = ["comment", "Comment", "C", "⌥⌘M"], HIDE_COMMENTS = ["hideComments", "Hide or show comments", "⇧⌥⌘M"];
const ALIGN = [["alignLeft", "Align left", "⌥A"], ["alignCenter", "Align centre", "⌥H"], ["alignRight", "Align right", "⌥D"],
  ["alignTop", "Align top", "⌥W"], ["alignMiddle", "Align middle", "⌥V"], ["alignBottom", "Align bottom", "⌥S"]];
const ORDER = [["front", "Bring to front", "]", "⌥⌘]"], ["back", "Send to back", "[", "⌥⌘["], ["forward", "Bring forward", "⌘]"], ["backward", "Send backward", "⌘["]];
const TEXT = [["bold", "Bold", "⌘B"], ["italic", "Italic", "⌘I"], ["bigger", "Bigger text", "⇧⌘."], ["smaller", "Smaller text", "⇧⌘,"]];
// These work on what is selected in an artboard or on a slide, not on stickies and shapes of a design.
const ELEMENT = [["underline", "Underline", "⌘U"], ["strike", "Strikethrough", "⇧⌘X"], ["link", "Link", "⇧⌘U"], ["bullets", "Bulleted list", "⇧⌘8"],
  ["numbers", "Numbered list", "⇧⌘7"], ["copyProps", "Copy properties", "⌥⌘C"], ["pasteProps", "Paste properties", "⌥⌘V"], ["scale", "Scale", "K"],
  ["wrapFlex", "Wrap in flex", "⇧A"], ["flipH", "Flip horizontal", "⇧H"], ["flipV", "Flip vertical", "⇧V"], ["swapFill", "Swap fill and border", "⇧X"],
  ["removeFill", "Remove fill", "X"]];

const DESIGN = [
  ["Move around", [...AREAS, ["next", "Next artboard or object", "⇥"], ["prev", "The one before", "⇧⇥"], ["in", "Go in, or edit the words", "↵"],
    ["up", "Up a level", "⇧↵", "Esc"], ["menu", "Menu of what is selected", "⇧F10"], ["nextBoard", "Next artboard", "N", "Page Down"],
    ["prevBoard", "Previous artboard", "⇧N", "Page Up"]]],
  ["General", [...UNDO, ["cut", "Cut", "⌘X"], ["copy", "Copy", "⌘C"], ["paste", "Paste", "⌘V", "⇧⌘V"], ["delete", "Delete", "⌫"], ["all", "Select all", "⌘A"],
    ...ALWAYS, COMMENT, HIDE_COMMENTS, ["copyLink", "Copy link", "⌥⌘L"], ["copyPng", "Copy as PNG", "⇧⌘C"], HELP_Q]],
  ["Tools", [["select", "Select", "V"], ["hand", "Hand", "H"], ["text", "Text", "T"], ["artboard", "Artboard", "A"], ["sticky", "Sticky note", "S"], ["pen", "Pen", "P"],
    ["rect", "Rectangle", "R"], ["oval", "Ellipse", "O"], ["line", "Line", "L"], ["arrow", "Arrow", "⇧L"], ["table", "Table", "⇧T"]]],
  ["Text", [...TEXT, ["cell", "Next table cell", "⇥"]]],
  ["Objects", [["duplicate", "Duplicate", "⌘D"], ["rename", "Rename the artboard", "F2"], ["group", "Group", "⌘G"], ["ungroup", "Ungroup", "⇧⌘G"],
    ["lock", "Lock or unlock", "⇧⌘L"], ["nudge", "Move a little", "Arrows"], ["nudgeMore", "Move more", "⇧Arrows"], ["order", "Change the order", "⌥Arrows"],
    ...ORDER, ...ALIGN, ["spaceAcross", "Space out across", "⇧⌥H"], ["spaceDown", "Space out down", "⇧⌥V"]]],
  ["Inside an artboard", ELEMENT],
  ["View", [["zoomIn", "Zoom in", "⌘+", "+"], ["zoomOut", "Zoom out", "⌘-", "-"], ["fit", "Fit artboards", "⇧1"], ["zoomSel", "Zoom to selection", "⇧2"],
    ["zoom100", "Zoom to 100%", "⌘0", "⇧0"], ["zoomHold", "Hold, then click or drag to zoom", "Z"], ["pan", "Hold to move the view", "Space"],
    ["guides", "Layout guides", "⇧G"], ["links", "Show every link between artboards", "⇧K"], ["play", "Play (the selected artboard, if any)", "⌘↵"], ["playStep", "Next or previous screen while playing", "→", "←"],
    FULL, ["panels", "Show or hide panels", "⌘\\"], ["toolbar", "Show or hide the bottom toolbar", "⌥⌘."]]],
];
const WHITEBOARD = [
  ["Move around", [...AREAS, ["next", "Next object", "⇥"], ["prev", "The one before", "⇧⇥"], ["in", "Go into a group or a section, or edit the words", "↵"],
    ["up", "Up a level", "⇧↵", "Esc"], ["menu", "Menu of what is selected", "⇧F10"]]],
  ["General", [...UNDO, ["copy", "Copy", "⌘C"], ["paste", "Paste", "⌘V"], ["duplicate", "Duplicate", "⌘D"], ["delete", "Delete", "⌫"], ["all", "Select all", "⌘A"],
    ["copyProps", "Copy the look", "⌥⌘C"], ["pasteProps", "Paste the look", "⌥⌘V"], ...ALWAYS, COMMENT, HIDE_COMMENTS, ["copyLink", "Copy link to item", "⌥⌘L"], ["copyPng", "Copy as PNG", "⇧⌘C"], HELP_Q]],
  ["Tools", [["select", "Select", "V"], ["hand", "Hand", "H"], ["text", "Text", "T"], ["section", "Section", "F", "#"], ["sticky", "Sticky note", "S"], ["draw", "Draw", "P"],
    ["shape", "Shape", "R"], ["connector", "Connector", "L"]]],
  ["Objects", [["group", "Group", "⌘G"], ["ungroup", "Ungroup", "⇧⌘G"], ["wrap", "Put in a section", "⌥⌘G"], ["lock", "Lock or unlock", "⇧⌘L"], ["nudge", "Move a little", "Arrows"],
    ["nudgeMore", "Move more", "⇧Arrows"], ...ORDER, ...ALIGN,
    ["spaceAcross", "Space out across", "⇧⌥H"], ["spaceDown", "Space out down", "⇧⌥V"], ["cell", "Next table cell", "⇥"]]],
  ["View", [["zoomIn", "Zoom in", "⌘+"], ["zoomOut", "Zoom out", "⌘-"], ["fit", "Fit the board", "⇧1"], ["zoomSel", "Zoom to selection", "⇧2"], ["zoom100", "Zoom to 100%", "⌘0", "⇧0"],
    ["pan", "Hold to move the view", "Space"], ["nextPage", "Next page", "Page Down"], ["prevPage", "Previous page", "Page Up"], FULL,
    ["toolbar", "Show or hide the bottom toolbar", "⌥⌘."]]],
];
const SLIDES = [
  ["Move around", [...AREAS, ["nextSlide", "Next slide", "→", "↓", "Page Down"], ["prevSlide", "Previous slide", "←", "↑", "Page Up"], ["first", "First slide", "Home"],
    ["last", "Last slide", "End"], ["in", "Go into the slide, or edit the words", "↵"], ["next", "Next thing on the slide", "⇥"], ["prev", "The one before", "⇧⇥"],
    ["up", "Up a level", "⇧↵", "Esc"], ["menu", "Menu of the slide, or of what is selected", "⇧F10"]]],
  ["General", [...UNDO, ["cut", "Cut", "⌘X"], ["copy", "Copy", "⌘C"], ["paste", "Paste", "⌘V"], ["delete", "Delete", "⌫"], ["all", "Select all", "⌘A"],
    ...ALWAYS, COMMENT, HIDE_COMMENTS, ["copyLink", "Copy link to slide", "⌥⌘L"], ["copyPng", "Copy what is selected as PNG", "⇧⌘C"], ["ask", "Ask agent", "⌘'"], HELP_Q]],
  ["Tools", [["addSlide", "Add slide", "⌃M"], ["text", "Text", "T"], ["rect", "Rectangle", "R"], ["rounded", "Rounded rectangle", "⇧R"], ["ellipse", "Ellipse", "O"],
    ["diamond", "Diamond", "D"], ["line", "Line", "L"], ["arrow", "Arrow", "⇧L"]]],
  // (⌘K on a text is Link, as in Keynote and Google Slides; with nothing selected it is the search)
  ["Text and shapes", [...TEXT, ...ELEMENT.map((r) => (r[0] === "link" ? ["link", "Link", "⌘K", "⇧⌘U"] : r))]],
  ["Objects", [["duplicate", "Duplicate", "⌘D"], ["group", "Group", "⌘G"], ["ungroup", "Ungroup", "⇧⌘G"], ["lock", "Lock or unlock", "⇧⌘L"],
    ["nudge", "Move a little", "Arrows"], ["nudgeMore", "Move more", "⇧Arrows"], ["order", "Change the order, of slides too", "⌥Arrows"], ...ORDER, ...ALIGN]],
  ["View", [["present", "Present", "⌘↵"], ["presentFirst", "Present from the beginning", "⇧⌘↵"], ["presentGo", "Go to a slide while presenting", "1–9"],
    ["zoomIn", "Zoom in", "⌘+"], ["zoomOut", "Zoom out", "⌘-"], ["fit", "Fit the slide", "⌘0"], ["zoomSel", "Zoom to selection", "⇧2"],
    ["zoom100", "Zoom to 100%", "⇧0"], ["pan", "Hold to move the view", "Space"], ["strip", "Show or hide the slide thumbnails", "⌘\\"],
    ["toolbar", "Show or hide the bottom toolbar", "⌥⌘."]]],
];
const SHEET = [
  ["Move around", [["area", "Next area: top bar, sheet, panel, tools", "F6", "⌘F6"], AREAS[1], ["move", "One cell along", "Arrows"], ["extend", "Select more cells", "⇧Arrows"], ["jump", "To the edge of the cells filled in", "⌘Arrows"], ["jumpExtend", "Select to that edge", "⇧⌘Arrows"],
    ["cellNext", "Cell to the right", "⇥"], ["cellPrev", "Cell to the left", "⇧⇥"], ["cellUp", "Cell above", "⇧↵"], ["inside", "Round inside the cells selected", "↵", "⇥", "⇧↵", "⇧⇥"], ["rowStart", "Start of the row", "Home"], ["rowEnd", "End of the row", "End"], ["rowExtend", "Select to the start or end of the row", "⇧Home", "⇧End"],
    ["sheetStart", "First cell", "⌘Home"], ["sheetEnd", "Last cell filled in", "⌘End"], ["sheetExtend", "Select to the first or last cell", "⇧⌘Home", "⇧⌘End"],
    ["pageDown", "A screen down", "Page Down"], ["pageUp", "A screen up", "Page Up"], ["row", "Select the row", "⇧Space"], ["column", "Select the column", "⌃Space"],
    ["all", "Select the block around the cell, then everything", "⌘A"], ["toCell", "Scroll to the selected cell", "⌘⌫"], ["tabNext", "Next tab", "⌥↓", "⌃Page Down"], ["tabPrev", "Tab before", "⌥↑", "⌃Page Up"],
    ["menu", "Menu of the cell", "⇧F10"]]],
  ["Cells", [["edit", "Edit the cell", "↵", "F2"], ["clear", "Empty the cells", "⌫"], ["choose", "Open its dropdown, date or filter", "⌥↓"], ["bold", "Bold", "⌘B"], ["italic", "Italic", "⌘I"], ["underline", "Underline", "⌘U"], ["strike", "Strikethrough", "⇧⌘X"],
    ["fillDown", "Fill down", "⌘D"], ["fillRight", "Fill right", "⌘R"], ["sum", "Add up the numbers above, or to the left", "⌥="], ["insert", "Insert as many rows or columns as are selected", "⌥⌘="], ["remove", "Delete the rows or columns selected", "⌥⌘-"],
    ["today", "Today's date", "⌘;"], ["now", "The time now", "⇧⌘;"], ["tick", "Tick the checkbox", "Space"], ["at", "A date, person or render", "@"], ["note", "Note", "⇧F2"], ["link", "Link", "⌘K"], ["openLink", "Open the link", "⌥↵"]]],
  ["How a number shows", [["asNumber", "With two decimals", "⌃⇧1"], ["asTime", "As a time", "⌃⇧2"], ["asDate", "As a date", "⌃⇧3"], ["asMoney", "As money", "⌃⇧4"], ["asPercent", "As a percent", "⌃⇧5"], ["asScience", "Scientific, 1.23E+03", "⌃⇧6"]]],
  ["While typing in a cell", [["done", "Done, and one cell down", "↵"], ["fillTyped", "Into every selected cell", "⌘↵"], ["newline", "New line in the cell", "⌥↵"], ["dollar", "Fix a reference in a formula: $A$1", "F4"], ["cancel", "Leave it as it was", "Esc"]]],
  ["General", [...UNDO, ["cut", "Cut", "⌘X"], ["copy", "Copy", "⌘C"], ["paste", "Paste", "⌘V"], ["pasteValues", "Paste the values only", "⇧⌘V"], ["pasteFormats", "Paste the formats only", "⌥⌘V"], ["formulas", "Show formulas, and back", "⌃`"],
    ["comment", "Comment on the cell", "⌥⌘M"], ["find", "Find", "⌘F"], ["search", "Search every render", "⇧⌘K"], ["replace", "Find and replace", "⇧⌘H"], ["print", "Print the tab as you see it", "⌘P"], FULL, ["toolbar", "Show or hide the bottom toolbar", "⌥⌘."], HELP]],
];
const DATA_WALK = [...AREAS, ["next", "Next figure, chart, table or field", "⇥"], ["prev", "The one before", "⇧⇥"], ["in", "Go in: a figure’s source and comments, a chart’s numbers, a table’s cells", "↵"],
  ["cells", "One cell along, inside a table", "Arrows"], ["rowEnds", "First or last cell of the row", "Home", "End"],
  ["menu", "Its menu: Show as, Full width, Move", "⇧F10"]];
const DATA_LOOK = [COMMENT, ["sources", "Sources, and back", "S"], ...ALWAYS, ["print", "Print or save as PDF", "⌘P"], ["save", "Saved as you make it: says so", "⌘S"], FULL, ["toolbar", "Show or hide the bottom toolbar", "⌥⌘."], ["post", "Post the comment you are writing", "⌘↵"], HELP_Q];
const DATA_SHORT = ["In a Visual short", [["playShort", "Play or pause", "Space", "K"], ["chapter", "Next or previous chapter", "→", "←"]]];
const DATA = [
  ["Move around", [...DATA_WALK, ["cancel", "Out again, or back to Select", "Esc"]]],
  ["Tools", [["select", "Select", "V"], ["pencil", "Edit words", "E"]]],
  ["While editing words", [["done", "Save, and leave the text", "↵"], ["newline", "New line", "⇧↵"], ["bold", "Bold", "⌘B"], ["italic", "Italic", "⌘I"]]],
  ["General", [["undo", "Undo", "⌘Z"], ["redo", "Redo", "⇧⌘Z", "⌘Y"], ...DATA_LOOK]],
  DATA_SHORT,
];
// A dashboard you can only look at.
const DATA_READ = [["Move around", [...DATA_WALK, ["cancel", "Out again", "Esc"]]], ["General", DATA_LOOK], DATA_SHORT];
const SYSTEM = [["General", [...UNDO, ...ALWAYS, FULL, ["commit", "Keep a value typed in", "↵"], ["cancel", "Leave it as it was", "Esc"], HELP_Q]]];

const DOC_OUTLINE = ["Tabs and outline", [["moveTab", "Along the tabs or the headings", "↑", "↓", "Home", "End"], ["openTab", "Open the tab, or go to the heading", "↵"], ["renameTab", "Rename the tab", "F2"], ["tabMenu", "The tab’s menu", "⇧F10"], ["deleteTab", "Delete the tab", "⌫"]]];
const DOC = [
  ["General", [["help", "Keyboard shortcuts", "⌘/", "?"], ["undo", "Undo", "⌘Z"], ["redo", "Redo", "⇧⌘Z", "⌘Y"], ["all", "Select all", "⌘A"], ["find", "Find", "⌘F"], ["replace", "Find and replace", "⇧⌘H"],
    ["search", "Search every render", "⇧⌘K"], ["area", "Out of the text to the next area; in a table or on a chart, its menu first", "F6", "⌘F6"], ["areaBack", "Area before", "⇧F6", "⇧⌘F6"],
    ["bar", "To the toolbar, and back", "⌥F10"],
    ["close", "Close a menu, a card or a comment", "Esc"], FULL, ["toolbar", "Show or hide the bottom toolbar", "⌥⌘."]]],
  ["Insert while typing", [["slash", "A block: table, chart, diagram, list…", "/"], ["at", "A date, person, tab or render", "@"], ["emoji", "An emoji by name", ":"], ["pageBreak", "Page break (out of a checklist, a toggle or a table)", "⌘↵"], ["footnote", "Footnote", "⌥⌘F"]]],
  ["Text", [["bold", "Bold", "⌘B"], ["italic", "Italic", "⌘I"], ["underline", "Underline", "⌘U"], ["strike", "Strikethrough", "⇧⌘X", "⇧⌘S"], ["codeMark", "Code", "⌘E"], ["link", "Link", "⌘K"],
    ["openLink", "Open the link, date, dropdown or footnote", "⌥↵"]]],
  ["Blocks", [["plain", "Normal text", "⌥⌘0"], ["heading", "Heading 1 to 6", "⌥⌘1–6"], ["fold", "Fold or open the section", "⌥⌘↵"], ["numbers", "Numbered list", "⇧⌘7"],
    ["bullets", "Bulleted list", "⇧⌘8"], ["checks", "Checklist", "⇧⌘9"], ["tick", "Tick the item, or open the toggle", "⌘↵"], ["quote", "Quote", "⇧⌘B"], ["code", "Code block", "⌥⌘C"],
    ["newline", "New line in the same block", "⇧↵"], ["indent", "Indent (F6 leaves the text)", "⇥", "⌘]"], ["outdent", "Outdent", "⇧⇥", "⌘["], ["moveup", "Move the line or block up (a heading's section, a table's row)", "⌃⇧↑"], ["movedown", "Move it down", "⌃⇧↓"]]],
  ["Tables, charts and diagrams", [["cell", "Next cell, or a new row from the last", "⇥"], ["cellPrev", "Cell before", "⇧⇥"], ["again", "Do the last row or column change again", "F4", "⌥⌘Y"],
    ["editArt", "Change the chart or diagram, or see a chart’s numbers while suggesting", "↵", "F2"],
    ["deleteArt", "Delete the chart or diagram", "⌫"]]],
  DOC_OUTLINE,
  ["Comments", [["comment", "Comment on what is selected, or open the comment at the caret", "⌥⌘M"], HIDE_COMMENTS, ["post", "Post the comment", "↵"], ["postLine", "New line in a comment", "⇧↵"]]],
];
// A doc you can only read.
const DOC_READ = [["General", [["help", "Keyboard shortcuts", "⌘/", "?"], ["all", "Select all", "⌘A"], ...AREAS.map(([id, name, ...keys]) => [id, name.replace(/:.*/, ""), ...keys]), ["open", "Fold a section, open a toggle, see a chart’s numbers", "↵"], HIDE_COMMENTS, ...ALWAYS, FULL]],
  [DOC_OUTLINE[0], DOC_OUTLINE[1].slice(0, 2)]];
const CODE = [
  ["Code", [["save", "Save now", "⌘S"], ["undo", "Undo", "⌘Z"], ["redo", "Redo", "⇧⌘Z"], ["find", "Find and replace", "⌘F"], ["leave", "Leave the editor with Tab", "Esc Tab"]]],
  ["Render", [["comment", "Comment", "C", "⌥⌘M"], ["zoom", "Zoom a drawing", "+", "-"], ["fit", "Fit a drawing", "0"], FULL, ["cancel", "Leave full screen", "Esc"], ["search", "Search every render", "⌘K", "⇧⌘K"], HELP_Q]],
];
const MOTION = [
  ["Move around", [...AREAS, ["next", "Next thing in the scene", "⇥"], ["prev", "The one before", "⇧⇥"], ["in", "Edit the words", "↵"], ["up", "Up a level", "⇧↵"], ["menu", "Menu of what is selected", "⇧F10"]]],
  ["Play", [["play", "Play or pause", "Space"], ["frameBack", "One frame back", ","], ["frameOn", "One frame on", "."], ["step", "One frame, or move what is selected", "Arrows"],
    ["stepMore", "One second, or move it more", "⇧Arrows"], ["prevScene", "Scene before", "Page Up"], ["nextScene", "Next scene", "Page Down"], ["start", "To the start", "Home"], ["end", "To the end", "End"],
    ["full", "Full screen", "F", "⇧⌘F"], ["mute", "Sound on or off", "M"], ["loop", "Loop", "L"]]],
  ["Change", [...UNDO, ["text", "Add a text", "T"], ["split", "Split the scene, sound or caption here", "S"], ["copy", "Copy", "⌘C"], ["paste", "Paste", "⌘V"], ["duplicate", "Duplicate", "⌘D"], ["delete", "Delete", "⌫"],
    ["front", "Bring to front", "]"], ["back", "Send to back", "["], ["order", "Change the order", "⌥Arrows"]]],
  ["View", [["zoomIn", "Zoom in on the timeline", "+"], ["zoomOut", "Zoom out on the timeline", "-"], ["fit", "Whole timeline in view", "0"], ["cancel", "Let go, or leave full screen", "Esc"], ["print", "Print the scenes", "⌘P"], COMMENT, ...ALWAYS, HELP]],
];
const TABLES = { motion: MOTION, design: DESIGN, whiteboard: WHITEBOARD, slides: SLIDES, sheet: SHEET, data: DATA, "design-system": SYSTEM, doc: DOC, code: CODE };

// Read-only: only the keys that look, move the view or copy out; the rest would only say "Read-only".
const LOOKS = new Set(["area", "areaBack", "next", "prev", "in", "up", "menu", "nextBoard", "prevBoard", "copy", "all", "find", "search", "comment", "copyLink", "copyPng", "help", "full",
  "select", "hand", "nextSlide", "prevSlide", "first", "last", "ask", "copyProps", "print", "cancel", "leave", "nextPage", "prevPage",
  "move", "extend", "jump", "cellNext", "cellPrev", "cellUp", "rowStart", "rowEnd", "jumpExtend", "sheetStart", "sheetEnd", "pageDown", "pageUp", "row", "column",
  "inside", "rowExtend", "sheetExtend", "toCell", "tabNext", "tabPrev", "formulas", "openLink"]);
export function keyList(kind, { readOnly = false } = {}) {
  if (readOnly && kind === "doc") return DOC_READ;
  if (readOnly && kind === "data") return DATA_READ;
  const table = TABLES[kind] || SYSTEM;
  if (!readOnly || kind === "code") return table;
  return table.map(([g, rows]) => [g, g === "View" || g === "Play" ? rows : rows.filter(([id]) => LOOKS.has(id))]).filter(([, rows]) => rows.length);
}
export const readOnlyDesignKeys = () => keyList("design", { readOnly: true });

// ---------- a key as people read it, and the press it stands for

const NAMED = { "↵": ["Enter"], "⌫": ["Backspace", "Delete"], "⇥": ["Tab"], "→": ["ArrowRight"], "←": ["ArrowLeft"], "↑": ["ArrowUp"], "↓": ["ArrowDown"],
  Arrows: ["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"], "Page Down": ["PageDown"], "Page Up": ["PageUp"], Esc: ["Escape"], Space: [" "], Home: ["Home"], End: ["End"] };
const CODES = { ".": "Period", ",": "Comma", "/": "Slash", "]": "BracketRight", "[": "BracketLeft" };
export function readKey(text) {
  const m = /^([⇧⌥⌘⌃]*)([\s\S]+)$/.exec(text), k = { text, shift: m[1].includes("⇧"), alt: m[1].includes("⌥"), mod: m[1].includes("⌘"), ctrl: m[1].includes("⌃"), base: m[2] };
  const run = /^(\d)–(\d)$/.exec(k.base);
  if (run) k.keys = Array.from({ length: run[2] - run[1] + 1 }, (_, i) => String(Number(run[1]) + i));
  else k.keys = NAMED[k.base] || (/^F\d+$/.test(k.base) ? [k.base] : [k.base.toLowerCase()]);
  // One letter, digit or sign by itself: these are the ones people can turn off.
  k.single = !k.mod && !k.alt && !k.ctrl && !NAMED[k.base] && !/^F\d+$/.test(k.base);
  return k;
}
// The bracket a press means: by the letter typed, or, when Option on a Mac types another one (‘ “), by the key itself,
// except where that key types + or = (German, Nordic layouts: ⌘+ is zoom there, not Bring forward).
export function bracketOf(e) {
  if (e.key === "]" || e.key === "[") return e.key;
  if (!IS_MAC || !e.altKey || /^[+=*~±≠]$/.test(e.key)) return null;
  return e.code === "BracketRight" ? "]" : e.code === "BracketLeft" ? "[" : null;
}
export const modOf = (e) => (IS_MAC ? !!e.metaKey && !e.ctrlKey : !!e.ctrlKey && !e.metaKey);
export function isKey(k, e) {
  const key = String(e.key), low = key.toLowerCase(), code = e.code || "";
  if (k.ctrl ? !e.ctrlKey || e.metaKey : k.mod ? !modOf(e) : e.metaKey || e.ctrlKey) return false;
  if (k.alt !== !!e.altKey) return false;
  if (k.base === "]" || k.base === "[") return !e.shiftKey && bracketOf(e) === k.base;
  // Signs come with or without Shift, as the keyboard has them.
  if (k.base === "+") return key === "+" || key === "=";
  if (k.base === "-") return key === "-" || key === "_" || key === "−" || (k.alt && !e.shiftKey && key === "–");
  // (Option types ≠ and – on a Mac. The minus goes by its sign alone, since it deletes: its place is ß on a German keyboard.)
  if (k.base === "=") return key === "=" || (k.alt && (key === "≠" || (code === "Equal" && !e.shiftKey)));
  if (k.base === "`") return !e.shiftKey && (key === "`" || code === "Backquote");
  // ; and : wherever the keyboard has them: Shift+; is : on an American one, and ; needs Shift itself on a German one.
  if (k.base === ";") return key === (k.shift ? ":" : ";");
  if (["?", "@", ":", "#"].includes(k.base)) return key === k.base;
  // (By its place only where the keyboard has no Latin signs: on a German or Nordic one that key is the minus.)
  if (k.base === "/") return key === "/" || (code === "Slash" && !e.shiftKey && /[^\x00-\x7f]/.test(key));
  if (k.base === "\\" || k.base === "'") return !k.shift && key === k.base;
  if (/^\d/.test(k.base)) {
    // ⇧1 types another sign on every layout, and a French keyboard types its digits with Shift.
    if (k.shift) return !!e.shiftKey && k.keys.some((d) => code === "Digit" + d || (!code && key === d));
    return k.keys.some((d) => key === d || (!e.shiftKey && code === "Digit" + d));
  }
  if (k.shift !== !!e.shiftKey) return false;
  if (k.base in CODES) return key === k.base || code === CODES[k.base];
  if (/^[a-z]$/.test(k.keys[0])) return low === k.keys[0] || ((e.altKey || /[^\x00-\x7f]/.test(key)) && code === "Key" + k.keys[0].toUpperCase());
  return k.keys.includes(key);
}
const READ = new Map();
function readTable(kind) {
  if (!READ.has(kind)) READ.set(kind, keyList(kind).flatMap(([, rows]) => rows.map(([id, , ...keys]) => ({ id, keys: keys.filter((t) => !/ Tab$/.test(t)).map(readKey) }))));
  return READ.get(kind);
}
// What a press is in a type's table: a Set of ids (a key can stand for more than one, at different moments). A letter by
// itself is nothing while single-key shortcuts are turned off.
export function pressed(kind, e) {
  const off = !singleKeys(), out = new Set();
  for (const { id, keys } of readTable(kind)) if (keys.some((k) => !(off && k.single) && isKey(k, e))) out.add(id);
  return out;
}

// The press that opens the list (⌘/, or ? where the list has it), on the page's own listener (artifact.js). Not in a field
// (a sheet's grid, .sx-sink, is none: nobody types there yet), and a doc listens itself (doc-keys.js). A ? that something
// else took, or typed over a menu, a dialog, Play or an old version, opens nothing.
export function asksShortcuts(e, kind) {
  if (kind === "doc" || !TABLES[kind] || e.target?.closest?.("input, textarea:not(.sx-sink), select, [contenteditable], dialog")) return false;
  if (!pressed(kind, e).has("help")) return false;
  return e.key !== "?" || (!e.defaultPrevented && !document.querySelector(".menu, .player, dialog[open], .play-open, .vh-viewing"));
}

const MOD_NAMES = { "⇧": "Shift", "⌥": "Alt", "⌘": "Ctrl", "⌃": "Ctrl" };
function caps(k) {
  const m = /^([⇧⌥⌘⌃]*)([\s\S]+)$/.exec(k), rest = m[2] === "Arrows" ? ["←", "↑", "↓", "→"] : [m[2]];
  return [...[...m[1]].map((c) => (IS_MAC ? c : MOD_NAMES[c])), ...rest].map((p) => `<kbd${p.length > 1 ? ' class="wide"' : ""}>${esc(p)}</kbd>`).join("");
}

export function openShortcuts(kind = "design", { readOnly = false } = {}) {
  document.querySelector(".keys-dialog")?.close();
  const groups = keyList(kind, { readOnly });
  const d = document.createElement("dialog");
  d.className = "oa-dialog keys-dialog";
  d.setAttribute("aria-labelledby", "keys-title");
  const col = (gs) => gs.map(([g, rows]) => `<section><h3>${esc(g)}</h3>${rows.map(([, name, ...keys]) =>
    `<div class="krow"><span>${esc(name)}</span><span class="kk">${keys.map(caps).join('<span class="or">or</span>')}</span></div>`).join("")}</section>`).join("");
  // Two columns of about the same height.
  const size = groups.map(([, rows]) => rows.length + 2), total = size.reduce((x, y) => x + y, 0);
  let half = 0;
  for (let n = 0; half < groups.length - 1 && n + size[half] / 2 < total / 2; half++) n += size[half];
  const singles = groups.some(([, rows]) => rows.some(([, , ...keys]) => keys.some((k) => readKey(k).single)));
  d.innerHTML = `<div class="sh-head"><h2 id="keys-title">Keyboard shortcuts</h2><button type="button" class="icon-btn sh-close" aria-label="Close">${icon("x", 16)}</button></div>
    <div class="kcols"><div>${col(groups.slice(0, half))}</div><div>${col(groups.slice(half))}</div></div>
    ${singles ? `<label class="kswitch"><span><strong>Single-key shortcuts</strong><span class="faint">${kind === "doc" ? "? opens this list while you aren't typing. Turn it off when it gets in the way." : "Tools and actions on one key, like V, T or [. Turn them off when they get in the way."}</span></span>
      <input type="checkbox" role="switch" ${singleKeys() ? "checked" : ""}></label>` : ""}`;
  document.body.append(d);
  d.querySelector(".sh-close").addEventListener("click", () => d.close());
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  d.addEventListener("close", () => d.remove());
  d.querySelector(".kswitch input")?.addEventListener("change", (e) => setSingleKeys(e.target.checked));
  d.showModal();
  d.querySelector(".sh-close").focus();
  return d;
}
