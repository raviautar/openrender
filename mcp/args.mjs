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
  id: ["artifact_id", "artifact", "render_id", "render", "doc_id", "document_id", "deck_id", "sheet_id", "spreadsheet_id", "workbook_id", "design_id", "canvas_id", "whiteboard_id", "dashboard_id", "design_system_id", "system_id", "code_id"],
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
  layout: ["template"], theme_css: ["css", "theme"],
  resolve: ["resolved"],
};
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
  if (Array.isArray(v)) return types.includes("array") && s.items ? v.map((x) => shaped(x, s.items)) : v;
  if (isObj(v)) {
    if (types.includes("object")) return s.properties ? fields(v, s.properties) : v;
    if (types.includes("array") && typesOf(s.items).includes("object")) return [shaped(v, s.items)];
  }
  return v;
}
function fields(v, props) {
  const out = {};
  for (const [k, x] of Object.entries(v)) out[k] = Object.hasOwn(props, k) ? shaped(x, props[k]) : x;
  return out;
}

const SAY = { string: "text", array: "a list", object: "an object", number: "a number", integer: "a whole number", boolean: "true or false", null: "null" };
function fits(v, s) {
  const types = typesOf(s);
  if (!types.length) return true;
  return types.some((t) => (t === "array" ? Array.isArray(v) : t === "object" ? isObj(v) : t === "null" ? v === null : t === "integer" ? Number.isInteger(v) : t === "number" ? Number.isFinite(v) : typeof v === t));
}

// args for the tool def ({name, inputSchema}), or an error that says everything that is wrong with them.
export function readArgs(def, given, ToolError) {
  const s = def.inputSchema, props = s.properties || {}, names = Object.keys(props);
  const args = {}, strange = [];
  for (const [k, v] of Object.entries(given)) {
    if (Object.hasOwn(props, k)) args[k] = v; else strange.push(k);
  }
  const left = [], also = (n, k) => ALSO[n]?.some((x) => plain(x) === plain(k));
  // One edit's own fields beside id, where a list of edits goes.
  for (const list of ["edits", "items", "ops"]) {
    const each = props[list]?.items?.properties;
    const own = each && args[list] == null ? strange.filter((k) => Object.hasOwn(each, k)) : [];
    if (own.length && own.length === strange.length) { args[list] = [Object.fromEntries(own.map((k) => [k, given[k]]))]; strange.length = 0; }
  }
  for (const k of strange) {
    if (given[k] === undefined) continue;
    const to = names.find((n) => plain(n) === plain(k)) || names.find((n) => args[n] === undefined && also(n, k)) || names.find((n) => also(n, k));
    // A range where the top left cell goes.
    if (!to && k === "range" && props.at && args.at === undefined && /^\$?[A-Z]+\$?\d+(:|$)/i.test(String(given[k]))) { args.at = String(given[k]).split(":")[0]; continue; }
    if (to && args[to] === undefined) args[to] = given[k]; else left.push([k, to]);
  }
  const bad = left.map(([k, to]) => {
    if (to) return `both ${to} and ${k} were given; ${k} is not an argument`;
    const near = nearest(k, names);
    return `${k} is not an argument${near ? ` (did you mean ${near}?)` : ""}`;
  });
  for (const k of names) {
    if (args[k] === undefined) continue;
    if (args[k] === null) continue;      // the tool knows what null means there: nothing, or take it off
    args[k] = shaped(args[k], props[k]);
    if (!fits(args[k], props[k])) bad.push(`${k} is ${typesOf(props[k]).map((t) => SAY[t] || t).join(" or ")}`);
  }
  if (!bad.length) return args;
  const need = (s.required || []).filter((k) => args[k] == null || args[k] === "");
  if (need.length) bad.push(`${need.join(", ")} ${need.length === 1 ? "is" : "are"} needed`);
  const takes = names.map((k) => ((s.required || []).includes(k) ? `${k} (needed)` : k)).join(", ");
  throw new ToolError(`Nothing was done: ${bad.join("; ")}. ${def.name} takes ${takes || "no arguments"}.`);
}
