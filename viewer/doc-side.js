// OpenRender doc sides: comments on words and suggestions in the right margin, Suggesting mode, the comments
// panel, the version history and the export dialog.
//
// ctx: {E (doc-editor.js), threads (threads.js), id, tab(), user(), stage, margin, toast, onPanel(which), showVersion}

import { icon, esc, toast, openMenu, relTime, confirmDialog } from "./ui.js";
import { avatarColor, initial, face, shown, shortTime, statusOf, sameName } from "./threads.js";
import { parseDoc, plainOf, readText, TEXT_TYPES } from "./doc-md.js";
import { draftStore } from "./comment-drafts.js";
import { sendBox, sendsOnEnter } from "./send-box.js";
import { mentionBox, mentionHtml } from "./mentions.js";
import { locate, locateSpan, anchorIn, anchorSpan, placeOf, spotOf, carrySpot, diffBlocks, sgParts, suggestSpan } from "./doc-edits.js";

const enc = encodeURIComponent;
async function req(method, url, body) {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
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
  };
  // Words typed and not posted are kept in this browser across a reload: the new comment and replies.
  const store = draftStore(id);
  S.replies = store.map("reply:");    // thread or suggestion id -> a reply typed but not posted
  let draft = null;
  const saveDraft = () => store.set("new", draft ? { anchor: draft.anchor, tab: draft.tab ?? null, text: draft.text || "" } : null);
  Object.defineProperty(S, "draft", { get: () => draft, set: (v) => { draft = v; saveDraft(); } });
  { const saved = store.get("new"); if (saved?.anchor) draft = { anchor: saved.anchor, tab: saved.tab, text: saved.text, kept: true }; }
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
    const at = d ? locateSpan(blocks, d.anchor) : null;
    // (A Return that split its paragraph may have carried the words to the next line: that's still it.)
    // (Empty lines between don't count: Return twice before the words still has them.)
    const home = d?.bid ? blocks.findIndex((b) => b.id === d.bid) : -1;
    if (at && home >= 0) {
      let n = 0;
      for (let k = Math.min(at.bi, home) + 1; k <= Math.max(at.bi, home); k++) if (plainOf(blocks[k]).trim()) n++;
      if (n > 1) return null;
    }
    return at;
  }
  // A comment of yours being edited: {tid, mid, text}.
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
    try {
      const r = await req("GET", `${base}/suggestions`);
      // Local ones still being sent stay as they are.
      const pending = S.items.filter((s) => s.id.startsWith("tmp-") || S.sync.has(s.id));
      // A server copy of one still on its way (the change event came before the answer to sending it) isn't shown twice.
      const known = new Set(S.items.map((x) => x.id));
      const echo = (s) => !known.has(s.id) && mine(s) && pending.some((p) => p.id.startsWith("tmp-") && p.tab === s.tab && p.before === s.before && p.quote === s.quote && p.after === s.after);
      S.items = r.items.filter((s) => !pending.some((p) => p.id === s.id) && !echo(s)).concat(pending);
      refresh();
    } catch {}
  }

  // ---------- decorations: where comments and suggestions sit in the current tab

  // Where each comment sat at the last redraw: its blocks (by id) and their words then. An edit inside a comment's words
  // (a typo fixed, a word changed, a sentence added) carries the comment along, and its anchor is saved with the words
  // as they are now, so it is found again after a reload. Words gone entirely let it go.
  // (spotOf and carrySpot in doc-edits.js follow it.)
  const lastAt = new Map(), moving = new Map();
  const common = (a, b) => {
    let p = 0;
    while (p < a.length && p < b.length && a[p] === b[p]) p++;
    let s = 0;
    while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
    return { p, s };
  };
  // An offset in the old words, in the new: before the change it stays, after it moves with it, inside it goes to its
  // edge. Words typed right before a comment's start or right after its end stay outside it.
  function moveOff(x, a, b, isEnd) {
    const { p, s } = common(a, b);
    if (!isEnd && x === p && p + s === a.length) return x + b.length - a.length;
    if (x <= p) return x;
    if (x >= a.length - s) return x + b.length - a.length;
    return isEnd ? b.length - s : p;
  }
  function kept(x0, x1, a, b) {          // how many of the old words in [x0, x1) of block text a are still there in b
    const { p, s } = common(a, b);
    return Math.max(0, Math.min(x1, p) - x0) + Math.max(0, x1 - Math.max(x0, a.length - s));
  }
  // A comment goes along only while most of its words are still there; words rewritten or deleted let it go.
  function carried(id, blocks) {
    const L = lastAt.get(id);
    if (!L) return null;
    const bi = blocks.findIndex((b) => b.id === L.bid), bi2 = blocks.findIndex((b) => b.id === L.bid2);
    // Its two lines joined into the first (Backspace, or Undo after a Return split them): one line again, the same
    // words, not the same words somewhere else.
    if (bi >= 0 && bi2 < 0 && L.bid !== L.bid2) {
      const t = plainOf(blocks[bi]), rest = t.slice(L.t1.length);
      if (t.startsWith(L.t1) && (rest === L.t2 || rest === " " + L.t2)) {
        const at = { bi, start: L.start, bi2: bi, end: L.t1.length + (rest.length - L.t2.length) + L.end };
        if (at.end > at.start && at.end <= t.length) return { ...at, moved: true };
      }
    }
    if (bi < 0 || bi2 < bi) return null;
    const t1 = plainOf(blocks[bi]), t2 = plainOf(blocks[bi2]);
    if (t1 === L.t1 && t2 === L.t2) return { bi, start: L.start, bi2, end: L.end };
    const one = L.bid === L.bid2;
    // Return inside the words split the line: its first part stays here, the rest is the next line. The comment
    // goes over both (it isn't cut short at the split).
    if (one && t1 !== L.t1 && L.t1.startsWith(t1) && bi + 1 < blocks.length && L.start < L.end) {
      const nx = plainOf(blocks[bi + 1]), rest = L.t1.slice(t1.length);
      const gap = rest === nx ? 0 : rest.trimStart() === nx ? rest.length - nx.length : -1;
      if (gap >= 0 && nx) {
        const cut = t1.length;
        const sAt = L.start >= cut ? [bi + 1, Math.max(0, L.start - cut - gap)] : [bi, L.start];
        const eAt = L.end <= cut ? [bi, L.end] : [bi + 1, Math.max(0, L.end - cut - gap)];
        let at = { bi: sAt[0], start: sAt[1], bi2: eAt[0], end: eAt[1] };
        if (at.bi < at.bi2 && at.start >= cut) at = { ...at, bi: at.bi2, start: 0 };
        if (at.bi < at.bi2 && at.end <= 0) at = { ...at, bi2: at.bi, end: cut };
        if (at.bi === at.bi2 ? at.end > at.start : true) return { ...at, moved: true };
      }
    }
    const span = one ? L.end - L.start : L.t1.length - L.start + L.end;
    const left = one ? kept(L.start, L.end, L.t1, t1) : kept(L.start, L.t1.length, L.t1, t1) + kept(0, L.end, L.t2, t2);
    if (left < Math.min(span, Math.max(4, Math.ceil(span / 2)))) return null;
    let at = { bi, start: moveOff(L.start, L.t1, t1, false), bi2, end: moveOff(L.end, L.t2, t2, true) };
    // An edge left at the very end of the first block or the very start of the last moves to the words beside it.
    const txt = (k) => TEXT_TYPES.includes(blocks[k]?.type);
    while (at.bi < at.bi2 && (at.start >= plainOf(blocks[at.bi]).length || !txt(at.bi))) at = { ...at, bi: at.bi + 1, start: 0 };
    while (at.bi2 > at.bi && (at.end <= 0 || !txt(at.bi2))) at = { ...at, bi2: at.bi2 - 1, end: plainOf(blocks[at.bi2 - 1]).length };
    const now = at.bi === at.bi2 ? at.end - at.start : plainOf(blocks[at.bi]).length - at.start + at.end;
    if (now < Math.min(L.orig, Math.max(4, Math.ceil(L.orig / 3)))) return null;
    return { ...at, moved: true };
  }
  // The comment's anchor as its words are now: used here at once, saved after a pause in the typing.
  function moveAnchor(t, blocks, at) {
    const an = anchorSpan(blocks, at.bi, at.start, at.bi2, at.end);
    if (!an.quote.trim()) return false;
    const next = { tab: t.anchor.tab, ...an };
    const m = moving.get(t.id) || {};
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
    const deco = (bid) => { if (!decos.has(bid)) decos.set(bid, { marks: [], inserts: [] }); return decos.get(bid); };
    // A comment's words, in one block or over several: a mark in each block with words.
    const markSpan = (at, cls, thread) => {
      for (let k = at.bi; k <= at.bi2; k++) {
        const b = blocks[k];
        if (!TEXT_TYPES.includes(b.type)) continue;
        const start = k === at.bi ? at.start : 0, end = k === at.bi2 ? at.end : plainOf(b).length;
        if (end > start) deco(b.id).marks.push({ start, end, cls, data: { thread } });
      }
    };
    for (const t of threads.comments()) {
      const an = t.anchor || {};
      if (t.resolved || an.tab !== tab || typeof an.quote !== "string") { lastAt.delete(t.id); continue; }
      // The anchor this page last gave it (still being saved), else the stored one; an anchor changed elsewhere (an agent,
      // another window) is taken as it is.
      const mine = moving.get(t.id)?.anchor;
      const want = mine || an;
      if (lastAt.get(t.id)?.quote !== want.quote) lastAt.delete(t.id);
      const near = carried(t.id, blocks);
      const at = near || locateSpan(blocks, want);
      if (!at) { lastAt.delete(t.id); places.push({ kind: "thread", id: t.id, bid: null }); continue; }
      const quote = near?.moved && moveAnchor(t, blocks, at) ? moving.get(t.id).anchor.quote : want.quote;
      const span = at.bi === at.bi2 ? at.end - at.start : plainOf(blocks[at.bi]).length - at.start + at.end;
      lastAt.set(t.id, { bid: blocks[at.bi].id, bid2: blocks[at.bi2].id, start: at.start, end: at.end, t1: plainOf(blocks[at.bi]), t2: plainOf(blocks[at.bi2]), quote, orig: near ? lastAt.get(t.id)?.orig ?? span : span });
      markSpan(at, "cm" + (S.active?.id === t.id ? " on" : ""), t.id);
      places.push({ kind: "thread", id: t.id, bid: blocks[at.bi].id });
    }
    if (S.draft) {
      // A draft always keeps its card, so its words are never lost: on another tab, or with its words changed by an
      // edit (an agent's), the card sits at the top and says where it is.
      const here = !S.draft.tab || S.draft.tab === tab;
      const gone = !here && !ctx.tabs().some((x) => x.id === S.draft.tab);
      const at = here ? draftAt(blocks) : null;
      // Found: its paragraph is where it is now (a Return may have moved its words to the next line).
      if (at) { S.draft.bid = blocks[at.bi].id; markSpan(at, "cm on draft", "draft"); }
      S.draft.lost = !at ? (here ? "Its words have changed" : gone ? "Its tab was deleted" : "On another tab") : "";
      S.draft.gone = gone;
      places.push({ kind: "draft", id: "draft", bid: at ? blocks[at.bi].id : null });
    }
    // One suggestion, or one part of a group: drawn in the text under the suggestion's id. Returns where it sits.
    const draw = (s, p, at, on, who) => {
      if (p.kind === "text") {
        const b = blocks[at.bi];
        if (p.quote) deco(b.id).marks.push({ start: at.start, end: at.end, cls: "sg-del" + on + who, data: { sg: s.id } });
        if (p.text) deco(b.id).inserts.push({ at: at.end, text: p.text, cls: "sg-ins" + on + who, data: { sg: s.id } });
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
        ghosts.push({ afterId, html: E.renderStatic(parseDoc(p.markdown || "")), cls: "sg-add" + on + who, data: { sg: s.id }, end: !!p.end });
        return { bid: afterId, ghost: true };
      }
      return null;
    };
    for (const s of S.items) {
      if (s.tab !== tab) continue;
      const on = S.active?.id === s.id ? " on" : "";
      const who = mine(s) ? " mine" : s.author?.kind === "agent" ? " agent" : "";
      let first = null;
      for (const p of s.kind === "group" ? s.parts || [] : [s]) {
        const at = placeOf(blocks, p);
        const w = at && draw(s, p, at, on, who);
        if (w && !first) first = w;
      }
      places.push({ kind: "sg", id: s.id, bid: first ? first.bid : null, ...(first?.ghost ? { ghost: true } : {}) });
    }
    for (const d of decos.values()) { d.marks.sort((a, b) => a.start - b.start); if (!d.marks.length) delete d.marks; if (!d.inserts.length) delete d.inserts; }
    E.setDecorations(decos);
    E.setGhosts([...ghosts.filter((g) => !g.end), ...ghosts.filter((g) => g.end)]);      // appended blocks last
  }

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
      const sig = w.kind === "thread" ? JSON.stringify([w.t.messages, statusOf(w.t), S.active?.id === w.id, S.editing?.tid === w.id ? S.editing.mid : null]) : w.kind === "sg" ? JSON.stringify([w.s.quote, w.s.text, w.s.markdown, w.s.parts, w.s.replies, S.active?.id === w.id]) : (S.draft?.kept ? "draft:kept" : "draft") + (S.draft?.lost || "");
      if (el && el.dataset.sig === sig) continue;
      const fresh = w.kind === "thread" ? threadCard(w.t) : w.kind === "sg" ? sgCard(w.s) : draftCard();
      fresh.dataset.key = key;
      fresh.dataset.sig = sig;
      if (el) {
        // A card being typed in keeps its field.
        const ta = document.activeElement?.tagName === "TEXTAREA" && el.contains(document.activeElement) ? document.activeElement : null;
        if (ta) { const v = ta.value, s1 = ta.selectionStart; el.replaceWith(fresh); const nt = fresh.querySelector(ta.classList.contains("mc-edit") ? "textarea.mc-edit" : "textarea:not(.mc-edit)"); if (nt) { nt.value = v; nt.focus(); nt.setSelectionRange(s1, s1); grow(nt); }
          // An open list of people (mentions.js) belongs to its box: the old one's goes, the new one opens its own.
          ta.dispatchEvent(new Event("blur"));
          nt?.dispatchEvent(new Event("click"));
        } else el.replaceWith(fresh);
      } else margin.append(fresh);
    }
    for (const el of [...margin.children]) if (!keep.has(el.dataset.key)) { el.remove(); for (const ta of el.querySelectorAll("textarea")) ta.dispatchEvent(new Event("blur")); }
    document.body.classList.toggle("doc-margin-empty", !want.length);
    margin.dataset.tab = tab;
    placeCards();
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
  const who = (a, at) => `<span class="avatar" style="background:${avatarColor(a)}">${face(a)}</span><span class="name">${esc(shown(a)?.name || "Someone")}</span><span class="when" data-at="${esc(at || "")}" title="${esc(fullTime(at))}">${esc(shortTime(at))}</span>`;
  // "now" becomes "2m" while the page stays open.
  setInterval(() => { for (const el of document.querySelectorAll(".mcard .when[data-at], .dp-item .when[data-at]")) { const t = shortTime(el.dataset.at); if (el.textContent !== t) el.textContent = t; } }, 30000);
  const grow = (ta) => { ta.style.height = "auto"; ta.style.height = Math.min(160, ta.scrollHeight) + "px"; };

  function threadCard(t) {
    const el = document.createElement("div");
    el.className = "mcard thread" + (S.active?.id === t.id ? " on" : "");
    const quote = t.anchor?.quote || "";
    el.innerHTML = `<div class="mc-head">${who(t.messages[0]?.author, t.messages[0]?.at)}<span class="grow"></span>
        <button type="button" class="icon-btn mc-resolve" aria-label="Resolve" data-tip="Resolve">${icon("check", 15)}</button>
        <button type="button" class="icon-btn mc-more" aria-label="More" aria-haspopup="menu">${icon("more", 15)}</button></div>
      ${S.active?.id === t.id ? `<div class="mc-quote">${esc(quote.length > 80 ? quote.slice(0, 80) + "…" : quote)}</div>` : ""}
      ${S.active?.id === t.id && !places.some((p) => p.kind === "thread" && p.id === t.id && p.bid) ? `<div class="mc-gone">The words this comment was on are no longer in the doc.</div>` : ""}
      ${t.messages.map((m, k) => {
        const ed = S.editing?.tid === t.id && S.editing.mid === m.id;
        const more = k && S.active?.id === t.id && myMessage(m) ? `<button type="button" class="icon-btn mc-mmore" data-m="${esc(m.id)}" aria-label="More" aria-haspopup="menu">${icon("more", 14)}</button>` : "";
        const body = ed
          ? `<div class="mc-editing"><textarea class="mc-edit" rows="2" aria-label="Edit comment"></textarea><div class="mc-foot"><span class="grow"></span><button type="button" class="btn ghost sm mc-cancel">Cancel</button><button type="button" class="btn primary sm mc-save">Save</button></div></div>`
          : `<div class="mc-text">${words(m.text)}${m.editedAt ? '<span class="mc-edited"> (edited)</span>' : ""}</div>`;
        return `<div class="mc-msg${k ? " reply" : ""}" data-m="${esc(m.id)}">${k ? `<div class="mc-head mc-who">${who(m.author, m.at)}<span class="grow"></span>${more}</div>` : ""}${body}</div>`;
      }).join("")}
      ${S.active?.id === t.id ? `<div class="mc-reply"><textarea rows="1" placeholder="Reply" aria-label="Reply"></textarea><button type="button" class="c-send" aria-label="Send">${icon("send", 14)}</button></div>` : ""}`;
    el.addEventListener("click", (e) => {
      if (e.target.closest(".mc-resolve")) { resolveThread(t.id); return; }
      if (e.target.closest(".mc-more")) {
        openMenu(e.target.closest(".mc-more"), [
          ...(t.messages[0] && myMessage(t.messages[0]) ? [{ label: "Edit", icon: "edit", onSelect: () => startEdit(t, t.messages[0]) }] : []),
          { label: "Copy link", icon: "link", onSelect: () => navigator.clipboard?.writeText(`${ctx.origin?.() || location.origin}${location.pathname}#comment-${t.id}`).then(() => toast("Link copied")) },
          ...(t.messages[0]?.author?.kind === "person" ? ["-", { label: "Delete thread", icon: "trash", danger: true, onSelect: () => deleteThread(t) }] : []),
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
      activate("thread", t.id, true);
    });
    const ta = el.querySelector(".mc-reply textarea");
    if (ta) {
      const send = el.querySelector(".mc-reply .c-send");
      keepReply(ta, send, t.id);
      const post = async () => {
        const v = ta.value.trim();
        if (!v) return;
        ta.value = "";
        S.replies.delete(t.id);
        try { await threads.reply(t.id, v); } catch (er) { giveBack(ta, t.id, v); toast(er.message, { error: true }); }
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
  function backToDoc(tid) {
    const t = tid && threads.thread(tid);
    const at = t && t.anchor?.tab === ctx.tab() ? locateSpan(E.blocks, t.anchor) : null;
    E.root.focus({ preventScroll: true });
    if (at) E.caret(E.blocks[at.bi2].id, at.end); else E.restoreSel();
  }
  // The spaces around suggested words don't show inside the quote marks; a suggestion of only a space or a line says so.
  const blank = (v) => (!v ? "an empty line" : v.includes("\n") ? "a line break" : "a space");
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
    threads.resolve(tid, true).then(() => {
      if (S.active?.id === tid) S.active = null;
      refresh();
      renderPanel();
      if (back) backToDoc(tid);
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
        if (!at) { toast("Its words have changed. Select the words it's about and press Comment to put it there."); return; }
        anchor = anchorSpan(E.blocks, at.bi, at.start, at.bi2, at.end);
      }
      S.draft = null;
      try {
        const t = await threads.create({ text, anchor: { tab, ...anchor }, page: tab });
        S.active = { kind: "thread", id: t.id };
        refresh();
        // The card stays open to show it is posted; the typing goes back to the doc, right after the words.
        backToDoc(t.id);
        toast("Comment added");
        return;
      } catch (er) { S.draft = d; toast(er.message, { error: true }); }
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
    toast("Comment kept as a draft. Click it to finish it.", {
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

  function sgCard(s) {
    const el = document.createElement("div");
    el.className = "mcard sg" + (S.active?.id === s.id ? " on" : "");
    const q = (v) => (v.trim() ? `<em>“${esc((v = v.trim()).length > 140 ? v.slice(0, 140) + "…" : v).replace(/\n/g, "<br>")}”</em>` : blank(v));
    const what = sgParts(s).map(([k, v]) => `<span class="k">${k}:</span> ${q(v)}`).join(" · ");
    el.innerHTML = `<div class="mc-head">${who(s.author, s.at)}<span class="grow"></span>
        <button type="button" class="icon-btn mc-accept" aria-label="Accept" data-tip="Accept">${icon("check", 15)}</button>
        <button type="button" class="icon-btn mc-reject" aria-label="Reject" data-tip="Reject">${icon("x", 15)}</button>
        <button type="button" class="icon-btn mc-more" aria-label="More" aria-haspopup="menu">${icon("more", 15)}</button></div>
      <div class="mc-what">${what}</div>
      ${(s.replies || []).map((m) => `<div class="mc-msg reply"><div class="mc-who">${who(m.author, m.at)}</div><div class="mc-text">${words(m.text)}</div></div>`).join("")}
      <div class="mc-reply"><textarea rows="1" placeholder="Reply" aria-label="Reply"></textarea><button type="button" class="c-send" aria-label="Send">${icon("send", 14)}</button></div>`;
    el.addEventListener("click", (e) => {
      if (e.target.closest(".mc-accept")) { decide(s, "accept"); return; }
      if (e.target.closest(".mc-reject")) { decide(s, "reject"); return; }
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
    keepReply(ta, send, s.id);
    const post = async () => {
      const v = ta.value.trim();
      if (!v || s.id.startsWith("tmp-")) return;
      ta.value = "";
      S.replies.delete(s.id);
      try { const r = await req("POST", `${base}/suggestions/${enc(s.id)}/replies`, { text: v }); Object.assign(s, r); refresh(); } catch (er) { giveBack(ta, s.id, v); toast(er.message, { error: true }); }
    };
    mentionBox(ta, people);
    ta.addEventListener("keydown", (e) => { e.stopPropagation(); if (sendsOnEnter(e)) { e.preventDefault(); post(); } });
    sendBox(ta, send, post);
    return el;
  }

  async function decide(s, what) {
    await flushSuggestions();
    const real = S.items.find((x) => x === s || x.id === s.id);
    if (!real || real.id.startsWith("tmp-")) return;
    await ctx.flush?.();
    try {
      await req("POST", `${base}/suggestions/${enc(real.id)}/${what}`, {});
      S.items = S.items.filter((x) => x.id !== real.id);
      if (S.active?.id === real.id) S.active = null;
      refresh();
      toast(what === "accept" ? "Accepted" : "Rejected");
    } catch (er) { toast(er.message, { error: true }); }
  }

  // Every suggestion on this tab at once, one after the other; those whose words are gone are left for a look.
  let deciding = false;
  async function decideAll(what) {
    if (deciding) return;
    deciding = true;
    for (const b of document.querySelectorAll(".dp-bulk .btn")) b.disabled = true;
    try { await decideAllNow(what); } finally { deciding = false; for (const b of document.querySelectorAll(".dp-bulk .btn")) b.disabled = false; }
  }
  async function decideAllNow(what) {
    await flushSuggestions();
    await ctx.flush?.();
    // Added words go in before words are taken out: a word added right after a deleted one still finds its place.
    const rank = (x) => (x.kind === "group" ? Math.min(...(x.parts || []).map(rank), 1) : x.kind === "add" || x.kind === "text" && !x.quote ? 0 : x.kind === "text" && x.text ? 1 : 2);
    let list = S.items.filter((x) => x.tab === ctx.tab() && !x.id.startsWith("tmp-")).sort((x, y) => rank(x) - rank(y));
    let done = 0;
    // A second pass for those that couldn't go yet: another one's change may have made their place again.
    for (let pass = 0; pass < 2 && list.length; pass++) {
      const failed = [];
      for (const x of list) {
        try { await req("POST", `${base}/suggestions/${enc(x.id)}/${what}`, {}); S.items = S.items.filter((y) => y.id !== x.id); done++; } catch { failed.push(x); }
      }
      if (failed.length === list.length) { list = failed; break; }
      list = failed;
    }
    const left = list.length;
    if (S.active?.kind === "sg" && !S.items.some((y) => y.id === S.active.id)) S.active = null;
    refresh(); renderPanel();
    const verb = what === "accept" ? "Accepted" : "Rejected";
    toast(left ? `${verb} ${done}. ${left} couldn't be (their words changed): open them to look` : `${verb} ${done} suggestion${done === 1 ? "" : "s"}`, left ? { error: true } : {});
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
      st.scrollBy({ top: w.top - top - 24, behavior: "smooth" });
    });
  }

  function activate(kind, cid, scroll = false) {
    S.active = kind ? { kind, id: cid } : null;
    if (kind === "thread" && location.hash !== `#comment-${cid}`) history.replaceState(null, "", `#comment-${cid}`);
    refresh();
    if (kind) showAboveSheet(cid);
    if (scroll) {
      const target = kind === "thread" ? E.root.querySelector(`.dm.cm[data-thread="${CSS.escape(cid)}"]`) : E.root.querySelector(`[data-sg="${CSS.escape(cid)}"]`);
      target?.scrollIntoView({ block: "center", behavior: "smooth" });
      setTimeout(placeCards, 350);
    }
  }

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

  function startComment() {
    // A draft whose words are gone (on this tab) moves to the words selected now, with what was typed in it.
    let carry = "";
    if (S.draft && (S.draft.text || "").trim() && (!S.draft.tab || S.draft.tab === ctx.tab()) && !draftAt(E.blocks)) {
      const sel0 = E.getSel() || E.restoreSel();
      if (sel0 && !sel0.collapsed) carry = S.draft.text;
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
        startComment();
      });
      return;
    }
    const sel = E.getSel() || E.restoreSel();
    if (!sel || sel.collapsed) { toast("Select the words to comment on"); return; }
    const B = E.blocks, txt = (i) => TEXT_TYPES.includes(B[i]?.type), len = (i) => plainOf(B[i]).length;
    let ia = E.indexOf(sel.a.bid), ib = E.indexOf(sel.f.bid);
    let s = sel.a.cell ? -1 : sel.a.off, e = sel.f.cell ? -1 : sel.f.off;
    // A selection that starts at the very end of a block or in one without words starts at the next words; one that
    // ends at the very start of a block (a triple click, a drag past a paragraph's end) ends at the words before.
    while (ia < ib && (!txt(ia) || s < 0 || s >= len(ia))) { ia++; s = 0; }
    while (ib > ia && (!txt(ib) || e <= 0)) { ib--; e = txt(ib) ? len(ib) : -1; }
    if (!txt(ia) || !txt(ib) || s < 0 || e < 0) { toast("Comments go on words in paragraphs, headings and lists"); return; }
    const an = anchorSpan(B, ia, s, ib, e);
    if (!an.quote.trim()) { toast("Select some words"); return; }
    S.draft = { anchor: an, tab: ctx.tab(), text: carry, kept: false, bid: B[ia].id };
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

  function newSuggestion(bi, start, end, text) {
    const s = { id: `tmp-${++S.tmp}`, tab: ctx.tab(), kind: "text", text, author: me(), at: now(), replies: [] };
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
    const off = sel.a.off, list = mineIn(E.indexOf(bid)), here = list.filter(({ s, at }) => s.text && at.end === off);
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
      E.setSel({ bid: b.id, off: caret ?? a.off, ...(caret != null && s ? { past: [s.id] } : {}) });
    };
    if (t === "insertText" || t === "insertReplacementText" || t === "insertFromPaste") {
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
    if (t === "insertParagraph" || t === "insertLineBreak") toast("In Suggesting mode, new lines are for Editing; switch with Editing ▾");
  }

  function removeLocal(s) {
    S.items = S.items.filter((x) => x !== s);
    // Taken back while it was still being sent: once it has its id, it's emptied there too.
    s.removed = true;
    if (!s.id.startsWith("tmp-")) req("PATCH", `${base}/suggestions/${enc(s.id)}`, { text: "", quote: "" }).catch(() => {});
    S.sync.delete(s.id);
  }

  // Suggestions go to the server a moment after the last keystroke.
  let syncTimer = null, syncing = null;
  function queue(s) {
    S.sync.set(s.id, s);
    clearTimeout(syncTimer);
    syncTimer = setTimeout(flushSuggestions, 500);
  }
  async function flushSuggestions() {
    clearTimeout(syncTimer);
    if (syncing) await syncing;
    if (!S.sync.size) return;
    const list = [...S.sync.values()];
    S.sync.clear();
    syncing = (async () => {
      for (const s of list) {
        const body = { tab: s.tab, kind: "text", before: s.before, quote: s.quote, after: s.after, text: s.text, hint: s.hint, blockText: s.blockText };
        try {
          if (s.id.startsWith("tmp-")) {
            if (!s.quote && !s.text) { S.items = S.items.filter((x) => x !== s); continue; }
            const r = await req("POST", `${base}/suggestions`, body);
            const old = s.id;
            s.id = r.id;
            if (s.removed) { req("PATCH", `${base}/suggestions/${enc(s.id)}`, { text: "", quote: "" }).catch(() => {}); continue; }
            if (S.active?.id === old) S.active.id = r.id;
            // Typed on while it was being sent: send the rest.
            if (S.sync.has(old)) { S.sync.delete(old); S.sync.set(s.id, s); }
          } else {
            const r = await req("PATCH", `${base}/suggestions/${enc(s.id)}`, body);
            if (r.removed) S.items = S.items.filter((x) => x.id !== s.id);
          }
        } catch (er) { toast(`Suggestion not saved: ${er.message}`, { error: true }); }
      }
      syncing = null;
      if (S.sync.size) queue([...S.sync.values()][0]);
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
    S.panel = { el: p, kind: "comments", filter };
    document.body.append(p);
    document.body.classList.add("doc-panel-open");
    renderPanel();
    renderMargin();
  }
  function closePanel() {
    if (!S.panel) return;
    S.panel.el.remove();
    S.panel = null;
    document.body.classList.remove("doc-panel-open");
    ctx.onPanelClosed?.();
    renderMargin();
  }
  function renderPanel() {
    if (!S.panel || S.panel.kind !== "comments") return;
    const p = S.panel.el;
    // Drawn again on every change (a reply, a moved comment): the list keeps its scroll and the item in focus.
    const keepTop = p.querySelector(".dp-list")?.scrollTop || 0;
    const focusId = p.contains(document.activeElement) ? document.activeElement.closest?.(".dp-item")?.dataset.tid : null;
    const all = threads.comments().filter((t) => typeof t.anchor?.quote === "string");
    const counts = { open: all.filter((t) => !t.resolved).length, resolved: all.filter((t) => t.resolved).length, all: all.length };
    const list = all.filter((t) => (S.panel.filter === "resolved" ? t.resolved : S.panel.filter === "all" ? true : !t.resolved));
    const sgs = S.panel.filter === "resolved" ? [] : S.items.filter((s) => !s.id.startsWith("tmp-"));
    const tabs = ctx.tabs();
    const tabName = (tid) => tabs.find((x) => x.id === tid)?.title || tid;
    p.innerHTML = `<div class="dp-head"><span class="title">${icon("comment", 16)}Comments</span><span class="grow"></span>
        <button type="button" class="icon-btn dp-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="dp-tabs" role="tablist">${["open", "resolved", "all"].map((f) => `<button type="button" role="tab" data-f="${f}" aria-selected="${S.panel.filter === f}">${f[0].toUpperCase() + f.slice(1)}${counts[f] ? ` <span class="dp-count">${counts[f]}</span>` : ""}</button>`).join("")}</div>
      <div class="dp-list">${list.length || sgs.length ? "" : `<p class="dp-empty">${S.panel.filter === "resolved" ? "No resolved comments." : counts.resolved ? "No open comments. Resolved ones are under Resolved." : "No comments yet. Select words and press the comment button to start one."}</p>`}</div>`;
    const box = p.querySelector(".dp-list");
    // Two or more suggestions on this tab: accept or reject them all from here.
    const here = sgs.filter((x) => x.tab === ctx.tab());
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
          if (at) E.selectText(at.bi, at.start, at.end, at.bi2);
          else toast("Its words are no longer in the doc");
          return;
        }
        activate("thread", t.id, true);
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
      it.addEventListener("click", async () => { if (s.tab !== ctx.tab()) await ctx.goTab(s.tab); activate("sg", s.id, true); });
      box.append(it);
    }
    p.querySelector(".dp-close").addEventListener("click", closePanel);
    for (const b of p.querySelectorAll("[data-f]")) b.addEventListener("click", () => { S.panel.filter = b.dataset.f; renderPanel(); });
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
    S.panel = { el: p, kind: "history", tab: tabName, versions: [], files: [], open: null };
    document.body.append(p);
    document.body.classList.add("doc-panel-open");
    await loadHistory();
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
  function renderHistory() {
    const P = S.panel;
    if (!P || P.kind !== "history") return;
    const p = P.el;
    const day = (iso) => {
      const d = new Date(iso), n = new Date();
      const t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
      if (d.toDateString() === n.toDateString()) return `Today at ${t}`;
      const y = new Date(n); y.setDate(n.getDate() - 1);
      if (d.toDateString() === y.toDateString()) return `Yesterday at ${t}`;
      return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() !== n.getFullYear() ? { year: "numeric" } : {}) })} at ${t}`;
    };
    p.innerHTML = `<div class="dp-head"><span class="title">Version history</span><span class="grow"></span><button type="button" class="icon-btn dp-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="dp-tabs" role="tablist"><button type="button" role="tab" data-h="history" aria-selected="${P.tab === "history"}">History</button><button type="button" role="tab" data-h="files" aria-selected="${P.tab === "files"}">Files</button></div>
      <div class="dp-list"></div>`;
    const box = p.querySelector(".dp-list");
    if (P.tab === "history") {
      if (!P.versions.length) box.innerHTML = `<p class="dp-empty">Versions show up here as the doc is edited.</p>`;
      for (const v of P.versions) {
        const it = document.createElement("button");
        it.type = "button";
        it.className = "dp-item ver" + (P.open === v.id ? " on" : "");
        it.innerHTML = `<div class="ver-when">${esc(day(v.at))}${v.current ? '<span class="cur">Current</span>' : ""}</div>
          <div class="mc-head"><span class="avatar" style="background:${avatarColor(v.author)}">${face(v.author)}</span><span class="name">${esc((v.authors?.length ? v.authors : v.author ? [v.author] : []).map(shown).map((a) => (a.name || "") + (a.kind === "agent" ? " (agent)" : "")).join(", "))}</span></div>
          ${v.restoredFrom ? `<div class="dp-n">Restored an earlier version</div>` : ""}`;
        it.addEventListener("click", () => showVersion(v));
        box.append(it);
      }
    } else {
      if (!P.files.length) box.innerHTML = `<p class="dp-empty">Images, videos, and other files added to this document will appear here.</p>`;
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
  }

  async function showVersion(v) {
    const P = S.panel;
    if (v.current) { P.open = null; ctx.closeVersion(); renderHistory(); return; }
    try {
      const data = await req("GET", `${base}/versions/${enc(v.id)}`);
      P.open = v.id;
      renderHistory();
      const tab = data.tabs.find((t) => t.id === ctx.tab()) || data.tabs[0];
      const now = parseDoc(data.md[tab.id] || "");
      const before = parseDoc(data.previous?.md?.[tab.id] ?? "");
      const ops = data.previous ? diffBlocks(before, now) : now.map((b) => ({ op: "same", block: b }));
      const blocks = ops.map((o) => o.block);
      const cls = new Map(ops.map((o) => [o.block, o.op === "add" ? "v-add" : o.op === "del" ? "v-del" : ""]));
      const added = ops.filter((o) => o.op === "add").length, removed = ops.filter((o) => o.op === "del").length;
      ctx.openVersion({
        v, tab, html: E.renderStatic(blocks, (b) => cls.get(b) || ""),
        summary: data.previous ? `${added} block${added === 1 ? "" : "s"} added or changed, ${removed} removed since the version before` : "The first version",
        restore: async () => {
          try { await ctx.flush?.(); await req("POST", `${base}/versions/${enc(v.id)}/restore`, {}); P.open = null; ctx.closeVersion(); toast("Restored. The text before is kept as a version too."); loadHistory(); }
          catch (er) { toast(er.message, { error: true }); }
        },
      });
    } catch (er) { toast(er.message, { error: true }); }
  }

  // ---------- export

  async function openExport(info) {
    const d = document.createElement("dialog");
    d.className = "oa-dialog doc-export";
    d.setAttribute("aria-labelledby", "dx-title");
    const row = (f, label, badge, ok = true, note = "") => `<button type="button" class="dx-row" data-f="${f}" ${ok ? "" : "disabled"}><span class="dx-ic dx-${f}">${badge}</span><span class="dx-label">${label}${note ? `<span class="dx-note">${esc(note)}</span>` : ""}</span>${icon("download", 16)}</button>`;
    d.innerHTML = `<div class="dx-head"><h2 id="dx-title">Export</h2><button type="button" class="icon-btn dx-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="dx-sec">Download as</div>
      ${row("docx", "Word", "W")}
      ${row("pdf", "PDF", "PDF", !!info.export, info.export ? "" : "PDF needs Google Chrome or Chromium on this computer")}
      ${row("md", "Markdown", "M↓")}
      ${row("html", "HTML", "&lt;/&gt;")}
      <p class="dx-foot">${ctx.tabs().length > 1 ? `Exports “${esc(ctx.tabTitle())}”. <button type="button" class="link-btn dx-all">Export every tab</button>` : ""}</p>`;
    document.body.append(d);
    let all = false;
    d.querySelector(".dx-close").addEventListener("click", () => d.close());
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    d.addEventListener("close", () => d.remove());
    d.querySelector(".dx-all")?.addEventListener("click", (e) => { all = !all; e.target.textContent = all ? "Export only this tab" : "Export every tab"; d.querySelector(".dx-foot").firstChild.textContent = all ? "Exports every tab. " : `Exports “${ctx.tabTitle()}”. `; });
    for (const b of d.querySelectorAll(".dx-row")) {
      b.addEventListener("click", async () => {
        const f = b.dataset.f;
        await ctx.flush?.();
        const busy = toast(f === "pdf" ? "Printing the PDF…" : "Exporting…", { ms: 60000 });
        try {
          const res = await fetch(`${base}/export?format=${f}${all ? "" : `&tab=${enc(ctx.tab())}`}`);
          if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || res.statusText);
          const cd = res.headers.get("content-disposition") || "";
          const m = /filename\*=UTF-8''([^;]+)/i.exec(cd);
          const name = m ? decodeURIComponent(m[1]) : `document.${f}`;
          const url = URL.createObjectURL(await res.blob());
          const a = document.createElement("a");
          a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          busy.remove();
          toast(`Downloaded ${name}`);
          d.close();
        } catch (er) { busy.remove(); toast(`Not exported: ${er.message}`, { error: true }); }
      });
    }
    d.showModal();
    d.querySelector(".dx-row:not([disabled])")?.focus();
  }

  threads.subscribe(() => { refresh(); renderPanel(); });

  return {
    state: S, refresh, decorate, renderMargin, placeCards, loadSuggestions, startComment, activate, onSuggestInput,
    onSuggestTyped() { decorate(); },
    onSuggestCompose(sel, text) { onSuggestInput({ inputType: "insertText", data: text, preventDefault() {} }, sel); },
    flushSuggestions, suggestReplace, openPanel, closePanel, openHistory, loadHistory, openExport,
    setHideMargin(v) { S.hideMargin = v; renderMargin(); },
    get panelKind() { return S.panel?.kind || null; },
  };
}
