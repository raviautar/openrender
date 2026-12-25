// OpenRender sheets, on the page: a cell's note, its link and its error. Rest the pointer on such a cell (tap it) and a card
// says what it holds, with what can be done; Shift+F2 writes a note, ⌘K a link, ⌥Enter follows it. An error says what is
// wrong and where it starts, with the likely fix one press away (viewer/sheet-why.js), and Ask agent with the cells named.
//
//   createNotes(X) -> {hover(h, e), leave(), tap(h), key(e), items(r, c), editNote(r, c), editLink(r, c), why(r, c), close()}
import { icon, esc, toast, touchOnly } from "./ui.js";
import { K } from "./keys.js";
import { addr, parseRange, sheetRef, commaMeant } from "./sheet-formula.js";
import { formatValue, loc } from "./sheet-format.js";
import { fitLink, linkOf } from "./sheet-shape.js";
import { renderOf, followRender } from "./tabs.js";

// What an error means and what mends it (sheet-why.js): loaded with the first one picked or pointed at.
let whyError = null, loading = null;
const loadWhy = (X) => (loading ||= Promise.all([import("./sheet-why.js"), X.said?.load()]).then(([m]) => { whyError = m.whyError; }, () => { loading = null; }));

// Prices!B4 or B4:C9 typed as a link: a place in this book
const asPlace = (t, tabs) => {
  const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(t), tab = m && (m[1] != null ? m[1].replace(/''/g, "'") : m[2]);
  if (m ? tabs.has(tab.toLowerCase()) && parseRange(m[3]) : parseRange(t)) return `#${t}`;
  return tabs.has(t.toLowerCase()) ? `#'${t.replace(/'/g, "''")}'!A1` : null;
};

