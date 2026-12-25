// OpenRender: an Excel or CSV file brought in as a sheet of its own, named after the file. No dependencies.
//
// isSheetFile(name)                       whether a file is one, by its name (an .xlsx is a zip like a design's source)
// bring(buf, {title, file, author, order, ask}) -> {id, skipped: [sentence], notes: [], made: [id], note?}
//                                          or {ask: {dates}} when nothing in a column says whether the day or the month
//                                          comes first: nothing is made, and the page asks and sends order ("dmy", "mdy")
// tableText(buf)                         whether a plain text file (.txt) is plainly a table: then it is a sheet, else a
//                                          doc of its words, on the home page, for an agent and on the command line alike
// The reading itself is the sheet's own import (lib/sheets.mjs importFile), so a file dropped on home and the same file
// imported into a sheet come out the same.

import { decodeText } from "./dash-sources.mjs";

export const isSheetFile = (name) => /\.(xlsx|csv|tsv)$/i.test(String(name || ""));
const formatOf = (name) => (/\.xlsx$/i.test(name) ? "xlsx" : /\.tsv$/i.test(name) ? "tsv" : "csv");      // (a .txt comes here only as a table: what is between its cells is looked for, as in a .csv)

// The first 50 lines with words: a tab in every one; or, in three or more, the same number of commas or semicolons in
// every one, none with a space behind it (as a sentence has), under a first line that names its columns.
export function tableText(buf) {
  const lines = decodeText(buf.subarray(0, 64 * 1024)).split(/\r?\n/).filter((l) => l.trim()).slice(0, 50);
  if (buf.length > 64 * 1024 && lines.length < 50) lines.pop();      // (cut off in the middle)
  if (lines.length < 2) return false;
  if (lines.every((l) => l.includes("\t"))) return true;
  if (lines.length < 3) return false;
  const bare = lines.map((l) => l.replace(/"(?:[^"]|"")*"/g, "x"));
  return [";", ","].some((d) => {
    const names = bare[0].split(d), n = names.length;
    return n > 1 && names.every((x) => /\p{L}/u.test(x)) && bare.every((l) => l.split(d).length === n && !new RegExp(`${d}[ \\u00a0]`).test(l));
  });
}

export function openSheetIn({ store, sheets }) {
  function bring(buf, { title = null, file = null, name = null, author, order = null, ask = false } = {}) {
    const called = String(title || file || "").replace(/\s+/g, " ").trim().slice(0, 120) || "Imported sheet";
    const a = store.create({ type: "sheet", title: called });
    let r;
    try {
      r = sheets.importFile(a.id, buf, { format: formatOf(name || ""), name: called, author, order, ask: ask && !order });
    } catch (e) {
      try { store.unmake(a.id); } catch {}
      throw e;
    }
    if (r.ask) { try { store.unmake(a.id); } catch {} return { ask: r.ask }; }
    return {
      id: a.id, made: [a.id], notes: r.note ? [r.note] : [], ...(r.note ? { note: r.note } : {}),
      skipped: (r.left || []).map((l) => `${l.what}: ${l.why}.`),
    };
  }
  return { bring };
}
