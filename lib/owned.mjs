// The files inside an artifact that OpenRender keeps itself, and the ones that hold an artifact together. The files
// API (PUT and DELETE /api/artifacts/<id>/files/<path>) asks here first.
//
// Kept by OpenRender: never written or deleted as a file. comments.json is the only copy of every thread (no version
// holds it), so writing it by hand could lose them all.
// Holding it together: canvas.json, deck.json and the like. They can be written whole, when what is written is that
// kind of file; never deleted, which would leave an artifact that no longer opens.

import { whyNotItem, normalize } from "../viewer/canvas-ops.js";
import { same } from "./take-back.mjs";

const COMMENTS = "comments and chat are kept by OpenRender: read them with list_comments, answer with reply_to_comment and close them with its resolve (over HTTP: /api/artifacts/<id>/comments; in a shell: openrender comments, reply and resolve)";
const OWNED = [
  ["artifact.json", "artifact.json is kept by OpenRender: organize_artifact changes the title, folder or pin, delete_artifact deletes it"],
  ["comments.json", COMMENTS],
  ["timer.json", "timer.json is the shared timer, kept by OpenRender: set it with whiteboard_ops {timer} (over HTTP: POST /api/artifacts/<id>/timer)"],
  ["doc/suggestions.json", "a doc's suggestions are kept by OpenRender: make them with edit_doc (suggest: true) and see them with get_doc (suggestions: true), and reply to, change or withdraw them with answer_suggestion; the user accepts or rejects them"],
  ["pptx/back.json", "pptx/back.json is what a deck's PowerPoint came back with, kept by OpenRender: the person takes or leaves each slide's changes on the deck's page"],
  [/^project\/report\//, "project/report/ is what the dashboard's page reported when it ran, kept by OpenRender; read it with get_dashboard (report: true)"],
];

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const list = (v, name) => (v == null || Array.isArray(v) ? null : `${name} is a list`);
const map = (v, name) => (v == null || isObj(v) ? null : `${name} is an object, by id`);
const canvas = (j) => list(j.pages, "pages") || map(j.boards, "boards") || list(j.order, "order") || map(j.notes, "notes") || list(j.noteOrder, "noteOrder")
  || ((j.pages || []).every((p) => isObj(p) && typeof p.id === "string" && p.id) ? null : "every page has an id")
  || (Object.values(j.boards || {}).every(isObj) && Object.values(j.notes || {}).every(isObj) ? null : "every board and note is an object");
const board = (j) => list(j.pages, "pages") || (j.items == null || typeof j.items === "object" ? null : "items is an object, by id") || list(j.order, "order")
  || ((j.pages || []).every(isObj) && Object.values(j.items || {}).every(isObj) ? null : "every page and item is an object");
const deck = (j) => list(j.slides, "slides") || list(j.sections, "sections") || ((j.slides || []).every(isObj) ? null : "every slide is an object");
const any = () => null;

// type -> [path or pattern, check, what to use instead]
const INDEX = {
  design: [["project/canvas.json", canvas, "design_ops"], ["project/tweaks.json", (j) => list(j.tweaks, "tweaks") || map(j.values, "values"), "set_tweaks"]],
  whiteboard: [["whiteboard.json", board, "add_items and whiteboard_ops"]],
  slides: [["project/deck.json", deck, "add_slide and deck_ops"]],
  doc: [["doc.json", (j) => list(j.tabs, "tabs"), "write_doc"]],
  sheet: [["project/sheet.json", (j) => list(j.sheets, "sheets"), "edit_sheet"], [/^project\/sheets\/[^/]+\.json$/, any, "set_cells"]],
  motion: [["project/motion.json", (j) => list(j.scenes, "scenes") || list(j.captions, "captions") || list(j.sounds, "sounds"), "edit_motion"]],
  data: [[/^project\/(dash|datasets)\/[^/]+\.json$/, any, "edit_dashboard"]],
  "design-system": [["project/design-system.json", any, "write_design_system"], ["project/tokens.json", any, "write_design_system"]],
};

// The name as the disk may read it: on a Mac or Windows "Comments.JSON" is comments.json, "ſ" is "s".
const plain = (rel) => rel.normalize("NFKC").toLowerCase();
const named = (want, rel) => (typeof want === "string" ? plain(rel) === want : want.test(plain(rel)));

const indexOf = (type, rel) => (INDEX[type] || []).find(([want]) => named(want, rel)) || null;

// Why rel can't be written with these bytes, or null. {status, message}
export function whyNotWrite(type, rel, data) {
  const own = OWNED.find(([want]) => named(want, rel));
  if (own) return { status: 400, message: `${rel} was not written: ${own[1]}` };
  const ix = indexOf(type, rel);
  if (!ix) return null;
  let j;
  try { j = JSON.parse(Buffer.isBuffer(data) ? data.toString("utf8") : String(data)); } catch (e) {
    return { status: 400, message: `${rel} was not written: it is not valid JSON (${e.message}). Use ${ix[2]} to change it` };
  }
  const bad = isObj(j) ? ix[1](j) : "it is a JSON object";
  return bad ? { status: 400, message: `${rel} was not written: ${bad}. Use ${ix[2]} to change it` } : null;
}

// A design's canvas.json written whole by an agent: what it changed is held to what the ops are held to, and a locked
// board or note stays as it is unless the write unlocks it. was: the bytes there now. The reason, or null; a file that
// isn't a canvas at all is whyNotWrite's.
export function whyNotCanvas(rel, data, was) {
  if (plain(rel) !== "project/canvas.json") return null;
  let j, old;
  try { j = JSON.parse(data.toString("utf8")); old = JSON.parse(was?.toString("utf8") ?? "{}"); } catch { return null; }
  if (!isObj(j) || canvas(j) || !isObj(old) || canvas(old)) return null;
  const next = normalize(j), now = normalize(old), no = (message) => ({ status: 400, message: `${rel} was not written: ${message}` });
  for (const [what, k, name] of [["board", "boards", "board.update in design_ops"], ["note", "notes", "note.update in design_ops"]]) {
    for (const key of new Set([...Object.keys(now[k]), ...Object.keys(next[k])])) {
      const a = now[k][key], b = next[k][key];
      if (same(a, b)) continue;
      if (a?.locked && (!b || b.locked)) return no(`${what} ${key} is locked. Only when the user asks, unlock it first: design_ops {"op": "${what}.update", "${what === "board" ? "file" : "id"}": "${key}", "set": {"locked": false}}`);
      const bad = b && whyNotItem(next, what, key, b);
      if (bad) return no(`${what} ${key}: ${bad}. Use ${name} to change it`);
    }
  }
  return null;
}

// Why rel can't be deleted, or null.
export function whyNotDelete(type, rel) {
  const own = OWNED.find(([want]) => named(want, rel));
  if (own) return { status: 400, message: `${rel} was not deleted: ${own[1]}` };
  return indexOf(type, rel) ? { status: 400, message: `${rel} was not deleted: it holds the ${type === "data" ? "dashboard" : type} together. delete_artifact moves the whole thing to the trash` } : null;
}
