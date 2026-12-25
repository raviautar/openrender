// OpenRender doc sides: comments on words and suggestions in the right margin, Suggesting mode, the comments
// panel, the version history and the export dialog.
//
// ctx: {E (doc-editor.js), threads (threads.js), id, window (this window's name), tab(), user(), stage, margin, toast,
//       onPanel(which), showVersion}

import { icon, esc, toast, say, openMenu, menuOpen, relTime, confirmDialog, glide, touchOnly } from "./ui.js";
import { startWith } from "./versions.js";
import { askWords } from "./version-name.js";
import { K } from "./keys.js";
import { pairBlocks, markWords, counted, saidOf } from "./doc-compare.js";
import { avatarColor, initial, face, shown, shortTime, statusOf, sameName, PLAIN } from "./threads.js";
import { parseDoc, plainOf, plainRuns, readText, hashText, blockKey, TEXT_TYPES } from "./doc-md.js";
import { draftStore } from "./comment-drafts.js";
import { sendBox, sendsOnEnter } from "./send-box.js";
import { mentionBox, mentionHtml } from "./mentions.js";
import { isArt, isWhole } from "./doc-art.js";
import { tellLeft } from "./design-files.js";
import { fetchExport } from "./doc-send.js";
import { acceptSwap, anchorCell, anchorTable } from "./doc-art-edits.js";
import { locate, locateSpan, anchorIn, anchorSpan, anchorAt, placeOf, linesOf, spotOf, carrySpot, findAgain, diffBlocks, sgParts, suggestSpan, ofTable, lcs, overWords } from "./doc-edits.js";
import { rowCells, colCells, tablePlace, wordsAt } from "./doc-table-edits.js";

const enc = encodeURIComponent;
async function req(method, url, body, { wait = 0 } = {}) {
  const res = await fetch(url, {
    method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined,
    ...(wait && AbortSignal.timeout ? { signal: AbortSignal.timeout(wait) } : {}),
  });
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) { const e = new Error(data?.error || `${res.status} ${res.statusText}`); e.status = res.status; e.data = data; throw e; }
  return data;
}

// The words selected when the Comment button is pressed, for its click: on a phone the press may take the selection away.
// take() gives them once. A press dragged off the button and let go elsewhere is no click, and they're forgotten: a later
// click (the keyboard's has no press) must not comment on them.
export function wordsAtPress(btn, selected) {
  let words = null;
  btn.addEventListener("pointerdown", () => { words = selected(); });
  document.addEventListener("pointerup", (e) => { if (words && !btn.contains(document.elementFromPoint?.(e.clientX, e.clientY) ?? e.target)) words = null; });
  document.addEventListener("pointercancel", () => { words = null; });
  return () => { const w = words; words = null; return w; };
}

