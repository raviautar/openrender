// OpenRender: an Excel or CSV file brought in as a sheet of its own, named after the file. No dependencies.
//
// isSheetFile(name)                       whether a file is one, by its name (an .xlsx is a zip like a design's source)
// bring(buf, {title, file, author, order, ask}) -> {id, skipped: [sentence], notes: [], made: [id], note?}
//                                          or {ask: {dates}} when nothing in a column says whether the day or the month
//                                          comes first: nothing is made, and the page asks and sends order ("dmy", "mdy")
// The reading itself is the sheet's own import (lib/sheets.mjs importFile), so a file dropped on home and the same file
// imported into a sheet come out the same.

export const isSheetFile = (name) => /\.(xlsx|csv|tsv)$/i.test(String(name || ""));
const formatOf = (name) => (/\.xlsx$/i.test(name) ? "xlsx" : /\.(tsv|txt)$/i.test(name) ? "tsv" : "csv");      // (a .txt comes here only with a tab in every line)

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