export function createNotes(X) {
  const { G, grid } = X;
  let card = null, at = null, wait = null, edits = false, asked = null;      // asked: a card waiting for its words
  const key = (r, c) => `${G.sid} ${r} ${c}`;
  const link = (r, c) => { const cell = X.cell(r, c); return linkOf(cell, { value: cell?.f ? G.engine.value(G.sid, r, c) : null, evalText: (t) => G.engine.evalText(t, G.sid, r, c) }); };
  const wrong = (r, c) => { const v = G.engine.value(G.sid, r, c); return v && typeof v === "object" && typeof v.error === "string" ? v.error : null; };
  // 1,21 in its formula counted as two numbers, though it is far likelier one (sheet-formula.js commaMeant)
  const two = (r, c) => { const f = X.cell(r, c)?.f; return f && !wrong(r, c) ? commaMeant(f, loc(G.model.book.locale).dec) : null; };
  const has = (r, c) => { const cell = X.cell(r, c); if (wrong(r, c) || two(r, c) || (cell && (cell.note || link(r, c)))) return true; const k = X.checks?.says(r, c); return !!k && (!k.fits || !!k.ask); };

  function close() { clearTimeout(wait); wait = null; asked = null; if (!card) return; const el = card; card = null; at = null; edits = false; el.remove(); }
  function open(r, c, html, name) {
    close();
    card = document.createElement("div");
    card.className = "sx-ncard";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", name);
    card.innerHTML = html;
    document.body.append(card);
    at = key(r, c);
    place(r, c);
    const el = card;
    el.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); close(); X.focus(); } });
    el.addEventListener("pointerenter", () => { clearTimeout(wait); wait = null; });
    el.addEventListener("pointerleave", (e) => { if (e.pointerType !== "touch") later(); });
    return el;
  }
  // under the cell, or over it when there is no room
  function place(r, c) {
    const b = grid.cellBox(r, c), box = grid.canvas.getBoundingClientRect();
    const w = card.offsetWidth, h = card.offsetHeight, x = box.left + b.x, y = box.top + b.y;
    card.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
    card.style.top = `${y + b.h + 4 + h > innerHeight - 8 ? Math.max(8, y - h - 4) : y + b.h + 4}px`;
  }
  const later = () => { if (edits) return; clearTimeout(wait); wait = setTimeout(close, 250); };

  // ---------- following a link

  function follow(href) {
    close();
    if (href.startsWith("#")) { X.goTo(href.slice(1)); return; }
    if (renderOf(href)) { followRender(href).then((r) => { if (r === "not yours") toast("That render isn't one of yours, or it's gone."); }); return; }
    window.open(href, "_blank", "noopener,noreferrer");
  }
  const said = (href) => { if (href.startsWith("#")) return href.slice(1); try { const u = new URL(href); return u.protocol === "mailto:" || u.protocol === "tel:" ? decodeURIComponent(u.pathname) : u.host + (u.pathname === "/" ? "" : u.pathname) + u.search; } catch { return href; } };

  // ---------- the card

  function show(r, c, how = {}) {
    if (whyError || !wrong(r, c)) { cardOf(r, c, how); return; }
    const me = asked = { pressed: !!how.focus, sid: G.sid };
    loadWhy(X).then(() => { if (asked === me && G.sid === me.sid && !G.editing && !edits) cardOf(r, c, how); });
  }
  const forget = () => { if (asked && !asked.pressed) asked = null; };      // the pointer went on before it could be said
  function cardOf(r, c, { focus = false } = {}) {
    const cell = X.cell(r, c), l = link(r, c), ro = G.readOnly;
    const b = (a, label, ic) => `<button type="button" class="icon-btn" data-a="${a}" aria-label="${label}" data-tip="${label}">${icon(ic, 14)}</button>`;
    const w = whyError && wrong(r, c) ? whyError(G.engine, G.model, G.sid, r, c, { words: (f, at) => X.said?.formula(f, at, {}) }) : null;
    const k = X.checks?.says(r, c), check = k && !k.fits ? `<div class="sx-nt no"><div class="tx">${esc([k.own, k.words].filter(Boolean).join("\n"))}</div></div>` : k?.ask ? `<div class="sx-nt"><div class="tx">${esc(k.ask)}</div></div>` : "";
    const m = two(r, c), el = open(r, c, `${w ? whyHtml(w, ro, cell?.f) : ""}${m ? twoHtml(m, r, c, ro) : ""}${check}${l ? `<div class="sx-lk">${icon(l.href.startsWith("#") ? "link" : "globe", 14)}<a class="to" href="${esc(l.href)}" title="${esc(l.href)}">${esc(said(l.href))}</a>${b("copy", "Copy link", "copy")}${ro || !l.own ? "" : b("link", "Edit link", "edit") + b("unlink", "Remove link", "x")}</div>` : ""}
      ${cell?.note ? `<div class="sx-nt"><div class="tx">${esc(cell.note)}</div>${ro ? "" : `<div class="do">${b("note", "Edit note", "edit")}${b("unnote", "Delete note", "trash")}</div>`}</div>` : ""}`, w || m ? "What's wrong" : cell?.note ? "Note" : "Link");
    el.addEventListener("click", (e) => {
      if (e.target.closest("a.to")) { e.preventDefault(); follow(l.href); return; }
      const a = e.target.closest("[data-a]")?.dataset.a, one = addr(r, c);
      if (a === "copy") { navigator.clipboard?.writeText(l.href.startsWith("#") ? `${location.origin}${location.pathname}` : l.href).then(() => toast("Link copied")); close(); }
      else if (a === "link") editLink(r, c);
      else if (a === "note") editNote(r, c);
      else if (a === "goto") { close(); X.goTo(e.target.closest("[data-to]").dataset.to); }
      else if (a === "ask") { close(); X.ctx.chat()?.open(`In the sheet “${X.sheetName()}”, ${one} shows ${w.code}${w.here ? "" : `, from ${placeOf(w.at)}`}: ${w.say} Please fix it. `); }
      else if (a === "fix") { const b = e.target.closest("[data-a]"); mend(w, w.fixes[Number(b.dataset.i)], b.dataset.all === "1"); }
      else if (a === "one" || a === "oneall") {
        const all = a === "one" ? [[one, m]] : twos(), many = all.length > 1;
        close(); X.focus();
        if (X.apply(all.map(([at, x]) => ({ op: "cells.set", sheet: G.sid, at, values: [[x.f]] })))) X.undoToast(many ? `Changed in ${all.length} cells` : `${one} shows ${G.engine.show(G.sid, r, c).text} now`);
      }
      else if (a === "two") { close(); X.focus(); X.apply([{ op: "cells.set", sheet: G.sid, at: one, values: [[m.keep]] }]); }
      else if (a === "edit") { close(); X.startEdit(); }
      else if (a === "unlink") { close(); X.apply([{ op: "cells.format", range: one, link: null }]); X.focus(); }
      else if (a === "unnote") { close(); X.apply([{ op: "cells.format", range: one, note: null }]); X.focus(); }
    });
    if (focus) el.querySelector(".fx button, .more button")?.focus();
  }
  const twos = () => Object.entries(G.sheet().cells).map(([at, cell]) => [at, cell.f ? commaMeant(cell.f, loc(G.model.book.locale).dec) : null]).filter(([, x]) => x);
  function twoHtml(m, r, c, ro) {
    const now = G.engine.show(G.sid, r, c), v = G.engine.evalText(m.f, G.sid, r, c), n = ro ? 0 : twos().length;
    const text = `“${m.two}” counts as two numbers here, ${m.two.split(",").join(" and ")}.${typeof v === "number" ? ` As one number, ${addr(r, c)} would be ${formatValue(v, now.fmt, G.model.book.locale).text}, not ${now.text}.` : ""}`;
    return `<div class="sx-why"><div class="tx">${esc(text)}</div>${ro ? "" : `<div class="fx"><button type="button" class="btn primary" data-a="one">Make it one number</button>${n > 1 ? `<button type="button" class="btn" data-a="oneall">In all ${n} on this tab</button>` : ""}</div><div class="more"><button type="button" class="text-btn" data-a="two">Keep two numbers</button></div>`}</div>`;
  }
  // ---------- an error: what is wrong, and the fix (the button beside a picked cell opens it: viewer/sheet-fix.js)

  const placeOf = (p) => (p.sid === G.sid ? "" : `${sheetRef(X.sheetName(p.sid))}!`) + addr(p.r, p.c);
  function whyHtml(w, ro, f) {
    const from = w.here ? "" : `<button type="button" class="at" data-a="goto" data-to="${esc(placeOf(w.at))}">${esc(placeOf(w.at))}</button>`;
    const fix = ro ? "" : w.fixes.map((x, i) => `<button type="button" class="btn${i ? "" : " primary"}" data-a="fix" data-i="${i}">${esc(x.label)}</button>${x.more && !i ? `<button type="button" class="btn" data-a="fix" data-i="${i}" data-all="1">In all of ${esc(x.more.range)}</button>` : ""}`).join("");
    const go = w.go && !(w.go.sid === G.sid && placeOf(w.go) === placeOf(w.at)) ? `<button type="button" class="text-btn" data-a="goto" data-to="${esc(placeOf(w.go))}">Go to ${esc(placeOf(w.go))}</button>` : "";
    return `<div class="sx-why"><div class="tx"><b>${esc(w.code)}</b> ${from ? `From ${from}: ` : ""}${esc(w.say)}</div>${fix ? `<div class="fx">${fix}</div>` : ""}<div class="more">${go}${X.ctx?.chat?.() && !ro ? `<button type="button" class="text-btn" data-a="ask">Ask agent</button>` : ""}${f && !ro ? `<button type="button" class="text-btn" data-a="edit">Edit the formula</button>` : ""}</div></div>`;
  }
  function mend(w, x, all) {
    const on = at;
    close();
    X.focus();
    if (!x || !X.apply(all ? x.more.ops : x.ops)) return;
    const [, r1, c1] = on.split(" ").map(Number), now = G.engine.show(G.sid, r1, c1).text;
    X.undoToast(all ? `Changed in ${x.more.range}` : now ? `${addr(r1, c1)} shows ${now.length > 40 ? `${now.slice(0, 40)}…` : now} now` : `${addr(r1, c1)} shows nothing for now`);
  }
  const lines = (t) => Math.max(3, Math.min(12, t.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 34)), 0) + 1));
  function editNote(r, c) {
    if (G.readOnly) return;
    const was = X.cell(r, c)?.note || "", still = X.still();
    const el = open(r, c, `<form class="sx-ntform"><textarea aria-label="Note" rows="${lines(was)}" placeholder="Write a note for ${esc(addr(r, c))}">${esc(was)}</textarea><div class="actions"><button type="button" class="btn">Cancel</button><button type="submit" class="btn primary">Save</button></div></form>`, "Note");
    edits = true;
    const box = el.querySelector("textarea");
    box.focus(); box.setSelectionRange(was.length, was.length);
    const save = () => { const t = box.value.trim(); close(); if (t !== was && still()) X.apply([{ op: "cells.format", range: addr(r, c), note: t || null }]); };
    el.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); save(); X.focus(); });
    el.querySelector("button[type=button]").addEventListener("click", () => { close(); X.focus(); });
    // Escape and a click elsewhere keep what was written, as in Excel; only Cancel drops it
    box.addEventListener("keydown", (e) => { if (e.isComposing || !(e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey)))) return; e.preventDefault(); e.stopPropagation(); save(); X.focus(); });
    outside(el, save);
  }
  function editLink(r, c) {
    if (G.readOnly) return;
    const l = link(r, c), cell = X.cell(r, c), still = X.still(), shown = l ? (l.href.startsWith("#") ? l.href.slice(1) : l.href) : "";
    if (l && !l.own && cell?.f) { toast("This link comes from the cell's formula. Change it there."); return; }
    const el = open(r, c, `<form class="sx-lkform"><input type="text" inputmode="url" autocomplete="off" spellcheck="false" aria-label="Link" placeholder="A web address, or Sheet2!A1" value="${esc(shown)}"><button type="submit" class="btn primary">Apply</button></form>`, "Link");
    edits = true;
    const box = el.querySelector("input");
    box.focus(); box.select();
    el.querySelector("form").addEventListener("submit", (e) => {
      e.preventDefault();
      const t = box.value.trim(), tabs = new Set(G.model.book.sheets.map((s) => s.name.toLowerCase()));
      let to = null;
      if (t) {
        to = asPlace(t.replace(/^#/, ""), tabs) || (Object.keys(G.model.book.names).some((n) => n.toLowerCase() === t.toLowerCase()) ? `#${t}` : /[.:@]/.test(t) ? fitLink(t) : null);
        if (!to) { toast("That isn't a web address or a place in this sheet.", { error: true }); box.focus(); return; }
      }
      close();
      X.focus();
      if (!still()) return;
      const g = X.clip(X.selRange()), one = r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2, range = one && (g.r2 > g.r1 || g.c2 > g.c1) && (g.r2 - g.r1 + 1) * (g.c2 - g.c1 + 1) <= 5000 ? `${addr(g.r1, g.c1)}:${addr(g.r2, g.c2)}` : addr(r, c);
      const empty = cell?.v == null && !cell?.f;
      // on an empty cell the address is what the cell says
      X.apply([...(to && empty ? [{ op: "cells.set", at: addr(r, c), values: [[to.startsWith("#") ? to.slice(1) : t]], raw: true }] : []), { op: "cells.format", range, link: to }]);
    });
    outside(el, close);
  }
  function outside(el, fn) {
    const down = (e) => { if (card !== el) { removeEventListener("pointerdown", down, true); return; } if (el.contains(e.target)) return; removeEventListener("pointerdown", down, true); fn(); };
    setTimeout(() => addEventListener("pointerdown", down, true));
  }

  return {
    close, editNote, editLink, why: show, two, ready: () => { loadWhy(X); },
    hover(h) {
      if (edits || touchOnly()) return;
      const on = h?.area === "cell" && !G.editing && !G.versionMarks && has(h.r, h.c);
      if (on && at === key(h.r, h.c)) { clearTimeout(wait); wait = null; return; }
      if (!on) forget();
      if (!on) { if (card) { if (!wait) later(); } else { clearTimeout(wait); wait = null; } return; }
      clearTimeout(wait);
      wait = setTimeout(() => { wait = null; if (!G.editing && !edits) show(h.r, h.c); }, 350);
    },
    leave() { forget(); if (!card) { clearTimeout(wait); wait = null; } else later(); },
    // a finger's tap: at once, and gone at the next
    tap(h) { close(); if (h?.area === "cell" && !G.editing && has(h.r, h.c)) setTimeout(() => { if (!G.editing) show(h.r, h.c); }, 60); },
    key(e) {
      const { r, c } = G.sel, mod = (e.metaKey || e.ctrlKey) && !e.altKey;
      if (e.key === "F2" && e.shiftKey && !mod) { e.preventDefault(); editNote(r, c); return true; }
      if (mod && !e.shiftKey && e.key.toLowerCase() === "k") { e.preventDefault(); if (G.readOnly) toast("This sheet is read only here"); else editLink(r, c); return true; }
      if (e.key === "Enter" && e.altKey && !mod) { const l = link(r, c); if (l) { e.preventDefault(); follow(l.href); return true; } }
      if ((card || asked) && !edits) close();
      return false;
    },
    items(r, c) {
      const cell = X.cell(r, c), l = link(r, c), ro = G.readOnly;
      return [
        ...(wrong(r, c) ? [{ label: "What's wrong here", iconHtml: `<b class="sx-q" aria-hidden="true">?</b>`, onSelect: () => show(r, c, { focus: true }) }] : []),
        ...(cell?.note ? [{ label: "Edit note", icon: "page", hint: "⇧F2", disabled: ro, onSelect: () => editNote(r, c) }] : []),      // a new one: ⇧F2; beside Comment the menu would say one thing twice
        ...(l ? [{ label: "Open link", icon: "link", hint: K("⌥↩"), onSelect: () => follow(l.href) }] : []),
        ...(l && !l.own && cell?.f ? [] : [{ label: l?.own ? "Edit link" : "Link", icon: "link", hint: K("⌘K"), disabled: ro, onSelect: () => editLink(r, c) }]),
      ];
    },
  };
}
