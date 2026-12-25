// What an agent gave a tool, put right against the tool's schema before its handler runs. An argument nobody knows was
// once dropped without a word (a title sent as "name" made an "Untitled document"), so:
//   a slip with one plain meaning is taken as meant: artifact_id for id, designSystem for design_system, "390" for 390,
//   a list given as its JSON text, one edit where a list of edits goes
//   anything else that doesn't fit is refused before anything is done, with every problem at once and what the tool takes
//
// One place for every tool, here and on the hosted site (mcp/tools.mjs calls it).

// Other names agents use, by the argument they mean. Taken only when the tool has that argument, doesn't have the
// other name, and the argument itself wasn't given.
const ALSO = {
  id: ["artifact_id", "artifact", "render_id", "render", "doc_id", "document_id", "deck_id", "sheet_id", "spreadsheet_id", "workbook_id", "design_id", "canvas_id", "whiteboard_id", "dashboard_id", "design_system_id", "system_id", "code_id", "motion_id", "animation_id"],
  title: ["name", "artifact_title", "artifact_name", "new_title"],
  name: ["title", "new_name", "page_name", "board_name", "board"],
  html: ["content", "markup", "code"],
  markdown: ["content", "text", "md", "body"],
  content: ["text", "data", "body"],
  code: ["text", "content", "source"],
  text: ["message", "body", "reply", "comment", "content", "code"],
  path: ["file", "file_path", "filename", "file_name"],
  w: ["width"], h: ["height"],
  page: ["page_id"], slide: ["slide_id", "slide_number", "number"], note: ["note_id"], thread: ["thread_id", "comment_id", "comment"],
  version: ["version_id"], change: ["change_id"], tab: ["tab_id", "tab_title", "sheet", "sheet_name"], copy_of: ["copy", "duplicate_of"], boards: ["board_names"], sheet: ["sheet_name"],
  query: ["q", "search", "text", "term"],
  values: ["cells", "rows", "data"], fmt: ["format", "number_format"],
  edits: ["changes"], ops: ["operations"], items: ["elements"], ids: ["items", "item_ids"],
  notes: ["speaker_notes"], points: ["bullets"],
  motion: ["file", "animation", "json", "content"], scenes: ["scene", "scene_id"], times: ["time", "t", "at", "seconds"],
  layout: ["template"], theme_css: ["css", "theme"],
  resolve: ["resolved"],
  format: ["type"], type: ["kind"], kind: ["type"], at: ["cell"],
};
// Where such a name means something else: a board's title isn't its file's name, and the wrong board would go.
// Where a tool's fields go that it takes one level down, said when they came beside id.
const INSIDE = {
  design_ops: 'Each op goes in ops: [{"op": "board.update", "file": "Home", "set": {"w": 390}}]',
  deck_ops: 'Each op goes in ops: [{"op": "slide.update", "slide": 2, "notes": "…"}]',
  whiteboard_ops: 'Each op goes in ops: [{"op": "item.update", "id": "…", "set": {"text": "…"}}]',
  edit_sheet: 'Each op goes in ops: [{"op": "rows.insert", "at": 5}]',
  edit_motion: 'Each op goes in ops: [{"op": "el.set", "el": "title", "set": {"text": "…"}}]',
  update_items: 'Each item goes in items, its fields beside its id: [{"id": "…", "text": "…"}]',
  edit_dashboard: 'Each write goes in writes: [{"op": "set", "path": "dash/meta", "data": {"title": "…"}}]',
  write_design_system: 'The files go in files, each as its text: {"README.md": "…"}',
  add_comment: 'Where it sits goes in on: {"on": {"board": "Home", "x": 40, "y": 60}}',
  render_storage: 'What to save goes in set: {"set": {"<key>": "<text>"}}',
  write_file: 'The bytes go in content with encoding: "base64", or give from, the file\'s path',
};
// A slide's words given beside its layout, where they go in text (viewer/slide-layouts.js has each layout's keys).
const SLIDE_WORDS = /^(title|subtitle|eyebrow|body|points|bullets|table|quote|by|caption|image|(left|right)(_title)?|(figure|label)[1-4])$/;
const NOT_ALSO = { remove_board: ["title"] };
const plain = (k) => String(k).replace(/[^A-Za-z0-9]/g, "").toLowerCase();
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const typesOf = (s) => (s?.type == null ? [] : Array.isArray(s.type) ? s.type : [s.type]);