export function initDocSide(ctx) {
  const { E, threads, id } = ctx;
  const base = `/api/artifacts/${enc(id)}/doc`;
  const S = {
    items: [],            // suggestions, as the server has them, with local changes on top
    active: null,         // {kind: "thread" | "sg" | "draft", id}
    // draft: a comment being written, {anchor, tab, text, kept}; kept: closed with words in it, a small card
    hideMargin: false, panel: null, sync: new Map(), tmp: 0,
    gone: new Set(),      // suggestions taken back here that the server still has, by its id or (that not known) the cid
  };
  // Words typed and not posted are kept in this browser across a reload: the new comment and replies.
  const store = draftStore(id);
  S.replies = store.map("reply:");    // thread or suggestion id -> a reply typed but not posted
  let draft = null;
  const saveDraft = () => store.set("new", draft ? { anchor: draft.anchor, tab: draft.tab ?? null, text: draft.text || "" } : null);
  Object.defineProperty(S, "draft", { get: () => draft, set: (v) => { draft = v; saveDraft(); } });
  { const saved = store.get("new"); if (saved?.anchor) draft = { anchor: saved.anchor, tab: saved.tab, text: saved.text, kept: true }; }
  // One being posted as the page went is a draft again, unless it did arrive (known once the comments are loaded).
  let posting = store.get("posting");
  function broughtBackNew() {
    if (!posting || !threads.state.loaded) return;
    const was = posting;
    posting = null;
    store.set("posting", null);
    if (!S.draft && was.anchor && !(threads.state.threads || []).some((t) => t.messages?.[0]?.text === was.text && t.anchor?.quote === was.anchor.quote)) S.draft = { ...was, kept: true };
  }
  const margin = ctx.margin;
  const me = () => ({ name: threads.state.user?.name || "You", kind: "person" });
  const mine = (s) => s.author?.kind === "person" && sameName(s.author?.name, me().name);
  const myMessage = (m) => m.author?.kind === "person" && (sameName(m.author?.name, me().name) || m.author?.name === "You");
  // Who an "@" can point at: you, whoever wrote a comment, reply or suggestion here, and the agent.
  function people() {
    const out = [me()];
    for (const t of threads.comments ? threads.comments() : threads.state.threads || []) for (const m of t.messages || []) if (m.author?.name) out.push(m.author.kind === "agent" ? m.author : shown(m.author));
    for (const s of S.items) { if (s.author?.name) out.push(shown(s.author)); for (const m of s.replies || []) if (m.author?.name) out.push(shown(m.author)); }
    if (!out.some((a) => a.kind === "agent")) out.push({ name: "Agent", kind: "agent" });
    return out.filter((a) => a?.name && a.name !== "You");
  }
  const words = (v) => mentionHtml(esc(v), people);
  // Where a new comment's words are now. While the page is open they are followed through edits like a posted comment's
  // (carrySpot), so the same words elsewhere (a second "step two") aren't taken for them; words that went may be in a new
  // line (cut and pasted). After a reload (new block ids) its words are looked for.
  function draftAt(blocks, d = S.draft) {
    const was = d && lastAt.get("draft"), near = was ? carrySpot(was, blocks, was.orig) : null;
    return near || !d ? near : findAgain(was, blocks, d.anchor);
  }
  // The draft's words as they are now, kept with it: what it is posted on, and what finds it after a reload.
  function followDraft(blocks, at) {
    const an = anchorAt(blocks, at), was = lastAt.get("draft");
    lastAt.set("draft", { ...spotOf(blocks, at), orig: was?.orig ?? an.quote.length });
    if (JSON.stringify(an) !== JSON.stringify(S.draft.anchor)) { S.draft.anchor = an; saveDraft(); }
  }
  // A comment of yours being edited, in the open thread: {tid, mid, text}. Closing the thread closes the box; words
  // changed in it are kept (here and across a reload) and the thread opens on them again.
  S.editing = null;
  const edits = store.map("edit:");
  function syncEdit() {
    const open = S.active?.kind === "thread" ? S.active.id : null;
    if (S.editing && S.editing.tid !== open) {
      if (edits.has(S.editing.tid)) toast("Edit kept. Open the comment again to finish it.");
      S.editing = null;
    }
    const kept = open && !S.editing ? edits.get(open) : null;
    if (kept && threads.thread(open)?.messages.some((m) => m.id === kept.mid)) S.editing = { tid: open, mid: kept.mid, text: kept.text };
  }

  // ---------- loading suggestions

  async function loadSuggestions() {
    if (PLAIN) return;
    takeKept();
    try {
      const r = await req("GET", `${base}/suggestions`);
      // Local ones still being sent, or refused, stay as they are.
      const pending = S.items.filter((s) => s.id.startsWith("tmp-") || S.sync.has(s.id) || s.refused);
      // A server copy of one still on its way (the change event came before the answer to sending it) isn't shown
      // twice, and one taken back here isn't shown again.
      const here = (s) => pending.some((p) => p.id === s.id || (s.cid && p.cid === s.cid));
      S.items = r.items.filter((s) => !here(s) && !S.gone.has(s.id) && !S.gone.has(s.cid)).concat(pending);
      refresh();
    } catch { if (S.items.length) refresh(); }
  }

  // Suggestions the server doesn't have yet (or refused), and the taking back of ones it has, stay in this browser for
  // when the page is opened again. Each window has its own, as with the words of the doc (doc.js).
  const keptKey = `oa-doc-suggested-${id}~`;
  const unsent = () => S.items.filter((s) => s.kind === "text" && (s.id.startsWith("tmp-") || S.sync.has(s.id) || sending.has(s) || s.refused));
  function keep() {
    const items = unsent();
    const gone = [...S.gone];
    const key = keptKey + (ctx.window || "page");
    try { if (items.length || gone.length) localStorage.setItem(key, JSON.stringify({ items, gone })); else localStorage.removeItem(key); } catch {}
  }
  let took = false;
  function takeKept() {
    if (took || ctx.readOnly?.()) return;
    took = true;
    const found = [];
    try {
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(keptKey)) found.push(k); }
      for (const k of found) {
        let d = null;
        try { d = JSON.parse(localStorage.getItem(k)); } catch {}
        for (const g of d?.gone || []) if (typeof g === "string") S.gone.add(g);
        for (const s of d?.items || []) {
          if (!s?.id || (!s.text && !s.quote)) continue;
          const had = S.items.find((x) => x.cid && x.cid === s.cid);          // another window's copy of it
          if (had) { if ((s.typed || 0) > (had.typed || 0)) { had.text = s.text; for (const k of ["before", "quote", "after", "hint", "blockText", "typed"]) had[k] = s[k]; } continue; }
          if (s.id.startsWith("tmp-")) { s.id = `tmp-${++S.tmp}`; s.tried = true; }
          S.items.push(s);
          if (!s.refused) { S.sync.set(s.id, s); later(0); }
        }
        localStorage.removeItem(k);
      }
    } catch {}
    if (found.length) keep();
    if (S.gone.size) later(0);
  }

  // ---------- decorations: where comments and suggestions sit in the current tab

  // Where each comment sat at the last redraw: its blocks (by id) and their words then. An edit inside a comment's words
  // (a typo fixed, a word changed, a sentence added) carries the comment along, and its anchor is saved with the words
  // as they are now, so it is found again after a reload. Words gone entirely let it go.
  // (spotOf and carrySpot in doc-edits.js follow it.)
  const lastAt = new Map(), moving = new Map();
  // The comment's anchor as its words are now: used here at once, saved after a pause in the typing.
  function moveAnchor(t, blocks, at) {
    const an = anchorAt(blocks, at);
    if (!an.quote.trim()) return false;
    const next = { tab: t.anchor.tab, ...an };
    const m = moving.get(t.id) || {};
    const key = (a) => JSON.stringify(["quote", "before", "after", "hint", "blockText", "head", "to", "art", "under"].map((k) => a?.[k] ?? null));
    if (key(next) === key(m.anchor || t.anchor)) return !!m.anchor;        // where it is already
    clearTimeout(m.timer);
    m.anchor = next;
    // A save that fails (offline, a slow server) tries again a little later; until it lands the comment keeps its
    // new place here, so it isn't shown cut loose from words that are still there.
    const save = (tries) => {
      threads.moveAnchor?.(t.id, next).then(() => { if (moving.get(t.id)?.anchor === next) moving.delete(t.id); }, (er) => {
        if (moving.get(t.id)?.anchor !== next) return;
        // The server said no (the comment is gone, no rights): the stored place stands.
        if (er?.status >= 400 && er.status < 500 && er.status !== 408 && er.status !== 429) { moving.delete(t.id); return; }
        if (tries < 5) m.timer = setTimeout(() => save(tries + 1), 4000 * (tries + 1));
      });
    };
    m.timer = setTimeout(() => save(0), 1200);
    moving.set(t.id, m);
    return true;
  }

  let places = [];
  function decorate() {
    const tab = ctx.tab();
    const blocks = E.blocks;
    const decos = new Map(), ghosts = [];
    places = [];
    let lines = null;
    const deco = (bid) => { if (!decos.has(bid)) decos.set(bid, { marks: [], inserts: [] }); return decos.get(bid); };
    // A comment's words, in one block or over several: a mark in each block with words.
    const markSpan = (at, cls, thread) => {
      // (On a chart or a diagram the comment is on the whole block.)
      if (S.hideMargin && !/ on\b/.test(cls)) return;          // comments are hidden: their marks too, except of the one that is open
      if (at.bi === at.bi2 && isWhole(blocks[at.bi])) { deco(blocks[at.bi].id).marks.push({ start: 0, end: 0, cls, data: { thread } }); return; }
      if (at.bi === at.bi2 && blocks[at.bi]?.type === "table") {
        // Words in a cell: those words. Else the row.
        if (at.cell) deco(blocks[at.bi].id).marks.push({ start: at.cs, end: at.ce, cls, data: { thread }, cell: at.cell });
        else deco(blocks[at.bi].id).marks.push({ start: at.start, end: at.start, cls, data: { thread }, row: at.start });
        return;
      }
      for (let k = at.bi; k <= at.bi2; k++) {
        const b = blocks[k];
        if (!TEXT_TYPES.includes(b.type)) continue;
        const start = k === at.bi ? at.start : 0, end = k === at.bi2 ? at.end : plainOf(b).length;
        if (end > start) deco(b.id).marks.push({ start, end, cls, data: { thread } });
      }
    };
    for (const t of threads.comments()) {
      const an = t.anchor || {};
      if (t.resolved || typeof an.quote !== "string") { lastAt.delete(t.id); continue; }
      if (an.tab !== tab) continue;
      // The anchor this page last gave it (still being saved), else the stored one; an anchor changed elsewhere (an agent,
      // another window) is taken as it is.
      const mine = moving.get(t.id)?.anchor;
      const want = mine || an;
      if (lastAt.get(t.id)?.quote !== want.quote) lastAt.delete(t.id);
      const was = lastAt.get(t.id), near = was ? carrySpot(was, blocks, was.orig) : null;
      const at = near || findAgain(was, blocks, want);
      // (Gone: where it was is kept, so Undo brings it back and it doesn't take to the same words elsewhere.)
      if (!at) { places.push({ kind: "thread", id: t.id, bid: null }); continue; }
      // Followed here to lines that now stand higher or lower (lines put in or taken out above it): its saved place
      // goes along too, or a reload takes the same words in the line where it used to be.
      const shifted = near && (want.hint !== at.bi || (want.to && want.to.hint !== at.bi2));
      // A picture put in again from another file (Replace) keeps the comment: its saved place names the new file.
      const stale = want.art?.type === "image" && at.bi === at.bi2 && blocks[at.bi]?.type === "image" && blocks[at.bi].src !== want.art.src;
      const quote = ((near ? near.moved || shifted : was) || stale) && moveAnchor(t, blocks, at) ? moving.get(t.id).anchor.quote : want.quote;
      const span = at.bi === at.bi2 ? at.end - at.start : plainOf(blocks[at.bi]).length - at.start + at.end;
      lastAt.set(t.id, { ...spotOf(blocks, at, lines ||= linesOf(blocks)), quote, orig: near ? was.orig ?? span : span });
      markSpan(at, "cm" + (S.active?.id === t.id ? " on" : ""), t.id);
      places.push({ kind: "thread", id: t.id, bid: blocks[at.bi].id });
    }
    if (!S.draft || (S.draft.tab && S.draft.tab !== tab)) lastAt.delete("draft");
    if (S.draft) {
      // A draft always keeps its card, so its words are never lost: on another tab, or with its words changed by an
      // edit (an agent's), the card sits at the top and says where it is.
      const here = !S.draft.tab || S.draft.tab === tab;
      const gone = !here && !ctx.tabs().some((x) => x.id === S.draft.tab);
      const at = here ? draftAt(blocks) : null;
      if (at) { followDraft(blocks, at); markSpan(at, "cm on draft", "draft"); }
      S.draft.lost = !at ? (here ? "Its words have changed" : gone ? "Its tab was deleted" : "On another tab") : "";
      S.draft.gone = gone;
      places.push({ kind: "draft", id: "draft", bid: at ? blocks[at.bi].id : null });
    }
    // One suggestion, or one part of a group: drawn in the text under the suggestion's id. Returns where it sits.
    const draw = (s, p, at, on, who) => {
      // On a table: words in a cell, a row or a column, each where it is in the table (doc-table-edits.js).
      if (ofTable(p)) {
        const b = blocks[at.bi], d = deco(b.id), data = { sg: s.id }, del = "sg-del" + on + who, ins = "sg-ins" + on + who;
        if (p.kind === "text") {
          if (at.end > at.start) d.marks.push({ start: at.start, end: at.end, cell: at.cell, cls: del, data });
          if (at.text ?? p.text) d.inserts.push({ at: at.end, cell: at.cell, pure: at.end === at.start, text: at.text ?? p.text, cls: ins, data });
        } else if (p.kind === "row" && p.del) d.marks.push({ start: 0, end: 0, row: at.row, cls: del, data });
        else if (p.kind === "row") (d.rowsIn ||= []).push({ after: at.afterRow, rows: p.rows.map((c) => rowCells(b, c, p.heads)), cls: ins, data, label: suggestedBy(s) });
        else if (p.del) (d.cols ||= []).push({ col: at.col, cls: del, data });
        else (d.colsIn ||= []).push({ after: at.afterCol, cols: p.cols.map((one) => colCells(b, one)), cls: ins, data, label: suggestedBy(s) });
        return { bid: b.id };
      }
      if (p.kind === "text") {
        const b = blocks[at.bi];
        if (p.quote) deco(b.id).marks.push({ start: at.start, end: at.end, cls: "sg-del" + on + who, data: { sg: s.id } });
        if (p.text) deco(b.id).inserts.push({ at: at.end, pure: !p.quote, text: p.text, cls: "sg-ins" + on + who, data: { sg: s.id } });
        return { bid: b.id };
      }
      if (p.kind === "del") {
        const b = blocks[at.bi];
        const d = deco(b.id);
        d.blockCls = ((d.blockCls || "") + " sg-delblock" + on).trim();
        d.marks.push({ start: 0, end: plainOf(b).length, cls: "sg-del" + on + who, data: { sg: s.id } });
        return { bid: b.id };
      }
      if (p.kind === "add") {
        const afterId = at.afterBi >= 0 ? blocks[at.afterBi].id : null;
        ghosts.push({ afterId, html: E.renderStatic(parseDoc(p.markdown || "")), cls: "sg-add" + on + who, label: suggestedBy(s), data: { sg: s.id }, end: !!p.end });
        return { bid: afterId, ghost: true };
      }
      return null;
    };
    const tables = new Map();         // (a long table read once for all its suggestions)
    for (const s of S.items) {
      if (s.tab !== tab) continue;
      const on = S.active?.id === s.id ? " on" : "";
      const who = mine(s) ? " mine" : s.author?.kind === "agent" ? " agent" : "";
      let first = null;
      for (const p of s.kind === "group" ? s.parts || [] : [s]) {
        if (p.swapped && first) continue;          // shown with the block it changes
        const at = ofTable(p) ? tablePlace(blocks, p, tables) : placeOf(blocks, p);
        const w = at && draw(s, p, at, on, who);
        if (at?.swap) ghosts.push({ afterId: blocks[at.bi].id, html: E.renderStatic([{ ...(acceptSwap(blocks[at.bi], p.swap) || { ...blocks[at.bi], text: p.swap.now }), id: undefined }]), cls: "sg-add" + on + who, label: suggestedBy(s), data: { sg: s.id } });
        if (w && !first) first = w;
      }
      places.push({ kind: "sg", id: s.id, bid: first ? first.bid : null, ...(first?.ghost ? { ghost: true } : {}) });
    }
    // At one place, words that replace the ones before it come first, then words only added there.
    for (const d of decos.values()) { d.inserts.sort((a, b) => a.at - b.at || a.pure - b.pure); d.marks.sort((a, b) => a.start - b.start); if (!d.marks.length) delete d.marks; if (!d.inserts.length) delete d.inserts; }
    E.setDecorations(decos);
    E.setGhosts([...ghosts.filter((g) => !g.end), ...ghosts.filter((g) => g.end)]);      // appended blocks last
  }

  // ---------- heard: comments and suggestions for someone who can't see the marks and the cards

  const cut = (v, n) => (v.length > n ? v.slice(0, n) + "…" : v);
  const nameOf = (a) => shown(a)?.name || "Someone";
  const suggestedBy = (s) => `Suggested by ${nameOf(s.author)}`;
  const replies = (n) => (n ? `, ${n} repl${n === 1 ? "y" : "ies"}` : "");
  const parts = (s) => sgParts(s).map(([k, v]) => `${k.toLowerCase()} ${v.trim() ? `“${cut(v.trim().replace(/\s*\n\s*/g, " "), 140)}”` : blank(v)}`).join(", ");
  // What a comment or a suggestion is called: on its card, and (whole) when the caret comes into its words.
  function called(kind, cid, whole = false) {
    const t = kind === "thread" ? threads.thread(cid) : S.items.find((s) => s.id === cid), m = t?.messages?.[0], name = nameOf(m?.author || t?.author);
    if (kind === "thread") return m ? `${name === "You" ? "Your comment" : `Comment by ${name}`}${whole ? `: ${cut(m.text, 200)}` : ` on “${cut(t.anchor?.quote || "", 60)}”`}${replies(t.messages.length - 1)}` : "";
    return t ? `${name === "You" ? "You suggest" : `${name} suggests`}: ${parts(t)}${replies((t.replies || []).length)}` : "";
  }
  // The comment or the suggestion the caret is in.
  function markHere() {
    const n = getSelection().anchorNode, m = (n?.nodeType === 1 ? n : n?.parentNode)?.closest?.("[data-sg], .dm.cm[data-thread]");
    return !m || !E.root.contains(m) || m.dataset.thread === "draft" ? null : m.dataset.sg ? { kind: "sg", id: m.dataset.sg } : { kind: "thread", id: m.dataset.thread };
  }
  // The caret moved: one line about the comment or suggestion it rests in, once for each time it comes in. Not about one
  // whose card is open, nor about words being suggested right now.
  let heard = null, restTimer = null;
  function caretMoved() {
    clearTimeout(restTimer);
    if ((markHere()?.id || null) !== heard) restTimer = setTimeout(() => {
      const m = markHere();
      if ((m?.id || null) === heard) return;
      heard = m?.id || null;
      if (m && S.active?.id !== m.id && !S.sync.has(m.id)) say(called(m.kind, m.id, true));
    }, 200);
  }
  // Its card open with the typing in it: a comment's reply box, a suggestion's card (Accept and Reject come next).
  function openCard(kind, cid, scroll = false) {
    activate(kind, cid, scroll);
    const el = margin.querySelector(`[data-key="${CSS.escape(`${kind}:${cid}`)}"]`);
    ((kind === "thread" && el?.querySelector(".mc-reply textarea")) || el)?.focus({ preventScroll: true });
  }
  margin.addEventListener("keydown", (e) => {
    const card = e.target.closest(".mcard"), [kind, cid] = card?.dataset.key.split(/:(.*)/s) || [];
    if (!card || menuOpen()) return;
    if (e.key === "Escape") { e.preventDefault(); closeCard(cid); }
    else if (e.target === card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); if (kind === "draft") reopenDraft(); else openCard(kind, cid); }
    // A letter on an open comment's card (a click that landed beside its reply box): it goes into the reply box.
    else if (e.target === card && kind === "thread" && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) card.querySelector(".mc-reply textarea")?.focus({ preventScroll: true });
  });
  // A press on an open comment's card, away from its words and buttons, is a press in its reply box.
  margin.addEventListener("mousedown", (e) => {
    const card = e.target.closest(".mcard.thread.on"), ta = card?.querySelector(".mc-reply textarea");
    if (!ta || e.button !== 0 || e.target.closest("button, a, textarea, input, .mc-text, .mc-quote, .menu")) return;
    e.preventDefault();
    ta.focus({ preventScroll: true });
  });

  // ---------- the margin

  function refresh() {
    decorate();
    renderMargin();
  }

  let marginTimer = null;
  function renderMargin() {
    // The open comment was deleted or resolved (here, by the agent or in another window): nothing is open any more.
    if (S.active && (S.active.kind === "thread" ? !threads.thread(S.active.id) || threads.thread(S.active.id).resolved : !S.items.some((x) => x.id === S.active.id))) {
      if (location.hash === `#comment-${S.active.id}`) history.replaceState(null, "", `#tab=${encodeURIComponent(ctx.tab())}`);
      S.active = null;
    }
    syncEdit();
    margin.hidden = S.hideMargin && !S.draft && !S.active;
    const tab = ctx.tab();
    const want = [];
    const panelOpen = S.panel?.kind === "comments";
    margin.classList.toggle("beside-panel", panelOpen);
    // A comment being read or written: on a narrow screen it is a sheet over the bottom tool bar.
    document.body.classList.toggle("doc-card-open", !!((S.draft && !S.draft.kept) || S.active));
    // A kept draft: a small card above the bottom tool bar (doc.css).
    document.body.classList.toggle("doc-draft-kept", !!(S.draft && S.draft.kept && !S.active));
    for (const p of places) {
      const open = S.active?.id === p.id || p.kind === "draft";
      if (S.hideMargin && !open) continue;
      // With the comments panel open the panel lists them: the margin keeps only the one being read or written.
      if (panelOpen && !open) continue;
      // A comment whose words are gone has no place on the page: it shows only when opened (from the panel).
      if (p.kind === "thread" && !p.bid && !open) continue;
      // A suggestion whose words are gone can't be accepted: it shows only when opened from the panel (to reject it).
      if (p.kind === "sg" && !p.bid && !p.ghost && !open) continue;
      if (p.kind === "thread") { const t = threads.thread(p.id); if (t) want.push({ ...p, t }); }
      else if (p.kind === "sg") { const s = S.items.find((x) => x.id === p.id); if (s) want.push({ ...p, s }); }
      else want.push(p);
    }
    const keep = new Set();
    for (const w of want) {
      const key = `${w.kind}:${w.id}`;
      keep.add(key);
      let el = margin.querySelector(`[data-key="${CSS.escape(key)}"]`);
      const sig = w.kind === "thread" ? JSON.stringify([w.t.messages, statusOf(w.t), S.active?.id === w.id, S.editing?.tid === w.id ? S.editing.mid : null]) : w.kind === "sg" ? JSON.stringify([w.s.quote, w.s.text, w.s.markdown, w.s.parts, w.s.replies, w.s.refused, S.active?.id === w.id]) : (S.draft?.kept ? "draft:kept" : "draft") + (S.draft?.lost || "");
      if (el && el.dataset.sig === sig) continue;
      const fresh = w.kind === "thread" ? threadCard(w.t) : w.kind === "sg" ? sgCard(w.s) : draftCard();
      fresh.dataset.key = key;
      fresh.dataset.sig = sig;
      fresh.classList.add("placing");
      if (el) fresh.style.transform = el.style.transform;
      if (w.kind !== "draft") { fresh.setAttribute("role", "group"); fresh.setAttribute("aria-label", called(w.kind, w.id)); }
      if (w.kind !== "draft" || S.draft.kept) fresh.setAttribute("tabindex", "0");
      if (el) {
        // A card being typed in keeps its field.
        const ta = document.activeElement?.tagName === "TEXTAREA" && el.contains(document.activeElement) ? document.activeElement : null;
        if (ta) { const v = ta.value, s1 = ta.selectionStart; el.replaceWith(fresh); const nt = fresh.querySelector(ta.classList.contains("mc-edit") ? "textarea.mc-edit" : "textarea:not(.mc-edit)"); if (nt) { nt.value = v; nt.focus(); nt.setSelectionRange(s1, s1); grow(nt); }
          // An open list of people (mentions.js) belongs to its box: the old one's goes, the new one opens its own.
          ta.dispatchEvent(new Event("blur"));
          nt?.dispatchEvent(new Event("click"));
        } else {
          const on = el.contains(document.activeElement) ? document.activeElement : null;
          el.replaceWith(fresh);
          if (on) ((on !== el && fresh.querySelector(`.${on.className.split(" ").pop()}`)) || fresh).focus({ preventScroll: true });
        }
      } else margin.append(fresh);
    }
    for (const el of [...margin.children]) if (!keep.has(el.dataset.key)) { el.remove(); for (const ta of el.querySelectorAll("textarea")) ta.dispatchEvent(new Event("blur")); }
    document.body.classList.toggle("doc-margin-empty", !want.length);
    margin.dataset.tab = tab;
    placeCards();
    requestAnimationFrame(() => { for (const c of margin.querySelectorAll(".mcard.placing")) c.classList.remove("placing"); });
    clearTimeout(marginTimer);
    marginTimer = setTimeout(placeCards, 120);
  }

  // Each card level with its words; cards that would overlap move down, the open one stays put.
  function placeCards() {
    const page = margin.parentNode.getBoundingClientRect();
    const items = [];
    for (const el of margin.children) {
      const [kind, cid] = el.dataset.key.split(/:(.*)/s);
      let target = null;
      if (kind === "thread") target = E.root.querySelector(`.dm.cm[data-thread="${CSS.escape(cid)}"]`);
      else if (kind === "draft") target = E.root.querySelector('.dm.cm[data-thread="draft"]');
      else target = E.root.querySelector(`[data-sg="${CSS.escape(cid)}"]`);
      const blkHidden = target?.closest(".blk")?.classList.contains("hidden");
      let y = target && !blkHidden ? target.getBoundingClientRect().top - page.top - 8 : null;
      el.classList.toggle("orphan", y == null);
      // The open card of a comment whose words are gone sits at the top of what is on screen, below the bars.
      if (y == null && (kind === "draft" || S.active && el.dataset.key.endsWith(":" + S.active.id))) y = Math.max(0, ctx.stage.getBoundingClientRect().top - page.top + 16);
      if (y == null) y = 1e9;
      items.push({ el, y, on: S.active && el.dataset.key.endsWith(":" + S.active.id) || kind === "draft" && !S.draft?.lost });
    }
    items.sort((a, b) => a.y - b.y);
    const act = items.findIndex((x) => x.on);
    const tops = items.map((x) => x.y);
    let last = -Infinity;
    for (let k = 0; k < items.length; k++) {
      const y = items[k].y === 1e9 ? Math.max(last, 0) : Math.max(items[k].y, last);
      tops[k] = y;
      last = y + items[k].el.offsetHeight + 8;
    }
    // The open card goes where its words are; the ones above it move up to make room.
    if (act >= 0 && items[act].y !== 1e9 && tops[act] > items[act].y) {
      tops[act] = items[act].y;
      for (let k = act - 1; k >= 0; k--) tops[k] = Math.min(tops[k], tops[k + 1] - items[k].el.offsetHeight - 8);
      for (let k = act + 1; k < items.length; k++) tops[k] = Math.max(tops[k], tops[k - 1] + items[k - 1].el.offsetHeight + 8);
      // Never above the top of the page: then they all flow down from there.
      if (tops[0] < 0) { let y = 0; for (let k = 0; k < items.length; k++) { tops[k] = Math.max(tops[k], y); y = tops[k] + items[k].el.offsetHeight + 8; } }
    }
    items.forEach((x, k) => { x.el.style.transform = `translateY(${Math.round(tops[k])}px)`; });
  }

  // Words in curly quotes, left bare when they already start or end with a quote mark of their own.
  const quoted = (v) => (/^["“‘'«]|["”’»]$/.test(v) ? v : `“${v}”`);
  const fullTime = (at) => { const d = new Date(at); return isNaN(d) ? "" : d.toLocaleString(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); };
  // w: not sent yet, no connection (threads.js): it says so where the time goes.
  const who = (a, at, w) => `<span class="avatar" aria-hidden="true" style="background:${avatarColor(a)}">${face(a)}</span><span class="name">${esc(nameOf(a))}</span>${w ? '<span class="when" title="No connection: it goes by itself when you are back">Waiting to send</span>' : `<span class="when" data-at="${esc(at || "")}" title="${esc(fullTime(at))}">${esc(shortTime(at))}</span>`}`;
  // "now" becomes "2m" while the page stays open.
  setInterval(() => { for (const el of document.querySelectorAll(".mcard .when[data-at], .dp-item .when[data-at]")) { const t = shortTime(el.dataset.at); if (el.textContent !== t) el.textContent = t; } }, 30000);
  const grow = (ta) => { ta.style.height = "auto"; ta.style.height = Math.min(160, ta.scrollHeight) + "px"; };

  function threadCard(t) {
    const el = document.createElement("div");
    el.className = "mcard thread" + (S.active?.id === t.id ? " on" : "");
    const quote = t.anchor?.quote || "";
    el.innerHTML = `<div class="mc-head">${who(t.messages[0]?.author, t.messages[0]?.at, t.messages[0]?.waiting)}<span class="grow"></span>
        <button type="button" class="icon-btn mc-resolve" aria-label="Resolve" data-tip="Resolve">${icon("check", 15)}</button>
        <button type="button" class="icon-btn mc-more" aria-label="More" aria-haspopup="menu">${icon("more", 15)}</button></div>
      ${S.active?.id === t.id ? `<div class="mc-quote">${esc(quote.length > 80 ? quote.slice(0, 80) + "…" : quote)}</div>` : ""}
      ${S.active?.id === t.id && !places.some((p) => p.kind === "thread" && p.id === t.id && p.bid) ? `<div class="mc-gone">The words this comment was on are no longer in the doc.</div>` : ""}
      ${t.messages.map((m, k) => {
        const ed = S.editing?.tid === t.id && S.editing.mid === m.id;
        const more = k && S.active?.id === t.id && myMessage(m) ? `<button type="button" class="icon-btn mc-mmore" data-m="${esc(m.id)}" aria-label="More" aria-haspopup="menu">${icon("more", 14)}</button>` : "";
        const body = ed
          ? `<div class="mc-editing"><textarea class="mc-edit" rows="2" aria-label="Edit comment"></textarea><div class="mc-foot"><span class="grow"></span><button type="button" class="btn ghost sm mc-cancel">Cancel</button><button type="button" class="btn primary sm mc-save">Save</button></div></div>`
          : `<div class="mc-text">${words(m.text)}${m.editedAt ? '<span class="mc-edited"> (edited)</span>' : ""}</div>${m.undone ? `<div class="mc-undone">${esc(nameOf({ name: m.undone.by, kind: "person" }) === "You" ? "You undid this change" : `${m.undone.by} undid this change`)}</div>` : ""}`;
        return `<div class="mc-msg${k ? " reply" : ""}" data-m="${esc(m.id)}">${k ? `<div class="mc-head mc-who">${who(m.author, m.at, m.waiting)}<span class="grow"></span>${more}</div>` : ""}${body}</div>`;
      }).join("")}
      ${S.active?.id === t.id ? `<div class="mc-reply"><textarea rows="1" placeholder="Reply" aria-label="Reply"></textarea><button type="button" class="c-send" aria-label="Send">${icon("send", 14)}</button></div>` : ""}`;
    el.addEventListener("click", (e) => {
      if (e.target.closest(".mc-resolve")) { resolveThread(t.id); return; }
      if (e.target.closest(".mc-more")) {
        openMenu(e.target.closest(".mc-more"), [
          ...(t.messages[0] && myMessage(t.messages[0]) ? [{ label: "Edit", icon: "edit", onSelect: () => startEdit(t, t.messages[0]) }] : []),
          { label: "Copy link", icon: "link", onSelect: () => navigator.clipboard?.writeText(`${ctx.origin?.() || location.origin}${location.pathname}#comment-${t.id}`).then(() => toast("Link copied")) },
          ...(t.messages[0]?.author?.kind === "person" ? ["-", { label: "Delete comment", icon: "trash", danger: true, onSelect: () => deleteThread(t) }] : []),
        ], { align: "right" });
        return;
      }
      if (e.target.closest(".mc-mmore")) {
        const m = t.messages.find((x) => x.id === e.target.closest(".mc-mmore").dataset.m);
        if (!m) return;
        openMenu(e.target.closest(".mc-mmore"), [
          { label: "Edit", icon: "edit", onSelect: () => startEdit(t, m) },
          "-",
          { label: "Delete reply", icon: "trash", danger: true, onSelect: () => deleteReply(t, m) },
        ], { align: "right" });
        return;
      }
      if (e.target.closest(".mc-save")) { saveEdit(); return; }
      if (e.target.closest(".mc-cancel")) { cancelEdit(); return; }
      if (e.target.closest(".mc-editing")) return;
      if (e.target.closest(".mc-reply")) return;
      // Open already: a click on it is for its reply box (drawing it again would take the typing out of it).
      if (S.active?.id === t.id) { const r = el.isConnected ? el : margin.querySelector(`[data-key="thread:${CSS.escape(t.id)}"]`); if (!r?.querySelector(".mc-text")?.contains(e.target)) r?.querySelector(".mc-reply textarea")?.focus({ preventScroll: true }); return; }
      activate("thread", t.id, true);
    });
    const ta = el.querySelector(".mc-reply textarea");
    if (ta) {
      const send = el.querySelector(".mc-reply .c-send");
      broughtBack(t.id, t.messages);
      keepReply(ta, send, t.id);
      const post = async () => {
        const v = ta.value.trim();
        if (!v) return;
        ta.value = "";
        try { await replying(t.id, v, () => threads.reply(t.id, v)); } catch (er) { giveBack(ta, t.id, v); toast(er.message, { error: true }); }
      };
      mentionBox(ta, people);
      ta.addEventListener("keydown", (e) => { e.stopPropagation(); if (sendsOnEnter(e)) { e.preventDefault(); post(); } if (e.key === "Escape") { e.preventDefault(); closeCard(t.id); } });
      sendBox(ta, send, post);
    }
    const ed = el.querySelector("textarea.mc-edit");
    if (ed) {
      ed.value = S.editing.text;
      requestAnimationFrame(() => grow(ed));
      ed.addEventListener("input", () => { 
        grow(ed);
        if (!S.editing) return;
        S.editing.text = ed.value;
        const m = t.messages.find((x) => x.id === S.editing.mid);
        if (ed.value.trim() === (m?.text || "").trim()) edits.delete(t.id); else edits.set(t.id, { mid: S.editing.mid, text: ed.value });
      });
      mentionBox(ed, people);
      ed.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (sendsOnEnter(e)) { e.preventDefault(); saveEdit(); }
        if (e.key === "Escape") { e.preventDefault(); cancelEdit(); }
      });
    }
    return el;
  }

  // Your own comment or reply, edited in place: Save (or Enter on a computer) keeps it, Cancel or Escape leaves it.
  function startEdit(t, m) {
    S.editing = { tid: t.id, mid: m.id, text: m.text };
    if (S.active?.id !== t.id) S.active = { kind: "thread", id: t.id };
    refresh();
    const ed = margin.querySelector("textarea.mc-edit");
    if (ed) { ed.focus({ preventScroll: true }); ed.setSelectionRange(ed.value.length, ed.value.length); ed.scrollIntoView?.({ block: "nearest" }); }
  }
  function cancelEdit() {
    const tid = S.editing?.tid;
    S.editing = null;
    if (tid) edits.delete(tid);
    refresh();
    margin.querySelector(`[data-key="thread:${CSS.escape(tid || "")}"] .mc-reply textarea`)?.focus({ preventScroll: true });
  }
  async function saveEdit() {
    const e = S.editing;
    if (!e) return;
    const v = e.text.trim();
    const m = threads.thread(e.tid)?.messages.find((x) => x.id === e.mid);
    if (!v) { toast("A comment needs words. Delete it from its ⋯ menu instead."); return; }
    S.editing = null;
    edits.delete(e.tid);
    const backToReply = () => margin.querySelector(`[data-key="thread:${CSS.escape(e.tid)}"] .mc-reply textarea`)?.focus({ preventScroll: true });
    if (!m || v === m.text.trim()) { refresh(); backToReply(); return; }
    const was = { text: m.text, editedAt: m.editedAt };
    m.text = v; m.editedAt = new Date().toISOString();
    refresh();
    backToReply();
    try { await threads.edit(e.tid, e.mid, v); toast("Comment saved"); }
    catch (er) { Object.assign(m, was); edits.set(e.tid, { mid: e.mid, text: e.text }); refresh(); toast(er.message, { error: true }); }
  }
  async function deleteReply(t, m) {
    const ok = await confirmDialog({ title: "Delete this reply?", body: "It goes for good.", confirm: "Delete", danger: true });
    if (!ok) return;
    try { await threads.removeMessage(t.id, m.id); } catch (er) { toast(er.message, { error: true }); return; }
    refresh();
    renderPanel();
  }

  // Back to writing: the caret right after a comment's words (or where it was), in the doc.
  // After a wait for the server: the focus is nowhere the person put it (on the page itself, or still on the card that
  // was acted on), so it may go back to the doc. Typing on in the doc or in another box is left alone.
  function focusIsFree(from = null) {
    const a = document.activeElement;
    return !a || a === document.body || (from && a === from) || (!E.root.contains(a) && a !== E.root && margin.contains(a) && !a.matches?.("textarea, input"));
  }
  function backToDoc(tid) {
    const t = tid && threads.thread(tid);
    const at = t && t.anchor?.tab === ctx.tab() && places.some((p) => p.id === tid && p.bid) ? locateSpan(E.blocks, t.anchor) : null;
    // A phone: the keyboard goes too, so the comment and its words show. The next tap in the doc brings it back.
    if (touchOnly()) { document.activeElement?.blur?.(); return; }
    E.root.focus({ preventScroll: true });
    heard = tid || null;
    if (at) E.caret(E.blocks[at.bi2].id, at.end); else E.restoreSel();
  }
  // The spaces around suggested words don't show inside the quote marks; a suggestion of only a space or a line says so.
  const blank = (v) => (!v ? "an empty line" : v.includes("\n") ? "a line break" : "a space");
  // A reply on its way: out of its box, and still in this browser until it has arrived.
  const sent = store.map("replying:");
  async function replying(key, text, send) {
    S.replies.delete(key);
    sent.set(key, text);
    try { return await send(); } finally { if (sent.get(key) === text) sent.delete(key); }
  }
  // A reply that was on its way when the page went is back in its box, unless it did arrive.
  const looked = new Set();
  function broughtBack(key, messages) {
    if (looked.has(key)) return;
    looked.add(key);
    const text = sent.get(key);
    if (text == null) return;
    sent.delete(key);
    if (!S.replies.has(key) && !(messages || []).some((m) => m.text === text.trim())) S.replies.set(key, text);
  }
  // A reply that didn't send goes back in its box (the box empties at once on send, so a failure would lose it).
  function giveBack(ta, id, v) {
    S.replies.set(id, v);
    const box = ta.isConnected ? ta : document.querySelector(`.mcard[data-key$=":${CSS.escape(id)}"] textarea`);
    if (box && !box.value.trim()) { box.value = v; box.dispatchEvent(new Event("input", { bubbles: true })); }
  }
  function closeCard(tid) {
    activate(null);
    backToDoc(tid);
  }
  // A thread and its replies go for good: it asks first.
  async function deleteThread(t) {
    const n = t.messages.length - 1;
    const ok = await confirmDialog({ title: "Delete this comment?", body: n ? `The comment and its ${n} repl${n === 1 ? "y" : "ies"} go for good.` : "It goes for good.", confirm: "Delete", danger: true });
    if (!ok) return;
    const wasOpen = S.active?.id === t.id;
    try { await threads.removeThread(t.id); } catch (er) { toast(er.message, { error: true }); return; }
    if (wasOpen) closeCard(t.id); else refresh();
    renderPanel();
  }
  function resolveThread(tid, { back = true } = {}) {
    const from = document.activeElement;
    threads.resolve(tid, true).then(() => {
      if (S.active?.id === tid) S.active = null;
      const free = focusIsFree(from);
      refresh();
      renderPanel();
      if (back && free) backToDoc(tid);
      toast("Resolved", { ms: 6000, action: { label: "Undo", onClick: () => threads.resolve(tid, false).then(() => { refresh(); renderPanel(); }).catch((er) => toast(er.message, { error: true })) } });
    }).catch((er) => toast(er.message, { error: true }));
  }

  // A reply box keeps what was typed in it when its card closes or redraws.
  function keepReply(ta, send, key) {
    if (S.replies.has(key)) { ta.value = S.replies.get(key); requestAnimationFrame(() => grow(ta)); }
    ta.addEventListener("input", () => {
      grow(ta); 
      if (ta.value.trim()) S.replies.set(key, ta.value); else S.replies.delete(key);
    });
  }

  function draftCard() {
    const el = document.createElement("div");
    if (S.draft?.kept) {
      // Closed with words in it: a small card that opens it again.
      const text = S.draft.text.trim();
      el.className = "mcard draft kept";
      el.setAttribute("role", "button");
      el.setAttribute("aria-label", "Finish your draft comment");
      el.innerHTML = `<div class="mc-head"><span class="mc-draft-label">${icon("edit", 13)}Draft</span><span class="grow"></span>
          <button type="button" class="icon-btn mc-discard" aria-label="Discard draft" data-tip="Discard">${icon("x", 15)}</button></div>
        <div class="mc-text">${esc(text.length > 140 && !S.draft.gone ? text.slice(0, 140) + "…" : text)}</div>${S.draft.lost ? `<div class="mc-lost">${esc(S.draft.lost)}</div>` : ""}`;
      el.addEventListener("click", (e) => {
        if (e.target.closest(".mc-discard")) { S.draft = null; refresh(); return; }
        reopenDraft();
      });
      return el;
    }
    el.className = "mcard draft on";
    el.innerHTML = `${S.draft?.lost ? `<div class="mc-lost">${esc(S.draft.lost)}</div>` : ""}<div class="mc-compose"><textarea rows="2" placeholder="Add a comment" aria-label="Comment"></textarea></div>
      <div class="mc-foot"><span class="grow"></span>
      <button type="button" class="c-send" aria-label="Post">${icon("send", 14)}</button></div>`;
    const ta = el.querySelector("textarea"), send = el.querySelector(".c-send");
    if (S.draft?.text) { ta.value = S.draft.text; requestAnimationFrame(() => grow(ta)); }
    ta.addEventListener("input", () => { grow(ta); if (S.draft) { S.draft.text = ta.value; saveDraft(); } });
    mentionBox(ta, people);
    const post = async () => {
      const text = ta.value.trim();
      if (!text || !S.draft) return;
      const d = S.draft;
      // Its words as they are now: an edit since it was started (its own, an agent's, another window's) may have moved
      // or changed them. Gone, it stays a draft: selecting words and Comment puts it on them.
      const tab = d.tab || ctx.tab();
      let anchor = d.anchor;
      if (tab === ctx.tab()) {
        const at = draftAt(E.blocks, d);
        if (at) followDraft(E.blocks, at);
        else { toast("Its words have changed. Select the words it's about and press Comment to put it there."); return; }
        anchor = d.anchor;
      }
      store.set("posting", { anchor, tab, text });          // until it has arrived
      S.draft = null;
      // The typing goes back to the doc at once, right after the words, not when the server answers: someone who
      // clicked into the doc and typed on meanwhile would have the caret taken from under their fingers.
      const at = tab === ctx.tab() ? locateSpan(E.blocks, anchor) : null;
      if (touchOnly()) document.activeElement?.blur?.();
      else { E.root.focus({ preventScroll: true }); if (at) E.caret(E.blocks[at.bi2].id, at.end); }
      try {
        const t = await threads.create({ text, anchor: { tab, ...anchor }, page: tab });
        store.set("posting", null);
        S.active = { kind: "thread", id: t.id };
        refresh();
        // The card stays open to show it is posted. The caret stays where the person has it now.
        if (focusIsFree()) backToDoc(t.id);
        if (!t.waiting) toast("Comment added");      // (one waiting for the connection said so already)
        return;
      } catch (er) {
        // Not posted: its words stay, as a draft card that doesn't pull the typing out of the doc.
        S.draft = { ...d, kept: true }; store.set("posting", null);
        toast(`The comment wasn't posted (${er.message}). It is kept as a draft: click it to try again.`, { error: true });
      }
      refresh();
    };
    ta.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (sendsOnEnter(e)) { e.preventDefault(); post(); }
      if (e.key === "Escape") {
        e.preventDefault();
        keepDraft();
        // Back in the doc with the caret after the words, not on them: the next key must not type over them.
        E.root.focus({ preventScroll: true });
        const sel = E.restoreSel();
        if (sel) E.caret(sel.f.bid, sel.f.off, sel.f.cell);
      }
    });
    sendBox(ta, send, post);
    setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 0);
    return el;
  }

  // Close the new comment's card: with words in it, it stays as a small draft card (and its highlight), else it goes.
  function keepDraft() {
    const d = S.draft;
    if (!d || d.kept) return;
    if (!(d.text || "").trim()) { S.draft = null; refresh(); return; }
    d.kept = true;
    refresh();
    toast(`Comment kept as a draft. ${touchOnly() ? "Tap" : "Click"} it to finish it.`, {
      ms: 6000, action: { label: "Discard", onClick: () => { if (S.draft === d) { S.draft = null; refresh(); } } },
    });
  }

  async function reopenDraft() {
    if (!S.draft) return;
    // A draft whose tab was deleted can only be discarded (its words are shown on the card).
    if (S.draft.gone) { toast("Its tab was deleted. Copy the words if you need them, then discard it."); return; }
    if (S.draft.tab && S.draft.tab !== ctx.tab()) await ctx.goTab(S.draft.tab);
    if (!S.draft) return;
    S.draft.kept = false;
    S.active = null;
    refresh();
  }

  // A phone keyboard coming up shrinks the comment sheet (doc.css): the box being typed in scrolls back into its view.
  window.visualViewport?.addEventListener("resize", () => {
    const f = document.activeElement;
    if (f?.tagName === "TEXTAREA" && margin.contains(f)) requestAnimationFrame(() => f.scrollIntoView({ block: "nearest" }));
  });

  // A click away from an open card closes it: a new comment (kept as a draft when it has words), a thread, a suggestion.
  document.addEventListener("pointerdown", (e) => {
    const t = e.target;
    if (t.closest?.(".mcard, .menu, dialog, .toast, [data-a=\"comment\"]")) return;
    if (S.draft && !S.draft.kept) { if (!t.closest?.('.dm.cm[data-thread="draft"]')) keepDraft(); }
    else if (S.active && !t.closest?.(".dm.cm, [data-sg], .doc-panel")) {
      if (S.replies.get(S.active.id)?.trim()) toast("Reply kept. Open the comment again to finish it.");
      S.active = null;
      refresh();
    }
  }, true);

  // The words where a suggestion sits now, when they aren't the ones it changes (one from Word whose words changed here).
  function nowHere(s) {
    try {
      const at = placeOf(E.blocks, s), b = at && E.blocks[at.bi];
      if (!b) return "Its words aren't in the doc any more. ";
      const t = ofTable(s) ? wordsAt(E.blocks, at) : plainOf(b);
      if (at.moved && !t) return "It is empty there now. ";
      const here = s.kind === "text" && !at.cell ? t.slice(Math.max(0, at.start - 30), at.end + 30).trim() : t.slice(0, 120);
      return here && here !== (s.quote || "").trim() ? `Now here: “${here.length > 120 ? here.slice(0, 120) + "…" : here}”. ` : "";
    } catch { return ""; }
  }
  // The words there now where the very words a suggestion changes were changed since (870 for its 900), else null.
  const overNow = (s, tables) => { try { return s.unsure ? null : tables && ofTable(s) ? (tablePlace(E.blocks, s, tables)?.moved ? "" : null) : overWords(E.blocks, s); } catch { return null; } };
  const clip = (t) => (t.length > 80 ? `${t.slice(0, 80)}…` : t);
  function sgCard(s) {
    const el = document.createElement("div");
    const over = overNow(s);
    if (over != null || s.unsure) el.dataset.over = "1";
    el.className = "mcard sg" + (S.active?.id === s.id ? " on" : "");
    // (its words as they are, a tab at a line's start or end kept and drawn as one)
    const q = (v) => (v.trim() ? `<em>“${esc((v = v.replace(/^[^\S\t]+|[^\S\t]+$/g, "")).length > 140 ? v.slice(0, 140) + "…" : v).replace(/\n/g, "<br>").replace(/\t/g, '<span class="tab">\t</span>')}”</em>` : blank(v));
    const what = sgParts(s).map(([k, v]) => `<span class="k">${k}:</span> ${q(v)}`).join(" · ");
    el.innerHTML = `<div class="mc-head">${who(s.author, s.at)}<span class="grow"></span>
        ${s.refused ? "" : `<button type="button" class="icon-btn mc-accept" aria-label="Accept" data-tip="Accept">${icon("check", 15)}</button>`}
        <button type="button" class="icon-btn mc-reject" aria-label="${s.refused ? "Discard" : "Reject"}" data-tip="${s.refused ? "Discard" : "Reject"}">${icon("x", 15)}</button>
        <button type="button" class="icon-btn mc-more" aria-label="More" aria-haspopup="menu">${icon("more", 15)}</button></div>
      <div class="mc-what">${what}</div>
      ${s.unsure || s.untracked || over != null ? `<div class="mc-note">${s.unsure ? `${esc(nowHere(s))}${s.why ? `${esc(s.why)} Accept all leaves it.` : "It came back from Word, and its words changed here since it went: look before you accept it. Accept all leaves it."}` : over != null ? `${over ? `It says “${esc(clip(over))}” here now` : "It is empty here now"}: those words were changed since it was made. Accept ${s.del ? "takes it out even so" : "puts it in over them"}. Accept all leaves it.${s.untracked ? " Changed in Word without tracking." : ""}` : "Changed in Word without tracking."}</div>` : ""}
      ${s.refused ? `<div class="mc-lost">Not saved: ${esc(s.refused)} <button type="button" class="dp-reopen mc-again">Try again</button></div>` : ""}
      ${(s.replies || []).map((m) => `<div class="mc-msg reply"><div class="mc-who">${who(m.author, m.at)}</div><div class="mc-text">${words(m.text)}</div></div>`).join("")}
      <div class="mc-reply"><textarea rows="1" placeholder="Reply" aria-label="Reply"></textarea><button type="button" class="c-send" aria-label="Send">${icon("send", 14)}</button></div>`;
    el.addEventListener("click", (e) => {
      if (e.target.closest(".mc-accept")) { decide(s, "accept", el.dataset.over === "1"); return; }
      if (e.target.closest(".mc-again")) { sendAgain(s); return; }
      if (e.target.closest(".mc-reject")) { if (s.refused) { removeLocal(s); refresh(); renderPanel(); } else decide(s, "reject"); return; }
      if (e.target.closest(".mc-more")) {
        openMenu(e.target.closest(".mc-more"), [
          { label: "Ask agent about it", icon: "chat", onSelect: () => ctx.ask?.(`About the suggestion “${(s.text || s.quote || s.blockText || sgParts(s)[0]?.[1] || "").slice(0, 60)}”: `) },
        ], { align: "right" });
        return;
      }
      if (e.target.closest(".mc-reply")) return;
      activate("sg", s.id, true);
    });
    const ta = el.querySelector("textarea"), send = el.querySelector(".c-send");
    broughtBack(s.id, s.replies);
    keepReply(ta, send, s.id);
    const post = async () => {
      const v = ta.value.trim();
      if (!v || s.id.startsWith("tmp-")) return;
      ta.value = "";
      try { const r = await replying(s.id, v, () => req("POST", `${base}/suggestions/${enc(s.id)}/replies`, { text: v })); Object.assign(s, r); refresh(); } catch (er) { giveBack(ta, s.id, v); toast(er.message, { error: true }); }
    };
    mentionBox(ta, people);
    ta.addEventListener("keydown", (e) => { e.stopPropagation(); if (sendsOnEnter(e)) { e.preventDefault(); post(); } if (e.key === "Escape") { e.preventDefault(); closeCard(s.id); } });
    sendBox(ta, send, post);
    return el;
  }

  // Text the server writes because the person asked (a suggestion accepted, a version restored) is theirs to undo.
  const own = ctx.own || ((fn) => fn(() => {}));

  async function decide(s, what, over = false) {
    // Its card goes with the focus in it: on to the next suggestion, else back to the text.
    const cards = () => [...margin.querySelectorAll(".mcard.sg")], at = cards().findIndex((x) => x.contains(document.activeElement));
    const onward = () => { if (at >= 0) { const left = cards(), to = left[at] || left.at(-1); if (to) to.focus(); else backToDoc(); } };
    await flushSuggestions();
    const real = S.items.find((x) => x === s || x.id === s.id);
    if (!real) return;
    if (real.id.startsWith("tmp-") && what === "reject" && mine(real)) { removeLocal(real); refresh(); onward(); toast("Rejected"); return; }
    if (real.id.startsWith("tmp-") || S.sync.has(real.id) || real.refused) { toast("This suggestion isn't saved yet. Try again in a moment", { error: true }); return; }
    await ctx.flush?.();
    // (its words changed since the card was drawn: shown again, saying what is there now, before it goes in over them)
    if (what === "accept" && !over && overNow(real) != null) { refresh(); toast("Its words were changed since: look at it again before you accept it"); return; }
    try {
      await own(async (made) => made((await req("POST", `${base}/suggestions/${enc(real.id)}/${what}`, what === "accept" && over ? { over: true } : {}))?.hash));
      S.items = S.items.filter((x) => x.id !== real.id);
      if (S.active?.id === real.id) S.active = null;
      refresh();
      onward();
      toast(what === "accept" ? "Accepted" : "Rejected");
    } catch (er) { toast(er.message, { error: true }); }
  }

  // Every suggestion on this tab at once, one after the other; those whose words are gone are left for a look.
  let deciding = false;
  async function decideAll(what) {
    if (deciding) return;
    deciding = true;
    for (const b of document.querySelectorAll(".dp-bulk .btn")) b.disabled = true;
    try { await own((made) => decideAllNow(what, made)); } finally { deciding = false; for (const b of document.querySelectorAll(".dp-bulk .btn")) b.disabled = false; }
  }
  async function decideAllNow(what, made) {
    await flushSuggestions();
    await ctx.flush?.();
    // Added words go in before words are taken out: a word added right after a deleted one still finds its place.
    const rank = (x) => (x.kind === "group" ? Math.min(...(x.parts || []).map(rank), 1) : x.kind === "add" || x.kind === "text" && !x.quote ? 0 : x.kind === "text" && x.text ? 1 : 2);
    // (one whose words changed here since, from Word or one whose very words were changed, is left for a look: never
    // taken by Accept all)
    const tables = new Map(), wait = (x) => x.unsure || overNow(x, tables) != null;
    const held = what === "accept" ? S.items.filter((x) => x.tab === ctx.tab() && wait(x)).length : 0;
    let list = S.items.filter((x) => x.tab === ctx.tab() && !x.id.startsWith("tmp-") && !x.refused && !(what === "accept" && wait(x))).sort((x, y) => rank(x) - rank(y));
    let done = 0;
    // A second pass for those that couldn't go yet: another one's change may have made their place again.
    for (let pass = 0; pass < 2 && list.length; pass++) {
      const failed = [];
      for (const x of list) {
        try { made((await req("POST", `${base}/suggestions/${enc(x.id)}/${what}`, {}))?.hash); S.items = S.items.filter((y) => y.id !== x.id); done++; } catch { failed.push(x); }
      }
      if (failed.length === list.length) { list = failed; break; }
      list = failed;
    }
    const left = list.length;
    if (S.active?.kind === "sg" && !S.items.some((y) => y.id === S.active.id)) S.active = null;
    refresh(); renderPanel();
    const verb = what === "accept" ? "Accepted" : "Rejected";
    const look = held ? ` ${held} ${held === 1 ? "waits" : "wait"} for a look: ${held === 1 ? "its" : "their"} words changed here since.` : "";
    toast(left ? `${verb} ${done}. ${left} couldn't be: their words changed. Open them to look.${look}` : `${verb} ${done} suggestion${done === 1 ? "" : "s"}.${look}`, left ? { error: true } : {});
  }

  // On a phone the open comment is a sheet over the bottom of the screen: its words move up above it, not under it.
  const narrow = matchMedia("(max-width: 900px)");
  function showAboveSheet(key) {
    if (!narrow.matches) return;
    requestAnimationFrame(() => {
      const sheet = margin.querySelector(".mcard.on, .mcard.draft:not(.kept)");
      const words = E.root.querySelector(key === "draft" ? '.dm.cm[data-thread="draft"]' : `.dm.cm[data-thread="${CSS.escape(key)}"], [data-sg="${CSS.escape(key)}"]`);
      if (!sheet || !words) return;
      const st = ctx.stage, top = st.getBoundingClientRect().top, w = words.getBoundingClientRect(), free = sheet.getBoundingClientRect().top - 12;
      if (w.bottom <= free && w.top >= top) return;
      st.scrollBy({ top: w.top - top - 24, behavior: glide() });
    });
  }

  // A resolved comment has no mark in the words: it is shown in the Resolved list, with its words selected while they
  // are still there.
  function showResolved(t) {
    if (S.panel?.kind === "comments") { S.panel.filter = "resolved"; renderPanel(); } else openPanel("resolved");
    const it = S.panel.el.querySelector(`.dp-item[data-tid="${CSS.escape(t.id)}"]`);
    it?.scrollIntoView?.({ block: "nearest" });
    const at = t.anchor.tab === ctx.tab() ? locateSpan(E.blocks, t.anchor) : null;
    if (at) E.selectText(at.bi, at.start, at.end, at.bi2);
    it?.focus({ preventScroll: true });
  }

  function activate(kind, cid, scroll = false) {
    const done = kind === "thread" ? threads.thread(cid) : null;
    if (done?.resolved && typeof done.anchor?.quote === "string") { showResolved(done); return; }
    S.active = kind ? { kind, id: cid } : null;
    if (kind === "thread" && location.hash !== `#comment-${cid}`) history.replaceState(null, "", `#comment-${cid}`);
    refresh();
    if (kind) showAboveSheet(cid);
    if (scroll) {
      const target = kind === "thread" ? E.root.querySelector(`.dm.cm[data-thread="${CSS.escape(cid)}"]`) : E.root.querySelector(`[data-sg="${CSS.escape(cid)}"]`);
      target?.scrollIntoView({ block: "center", behavior: glide() });
      setTimeout(placeCards, 350);
    }
  }

  // A phone: the tap that puts the caret in commented words opens their card too, over half of what the keyboard leaves.
  // Once the person writes, it was the words they wanted, so the card goes. A reply begun is kept.
  E.root.addEventListener("keydown", () => cardAside());
  E.root.addEventListener("beforeinput", () => cardAside());
  function cardAside() { if (S.active && !S.draft && innerWidth <= 640) { S.active = null; refresh(); } }

  // Clicking highlighted words opens their card.
  E.root.addEventListener("click", (e) => {
    const m = e.target.closest(".dm.cm[data-thread]");
    if (m && m.dataset.thread === "draft") { if (S.draft?.kept) reopenDraft(); return; }
    if (m) { activate("thread", m.dataset.thread); return; }
    const sg = e.target.closest("[data-sg]");
    if (sg) { activate("sg", sg.dataset.sg); return; }
    if (S.active && !S.draft) { S.active = null; refresh(); }
  });

  // ---------- a new comment on the selected words

  // bid: the chart or diagram it is about, when one is picked. With only a caret in a comment's or a suggestion's words: that one.
  // row: a table's row, from the table's menu (Comment on this row).
  function startComment(bid = null, { row = null } = {}) {
    const caret = bid ? null : E.getSel() || E.restoreSel(), here = caret?.collapsed ? markHere() : null;
    if (here) { openCard(here.kind, here.id); return; }
    const art = bid ? E.indexOf(bid) : -1;
    // A draft whose words are gone (on this tab) moves to the words selected now, with what was typed in it.
    let carry = "";
    if (S.draft && (S.draft.text || "").trim() && (!S.draft.tab || S.draft.tab === ctx.tab()) && !draftAt(E.blocks)) {
      const sel0 = E.getSel() || E.restoreSel();
      if (art >= 0 || sel0 && !sel0.collapsed) carry = S.draft.text;
    }
    // Words typed in another new comment are not thrown away without asking.
    if (!carry && S.draft && (S.draft.text || "").trim()) {
      const text = S.draft.text.trim();
      confirmDialog({
        title: "Discard your unposted comment?",
        body: `“${text.length > 80 ? text.slice(0, 80) + "…" : text}”. Cancel to go back to it.`,
        confirm: "Discard", danger: true,
      }).then((yes) => {
        if (!yes) { reopenDraft(); return; }
        S.draft = null;
        refresh();
        startComment(bid, { row });
      });
      return;
    }
    if (art >= 0 && row != null && E.blocks[art]?.type === "table") { begin(anchorTable(E.blocks, art, row), { bi: art, start: row, bi2: art, end: row }, carry); return; }
    if (art >= 0) { begin(anchorSpan(E.blocks, art, 0, art, 0), { bi: art, start: 0, bi2: art, end: 0 }, carry); return; }
    const sel = E.getSel() || E.restoreSel();
    if (!sel || sel.collapsed) { toast("Select the words to comment on"); return; }
    const B = E.blocks, txt = (i) => TEXT_TYPES.includes(B[i]?.type), len = (i) => plainOf(B[i]).length;
    let ia = E.indexOf(sel.a.bid), ib = E.indexOf(sel.f.bid);
    // Words in a table's cell: the comment is on those words. Over more than one cell: on the first one's row (and the
    // table's menu has Comment on this row).
    if (sel.a.cell && ia === ib && B[ia]?.type === "table") {
      const [r, c] = sel.a.cell;
      if (sel.f.cell && sel.f.cell[0] === r && sel.f.cell[1] === c) {
        const t = plainRuns(B[ia].rows?.[r]?.[c] || []);
        let s = Math.min(sel.a.off, sel.f.off), e = Math.max(sel.a.off, sel.f.off);
        while (s < e && /\s/.test(t[s])) s++;
        while (e > s && /\s/.test(t[e - 1])) e--;
        if (e <= s) { toast("Select some words first"); return; }
        begin(anchorCell(B, ia, r, c, s, e), { bi: ia, start: r, bi2: ia, end: r, art: true, row: r, cell: [r, c], cs: s, ce: e }, carry);
        return;
      }
      begin(anchorTable(B, ia, r), { bi: ia, start: r, bi2: ia, end: r }, carry);
      return;
    }
    let s = sel.a.cell ? -1 : sel.a.off, e = sel.f.cell ? -1 : sel.f.off;
    // A selection that starts at the very end of a block or in one without words starts at the next words; one that
    // ends at the very start of a block (a triple click, a drag past a paragraph's end) ends at the words before.
    while (ia < ib && (!txt(ia) || s < 0 || s >= len(ia))) { ia++; s = 0; }
    while (ib > ia && (!txt(ib) || e <= 0)) { ib--; e = txt(ib) ? len(ib) : -1; }
    if (!txt(ia) || !txt(ib) || s < 0 || e < 0) { toast("Comments go on words in paragraphs, headings and lists"); return; }
    const an = anchorSpan(B, ia, s, ib, e);
    if (!an.quote.trim()) { toast("Select some words first"); return; }
    begin(an, { bi: ia, start: s, bi2: ib, end: e }, carry);
  }
  function begin(an, at, carry) {
    S.draft = { anchor: an, tab: ctx.tab(), text: carry, kept: false };
    lastAt.set("draft", { ...spotOf(E.blocks, at), orig: an.quote.length });
    S.active = null;
    if (S.hideMargin) margin.hidden = false;
    refresh();
    showAboveSheet("draft");
    // The field takes the typing at once: keys pressed right after the shortcut must not reach the selected words.
    // A draft already open keeps its card: its field takes the typing all the same.
    const ta = margin.querySelector(".mcard.draft textarea");
    if (ta) { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); }
    setTimeout(() => { const t2 = margin.querySelector(".mcard.draft textarea"); if (t2 && document.activeElement !== t2) t2.focus(); }, 0);
  }

  // Escape with a comment open and the typing in the doc closes the comment.
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !S.active || (S.draft && !S.draft.kept) || document.querySelector(".menu, dialog[open]")) return;
    if (!E.root.contains(document.activeElement) && document.activeElement !== document.body) return;
    const tid = S.active.kind === "thread" ? S.active.id : null;
    activate(null);
    backToDoc(tid);
  });

  // ---------- Suggesting mode: typing and deleting become suggestions

  const now = () => new Date().toISOString();
  function located(s) { return s.kind === "text" ? locate(E.blocks, s) : null; }

  function setAnchor(s, bi, start, end) {
    const an = anchorIn(E.blocks, bi, start, end);
    Object.assign(s, { before: an.before, quote: an.quote, after: an.after, hint: bi, blockText: an.blockText });
  }

  const newCid = () => "c" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  function newSuggestion(bi, start, end, text) {
    const s = { id: `tmp-${++S.tmp}`, cid: newCid(), tab: ctx.tab(), kind: "text", text, author: me(), at: now(), replies: [] };
    setAnchor(s, bi, start, end);
    S.items.push(s);
    queue(s);
    return s;
  }

  // Find and replace while suggesting: each match becomes a suggestion of the new words (the doc's words stay until
  // it's accepted). A match that already has a suggestion on it is left. Returns how many were made.
  function suggestReplace(matches, w) {
    let n = 0;
    for (const { bi, at, len } of matches) {
      const busy = S.items.some((x) => { if (x.tab !== ctx.tab()) return false; const p = located(x); return p && p.bi === bi && p.start < at + len && p.end > at; });
      if (busy) continue;
      newSuggestion(bi, at, at + len, w);
      n++;
    }
    if (n) { decorate(); renderMargin(); renderPanel(); }
    return n;
  }

  // The person's own suggestions in a line, with where they are.
  function mineIn(bi) {
    const out = [];
    for (const s of S.items) {
      const at = mine(s) && s.kind === "text" && s.tab === ctx.tab() ? located(s) : null;
      if (at && at.bi === bi) out.push({ s, at });
    }
    return out;
  }

  // The person's own suggestion that this caret position continues: inside its words, right after them or right before
  // them (off says which), or in words it strikes (what is typed there comes in their place).
  function mineAt(bid, sel) {
    if (sel.a.ins) { const s = S.items.find((x) => x.id === sel.a.ins); if (s && mine(s)) return { s, off: sel.a.insOff }; }
    const off = sel.a.off, list = mineIn(E.indexOf(bid)), here = list.filter(({ s, at }) => s.text && at.end === off).sort((x, y) => !x.s.quote - !y.s.quote);      // as they show
    const passed = here.filter(({ s }) => sel.a.past?.includes(s.id)).pop();
    if (passed) return { s: passed.s, off: passed.s.text.length };
    if (here[0]) return { s: here[0].s, off: 0 };
    const struck = list.find(({ at }) => at.start < off && off < at.end);
    return struck ? { s: struck.s, off: 0, struck: true } : null;
  }

  function afterChange(s, bid, insOff) {
    decorate();
    renderMargin();
    const at = located(s);
    if (s.text && at) E.setSel({ bid, off: at.end, ins: s.id, insOff });
    else if (at) E.setSel({ bid, off: at.start });
  }

  function onSuggestInput(e, sel) {
    const t = e.inputType;
    const b = E.byId(sel.a.bid);
    const textLike = b && b.inl && !sel.a.cell;
    if (!textLike || sel.a.bid !== sel.f.bid) {
      e.preventDefault();
      toast(sel.a.bid !== sel.f.bid ? "In Suggesting mode, select words in one paragraph" : "Suggestions work on words in paragraphs, headings and lists");
      return;
    }
    const bi = E.indexOf(b.id);
    // The words from one point to another go, and text comes in their place (suggestSpan): one suggestion, with what is
    // left of the person's own ones it runs over. caret: where it goes when it isn't after the text.
    const replace = (a, f, text, { join = false, caret = null } = {}) => {
      const r = suggestSpan(mineIn(bi), a, f, text, join);
      if (!r) { toast("Someone else suggested those words. Reject the suggestion to take them out."); return; }
      const keep = r.used.find((x) => !x.id.startsWith("tmp-")) || r.used[0];
      for (const x of r.used) if (x !== keep) removeLocal(x);
      let s = keep;
      if (r.end === r.start && !r.text) { if (s) removeLocal(s); s = null; }
      else if (s) { s.text = r.text; setAnchor(s, bi, r.start, r.end); queue(s); }
      else s = newSuggestion(bi, r.start, r.end, r.text);
      if (s && r.caret && caret == null) { afterChange(s, b.id, r.caret); return; }
      decorate();
      renderMargin();
      const past = caret == null ? [...(a.past || []), ...(a.insOff > 0 ? [a.ins] : [])] : s ? [s.id] : [];
      E.setSel({ bid: b.id, off: caret ?? a.off, past });
    };
    if (/^insert(Text|ReplacementText|DictationResult|FromYank|FromPaste)$/.test(t)) {
      e.preventDefault();
      const text = e.data ?? e.dataTransfer?.getData("text/plain") ?? "";
      if (!text) return;
      if (!sel.collapsed) { replace(sel.a, sel.f, text); return; }
      const hit = mineAt(b.id, sel);
      if (hit) {
        hit.s.text = hit.s.text.slice(0, hit.off) + text + hit.s.text.slice(hit.off);
        queue(hit.s);
        afterChange(hit.s, b.id, hit.off + text.length);
      } else {
        const s = newSuggestion(bi, sel.a.off, sel.a.off, text);
        afterChange(s, b.id, text.length);
      }
      return;
    }
    if (/^delete/.test(t)) {
      e.preventDefault();
      if (!sel.collapsed) { replace(sel.a, sel.f, ""); return; }
      const back = /Backward/.test(t), p = plainOf(b), off = sel.a.off;
      // A whole word, from i in v: spaces first, then the word.
      const wordBack = (v, i) => { while (i > 0 && /\s/.test(v[i - 1])) i--; while (i > 0 && !/\s/.test(v[i - 1])) i--; return i; };
      const wordOn = (v, i) => { while (i < v.length && /\s/.test(v[i])) i++; while (i < v.length && !/\s/.test(v[i])) i++; return i; };
      // Cmd+Backspace takes the line up to the caret, the person's own suggested words in it too.
      if (/Line/.test(t)) {
        if (back ? off > 0 || sel.a.ins || sel.a.past?.length : off < p.length) replace(back ? { off: 0 } : sel.a, back ? sel.a : { off: p.length, past: true }, "", { join: true });
        return;
      }
      // In or beside the person's own suggested words: the letter (Option or Ctrl: the word) goes out of those.
      const hit = mineAt(b.id, sel);
      if (hit && !hit.struck && (back ? hit.off > 0 : hit.off < hit.s.text.length)) {
        const v = hit.s.text, word = /Word/.test(t);
        const x0 = back ? (word ? wordBack(v, hit.off) : hit.off - 1) : hit.off, x1 = back ? hit.off : word ? wordOn(v, hit.off) : hit.off + 1;
        hit.s.text = v.slice(0, x0) + v.slice(x1);
        if (!hit.s.text && !hit.s.quote) { removeLocal(hit.s); decorate(); renderMargin(); E.setSel({ bid: b.id, off }); return; }
        queue(hit.s);
        afterChange(hit.s, b.id, x0);
        return;
      }
      // Struck, joined to the person's deletion right next to it: one over all of it, not one a letter. Words already
      // struck are passed over.
      const a0 = back ? (/Word/.test(t) ? wordBack(p, off) : off - 1) : off, a1 = back ? off : /Word/.test(t) ? wordOn(p, off) : off + 1;
      if (a0 < 0 || a1 > p.length || a1 <= a0) return;
      const done = mineIn(bi).find(({ s, at }) => s.quote && at.start <= a0 && at.end >= a1);
      if (done) { E.setSel({ bid: b.id, off: back ? done.at.start : done.at.end }); return; }
      replace({ off: a0, past: true }, { off: a1 }, "", { join: true, caret: back ? a0 : a1 });
      return;
    }
    e.preventDefault();
    if (t === "insertParagraph" || t === "insertLineBreak") toast("Switch to Editing to start a new line");
  }

  function removeLocal(s) {
    S.items = S.items.filter((x) => x !== s);
    S.sync.delete(s.id);
    // Not sent at all: nothing to take back. Its answer not in (or lost): the server knows it by its cid.
    if (!s.id.startsWith("tmp-")) takeBack(s.id);
    else if (s.tried) takeBack(s.cid);
    keep();
  }
  function takeBack(sid) {
    S.gone.add(sid);
    later(0);
  }

  // Suggestions go to the server a moment after the last keystroke.
  const SEND_MS = 20000;         // a server that says nothing for this long: tried again
  const sending = new Set();     // on their way now
  let syncTimer = null, syncing = null, misses = 0;
  const later = (ms) => { clearTimeout(syncTimer); syncTimer = setTimeout(flushSuggestions, ms); };
  function queue(s) {
    s.refused = null;
    s.typed = Date.now();
    S.sync.set(s.id, s);
    later(500);
  }
  // A refused one, by its card's button. One that was accepted or rejected since is a new suggestion.
  function sendAgain(s) {
    if (s.over) { s.over = false; s.cid = newCid(); s.id = `tmp-${++S.tmp}`; s.tried = false; if (S.active?.kind === "sg") S.active.id = s.id; }
    queue(s);
    refresh();
    later(0);
  }
  async function flushSuggestions() {
    clearTimeout(syncTimer);
    if (syncing) await syncing;
    const backs = [...S.gone];
    if (!S.sync.size && !backs.length) return;
    const list = [...S.sync.values()];
    S.sync.clear();
    for (const s of list) sending.add(s);
    const missed = [];
    // Offline, or the server is busy: it stays to be sent and is tried again, a little later each time.
    const refusal = (er) => er.status >= 400 && er.status < 500 && er.status !== 408 && er.status !== 429;
    const unreachable = () => { if (!misses) toast("Can't reach OpenRender. Your suggestions are sent once it's back.", { error: true }); misses++; };
    syncing = (async () => {
      let off = false;           // no answer to one: the others wait for the next try, so nobody waits for each in turn
      for (const sid of backs) {
        try { if (!off) { await req("PATCH", `${base}/suggestions/${enc(sid)}`, { text: "", quote: "" }, { wait: SEND_MS }); S.gone.delete(sid); } } catch (er) { if (refusal(er)) S.gone.delete(sid); else { off = true; unreachable(); } }
      }
      for (const s of list) {
        const body = { cid: s.cid, tab: s.tab, kind: "text", before: s.before, quote: s.quote, after: s.after, text: s.text, hint: s.hint, blockText: s.blockText };
        try {
          if (off) { if (S.items.includes(s)) missed.push(s); continue; }
          const old = s.id, had = !old.startsWith("tmp-");
          if (!had && !s.quote && !s.text) { S.items = S.items.filter((x) => x !== s); if (s.tried) takeBack(s.cid); continue; }
          s.tried = true;
          const r = had ? await req("PATCH", `${base}/suggestions/${enc(s.id)}`, body, { wait: SEND_MS }) : await req("POST", `${base}/suggestions`, body, { wait: SEND_MS });
          if (r.removed) { if (!S.sync.has(old)) S.items = S.items.filter((x) => x !== s); continue; }
          if (had) continue;
          s.id = r.id;
          E.renameMark(old, r.id);
          // Taken back while it was being sent.
          if (!S.items.includes(s)) { S.gone.delete(s.cid); takeBack(s.id); continue; }
          if (S.active?.id === old) S.active.id = r.id;
          // Typed on while it was being sent: send the rest.
          if (S.sync.has(old)) { S.sync.delete(old); S.sync.set(s.id, s); }
        } catch (er) {
          if (!refusal(er)) { off = true; if (S.items.includes(s)) missed.push(s); unreachable(); continue; }
          if (!S.items.includes(s)) continue;
          // It stays here, and says so on its card.
          S.sync.delete(s.id);
          s.over = er.status === 409 || (er.status === 404 && !s.id.startsWith("tmp-"));
          s.refused = s.over ? "it was accepted or rejected before your last words got there." : `${er.message}.`;
          toast(`Suggestion not saved: ${s.refused} It's still here, only for you.`, { error: true });
        } finally { sending.delete(s); }
      }
      syncing = null;
      if (!off) misses = 0;
      for (const s of missed) if (!S.sync.has(s.id)) S.sync.set(s.id, s);
      keep();
      if (S.sync.size || S.gone.size) later(off ? Math.min(30000, 3000 * misses) : 500);
      refresh();
    })();
    return syncing;
  }

  // ---------- the comments panel

  function openPanel(filter = "open") {
    ctx.onPanel("comments");
    closePanel();
    const p = document.createElement("aside");
    p.className = "doc-panel";
    p.setAttribute("aria-label", "Comments");
    S.panel = { el: p, kind: "comments", filter, from: document.activeElement };
    show(p);
    document.body.classList.add("doc-panel-open");
    renderPanel();
    renderMargin();
  }
  function show(p) {
    p.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menuOpen()) { e.preventDefault(); p.querySelector(".dp-close").click(); } });
    document.body.append(p);
  }
  // Drawn again whole: the focus goes back to the button or the row at the same place.
  function keepFocus(p) {
    const all = () => [...p.querySelectorAll("button, a, .dp-item")], k = p.contains(document.activeElement) ? all().indexOf(document.activeElement) : -1;
    return () => { if (k >= 0) (all()[k] || all()[0])?.focus({ preventScroll: true }); };
  }
  function closePanel() {
    if (!S.panel) return;
    const { el, from } = S.panel, inIt = el.contains(document.activeElement);
    el.remove();
    if (inIt) (from?.isConnected && from !== document.body ? from : document.querySelector("#comments-btn"))?.focus();
    S.panel = null;
    document.body.classList.remove("doc-panel-open");
    ctx.onPanelClosed?.();
    renderMargin();
  }
  // A phone's list covers the doc, so it steps aside for what is picked in it.
  const aside = () => { if (innerWidth <= 640) closePanel(); };
  function renderPanel() {
    if (!S.panel || S.panel.kind !== "comments") return;
    const p = S.panel.el;
    // Drawn again on every change (a reply, a moved comment): the list keeps its scroll and the item in focus.
    const keepTop = p.querySelector(".dp-list")?.scrollTop || 0;
    const refocus = keepFocus(p), focusId = p.contains(document.activeElement) ? document.activeElement.closest?.(".dp-item")?.dataset.tid : null;
    const all = threads.comments().filter((t) => typeof t.anchor?.quote === "string");
    const list = all.filter((t) => (S.panel.filter === "resolved" ? t.resolved : S.panel.filter === "all" ? true : !t.resolved));
    const sgs = S.panel.filter === "resolved" ? [] : S.items.filter((s) => !s.id.startsWith("tmp-") || s.refused);
    // The suggestions waiting are open too, and listed under Open and All: counted there.
    const waiting = S.items.filter((s) => !s.id.startsWith("tmp-") || s.refused).length;
    const counts = { open: all.filter((t) => !t.resolved).length + waiting, resolved: all.filter((t) => t.resolved).length, all: all.length + waiting };
    const tabs = ctx.tabs();
    const tabName = (tid) => tabs.find((x) => x.id === tid)?.title || "A deleted tab";
    p.innerHTML = `<div class="dp-head"><span class="title">${icon("comment", 16)}Comments</span><span class="grow"></span>
        <button type="button" class="icon-btn dp-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="dp-tabs" role="tablist">${["open", "resolved", "all"].map((f) => `<button type="button" role="tab" data-f="${f}" aria-selected="${S.panel.filter === f}">${f[0].toUpperCase() + f.slice(1)}${counts[f] ? ` <span class="dp-count">${counts[f]}</span>` : ""}</button>`).join("")}</div>
      <div class="dp-list">${list.length || sgs.length ? "" : `<p class="dp-empty">${S.panel.filter === "resolved" ? "No resolved comments." : counts.resolved ? "No open comments. Resolved ones are under Resolved." : touchOnly() ? "No comments yet. Tap in a paragraph, then the comment button." : "No comments yet. Select words and press the comment button to start one."}</p>`}</div>`;
    const box = p.querySelector(".dp-list");
    // Two or more suggestions on this tab: accept or reject them all from here.
    const here = sgs.filter((x) => x.tab === ctx.tab() && !x.refused);
    if (here.length > 1 && !ctx.readOnly?.()) {
      const bar = document.createElement("div");
      bar.className = "dp-bulk";
      bar.innerHTML = `<span>${here.length} suggestions on this tab</span><span class="grow"></span><button type="button" class="btn dp-acc">Accept all</button><button type="button" class="btn dp-rej">Reject all</button>`;
      bar.querySelector(".dp-acc").addEventListener("click", () => decideAll("accept"));
      bar.querySelector(".dp-rej").addEventListener("click", async () => { if (await confirmDialog({ title: `Reject all ${here.length} suggestions?`, body: "Their words go; the doc stays as it is.", confirm: "Reject all", danger: true })) decideAll("reject"); });
      box.before(bar);
    }
    const gone = (t) => t.anchor.tab === ctx.tab() && !places.some((x) => x.kind === "thread" && x.id === t.id && x.bid);
    for (const t of list) {
      const it = document.createElement("div");
      it.setAttribute("role", "button");
      it.tabIndex = 0;
      it.className = "dp-item" + (t.resolved ? " resolved" : "");
      it.dataset.tid = t.id;
      const m = t.messages[0];
      const where = t.resolved ? "" : gone(t) ? `<div class="dp-gone">Its words are no longer in the doc</div>` : "";
      it.innerHTML = `<div class="dp-where">${esc(tabName(t.anchor.tab))} · ${esc(quoted(t.anchor.quote.slice(0, 60)))}${t.resolved ? ` · <span class="dp-state">Resolved</span>` : ""}</div>
        <div class="mc-head">${who(m?.author, m?.at)}${t.resolved ? `<span class="grow"></span><button type="button" class="dp-reopen">Reopen</button>` : ""}</div>
        <div class="mc-text">${esc((m?.text || "").slice(0, 200))}</div>${where}${t.messages.length > 1 ? `<div class="dp-n">${t.messages.length - 1} repl${t.messages.length === 2 ? "y" : "ies"}</div>` : ""}`;
      const reopen = async () => {
        try {
          await threads.resolve(t.id, false);
          if (t.anchor.tab !== ctx.tab()) await ctx.goTab(t.anchor.tab);
          activate("thread", t.id, true);
          renderPanel();
          toast("Comment reopened");
        } catch (er) { toast(er.message, { error: true }); }
      };
      const open = async (e) => {
        if (e.target.closest(".dp-reopen")) { reopen(); return; }
        if (t.anchor.tab !== ctx.tab()) await ctx.goTab(t.anchor.tab);
        if (t.resolved) {
          // A resolved comment's words, if they are still there, are selected so they can be seen.
          const at = locateSpan(E.blocks, t.anchor);
          if (at) aside();
          if (at) E.selectText(at.bi, at.start, at.end, at.bi2);
          else toast("Its words are no longer in the doc");
          return;
        }
        aside();
        if (e.type === "keydown") openCard("thread", t.id, true); else activate("thread", t.id, true);
      };
      it.addEventListener("click", open);
      it.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === it) { e.preventDefault(); open(e); } });
      box.append(it);
    }
    for (const s of sgs) {
      const it = document.createElement("button");
      it.type = "button";
      it.className = "dp-item sgi";
      const sgGone = s.tab === ctx.tab() && !places.some((x) => x.kind === "sg" && x.id === s.id && (x.bid || x.ghost));
      it.innerHTML = `<div class="dp-where">${esc(tabName(s.tab))} · suggestion</div><div class="mc-head">${who(s.author, s.at)}</div>
        <div class="mc-text">${esc(sgParts(s).map(([k, v]) => (v.trim() ? `${k} “${v.trim().replace(/\s*\n\s*/g, " ")}”` : `${k} ${blank(v)}`)).join(" · "))}</div>${sgGone ? `<div class="dp-gone">Its words are no longer in the doc</div>` : ""}`;
      it.addEventListener("click", async (e) => { if (s.tab !== ctx.tab()) await ctx.goTab(s.tab); aside(); (e.detail ? activate : openCard)("sg", s.id, true); });      // (detail 0: pressed with a key)
      box.append(it);
    }
    p.querySelector(".dp-close").addEventListener("click", closePanel);
    for (const b of p.querySelectorAll("[data-f]")) b.addEventListener("click", () => { S.panel.filter = b.dataset.f; renderPanel(); });
    refocus();
    if (S.panel.shown === S.panel.filter) {
      box.scrollTop = keepTop;
      if (focusId) box.querySelector(`.dp-item[data-tid="${CSS.escape(focusId)}"]`)?.focus({ preventScroll: true });
    }
    S.panel.shown = S.panel.filter;
  }

  // ---------- version history

  async function openHistory(tabName = "history") {
    ctx.onPanel("history");
    closePanel();
    const p = document.createElement("aside");
    p.className = "doc-panel history";
    p.setAttribute("aria-label", "Version history");
    const from = document.activeElement;
    let byKeys = false;
    try { byKeys = !!from?.matches?.(":focus-visible") && from !== document.body; } catch {}
    S.panel = { el: p, kind: "history", tab: tabName, versions: [], files: [], open: null, from };
    show(p);
    document.body.classList.add("doc-panel-open");
    await loadHistory();
    // Opened from the keyboard (the title menu, Enter): the focus goes into the panel, to its tab, so Tab and the arrows
    // go through the versions from there, not along the top bar into the doc's words.
    if (byKeys && S.panel?.el === p && !p.contains(document.activeElement)) p.querySelector('[role="tab"][aria-selected="true"]')?.focus();
  }
  async function loadHistory() {
    if (!S.panel || S.panel.kind !== "history") return;
    try {
      const [v, f] = await Promise.all([req("GET", `${base}/versions`), req("GET", `${base}/assets`)]);
      S.panel.versions = v;
      S.panel.files = f;
    } catch (er) { toast(er.message, { error: true }); }
    renderHistory();
  }
  const day = (iso) => {
    const d = new Date(iso), n = new Date();
    const t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    if (d.toDateString() === n.toDateString()) return `Today at ${t}`;
    const y = new Date(n); y.setDate(n.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return `Yesterday at ${t}`;
    return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() !== n.getFullYear() ? { year: "numeric" } : {}) })} at ${t}`;
  };
  // A version as a person names it: its name, else when it was; the current one says so.
  const verLabel = (v) => (v.current ? (v.name ? `Now (“${v.name}”)` : "Now") : v.name ? `“${v.name}”` : day(v.at));

  // A name for a version ("handed in"), asked for; "" takes it off.
  async function nameVersion(v) {
    const name = await askWords(v);
    if (name == null || name.trim() === (v.name || "")) return null;
    try {
      const r = await req("PATCH", `${base}/versions/${enc(v.id)}`, { name: name.trim() });
      if (r.name) v.name = r.name; else delete v.name;
      toast(r.name ? `Named “${r.name}”` : "Name taken off");
      renderHistory();
      return v;
    } catch (er) { toast(er.message, { error: true }); return null; }
  }

  function renderHistory() {
    const P = S.panel;
    if (!P || P.kind !== "history") return;
    const p = P.el, refocus = keepFocus(p);
    p.innerHTML = `<div class="dp-head"><span class="title">Version history</span><span class="grow"></span><button type="button" class="icon-btn dp-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="dp-tabs" role="tablist"><button type="button" role="tab" data-h="history" aria-selected="${P.tab === "history"}">History</button><button type="button" role="tab" data-h="files" aria-selected="${P.tab === "files"}">Files</button></div>
      ${P.tab === "history" && P.versions.length && ctx.canName?.() ? `<div class="dp-sub"><button type="button" class="link-btn ver-name-now">${P.versions[0].name ? `Rename the current version` : `Name the current version`}</button></div>` : ""}
      <div class="dp-list"></div>`;
    const box = p.querySelector(".dp-list");
    p.querySelector(".ver-name-now")?.addEventListener("click", () => nameVersion(P.versions[0]));
    if (P.tab === "history") {
      if (!P.versions.length) box.innerHTML = `<p class="dp-empty">Versions show up here as the doc is edited.</p>`;
      for (const v of P.versions) {
        const it = document.createElement("button");
        it.type = "button";
        it.className = "dp-item ver" + (P.open === v.id ? " on" : "");
        it.innerHTML = `${v.name ? `<div class="ver-name">${esc(v.name)}</div>` : ""}<div class="ver-when">${esc(day(v.at))}${v.current ? '<span class="cur">Current</span>' : ""}</div>
          <div class="mc-head"><span class="avatar" aria-hidden="true" style="background:${avatarColor(v.author)}">${face(v.author)}</span><span class="name">${esc((v.authors?.length ? v.authors : v.author ? [v.author] : []).map(shown).map((a) => (a.name || "") + (a.kind === "agent" ? " (agent)" : "")).join(", "))}</span></div>
          ${v.restoredFrom ? `<div class="dp-n">Restored an earlier version</div>` : v.undoOf ? `<div class="dp-n">${v.undid ? `Undid ${esc(v.undid)}'s change` : `Put back ${esc(v.putBack)}'s change`}</div>` : v.changes ? `<div class="dp-n ver-what">${esc(v.changes)}</div>` : ""}`;
        it.addEventListener("click", () => showVersion(v));
        box.append(it);
      }
    } else {
      if (!P.files.length) box.innerHTML = `<p class="dp-empty">Pictures, videos and other files in this doc show up here.</p>`;
      for (const f of P.files) {
        const it = document.createElement("a");
        it.className = "dp-item file";
        it.href = `/a/${enc(id)}/files/${f.path.split("/").map(enc).join("/")}`;
        it.target = "_blank";
        it.innerHTML = `${f.video ? `<span class="fthumb">${icon("video", 18)}</span>` : `<img class="fthumb" src="${esc(it.href)}" alt="" loading="lazy">`}<span class="fname">${esc(f.path.slice(7))}</span><span class="dp-n">${(f.size / 1024).toFixed(f.size < 10240 ? 1 : 0)} KB</span>`;
        box.append(it);
      }
    }
    p.querySelector(".dp-close").addEventListener("click", () => { ctx.closeVersion(); closePanel(); });
    for (const b of p.querySelectorAll("[data-h]")) b.addEventListener("click", () => { P.tab = b.dataset.h; renderHistory(); });
    refocus();
  }

  // A version, marked against the one before it, or against any other (against: its id): always from the older of the
  // two to the newer, the newer's words shown, with what came marked and what went struck through.
  async function showVersion(v, against = null) {
    const P = S.panel;
    against ??= startWith(P.versions, v);
    if (v.current && !against) { P.open = null; ctx.closeVersion(); renderHistory(); return; }
    try {
      const data = await req("GET", `${base}/versions/${enc(v.id)}`);
      const other = against === "now" ? P.versions.find((x) => x.current && x.id !== v.id) : against ? P.versions.find((x) => x.id === against) : null;
      const odata = other ? await req("GET", `${base}/versions/${enc(other.id)}`) : null;
      P.open = v.id;
      renderHistory();
      // P.versions is newest first (by id: the list may have been read again since v was picked from it).
      const at = (x) => P.versions.findIndex((y) => y.id === x.id);
      const vNewer = !other || at(v) < at(other);
      const newer = vNewer ? data : odata, older = other ? (vNewer ? odata : data) : data.previous;
      const tab = newer.tabs.find((t) => t.id === ctx.tab()) || newer.tabs.find((t) => t.id === data.tabs[0]?.id) || newer.tabs[0];
      const now = parseDoc(newer.md[tab.id] || "");
      const before = parseDoc(older?.md?.[tab.id] ?? "");
      const textOf = (b) => (Array.isArray(b.inl) && TEXT_TYPES.includes(b.type) && !isArt(b) ? readText(b.inl) : null);
      const ops = older ? pairBlocks(diffBlocks(before, now), textOf) : now.map((b) => ({ op: "same", block: b }));
      const blocks = ops.map((o) => o.block);
      const cls = new Map(ops.map((o) => [o.block, o.op === "add" ? "v-add" : o.op === "del" ? "v-del" : o.op === "chg" ? "v-chg" : ""]));
      const n = counted(ops);
      // A picture that was replaced or deleted since shows as it was then.
      let html = E.renderStatic(blocks, (b) => cls.get(b) || "");
      // (A picture written over since the page opened has ?v= on its address: doc.js.)
      const shownId = vNewer ? v.id : other.id;
      for (const rel of Object.keys(newer.pictures || {})) {
        const at = `/a/${enc(id)}/files/${rel.split("/").map(enc).join("/")}`.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        html = html.replace(new RegExp(`"${at}(?:\\?v=\\d+)?"`, "g"), `"${base}/versions/${enc(shownId)}/picture?path=${enc(rel)}"`);
      }
      // The changed paragraphs once, their words marked; one whose drawn words aren't its text shows twice, as before.
      const box = document.createElement("div");
      box.innerHTML = html;
      const els = [...box.children];
      // A part not in today's doc as it is shown (a paragraph, a list, a table, a picture): Put back, there.
      const today = tab.id === ctx.tab() && ctx.canName?.() !== false ? new Set(E.blocks.map(blockKey)) : null;
      const putBtn = (el, b, k, was) => { if (!today || today.has(blockKey(b)) || b.type === "pending" || b.type === "toc") return false; el.insertAdjacentHTML("beforeend", `<button type="button" class="vb-put" data-vk="${k}"${was ? ' data-was="1"' : ""} title="Put this back in today's doc, where it was">Put back</button>`); return true; };
      if (els.length === blocks.length) {
        ops.forEach((o, k) => {
          const put = putBtn(els[k], o.block, k, false);
          if (o.op !== "chg") return;
          if (markWords(els[k], o.words)) {
            // Compared with a later one (the first version opens against now): its words are the ones marked out, and they go back.
            if (!vNewer && !put) putBtn(els[k], o.was, k, true);
          } else {
            const was = document.createElement("div");
            was.innerHTML = E.renderStatic([o.was], () => "v-del");
            els[k].classList.replace("v-chg", "v-add");
            for (const el of was.children) putBtn(el, o.was, k, true);
            els[k].before(...was.children);
          }
        });
        html = box.innerHTML;
      }
      const from = other ? (vNewer ? other : v) : null, to = other ? (vNewer ? v : other) : v;
      const summary = !older ? "The first version" : other ? `From ${verLabel(from)} to ${verLabel(to)}: ${saidOf(n).toLowerCase()}` : `${saidOf(n)} since the version before`;
      ctx.openVersion({
        v, tab, html, summary, label: verLabel(v),
        // (from this version's own lines where the part is one of them: shown against a later one, today's lines stand between)
        putBack: (k, was) => { const b = was ? ops[k].was : blocks[k], mine = vNewer ? now : before; putBack(mine.includes(b) ? mine : blocks, b); },
        compare: { value: against || "", list: P.versions, labelOf: verLabel, pick: (to) => showVersion(v, to) },
        name: !ctx.canName?.() ? null : async () => { const r = await nameVersion(v); if (r) showVersion(v, against); },
        restore: v.current ? null : async () => {
          try { await ctx.flush?.(); await own(async (made) => { await req("POST", `${base}/versions/${enc(v.id)}/restore`, {}); made(hashText(data.md[ctx.tab()] ?? "")); }); P.open = null; ctx.closeVersion(); toast("Restored. The text before is kept as a version too."); loadHistory(); }
          catch (er) { toast(er.message, { error: true }); }
        },
      });
    } catch (er) { toast(er.message, { error: true }); }
  }

  // ---------- a part of an older version, put back

  const LIST = ["bullet", "number", "check"];
  const copyOf = (b) => { const c = structuredClone(b); delete c.id; return c; };
  const kindSaid = (list) => (list.length > 1 && LIST.includes(list[0].type) ? "The list" : list[0].type === "table" ? "The table" : list[0].type === "image" ? "The picture" : isArt(list[0]) ? `The ${list[0].type}` : LIST.includes(list[0].type) ? "The line" : /^h[1-6]$/.test(list[0].type) ? "The heading" : "The paragraph");
  // Where block b of an older version (shown as the blocks V) goes in today's doc: over the line it became since, else
  // after the line that came before it then (at the top when none did). A list item brings its whole list, the items
  // not in today's doc. {list, at} or {list, over}; null when it is there already.
  function putBackPlan(V, b) {
    const T = E.blocks, keys = new Set(T.map(blockKey));
    let k = V.indexOf(b), from = k, to = k;
    if (k < 0) { V = [b]; k = from = to = 0; }
    if (LIST.includes(b.type)) { while (from > 0 && LIST.includes(V[from - 1].type)) from--; while (to < V.length - 1 && LIST.includes(V[to + 1].type)) to++; }
    const part = V.slice(from, to + 1).filter((x) => !keys.has(blockKey(x)));
    if (!part.length) return null;
    const textOf = (x) => (Array.isArray(x.inl) && TEXT_TYPES.includes(x.type) && !isArt(x) ? readText(x.inl) : null);
    // Each block of the version that is in today's doc, the same or changed since: where it is today.
    const vt = new Map(lcs(V.map(blockKey), T.map(blockKey)));
    for (const o of pairBlocks(diffBlocks(V, T), textOf)) if (o.op === "chg") vt.set(V.indexOf(o.was), T.indexOf(o.block));
    if (part.length === 1 && vt.has(V.indexOf(part[0]))) return { list: [copyOf(part[0])], over: T[vt.get(V.indexOf(part[0]))].id };
    // After the nearest line before it that is still there; past the new lines that stand where the lines between were.
    const start = V.indexOf(part[0]);
    let vi = start - 1;
    while (vi >= 0 && !vt.has(vi)) vi--;
    const ti = vi >= 0 ? vt.get(vi) : -1, mapped = new Set(vt.values());
    let fresh = 0;
    while (ti + 1 + fresh < T.length && !mapped.has(ti + 1 + fresh)) fresh++;
    return { list: part.map(copyOf), at: ti + 1 + Math.min(start - 1 - vi, fresh) };
  }
  // Put back: today's doc again, the part in it, one Undo (⌘Z, or on the line).
  function putBack(V, b) {
    const plan = putBackPlan(V, b);
    if (!plan) { toast("That is in today's doc already"); return; }
    S.panel.open = null;
    ctx.closeVersion();
    renderHistory();
    if (E.readOnly) { toast("Viewing. Choose Edit to put it back"); return; }
    if (E.held("put it back")) return;
    const first = E.putBlocks(plan.list, plan);
    if (!first) { toast("Couldn't put it back: the doc changed. Look at the version again"); return; }
    const el = E.els.get(first);
    el?.scrollIntoView({ block: "center" });
    el?.classList.add("flash"); setTimeout(() => el?.classList.remove("flash"), 1200);
    const back = E.undoOnly();
    toast(`${kindSaid(plan.list)} is back where it was`, { action: { label: "Undo", onClick: () => { if (!back()) toast(`Couldn't undo that: something changed since. ${K("⌘Z")} takes back one step at a time`); } } });
  }

  // ---------- export

  // The paper Word and PDF are made for: the last one picked, else Letter where Letter is the custom, else A4.
  function paperOf() {
    try { const k = localStorage.getItem("openrender.paper"); if (k === "a4" || k === "letter") return k; } catch {}
    return /^(en-US|en-CA|es-US|es-MX|fr-CA|en-PH)$/i.test(navigator.language || "") ? "letter" : "a4";
  }

  // The file made and downloaded: this tab (all: every tab) on this paper. True once it is saved.
  async function download(f, { all = false, paper = paperOf() } = {}) {
    await ctx.flush?.();
    const busy = toast(f === "pdf" ? "Making the PDF…" : "Exporting…", { ms: 60000 });
    try {
      const res = await fetchExport(base, f, all ? null : ctx.tab(), { paper });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || res.statusText);
      const cd = res.headers.get("content-disposition") || "";
      const m = /filename\*=UTF-8''([^;]+)/i.exec(cd);
      const name = m ? decodeURIComponent(m[1]) : `document.${f}`;
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      busy.remove();
      if (!tellLeft(res, "What isn't in the file", "Everything else is in the file. These parts are missing or different:")) toast(`Exported ${name}`);
      return true;
    } catch (er) { busy.remove(); toast(`Couldn't export it: ${er.message}`, { error: true }); return false; }
  }
  // Export in the title menu, as a deck's and a sheet's: each kind of file at once, and the window for the paper and tabs.
  function exportItems(info) {
    const one = (f, label, ok = true) => ({ label, disabled: !ok, ...(ok ? {} : { hint: "needs Chrome" }), onSelect: () => download(f) });
    return [
      one("docx", "Word (.docx)"), one("pdf", "PDF", !!info.export), one("md", "Markdown (.md)"), one("html", "HTML"), one("txt", "Plain text"),
      "-", { label: ctx.tabs().length > 1 ? "Paper, every tab…" : "Paper…", onSelect: () => openExport(info) },
      // (The browser's own print of the tab on screen, as ⌘P does: the page's print styles leave the bars out.)
      { label: "Print…", hint: K("⌘P"), onSelect: () => setTimeout(() => window.print(), 50) },
    ];
  }
  async function openExport(info) {
    const d = document.createElement("dialog");
    d.className = "oa-dialog doc-export";
    d.setAttribute("aria-labelledby", "dx-title");
    const row = (f, label, badge, ok = true, note = "") => `<button type="button" class="dx-row" data-f="${f}" ${ok ? "" : "disabled"}><span class="dx-ic dx-${f}">${badge}</span><span class="dx-label">${label}${note ? `<span class="dx-note">${esc(note)}</span>` : ""}</span>${icon("download", 16)}</button>`;
    d.innerHTML = `<div class="dx-head"><h2 id="dx-title">Export</h2><button type="button" class="icon-btn dx-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="dx-sec">Export as</div>
      ${row("docx", "Word", "W")}
      ${row("pdf", "PDF", "PDF", !!info.export, info.export ? "" : "PDF needs Chrome or Chromium where OpenRender runs")}
      ${row("md", "Markdown", "M↓")}
      ${row("html", "HTML", "&lt;/&gt;")}
      ${row("txt", "Plain text", "Aa")}
      <div class="dx-paper" role="radiogroup" aria-label="Paper for Word and PDF"><span>Paper for Word and PDF</span>${["a4", "letter"].map((k) => `<label><input type="radio" name="dx-paper" value="${k}"${k === paperOf() ? " checked" : ""}> ${k === "a4" ? "A4" : "Letter"}</label>`).join("")}</div>
      <p class="dx-foot">${ctx.tabs().length > 1 ? `Exports “${esc(ctx.tabTitle())}”. <button type="button" class="link-btn dx-all">Export every tab</button>` : ""}</p>`;
    document.body.append(d);
    for (const r of d.querySelectorAll('input[name="dx-paper"]')) r.addEventListener("change", () => { try { localStorage.setItem("openrender.paper", r.value); } catch {} });
    let all = false;
    d.querySelector(".dx-close").addEventListener("click", () => d.close());
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    d.addEventListener("close", () => d.remove());
    d.querySelector(".dx-all")?.addEventListener("click", (e) => { all = !all; e.target.textContent = all ? "Export only this tab" : "Export every tab"; d.querySelector(".dx-foot").firstChild.textContent = all ? "Exports every tab. " : `Exports “${ctx.tabTitle()}”. `; });
    for (const b of d.querySelectorAll(".dx-row")) {
      b.addEventListener("click", async () => {
        if (await download(b.dataset.f, { all, paper: d.querySelector('input[name="dx-paper"]:checked')?.value || paperOf() })) d.close();
      });
    }
    d.showModal();
    d.querySelector(".dx-row:not([disabled])")?.focus();
  }

  threads.subscribe(() => { broughtBackNew(); refresh(); renderPanel(); });

  return {
    state: S, refresh, decorate, renderMargin, placeCards, loadSuggestions, startComment, activate, onSuggestInput,
    onSuggestTyped() { decorate(); },
    onSuggestCompose(sel, text) { onSuggestInput({ inputType: "insertText", data: text, preventDefault() {} }, sel); },
    flushSuggestions, keep, get unsent() { return S.sync.size + sending.size + S.gone.size > 0 || S.items.some((s) => s.refused); },
    retry() { if (S.sync.size || S.gone.size) later(0); }, people, suggestReplace, openPanel, closePanel, openHistory, loadHistory, openExport, exportItems, paperOf,
    caretMoved, setHideMargin(v) { S.hideMargin = v; refresh(); },
    get panelKind() { return S.panel?.kind || null; },
  };
}
