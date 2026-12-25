// OpenRender docs: the open tab, the tabs opened before it, and their saves. No DOM of its own: the editor, the server
// and what to say come in as options, so the tests run it in Node.
//
// Everything that reads or writes a tab takes its turn, one after the other, so an answer never lands on another text
// than the one it was asked for. A tab left keeps its words (saved or not) and its Undo while the page is open; a save
// that fails is tried again until it goes through, also for a tab no longer on screen.
//
// Words no save got through for are kept in the browser as drafts, one per window and tab (browserDrafts below). Whoever
// opens the tab next takes them in. That window may still be there, and more than one may open: each saves the same words,
// merged with what others wrote in its own way, and all at once when the line is back. They go in once: every draft has an
// id, and the windows of a browser tell each other of each which were taken in by another, which texts with them in went
// out (before they do), and which are saved.

import { parseDoc, serializeDoc, hashText, plainOf } from "./doc-md.js";
import { merge3, adoptIds } from "./doc-merge.js";

const DAY = 864e5;
// The drafts of one doc in a browser's storage (localStorage), for the window client. all(): {tab, key, raw, d} of each,
// the oldest first; set(tab, d): this window's own (null: none), false when there is no room; drop(x): one of all(),
// unless its window wrote it again since. note(tab, ids, {taken, saved, out: a text's hash}): what this window did with
// the drafts of these ids; notes(tab): what all of them did, {id: {taken, saved, out: [hashes]}}. Each window writes its
// own notes: two that wake at the same moment would write over each other's.
export function browserDrafts({ storage, doc, client, title = () => undefined, now = Date.now }) {
  const DRAFT = `oa-doc-draft-${doc}-`, NOTES = `oa-doc-drafts-${doc}-`;
  const json = (raw) => { try { return JSON.parse(raw); } catch { return null; } };
  function read(prefix) {
    const out = [];
    try {
      const keys = Array.from({ length: storage().length }, (_, i) => storage().key(i));
      for (const key of keys) if (key?.startsWith(prefix)) { const raw = storage().getItem(key); out.push({ tab: key.slice(prefix.length).split("~")[0], key, raw, d: json(raw) }); }
    } catch {}
    return out;
  }
  const recent = (f) => Object.entries(f.d || {}).filter(([, x]) => now() - x.at < 30 * DAY);
  const remove = (key) => { try { storage().removeItem(key); } catch {} };
  return {
    all() {
      const l = read(DRAFT);
      for (const f of l) if (f.d?.went && !(now() - f.d.at < DAY)) remove(f.key);          // (an older version's note)
      for (const f of read(NOTES)) if (!recent(f).length) remove(f.key);
      return l.filter(({ d }) => typeof d?.md === "string" && typeof d.baseMd === "string").sort((a, b) => (a.d.at || 0) - (b.d.at || 0));
    },
    set(tab, d) {
      const key = `${DRAFT}${tab}~${client}`;
      try { if (d) storage().setItem(key, JSON.stringify({ ...d, at: now(), title: title(tab) })); else storage().removeItem(key); return true; } catch { return false; }
    },
    drop(f) { try { if (storage().getItem(f.key) === f.raw) storage().removeItem(f.key); } catch {} },
    note(tab, ids, what) {
      const key = `${NOTES}${tab}~${client}`;
      try {
        const all = json(storage().getItem(key)) || {};
        for (const id of ids) {
          const { out = [] } = all[id] || {}, x = { ...all[id], ...what, out: what?.out ? [...out.filter((h) => h !== what.out), what.out].slice(-8) : out, at: now() };
          delete all[id];
          if (what) all[id] = x;
        }
        const l = Object.entries(all).slice(-200);
        if (l.length) storage().setItem(key, JSON.stringify(Object.fromEntries(l))); else storage().removeItem(key);
      } catch {}
    },
    notes(tab) {
      const all = {};
      for (const f of read(`${NOTES}${tab}~`)) {
        for (const [id, x] of recent(f)) { const o = all[id] ||= { out: [] }; o.taken ||= x.taken; o.saved ||= x.saved; o.out.push(...(x.out || [])); }
      }
      return all;
    },
  };
}

