// OpenRender docs: the open tab, the tabs opened before it, and their saves. No DOM of its own: the editor, the server
// and what to say come in as options, so the tests run it in Node.
//
// Everything that reads or writes a tab takes its turn, one after the other, so an answer never lands on another text
// than the one it was asked for. A tab left keeps its words (saved or not) and its Undo while the page is open; a save
// that fails is tried again until it goes through, also for a tab no longer on screen.
//
// Words no save got through for are kept in the browser as drafts, one per window and tab (drafts: all() of this doc as
// {tab, d, ...}, set(tab, d) this window's own, drop(x, saved) one of all() unless its window wrote it again since). Whoever
// opens the tab next takes them in. That window may still be there: both then save the same words, which go in once. When
// the other saved them, drop leaves word of it, and went(tab) says to this one which text of its own that was (its hash).

import { parseDoc, serializeDoc, hashText, plainOf } from "./doc-md.js";
import { merge3 } from "./doc-merge.js";

// A tab: {tab, baseMd: the editor's text when it last was the server's, baseHash, sent: the texts sent with no word that
// they were saved, which the server is asked about (had) before anything is merged, sending: the one on its way now,
// drafted: its own draft's text, taken: drafts whose words are in it and not saved yet, from: the text before and right
// after they came in, {was, md}}, and while another is shown {blocks, history, text, clash: what a merge kept twice in it
// since}.
export function createSync({
  E, withIds, get, put, status = () => {}, failed = () => {}, merged = () => {}, gone = () => {},
  drafts = { all: () => [], set() {}, drop() {} }, delay = 600, most = 2000, retries = [2000, 4000, 8000, 15000, 30000, 60000], tabsKept = 20,
}) {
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
    for (const s of all()) if ((s.drafted != null || s.taken) && !unsaved(s)) draft(s, null);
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
  // This window's own draft holds what it took from others too, so those go (unless the browser has no room for it).
  function draft(s, d, saved = false) {
    s.drafted = d ? d.md : null;
    if (drafts.set(s.tab, d) === false && d) return;
    for (const x of s.taken || []) drafts.drop(x, saved);
    s.taken = null;
  }
  const draftOf = (s, md) => { heard(s); return { md, baseMd: s.baseMd, baseHash: s.baseHash, sent: [...s.sent, s.sending].filter((t) => t != null && t !== md) }; };
  // Another window took this one's draft in and saved it, typed on or not: what was typed here since starts from there.
  function heard(s) {
    if (s.drafted == null || drafts.went?.(s.tab) !== hashText(s.drafted)) return;
    s.baseMd = s.drafted;
    draft(s, null);
  }
  // The page may be gone in a moment, with a save on its way or none yet: what isn't known to be saved is kept now.
  function keep() {
    for (const s of all()) { const md = textOf(s); if (!s.leaving && (md !== s.baseMd || s.sending != null)) draft(s, draftOf(s, md)); }
  }
  // Null once it is saved, else what went wrong.
  async function saveOne(s) {
    for (let n = 0; n < 50; n++) {
      const md = textOf(s);
      if (md === s.baseMd) return null;
      try {
        s.sending = md;
        const r = await put(s.tab, md, s.baseHash, s.sent.map(hashText)).finally(() => { s.sending = null; });
        s.baseMd = md; s.baseHash = r.hash; s.sent = []; s.from = null;
        draft(s, null, true);
        return null;
      } catch (e) {
        if (e.status === 409 && e.data?.markdown != null) {
          // Letters being composed would break off: it goes on once they are done (composed).
          if (s === cur && E.composing) { waiting ||= {}; held = true; return null; }
          bring(s, e.data.markdown, e.data.hash, { had: e.data.had });
          continue;
        }
        // It may have been saved all the same. The first sent is the likeliest, then the last ones.
        if (!s.sent.includes(md)) { s.sent.push(md); if (s.sent.length > 4) s.sent.splice(1, 1); }
        draft(s, draftOf(s, md));
        if (e.status === 404) gone(s.tab);
        return e;
      }
    }
    return new Error("the text keeps changing");
  }

  // Does md have every line that came in with a draft, and none it took out? from: {was, md}, before and after it.
  function holds(from, md) {
    const [a, b, c] = [from.was, from.md, md].map((t) => { const n = new Map(); for (const x of parseDoc(t)) { const k = serializeDoc([x]); n.set(k, (n.get(k) || 0) + 1); } return n; });
    const changed = [...new Set([...a.keys(), ...b.keys()])].map((k) => [a.get(k) || 0, b.get(k) || 0, c.get(k) || 0]).filter(([x, y]) => x !== y);
    return changed.length > 0 && changed.every(([x, y, z]) => (y > x ? z >= y : z <= y));
  }

  // Their text onto ours: blocks only we changed stay ours, blocks only they changed become theirs, a block both
  // changed gets both sides' words. own: the person made it themselves, elsewhere on the page. had: the hash of the
  // newest text of s.sent that did get saved; theirs starts from there.
  function bring(s, md, hash, { own = false, had = null } = {}) {
    heard(s);
    const mine = textOf(s) !== s.baseMd;
    // My own save, whose answer never came: nothing new.
    if (s.sent.length) {
      const got = s.sent.find((t) => hashText(t) === hash) ?? s.sent.find((t) => hashText(t) === had);
      if (got != null) s.baseMd = asSaved(got);
      s.sent = [];
      if (got != null && s.baseMd === asSaved(md)) { s.baseHash = hash; return; }
    }
    const here = s === cur ? E.blocks : s.blocks;
    // The words of a draft this page took in are in theirs as well: another window had them too. What was typed on since,
    // here and there, starts from those, not from the text before them: they would be new on both sides, and there twice.
    const both = mine && s.from && holds(s.from, md);
    // With nothing unsaved, theirs is the text, whatever the page holds that no file does (a space at a line's end).
    const { blocks, conflicts, back } = merge3(mine ? parseDoc(both ? s.from.md : s.baseMd) : here, here, parseDoc(md));
    if (both) s.from = null;
    if (s === cur) E.replaceKeepingCaret(blocks, { own });
    else {
      const was = s.history.capture(s.blocks);
      s.blocks = withIds(blocks);
      s.history.absorb(was, s.history.capture(s.blocks));
      s.text = serializeDoc(s.blocks);
    }
    s.baseMd = mine ? asSaved(md) : textOf(s);
    s.baseHash = hash;
    // Theirs came in without the draft's lines: those are still only here, on top of what came. What they are is told
    // from there on (the text before kept would bring back lines they changed since, as new on both sides).
    if (s.from && !both) s.from = mine ? { was: s.baseMd, md: textOf(s) } : null;
    if (s === cur) merged(conflicts, back);
    // Kept twice in a tab that isn't on screen: said when it is.
    else if (conflicts.length || back.length) s.clash = { conflicts: [...(s.clash?.conflicts || []), ...conflicts], back: [...(s.clash?.back || []), ...back] };
  }

  // ---------- the tab on screen

  // A tab's text, and whether a save of x ({sent, baseHash}) with no answer got there.
  const look = (tab, x) => get(tab, x?.sent?.length ? { base: x.baseHash, sent: x.sent.map(hashText) } : {});

  function leave() {
    const s = cur;
    Object.assign(s, E.leave());
    // Empty lines aren't in the saved text: the tab opens again without them, as after a reload.
    s.blocks = s.blocks.filter((b) => b.type !== "p" || plainOf(b));
    s.text = serializeDoc(s.blocks);
    cur = null;
    left.delete(s.tab);
    if (!(s.gone || s.leaving) || unsaved(s)) left.set(s.tab, s);
    // The longest ago left goes first; never one with words still to save.
    for (const [id, x] of left) { if (left.size <= tabsKept) break; if (!unsaved(x)) left.delete(id); }
  }
  // Show a tab. pre: its text, when it was fetched already. Rejects, and stays where it was, when it can't be had.
  function open(tid, pre = null) {
    return turn(async () => {
      await saveAll();
      let r;
      const x = cur?.tab === tid ? cur : left.get(tid), found = x ? [] : drafts.all().filter((f) => f.tab === tid);
      const asked = x || (found.length ? ask(found[0].d) : null);
      try { r = pre?.tab === tid && !asked?.sent.length ? pre : await look(tid, asked); } catch (e) {
        if (e.status || !left.has(tid)) throw e;
        r = { tab: tid };          // no server: the tab as this page has it
      }
      if (cur?.tab === r.tab) { if (r.hash !== cur.baseHash) bring(cur, r.markdown, r.hash, r); return r; }
      if (cur) leave();          // with the words typed while the other was fetched
      const s = left.get(r.tab);
      if (s) {
        left.delete(s.tab);
        cur = s;
        E.setBlocks(s.blocks, { history: s.history });
        const x = s.clash;
        s.blocks = s.history = s.text = s.clash = null;
        if (x) merged(x.conflicts, x.back);
        if (r.markdown != null && r.hash !== s.baseHash) bring(s, r.markdown, r.hash, r);
      } else {
        cur = { tab: r.tab, baseHash: r.hash, sent: [] };
        E.setBlocks(parseDoc(r.markdown));
        cur.baseMd = E.markdown();
        // Words a save never got through for, before the page was closed.
        for (const f of found) { try { take(f, f === found[0] ? r : await look(tid, ask(f.d))); } catch { continue; } }          // (no answer: it waits for the next visit)
        if (cur.taken) { if (unsaved(cur)) cur.from = { was: cur.baseMd, md: E.markdown() }; else draft(cur, null); }
      }
      if (all().some(unsaved)) schedule();
      return r;
    });
  }
  // Whether a text sent to a tab that is gone, with no answer, had been saved there before it went.
  const arrived = async (tab, x, md) => {
    if (!x.sent.length) return false;
    try { await look(tab, x); return false; } catch (e) { if (!e.status) throw e; return e.data?.had === hashText(md); }
  };
  const ask = (d) => ({ sent: [...(d.sent || []), d.md], baseHash: d.baseHash });
  // A draft's change, onto the tab just opened. r: the server's answer about it; what did get saved isn't put in again.
  function take(f, r) {
    const { d } = f, { sent } = ask(d);
    const got = sent.find((t) => hashText(t) === r.hash) ?? sent.find((t) => hashText(t) === r.had);
    if (got !== d.md) {
      const { blocks, conflicts, back } = merge3(parseDoc(got ?? d.baseMd), E.blocks, parseDoc(d.md));
      E.replaceKeepingCaret(blocks, { own: true });
      // (Here the draft, the other side of this merge, is what this person wrote.)
      if (conflicts.length || back.length) merged(conflicts, back.map((x) => ({ ...x, mine: !x.mine })));
    }
    (cur.taken ||= []).push(f);
    // What the closed page had on its way may still be saved, after this one opened: asked about with the next save, so
    // it isn't taken for somebody else's.
    for (const t of sent) if (t !== got && !cur.sent.includes(t)) cur.sent.push(t);
    if (cur.sent.length > 5) cur.sent.splice(1, cur.sent.length - 5);
  }
  // The tab on screen changed elsewhere: fetch it and merge it in. own (a function of its hash): the person did it.
  // False when it couldn't be read.
  function pull(tab, { own = null } = {}) {
    return turn(async () => {
      if (cur?.tab !== tab) return;
      if (E.composing) { waiting = { own }; return; }
      let r;
      try { r = await look(tab, cur); } catch { return false; }          // the next save finds out
      if (cur?.tab !== tab || r.hash === cur.baseHash) return;
      if (E.composing) { waiting = { own }; return; }
      bring(cur, r.markdown, r.hash, { own: !!own?.(r.hash), had: r.had });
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
          if (!saved && asSaved(f.d.md) !== asSaved(f.d.baseMd)) {
            const tab = await make(f.tab, f.d);
            if (!tab) continue;
            try { await put(tab, f.d.md, hashText("")); } catch { continue; }
          }
          drafts.drop(f);
        }
      });
    },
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
          Object.assign(s, { tab, baseMd: "", baseHash: hashText(""), sent: [] });
          draft(s, draftOf(s, textOf(s)));
          schedule();
        }
      });
    },
  };
}
