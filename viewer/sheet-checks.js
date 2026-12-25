// OpenRender sheets, on the page: what a cell may hold (viewer/sheet-check.js says what a check is). A cell whose value doesn't
// fit has a red corner; its card says what fits. Typed over a check that refuses, the value stays in the editor with a word
// why; over one that doesn't, it goes in, marked. sheet-check-window.js makes, changes and removes them.
//
//   createChecks(X) -> {says(r, c) -> null or {fits, words, own, ask, rule}, refused(E, text) -> words or null,
//                       after(sid, r, c), on(r, c) -> true when one is over the cell,
//                       options(r, c) -> [{label, v, color?}] a dropdown offers, or null when the cell has none,
//                       listAt(r, c) -> true when a list stands over the cell, place(r, c) -> {sid, g} where its options stand,
//                       meant(sid, r, c, text) -> the option typed, as the value it has where it stands}
import { addr, parseAddr, moveFormula, tokenize, refRange } from "./sheet-formula.js";
import { formatValue, loc, parseInput, typedDay } from "./sheet-format.js";
import { checkAt, checkWords, fits, listOf, listed } from "./sheet-check.js";

export function createChecks(X) {
  const { G } = X;
  const locale = () => G.model.book.locale || "en-US";
  // a bound as the sheet writes numbers and days
  const show = (v, rule) => (typeof v !== "number" ? String(v) : formatValue(v, rule.holds === "date" ? (Number.isInteger(v) ? loc(locale()).date : `${loc(locale()).date} hh:mm`) : rule.holds === "time" ? "hh:mm" : "General", locale()).text);
  const words = (rule, r, c, sid = G.sid) => { const l = rule.kind === "list" && rule.refuse ? options(r, c, sid) : null; return l?.length < 5 ? listed(l.map((o) => o.label)) : checkWords(rule, show); };
  const evalAt = (sid) => (t, r, c, all) => G.engine.evalText(t, sid, r, c, all);
  const own = (sid, r, c) => G.model.sheets[sid]?.cells[addr(r, c)]?.options;

  // ---------- a list

  const listOver = (sid, r, c) => { const k = checkAt(G.model.sheets[sid], r, c); return k?.rule.kind === "list" ? k.rule : null; };
  // where its options stand, when that is one block of cells (also behind a name)
  function place(r, c, sid = G.sid) {
    const rule = listOver(sid, r, c), a = rule?.value && parseAddr(rule.at || "");
    let f = a && moveFormula(rule.value, r - a.r, c - a.c);
    for (let i = 0; f && i < 2; i++) {
      let t; try { t = tokenize(f); } catch { return null; }
      if (t.length !== 1) return null;
      if (t[0].type === "name") { const n = Object.entries(G.model.book.names || {}).find(([k]) => k.toLowerCase() === t[0].name.toLowerCase()); f = n && (n[1].startsWith("=") ? n[1] : `=${n[1]}`); continue; }
      const s = t[0].type !== "ref" || t[0].sheetTo != null ? null : t[0].sheet == null ? { id: sid } : G.model.book.sheets.find((x) => x.name.toLowerCase() === t[0].sheet.toLowerCase());
      return s ? { sid: s.id, g: refRange(t[0]) } : null;
    }
    return null;
  }
  function options(r, c, sid = G.sid) {
    const mine = own(sid, r, c), rule = listOver(sid, r, c);
    if (rule?.options) return rule.options.map((label) => ({ label, color: mine?.find((o) => o.label === label)?.color }));
    if (!rule?.value) return mine || null;
    const at = place(r, c, sid), out = [], seen = new Set();
    const add = (v, label) => { if (label !== "" && !seen.has(label) && out.length < 1000) { seen.add(label); const color = mine?.find((o) => o.label === label)?.color; out.push({ label, v, ...(color ? { color } : {}) }); } };
    if (at) {
      const b = G.engine.bounds(at.sid);
      for (let i = at.g.r1; i <= Math.min(at.g.r2, b.rows - 1); i++) for (let j = at.g.c1; j <= Math.min(at.g.c2, b.cols - 1); j++) { const s = G.engine.show(at.sid, i, j); if (!s.error) add(G.engine.value(at.sid, i, j), s.text); }
    } else for (const v of listOf(rule, r, c, evalAt(sid)) || []) add(v, typeof v === "string" ? v : show(v, rule));
    return out.length ? out : mine || null;
  }
  // (a day or a number of the list goes in as what it is there, not as the letters it shows)
  function meant(sid, r, c, text) {
    const t = text.trim().toLowerCase(), hit = t && !t.startsWith("=") && listOver(sid, r, c)?.value ? options(r, c, sid)?.find((o) => o.label.toLowerCase() === t) : null;
    return hit && hit.v !== undefined && typeof hit.v !== "object" ? hit.v : null;
  }

  function says(r, c) {
    const k = checkAt(G.sheet(), r, c);
    return k && { fits: fits(k.rule, G.engine.value(G.sid, r, c), r, c, evalAt(G.sid)), words: `${addr(r, c)} takes ${words(k.rule, r, c)}.`, own: k.rule.words || "", ask: k.rule.ask || "", rule: k.rule };
  }
  const typedValue = (E, text) => {
    if (text.startsWith("=") && text.length > 1) return G.engine.evalText(text, E.sid, E.r, E.c);
    const cell = G.model.sheets[E.sid]?.cells[addr(E.r, E.c)];
    return cell?.fmt === "@" ? text : typedDay(text, locale())?.v ?? parseInput(text, locale()).v;
  };
  // What is being typed may not go in: why, in a toast's words. An emptied cell always may.
  function refused(E, text) {
    const k = checkAt(G.model.sheets[E.sid], E.r, E.c);
    if (!k?.rule.refuse || text.trim() === "") return null;
    let v; try { v = meant(E.sid, E.r, E.c, text) ?? typedValue(E, text); } catch { return null; }
    if (fits(k.rule, v, E.r, E.c, evalAt(E.sid))) return null;
    return k.rule.words && k.rule.words.length <= 90 ? k.rule.words : `${addr(E.r, E.c)} takes ${words(k.rule, E.r, E.c, E.sid)}.`;
  }
  function after(sid, r, c) {
    if (sid !== G.sid) return;
    const s = says(r, c);
    if (s && !s.fits) X.undoToast(`${s.words.slice(0, -1)}, so it's marked`);
  }

  return { says, refused, after, show, evalAt, options, place, meant, listAt: (r, c) => !!listOver(G.sid, r, c), on: (r, c) => !!checkAt(G.sheet(), r, c) };
}