// A tab: {tab, baseMd: the editor's text when it last was the server's, baseHash, sent: the texts sent with no word that
// they were saved, which the server is asked about (had) before anything is merged, sending: the one on its way now,
// own: its own draft, taken: drafts to drop once it keeps their words itself, parts: the drafts in its text that other
// windows have too}, and while another is shown {blocks, history, text, clash: what a merge kept twice in it since}.
// A part, and own: {id, from, md: what was typed is the change between these two, has: the ids of the parts in from, sent}.
export function createSync({
  E, withIds, get, put, status = () => {}, failed = () => {}, merged = () => {}, gone = () => {},
  drafts = {}, delay = 600, most = 2000, retries = [2000, 4000, 8000, 15000, 30000, 60000], tabsKept = 20,
}) {
  drafts = { all: () => [], set() {}, drop() {}, note() {}, notes: () => ({}), ...drafts };
  const left = new Map();          // tabs opened before, the last one left last
  let cur = null, timer = null, tries = 0, error = "", waiting = null;

  let last = Promise.resolve();
  const turn = (fn) => { const p = last.then(fn); last = p.catch(() => {}); return p; };

  const textOf = (s) => (s === cur ? E.markdown() : s.text);
  const unsaved = (s) => !s.leaving && textOf(s) !== s.baseMd;
  const all = () => (cur ? [cur, ...left.values()] : [...left.values()]);
  // The server's words as this editor writes them. Markdown an agent wrote (no newline at its end, other spacing) would
  // otherwise read as unsaved changes: "Leave site?" for nothing and a save nobody made.
  const asSaved = (md) => serializeDoc(parseDoc(md));

  // ---------- saving

  // A save goes `delay` ms after the last change, and at least every `most` ms while someone types on, so the server is
  // never far behind. The bar says "Saving…" only while words are on their way and "Saved" only when every word typed
  // is in: a change after "Saved" takes it away. (It said "Saving…" from the first key to the end of a paragraph, while
  // nothing was being sent: it read as stuck.)
  let since = 0;
  function schedule() {
    clearTimeout(timer);
    const now = Date.now();
    since ||= now;
    timer = setTimeout(save, Math.max(0, Math.min(delay, since + most - now)));
    if (!error && !saving) status("");
  }
  let saving = null, again = false, held = false;
  // Saves every tab with unsaved words; true when none is left. Words typed while a save is under way go with the next.
  function save() {
    clearTimeout(timer);
    since = 0;
    if (saving) { again = true; return saving; }
    return saving = turn(async () => {
      let ok = true;
      try { do { again = false; ok = await saveAll(); } while (again && ok); } finally { saving = null; }
      return ok;
    });
  }
  async function saveAll() {
    const list = all().filter(unsaved);
    let ok = true, bad = null;
    // Words that couldn't be saved and were taken back since aren't waiting any more.
    for (const s of all()) if ((s.own || s.taken) && !unsaved(s)) draft(s, null);
    held = false;
    if (list.length && !error) status("Saving…");
    for (const s of list) { const e = await saveOne(s); if (e) { ok = false; bad ||= e; } }
    if (bad) {
      status("Not saved");
      if (bad.message !== error) failed(bad);          // said once, not at every try
      error = bad.message || "error";
      clearTimeout(timer);
      timer = setTimeout(save, retries[Math.min(tries++, retries.length - 1)]);
    } else { error = ""; tries = 0; status(held ? "Saving…" : all().some(unsaved) ? (again ? "Saving…" : "") : list.length ? "Saved" : ""); }
    return ok;
  }
  // ---------- drafts

  // md with these parts' words in it: what two windows that both have them start from. (Words others wrote over at the
  // same time stay out: they may stand twice then, but none is taken for deleted.)
  function based(md, parts) {
    let blocks = null;
    for (const p of parts) {
      const m = merge3(parseDoc(p.from), parseDoc(p.md), blocks || parseDoc(md));
      blocks = m.blocks.filter((b) => !m.conflicts.includes(b));
    }
    return blocks ? serializeDoc(blocks) : md;
  }
  const idsOf = (parts) => parts.map((p) => p.id);
  // This window's own draft holds what it took from others too, so those go (unless the browser has no room for it).
  function draft(s, md) {
    if (md == null) { s.own = null; drafts.set(s.tab, null); } else {
      // Another window took it in as it was: what was typed since is one of its own, on top of it.
      if (s.own && drafts.notes(s.tab)[s.own.id]?.taken) { s.parts.push(s.own); s.own = null; }
      if (s.own && (s.own.md !== md || s.own.on !== s.baseMd)) { drafts.note(s.tab, [s.own.id], null); s.own = null; }
      s.own ||= { id: Math.random().toString(36).slice(2, 10), on: s.baseMd, from: based(s.baseMd, s.parts), md, has: idsOf(s.parts) };
      const d = { id: s.own.id, md, baseMd: s.baseMd, baseHash: s.baseHash, sent: [...s.sent, s.sending].filter((t) => t != null && t !== md), ...(s.parts.length ? { parts: s.parts } : {}), ...(s.leaving ? { leaving: true } : {}) };
      if (drafts.set(s.tab, d) === false) return;
    }
    for (const x of s.taken || []) drafts.drop(x);
    s.taken = null;
  }
  // The drafts in a tab's text that other windows have, or may have.
  const shared = (s) => [...s.parts, ...(s.own ? [s.own] : [])];
  // The page may be gone in a moment, with a save on its way or none yet: what isn't known to be saved is kept now.
  function keep() {
    for (const s of all()) { const md = textOf(s); if (md !== s.baseMd || s.sending != null) draft(s, md); }
  }
  const about = (s) => ({ baseHash: s.baseHash, sent: s.sent, ids: idsOf(shared(s)) });
  // The tab as the server has it: r, its answer when there was one already (asked: what it was asked about), or fetched.
  // -> {r, got: the newest of these texts (sent) that was saved, its: which of these drafts (ids) were in that, known: which
  // are in what the server has}.
  // The server says of a list of texts which was saved last, so it is asked until nothing is left to ask about.
  async function heard(tab, { baseHash: base, sent = [], ids = [] }, r = null, asked = [], known = new Set()) {
    const noted = () => (ids.length ? drafts.notes(tab) : {});
    let got = null;
    for (let n = 0; ; n++) {
      let notes = noted();
      if (r) {
        const is = (h) => h === r.hash || h === r.had;
        got ??= sent.find((t) => hashText(t) === r.hash) ?? sent.find((t) => hashText(t) === r.had) ?? null;
        for (const id of ids) if (notes[id]?.out.some(is)) known.add(id);
        notes = noted();
      }
      const open = ids.filter((id) => !known.has(id)), out = open.flatMap((id) => notes[id]?.out || []);
      const list = [...new Set([...(got == null ? sent.map(hashText) : []), ...out])].slice(0, 40);
      if (r && (n > 9 || (!open.some((id) => notes[id]?.saved) && (!list.length || (r.had == null && list.every((h) => asked.includes(h))))))) break;
      // (saved before this is asked: it is in what comes)
      for (const id of open) if (notes[id]?.saved) known.add(id);
      asked = list;
      r = await get(tab, list.length ? { base, sent: list } : {});
    }
    const notes = noted(), its = new Set(got == null ? [] : ids.filter((id) => notes[id]?.out.includes(hashText(got))));
    for (const id of its) known.add(id);
    if (known.size) drafts.note(tab, [...known], { saved: true });
    return { r, got, its, known };
  }
  // Null once it is saved, else what went wrong.
  async function saveOne(s) {
    for (let n = 0; n < 50; n++) {
      const md = textOf(s);
      if (md === s.baseMd) return null;
      const own = s.own, ids = idsOf(shared(s)), notes = ids.length ? drafts.notes(s.tab) : {};
      const known = new Set(ids.filter((id) => notes[id]?.saved)), asked = [...new Set([...s.sent.map(hashText), ...ids.flatMap((id) => (known.has(id) ? [] : notes[id]?.out || []))])];
      try {
        s.sending = md;
        // Said before it goes: another window with the same words may be told of this text before this one hears of it.
        if (ids.length) drafts.note(s.tab, ids, { out: hashText(md) });
        const r = await put(s.tab, md, s.baseHash, asked).finally(() => { s.sending = null; });
        if (ids.length) drafts.note(s.tab, ids, { saved: true });
        // (words typed meanwhile, in a draft that another window has by now)
        s.parts = s.own && s.own.id !== own?.id && drafts.notes(s.tab)[s.own.id]?.taken ? [{ ...s.own, from: md, has: [] }] : [];
        s.baseMd = md; s.baseHash = r.hash; s.sent = [];
        draft(s, null);
        return null;
      } catch (e) {
        if (e.status === 409 && e.data?.markdown != null) {
          let h;
          try { h = await heard(s.tab, about(s), e.data, [...asked, hashText(md)], known); } catch (e) { draft(s, textOf(s)); return e; }
          // Letters being composed would break off: it goes on once they are done (composed).
          if (s === cur && E.composing) { waiting ||= {}; held = true; return null; }
          bring(s, h);
          continue;
        }
        // It may have been saved all the same. The first sent is the likeliest, then the last ones.
        if (!s.sent.includes(md)) { s.sent.push(md); if (s.sent.length > 4) s.sent.splice(1, 1); }
        draft(s, md);
        if (e.status === 404) gone(s.tab);
        return e;
      }
    }
    return new Error("the text keeps changing");
  }

  // Their text onto ours: blocks only we changed stay ours, blocks only they changed become theirs, a block both
  // changed gets both sides' words. own: the person made it themselves, elsewhere on the page. The rest is what heard
  // says of it.
  function bring(s, { r: { markdown: md, hash }, got, its, known }, { own = false } = {}) {
    const mine = textOf(s) !== s.baseMd;
    s.sent = [];
    // A save whose answer never came: theirs starts from there, and may be just that.
    if (got != null) {
      s.baseMd = asSaved(got);
      const x = shared(s).find((p) => p.md === got), ids = x ? [x.id, ...x.has] : [];
      if (x) drafts.note(s.tab, ids, { saved: true });
      for (const id of ids) { its.add(id); known.add(id); }
      for (const p of s.parts) if (p.sent?.includes(got)) p.from = got;
    }
    const here = s === cur ? E.blocks : s.blocks;
    // Words another window of this browser has too, and has saved: they are in theirs, wherever they stand there now. What
    // was typed on since, here and there, starts from those, not from the text before them.
    const saved = shared(s).filter((p) => known.has(p.id)), from = mine ? based(s.baseMd, saved.filter((p) => !its.has(p.id))) : null;
    s.parts = mine ? s.parts.filter((p) => !saved.includes(p)) : [];
    if (saved.includes(s.own)) s.own = null;
    if (got != null && s.baseMd === asSaved(md)) { s.baseHash = hash; return; }
    // With nothing unsaved, theirs is the text, whatever the page holds that no file does (a space at a line's end).
    const { blocks, conflicts, back } = merge3(mine ? parseDoc(from) : here, here, parseDoc(md));
    if (s === cur) E.replaceKeepingCaret(blocks, { own });
    else {
      const was = s.history.capture(s.blocks);
      s.blocks = withIds(blocks);
      s.history.absorb(was, s.history.capture(s.blocks));
      s.text = serializeDoc(s.blocks);
    }
    s.baseMd = mine ? asSaved(md) : textOf(s);
    s.baseHash = hash;
    if (s === cur) merged(conflicts, back);
    // Kept twice in a tab that isn't on screen: said when it is.
    else if (conflicts.length || back.length) s.clash = { conflicts: [...(s.clash?.conflicts || []), ...conflicts], back: [...(s.clash?.back || []), ...back] };
  }

  // ---------- the tab on screen

  function leave() {
    const s = cur;
    Object.assign(s, E.leave());
    // Empty lines aren't in the saved text: the tab opens again without them, as after a reload.
    s.blocks = s.blocks.filter((b) => b.type !== "p" || plainOf(b));
    s.text = serializeDoc(s.blocks);
    cur = null;
    left.delete(s.tab);
    // (One being deleted stays until it is gone: it may not be deleted after all, and its words are here only.)
    if (!s.gone || unsaved(s)) left.set(s.tab, s);
    // The longest ago left goes first; never one with words still to save.
    for (const [id, x] of left) { if (left.size <= tabsKept) break; if (!unsaved(x)) left.delete(id); }
  }
  // Show a tab. pre: its text, when it was fetched already. Rejects, and stays where it was, when it can't be had.
  function open(tid, pre = null) {
    return turn(async () => {
      await saveAll();
      let h;
      const x = cur?.tab === tid ? cur : left.get(tid), found = x ? [] : leftIn(tid);
      try { h = await heard(tid, x ? about(x) : found.length ? ask(found[0].d) : {}, pre?.tab === tid ? pre : null); } catch (e) {
        if (e.status || !left.has(tid)) throw e;
        h = { r: { tab: tid } };          // no server: the tab as this page has it
      }
      const { r } = h;
      if (cur?.tab === r.tab) { if (r.hash !== cur.baseHash) bring(cur, h); return r; }
      if (cur) leave();          // with the words typed while the other was fetched
      const s = left.get(r.tab);
      if (s) {
        left.delete(s.tab);
        cur = s;
        E.setBlocks(s.blocks, { history: s.history });
        const x = s.clash;
        s.blocks = s.history = s.text = s.clash = null;
        if (x) merged(x.conflicts, x.back);
        if (r.markdown != null && r.hash !== s.baseHash) bring(s, h);
      } else {
        cur = { tab: r.tab, baseHash: r.hash, sent: [], parts: [] };
        E.setBlocks(parseDoc(r.markdown));
        cur.baseMd = E.markdown();
        // Words a save never got through for, before the page was closed. (No answer: it waits for the next visit.)
        for (const f of found) { try { take(f, f === found[0] ? h : h = await heard(tid, ask(f.d))); } catch { continue; } }
        try { if (h.r.hash !== cur.baseHash) bring(cur, await heard(tid, about(cur), h.r)); } catch {}
        if (cur.taken && !unsaved(cur)) draft(cur, null);
      }
      if (all().some(unsaved)) schedule();
      return r;
    });
  }
  // The drafts of a tab, each noted as taken in before anything is waited for: its window, still there, goes on from it.
  function leftIn(tab) {
    const of = () => drafts.all().filter((f) => f.tab === tab).map((f) => { f.d.id ||= hashText(f.raw || f.d.md); return f; });
    let l = of();
    for (let n = 0; n < 5 && l.length; n++) {
      drafts.note(tab, l.map((f) => f.d.id), { taken: true });
      const was = l;
      l = of();
      if (l.every((f) => was.some((x) => x.raw === f.raw))) break;          // (none was written again meanwhile)
    }
    return l;
  }
  // Whether a text sent to a tab that is gone, with no answer, had been saved there before it went.
  const arrived = async (tab, { baseHash: base, sent }, md) => {
    if (!sent.length) return false;
    try { await get(tab, { base, sent: sent.map(hashText) }); return false; } catch (e) { if (!e.status) throw e; return e.data?.had === hashText(md); }
  };
  const ask = (d) => ({ sent: [...(d.sent || []), d.md], baseHash: d.baseHash, ids: [...idsOf(d.parts || []), d.id] });
  // A draft's change, onto the tab just opened. What did get saved (got, known: heard) isn't put in again.
  function take(f, { got, its, known }) {
    const { d } = f, before = d.parts || [], whole = { id: d.id, from: based(d.baseMd, before), md: d.md, has: idsOf(before), sent: d.sent || [] };
    // What of it is here already: saved, or come in with another draft.
    const parts = [...before, whole], x = parts.find((p) => p.md === got);
    if (x) { drafts.note(cur.tab, [x.id, ...x.has], { saved: true }); for (const id of [x.id, ...x.has]) its.add(id); }
    const here = parts.filter((p) => its.has(p.id) || known.has(p.id) || cur.parts.some((q) => q.id === p.id));
    if (!here.includes(whole)) {
      // As in every window that has them: his words, and what the server has onto those. (The lines stay the ones on the
      // page: Undo takes his words out again, not the lines.)
      const was = E.blocks, his = withIds(adoptIds(was, parseDoc(d.md)));
      const { blocks, conflicts, back } = merge3(parseDoc(based(got ?? d.baseMd, here.filter((p) => !its.has(p.id)))), his, was.map(({ id, ...b }) => b));
      E.replaceKeepingCaret(adoptIds(was, blocks), { own: true });
      if (conflicts.length || back.length) merged(conflicts, back);
    }
    cur.parts.push(...parts.filter((p) => !here.includes(p)).map((p) => (got != null && p.sent?.includes(got) ? { ...p, from: got } : p)));
    (cur.taken ||= []).push(f);
    // What the closed page had on its way may still be saved, after this one opened: asked about with the next save, so
    // it isn't taken for somebody else's.
    for (const t of ask(d).sent) if (t !== got && !cur.sent.includes(t)) cur.sent.push(t);
    if (cur.sent.length > 5) cur.sent.splice(1, cur.sent.length - 5);
  }
  // The tab on screen changed elsewhere: fetch it and merge it in. own (a function of its hash): the person did it.
  // False when it couldn't be read.
  function pull(tab, { own = null } = {}) {
    return turn(async () => {
      if (cur?.tab !== tab) return;
      if (E.composing) { waiting = { own }; return; }
      let h;
      try { h = await heard(tab, about(cur)); } catch { return false; }          // the next save finds out
      if (cur?.tab !== tab || h.r.hash === cur.baseHash) return;
      if (E.composing) { waiting = { own }; return; }
      bring(cur, h, { own: !!own?.(h.r.hash) });
      if (unsaved(cur)) schedule(); else if (!error) status("");
    });
  }

  return {
    get tab() { return cur?.tab ?? null; },
    get baseHash() { return cur?.baseHash ?? null; },
    get dirty() { return all().some(unsaved); },
    schedule, save, open, pull,
    // Back online, or back on the page: what couldn't be saved is tried now.
    retry() { if (error) { tries = 0; save(); } },
    composed() { if (!waiting || !cur) return; const w = waiting; waiting = null; pull(cur.tab, w); if (unsaved(cur)) save(); },
    keep,
    // Drafts of tabs that are gone: each goes on as a new tab, made by make(id, draft).
    strays(ids, make) {
      return turn(async () => {
        for (const f of drafts.all()) {
          if (ids.includes(f.tab) || all().some((s) => s.tab === f.tab)) continue;
          let saved;
          try { saved = await arrived(f.tab, ask(f.d), f.d.md); } catch { continue; }          // (no answer: the next visit)
          if (!saved && !f.d.leaving && asSaved(f.d.md) !== asSaved(f.d.baseMd)) {
            const tab = await make(f.tab, f.d);
            if (!tab) continue;
            try { await put(tab, f.d.md, hashText("")); } catch { continue; }
          }
          drafts.drop(f);
        }
      });
    },
    // A tab's text here, on screen or left; null when this page hasn't got it.
    text(tab) { const s = all().find((x) => x.tab === tab); return s ? textOf(s) : null; },
    // The person deletes a tab: its words go with it. (false: it wasn't deleted after all.) -> the tab, whose baseHash is
    // the text it was seen with, also once another is on screen.
    deleting(tab, yes = true) { const s = all().find((x) => x.tab === tab); if (s) s.leaving = yes; return s; },
    // The doc's tabs are these now. A tab gone with words in it nobody saved goes on as a new one, made by make(id).
    keepTabs(ids, make) {
      return turn(async () => {
        for (const s of all()) {
          if (ids.includes(s.tab)) continue;
          s.gone = !unsaved(s) || await arrived(s.tab, s, textOf(s)).catch(() => false);
          if (s.gone) { left.delete(s.tab); drafts.set(s.tab, null); continue; }
          const was = s.tab, tab = await make(was);
          if (!tab) continue;
          draft(s, null);
          if (left.get(was) === s) { left.delete(was); left.set(tab, s); }
          Object.assign(s, { tab, baseMd: "", baseHash: hashText(""), sent: [], parts: [] });
          draft(s, textOf(s));
          schedule();
        }
      });
    },
  };
}
