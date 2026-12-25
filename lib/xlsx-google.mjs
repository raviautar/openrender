// OpenRender: an Excel file downloaded from Google Sheets. A formula Excel has no words for stands in it as
//   IFERROR(__xludf.DUMMYFUNCTION("the formula as Google Sheets has it"),its last value)
// and in the cells it fills besides its own as IFERROR(__xludf.DUMMYFUNCTION("""COMPUTED_VALUE"""),the value there).
// The formula comes in when it gives the values the file holds here too, else the values do.

import { parse, addr } from "../viewer/sheet-formula.js";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { openFormula, notOurs, rewriteCalls, fileError } from "./xlsx-formulas.mjs";

const TEXT = '"(?:[^"]|"")*"';
const HEAD = new RegExp(`^=?\\s*IFERROR\\(\\s*__xludf\\.DUMMYFUNCTION\\(\\s*(${TEXT}(?:\\s*&\\s*${TEXT})*)\\s*\\)`, "i");
export const isGoogles = (text) => HEAD.test(text);
const FILLED = '"COMPUTED_VALUE"';
const within = (text) => [...HEAD.exec(text)[1].matchAll(new RegExp(TEXT, "g"))].map((m) => m[0].slice(1, -1).replace(/""/g, '"')).join("");

// How long all of a file's may take to be tried; the rest come in as their values.
const TRY_MS = 4000;

const same = (got, was) => {
  const g = got?.error ?? got ?? "", w = was ?? "";
  if (typeof g === "number" && typeof w === "number") return g === w || Math.abs(g - w) <= 1e-9 * Math.max(1, Math.abs(w));
  return g === w || (typeof w === "string" && got?.error != null && fileError(g) === w);
};
// A group in REGEXEXTRACT's pattern is what Google Sheets gives; Excel, and ours, does with 2 for the third argument.
const groups = (f) => rewriteCalls(f, (name, args, text) => (name === "REGEXEXTRACT" && args.length === 2 ? `REGEXEXTRACT(${args.join(",")},2)` : text));

// list: [{S, cell, text, at: {sheet, r, c}}], their cells holding the last values. -> those only a value came of, as readXlsx's lost.
export function openGoogles(model, list, ctx) {
  const lost = [], filled = new Map(), until = Date.now() + TRY_MS;
  for (const x of list) if (within(x.text) === FILLED) filled.set(`${x.at.sheet} ${addr(x.at.r, x.at.c)}`, x);
  const idOf = new Map(model.book.sheets.map((s) => [s.name, s.id]));
  const came = [];
  let engine = null;
  try { engine = createEngine(model); } catch {}
  for (const x of list) {
    const text = within(x.text);
    if (text === FILLED) continue;
    const f = openFormula(text, ctx, { ...x.at, array: true });
    let no = [];
    if (f == null) { lost.push(x.at); continue; }
    try { parse(f); no = notOurs(f, ctx.kept); } catch { lost.push(x.at); continue; }
    if (no.length) { lost.push({ ...x.at, no }); continue; }
    const { S, cell, at } = x, sid = idOf.get(at.sheet);
    const mine = (r, c) => filled.get(`${at.sheet} ${addr(r, c)}`);
    const holds = (t) => {
      const v = engine.evalAll(t, sid, at.r, at.c), rows = Array.isArray(v) ? v : [[v]];
      if (!same(rows[0][0], cell.v)) return null;
      // it fills more there than here
      const H = rows.length, W = rows[0].length, more = (r, c) => (mine(at.r + r, at.c + c)?.cell.v ?? "") !== "";
      if (rows[0].some((_, c) => more(H, c)) || rows.some((_, r) => more(r, W))) return null;
      const over = [];
      for (let r = 0; r < rows.length; r++) for (let c = 0; c < rows[r].length; c++) {
        if (!r && !c) continue;
        const y = mine(at.r + r, at.c + c), a = addr(at.r + r, at.c + c);
        // an empty row at the end is no cell in the file
        if (!same(rows[r][c], (y ? y.cell : S.cells[a])?.v)) return null;
        if (y) over.push([a, y]);
      }
      return { t, over };
    };
    let got = null;
    if (engine && Date.now() < until) try { got = holds(f) || (/REGEXEXTRACT/i.test(f) ? holds(groups(f)) : null); } catch {}
    if (got) came.push({ S, cell, ...got }); else lost.push({ ...at, other: true });
  }
  // once all are tried on the values the file holds
  for (const { S, cell, t, over } of came) {
    cell.f = t; delete cell.v;
    for (const [a, y] of over) { delete y.cell.v; if (!Object.keys(y.cell).length) delete S.cells[a]; }
  }
  for (const { S, cell, at } of filled.values()) if (cell.v === "") { delete cell.v; if (!Object.keys(cell).length) delete S.cells[addr(at.r, at.c)]; }
  return lost;
}