// How far two names are apart, in letters.
function apart(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
export function nearest(word, list) {
  const w = plain(word);
  let best = null, at = Infinity;
  for (const x of list) {
    const p = plain(x), d = p === w ? 0 : w.length > 2 && p.length > 2 && (p.includes(w) || w.includes(p)) ? 1 : apart(w, p);
    if (d < at) { at = d; best = x; }
  }
  return at <= (w.length < 3 ? 0 : w.length < 4 ? 1 : Math.max(2, Math.floor(w.length / 3))) ? best : null;
}

// A value as the schema has it, where only its form is off.
function shaped(v, s) {
  const types = typesOf(s);
  if (!types.length) return v;
  if (typeof v === "string") {
    if (types.includes("string")) return v;
    const t = v.trim();
    if ((types.includes("array") && t[0] === "[") || (types.includes("object") && t[0] === "{")) { try { return shaped(JSON.parse(t), s); } catch { return v; } }
    if (types.includes("array") && t[0] === "{") { try { return shaped([JSON.parse(t)], s); } catch { return v; } }
    if ((types.includes("number") || types.includes("integer")) && /^-?\d+(\.\d+)?(px)?$/.test(t)) return parseFloat(t);
    if (types.includes("boolean") && /^(true|false)$/i.test(t)) return t.toLowerCase() === "true";
    if (types.includes("null") && t === "null") return null;
    return types.includes("array") && typesOf(s.items).includes("string") && t ? [v] : v;
  }
  if (typeof v === "number" && types.includes("string") && !types.includes("number")) return String(v);
  // A text where a list of texts goes is a list of one, but not inside a list: ["a", "b"] for rows is one row or two.
  if (Array.isArray(v)) return types.includes("array") && s.items ? v.map((x) => (typeof x === "string" && typesOf(s.items).includes("array") && !/^\s*\[/.test(x) ? x : shaped(x, s.items))) : v;
  if (isObj(v)) {
    if (types.includes("object")) return s.properties ? fields(v, s.properties) : v;
    if (types.includes("array") && typesOf(s.items).includes("object")) return [shaped(v, s.items)];
  }
  return v;
}
// What one edit's two texts are called elsewhere.
const EDIT = { find: ["old", "old_string", "old_str", "old_text", "search"], replace: ["new", "new_string", "new_str", "new_text", "with", "replacement"] };
const editField = (k, props) => (Object.hasOwn(props, k) ? k : props.find && props.replace && Object.keys(EDIT).find((n) => EDIT[n].includes(k))) || null;
function fields(v, props) {
  const out = {};
  for (const [k, x] of Object.entries(v)) { const to = editField(k, props), n = to && (to === k || !Object.hasOwn(v, to)) ? to : k; out[n] = Object.hasOwn(props, n) ? shaped(x, props[n]) : x; }
  return out;
}

const SAY = { string: "text", array: "a list", object: "an object", number: "a number", integer: "a whole number", boolean: "true or false", null: "null" };
function fits(v, s) {
  const types = typesOf(s);
  if (!types.length) return true;
  return types.some((t) => (t === "array" ? Array.isArray(v) : t === "object" ? isObj(v) : t === "null" ? v === null : t === "integer" ? Number.isInteger(v) : t === "number" ? Number.isFinite(v) : typeof v === t));
}

// args for the tool def ({name, inputSchema, reads?}), or an error that says everything that is wrong with them.
export function readArgs(def, given, ToolError) {
  // reads: arguments whose every field is known here, where the schema a client pays for only names them.
  const s = def.inputSchema, props = { ...s.properties, ...def.reads }, names = Object.keys(props);
  const args = {}, strange = [];
  let range = null;
  for (const [k, v] of Object.entries(given)) {
    if (Object.hasOwn(props, k)) args[k] = v; else strange.push(k);
  }
  // A write's answer names its version beside the base, and a small model sent that one back: a base is hex (lib/base.mjs),
  // so it says nothing, and what this connection last read counts.
  if (typeof args.base === "string" && /^v/.test(args.base)) delete args.base;
  if (def.name === "add_slide" && args.html == null && (args.text == null || isObj(args.text))) {
    const words = strange.filter((k) => SLIDE_WORDS.test(k));
    if (words.length) { args.text = { ...Object.fromEntries(words.map((k) => [k, given[k]])), ...args.text }; for (const k of words) strange.splice(strange.indexOf(k), 1); }
  }
  const left = [], also = (n, k) => !NOT_ALSO[def.name]?.includes(k) && ALSO[n]?.some((x) => plain(x) === plain(k));
  // One edit's own fields beside id, where a list of edits goes.
  for (const list of ["edits", "items", "ops"]) {
    const each = props[list]?.items?.properties;
    const own = each && args[list] == null ? strange.filter((k) => editField(k, each)) : [];
    if (own.length && own.length === strange.length) { args[list] = [Object.fromEntries(own.map((k) => [k, given[k]]))]; strange.length = 0; }
  }
  for (const k of strange) {
    if (given[k] === undefined) continue;
    const to = names.find((n) => plain(n) === plain(k)) || names.find((n) => args[n] === undefined && also(n, k)) || names.find((n) => also(n, k));
    // A range where the top left cell goes.
    if (!to && k === "range" && props.at && args.at === undefined && /^\$?[A-Z]+\$?\d+(:|$)/i.test(String(given[k]))) { args.at = String(given[k]).split(":")[0]; range = String(given[k]); continue; }
    if (to && args[to] === undefined) args[to] = given[k]; else left.push([k, to]);
  }
  const bad = left.map(([k, to]) => {
    if (to) return `both ${to} and ${k} were given; ${k} is not an argument`;
    let near = nearest(k, names);
    if (near && plain(k).length < 6 && apart(plain(k), plain(near)) > 1 && !plain(near).includes(plain(k))) near = null;      // a short word two letters off is another word
    return `${k} is not an argument${near ? ` (did you mean ${near}?)` : ""}`;
  });
  for (const k of names) {
    if (args[k] === undefined) continue;
    if (args[k] === null) continue;      // the tool knows what null means there: nothing, or take it off
    args[k] = shaped(args[k], props[k]);
    if (!fits(args[k], props[k])) bad.push(`${k} is ${typesOf(props[k]).map((t) => SAY[t] || t).join(" or ")}`);
  }
  // More values than the range they were meant for would go over what stands beside it.
  if (range && Array.isArray(args.values)) {
    const m = /^\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)$/i.exec(range), n = (w) => [...w.toUpperCase()].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0);
    const rows = args.values.length, cols = Math.max(0, ...args.values.map((r) => (Array.isArray(r) ? r.length : 1)));
    if (m && (rows > Math.abs(m[4] - m[2]) + 1 || cols > Math.abs(n(m[3]) - n(m[1])) + 1)) bad.push(`the values are ${rows} row${rows === 1 ? "" : "s"} of ${cols}, more than ${range} holds`);
  }
  if (!bad.length) return args;
  const need = (s.required || []).filter((k) => args[k] == null || args[k] === "");
  if (need.length) bad.push(`${need.join(", ")} ${need.length === 1 ? "is" : "are"} needed`);
  const takes = names.filter((k) => k !== "confirm").map((k) => ((s.required || []).includes(k) ? `${k} (needed)` : k)).join(", ");
  throw new ToolError(`Nothing was done: ${bad.join("; ")}. ${left.length && INSIDE[def.name] ? `${INSIDE[def.name]}. ` : ""}${def.name} takes ${takes || "no arguments"}.`);
}
