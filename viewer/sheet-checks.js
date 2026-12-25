// OpenRender sheets, on the page: what a cell may hold (viewer/sheet-check.js says what a check is). A cell whose value doesn't
// fit has a red corner; its card says what fits. Typed over a check that refuses, the value stays in the editor with a word
// why; over one that doesn't, it goes in, marked. Data validation in the cell's menu makes, changes and removes them.
//
//   createChecks(X) -> {says(r, c) -> null or {fits, words, own, ask, rule}, refused(E, text) -> words or null,
//                       after(sid, r, c), on(r, c) -> true when one is over the cell, open(kind?),
//                       options(r, c) -> [{label, v, color?}] a dropdown offers, or null when the cell has none,
//                       listAt(r, c) -> true when a list stands over the cell, place(r, c) -> {sid, g} where its options stand,
//                       meant(sid, r, c, text) -> the option typed, as the value it has where it stands}
import { esc } from "./ui.js";
import { addr, parseAddr, parseRange, rangeText, parse, ownForm, moveFormula, tokenize, refRange } from "./sheet-formula.js";
import { formatValue, loc, parseInput, typedDay } from "./sheet-format.js";
import { checkAt, checksIn, checkWords, fits, listOf, listed } from "./sheet-check.js";

const HOLDS = [["list", "One of a list"], ["whole", "A whole number"], ["number", "Any number"], ["date", "A date"], ["time", "A time"], ["length", "Text of a length"], ["formula", "What a formula allows"]];
const OPS = [["between", "between"], ["not between", "not between"], ["=", "equal to"], ["<>", "not equal to"], [">", "more than"], ["<", "less than"], [">=", "at least"], ["<=", "at most"]];
const DAYS = { ">": "after", "<": "before", ">=": "from", "<=": "up to", "=": "on", "<>": "not on" };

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
  // cells, or a name for them, rather than an option of that name
  const standsIn = (t) => { try { const x = tokenize(`=${t}`); return x.length === 1 && (x[0].type === "ref" ? x[0].sheet != null || x[0].parts.length > 1 : x[0].type === "name" && Object.keys(G.model.book.names || {}).some((n) => n.toLowerCase() === t.toLowerCase())); } catch { return false; } };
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

  // ---------- the window

  function open(kind) {
    const S = G.sheet(), g = X.clip(X.selRange()), was = checkAt(S, G.sel.r, G.sel.c), still = X.still();
    const inside = was && g.r1 >= was.g.r1 && g.r2 <= was.g.r2 && g.c1 >= was.g.c1 && g.c2 <= was.g.c2;
    const old = inside ? was : null, rule = old && (!kind || old.rule.kind === kind) ? old.rule : { ...(kind ? { kind } : {}), holds: "whole", op: "between" };
    const holds = rule.kind === "list" ? "list" : rule.holds;
    const typed = (k) => (rule.kind === "list" ? (k !== "value" ? "" : (rule.value || "=").slice(1) || (rule.options || options(G.sel.r, G.sel.c)?.map((o) => o.label) || []).join(", ")) : rule[k] == null ? "" : show(rule[k], rule));
    const d = document.createElement("dialog"), pick = (name, list, on) => `<select class="${name}" aria-label="${name === "holds" ? "What the cells hold" : "How it compares"}">${list.map(([v, l]) => `<option value="${esc(v)}"${v === on ? " selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    d.className = "oa-dialog sx-cf sx-check";
    d.setAttribute("aria-label", "Data validation");
    d.innerHTML = `<h2>Data validation</h2>
      <label class="sx-line"><span>Cells</span><input class="at" value="${esc(old ? old.range : rangeText(g))}" spellcheck="false" autocomplete="off"></label>
      <div class="sx-line"><span>May hold</span>${pick("holds", HOLDS, holds)}</div>
      <div class="sx-line cmp"><span></span>${pick("op", OPS, rule.op || "between")}</div>
      <div class="sx-cfrow"><input class="v1" aria-label="Value" value="${esc(typed("value"))}" autocomplete="off" spellcheck="false"><span class="and">and</span><input class="v2" aria-label="Second value" value="${esc(typed("value2"))}" autocomplete="off" spellcheck="false"></div>
      <label class="sx-tick"><input type="checkbox" class="no"${old ? (rule.refuse ? " checked" : "") : " checked"}> Refuse anything else</label>
      <label class="sx-line"><span>Message</span><input class="words" value="${esc(rule.words || "")}" maxlength="255" placeholder="Optional: what it says when it doesn't fit"></label>
      <p class="bad" role="alert" hidden></p>
      <div class="actions">${old ? `<button type="button" class="btn" value="off">Remove</button>` : ""}<button type="button" class="btn" value="no">Cancel</button><button type="button" class="btn primary" value="yes">Save</button></div>`;
    document.body.append(d);
    const $ = (q) => d.querySelector(q);
    const fit = () => {
      const h = $(".holds").value, whole = h === "formula" || h === "list", two = !whole && /between$/.test($(".op").value), day = h === "date";
      $(".cmp").hidden = whole; $(".and").hidden = !two; $(".v2").hidden = !two;
      $(".v1").placeholder = h === "list" ? "Lists!A2:A9, or Yes, No, Later" : h === "formula" ? `=COUNTIF(A:A,${addr(g.r1, g.c1)})=1` : day ? show(46023, { holds: "date" }) : h === "time" ? "09:00" : h === "length" ? "Letters" : "Number";
      $(".v2").placeholder = day ? show(46387, { holds: "date" }) : h === "time" ? "17:00" : $(".v1").placeholder;
      for (const o of $(".op").querySelectorAll("option")) o.textContent = (day && DAYS[o.value]) || OPS.find(([v]) => v === o.value)[1];
    };
    fit();
    const bad = (t) => { $(".bad").textContent = t; $(".bad").hidden = !t; };
    d.addEventListener("change", fit);
    d.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.isComposing || e.keyCode === 229) return; if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); $('[value="yes"]').click(); } });
    d.addEventListener("click", (e) => {
      const b = e.target.closest(".actions button"); if (!b) return;
      if (b.value === "no" || !still()) { d.close(); return; }
      const gone = old ? [{ op: "cf.remove", id: old.id }] : [];
      if (b.value === "off") { d.close(); if (X.apply(gone)) X.undoToast("Data validation removed"); return; }
      const at = $(".at").value.trim().toUpperCase(), range = parseRange(at), h = $(".holds").value, op = $(".op").value, next = h === "list" ? { kind: "list" } : { kind: "check", holds: h };
      if (!range) { bad("Write the cells as B2 or B2:B20."); $(".at").focus(); return; }
      if (h !== "formula" && h !== "list") next.op = op;
      if (h === "list") {
        const t = $(".v1").value.trim();
        if (!t) { bad("Write the cells its options stand in, as Lists!A2:A9, or the options."); $(".v1").focus(); return; }
        if (t.startsWith("=") || standsIn(t)) next.value = t.startsWith("=") ? t : `=${t}`;
        else next.options = t.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
      } else for (const k of h !== "formula" && /between$/.test(op) ? ["v1", "v2"] : ["v1"]) {
        const t = $(`.${k}`).value.trim(), f = h === "formula" || t.startsWith("="), n = f ? null : (h === "date" ? typedDay(t, locale())?.v : null) ?? parseInput(t, locale()).v;
        if (!t || (!f && typeof n !== "number")) { bad(!t ? "Fill in what to compare with." : `“${t}” isn't ${h === "date" ? "a date" : h === "time" ? "a time" : "a number"}.`); $(`.${k}`).focus(); return; }
        next[k === "v1" ? "value" : "value2"] = f ? (t.startsWith("=") ? t : `=${t}`) : n;
      }
      if ($(".no").checked) next.refuse = true;
      if ($(".words").value.trim()) next.words = $(".words").value.trim();
      for (const k of ["title", "ask"]) if (rule[k]) next[k] = rule[k];
      for (const [k, q] of [["value", ".v1"], ["value2", ".v2"]]) if (typeof next[k] === "string") try { parse(ownForm(next[k], loc(locale()).dec)); } catch { bad(h === "list" ? "Write the cells as Lists!A2:A9." : "That formula can't be read."); $(q).focus(); return; }
      d.close();
      if (!X.apply([...gone, { op: "cf.add", range: rangeText(range), rule: next }])) return;
      const n = next.kind === "list" && !next.refuse ? 0 : misfits(range);
      X.undoToast(n ? `${n.toLocaleString("en-US")} cell${n === 1 ? " doesn't" : "s don't"} fit, marked in red` : "Data validation set");
    });
    d.addEventListener("close", () => { d.remove(); X.focus(); });
    d.showModal();
    $(old ? ".v1" : ".holds").focus();
  }
  // how many cells there don't fit now, of the ones that hold something
  function misfits(g) {
    const S = G.sheet(), list = checksIn(S);
    if (!list.length) return 0;
    let n = 0;
    const b = G.engine.bounds(G.sid), k = list.at(-1);
    for (let r = g.r1; r <= Math.min(g.r2, b.rows - 1, g.r1 + 50000); r++) for (let c = g.c1; c <= Math.min(g.c2, b.cols - 1); c++) if (!fits(k.rule, G.engine.value(G.sid, r, c), r, c, evalAt(G.sid))) n++;
    return n;
  }

  return { says, refused, after, open, options, place, meant, listAt: (r, c) => !!listOver(G.sid, r, c), on: (r, c) => !!checkAt(G.sheet(), r, c) };
}
