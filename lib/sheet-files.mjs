// OpenRender sheets on disk: a new sheet's files, the workbook read whole, and the gallery's picture of it (the top
// left of the first sheet, with the values worked out). lib/sheets.mjs has the rest; this part is kept apart so the
// store can use it without the sheet server.

import fs from "./files.mjs";
import path from "node:path";
import { emptyBook, emptySheet, normalizeBook, normalizeSheet, mergeAt, isSheetId } from "../viewer/sheet-ops.js";
import { sheetText } from "./sheet-text.mjs";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { addr, parseRange } from "../viewer/sheet-formula.js";
import { writeAtomic } from "./atomic.mjs";

export { writeAtomic };

export const BOOK = "project/sheet.json";
export const SHEET_DIR = "project/sheets";
export const sheetRel = (sid) => {
  if (!isSheetId(sid)) throw Object.assign(new Error(`${JSON.stringify(sid)} is no id of a sheet`), { status: 400 });
  return `${SHEET_DIR}/${sid}.json`;
};

// The time zone a new sheet has, so its TODAY() is one day for everyone who reads it: that of the person who makes it (asked,
// from their page), or this machine's own. A server that runs in UTC doesn't know where its people are: there it has none.
function zoneOf(asked) {
  const own = Intl.DateTimeFormat().resolvedOptions().timeZone;
  for (const z of [asked, /^(Etc\/|UTC$|GMT$)/.test(own) ? null : own]) if (typeof z === "string" && z) try { Intl.DateTimeFormat("en", { timeZone: z }); return z; } catch {}
  return null;
}
export function writeNewSheet(dir, timeZone = null) {
  writeAtomic(path.join(dir, BOOK), JSON.stringify({ ...emptyBook(), timeZone: zoneOf(timeZone) }, null, 2) + "\n");
  writeAtomic(path.join(dir, sheetRel("s1")), sheetText(emptySheet()));
}

// The workbook: {book, sheets: {id: sheet}}. A sheet file that is not valid JSON right now throws (a writer is midway).
export function readModel(dir) {
  let raw = null;
  try { raw = JSON.parse(fs.readFileSync(path.join(dir, BOOK), "utf8")); } catch (e) { if (e.code !== "ENOENT") throw Object.assign(new Error("project/sheet.json is not valid JSON right now"), { status: 409 }); }
  const book = normalizeBook(raw);
  const sheets = {};
  for (const s of book.sheets) {
    let data = null;
    try { data = JSON.parse(fs.readFileSync(path.join(dir, sheetRel(s.id)), "utf8")); } catch (e) { if (e.code !== "ENOENT") throw Object.assign(new Error(`${sheetRel(s.id)} is not valid JSON right now`), { status: 409 }); }
    sheets[s.id] = normalizeSheet(data, { own: true });
  }
  return { book, sheets };
}

// What decides the picture: which files they are, their sizes and times. ctime too, which nothing can set back: a file
// put in another's place with the same size and time is another one.
export function modelKey(dir) {
  const parts = [];
  const add = (f) => { const st = fs.statSync(f, { bigint: true }); parts.push(st.ino, st.ctimeNs, st.mtimeNs, st.size); };
  try { add(path.join(dir, BOOK)); } catch {}
  try { for (const f of fs.readdirSync(path.join(dir, SHEET_DIR))) { parts.push(f); add(path.join(dir, SHEET_DIR, f)); } } catch {}
  return parts.join(":");
}

export function modelBytes(dir) {
  let n = 0;
  const add = (f) => { try { n += fs.statSync(f).size; } catch {} };
  add(path.join(dir, BOOK));
  try { for (const f of fs.readdirSync(path.join(dir, SHEET_DIR))) add(path.join(dir, SHEET_DIR, f)); } catch {}
  return n;
}

// The gallery's picture: up to 14 rows and 7 columns of the first sheet as shown, with bold, fills and widths.
// now: {model, engine} of the sheet as it is, when the server has it in memory (lib/sheets.mjs sheetInHand), so a workbook of
// 20,000 lookups isn't worked out a second time for its picture (on the hosted site after every save, while everybody
// waits). Without it, it is worked out here in as long as lib/sheets.mjs takes; a cell there was no time for stays empty.
const pictureMs = () => +process.env.OPENRENDER_SHEET_WORK_MS || 2000;
export function sheetPreview(dir, now = null) {
  let model = now?.model, e = now?.engine || null;
  if (!model) {
    try { model = readModel(dir); } catch { return { sheet: true, rows: [], widths: [] }; }
    try { e = createEngine(model, { budget: pictureMs() }); } catch {}
  }
  const first = model.book.sheets.find((s) => !s.hidden) || model.book.sheets[0];
  const S = model.sheets[first.id], late = !!e?.late?.();
  const R = 14, C = 7;
  const near = { merges: (S.merges || []).filter((x) => { const g = parseRange(x); return g && g.r1 < R && g.c1 < C; }) };
  const widths = [];
  for (let c = 0; c < C; c++) widths.push(S.cols?.[String.fromCharCode(65 + c)]?.w || 92);
  const rows = [];
  for (let r = 0; r < R; r++) {
    const row = [];
    for (let c = 0; c < C; c++) {
      const cell = S.cells[addr(r, c)];
      const m = mergeAt(near, r, c);
      if (m && (m.r1 !== r || m.c1 !== c)) { row.push(null); continue; }
      const shown = e ? e.show(first.id, r, c) : { text: cell?.v != null ? String(cell.v) : "" };
      const o = { t: cell?.type === "checkbox" ? (shown.value ? "☑" : "☐") : late && cell?.f && shown.text === "#ERROR!" ? "" : String(shown.text ?? "").slice(0, 40) };
      if (typeof shown.value === "number" && !cell?.s?.al) o.n = 1;
      const s = cell?.s || {};
      if (s.b) o.b = 1;
      if (s.fill) o.fill = s.fill;
      if (s.color) o.color = s.color;
      if (s.al) o.al = s.al;
      row.push(o);
    }
    rows.push(row);
  }
  const tables = (S.tables || []).map((t) => t.range);
  return { sheet: true, rows, widths, tables, charts: (S.charts || []).length };
}
