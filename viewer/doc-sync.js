// OpenRender docs: the open tab, the tabs opened before it, and their saves. No DOM of its own: the editor, the server
// and what to say come in as options, so the tests run it in Node.
//
// Everything that reads or writes a tab takes its turn, one after the other, so an answer never lands on another text
// than the one it was asked for. A tab left keeps its words (saved or not) and its Undo while the page is open; a save
// that fails is tried again until it goes through, also for a tab no longer on screen.

import { parseDoc, serializeDoc, hashText, plainOf } from "./doc-md.js";
import { merge3 } from "./doc-merge.js";

// A tab: {tab, baseMd: the editor's text when it last was the server's, baseHash, lost: a text sent with no answer}, and
// while another is shown {blocks, history, text}.
export function createSync({
  E, withIds, get, put, status = () => {}, failed = () => {}, merged = () => {}, gone = () => {},
  drafts = { get: () => null, set() {} }, delay = 600, retries = [2000, 4000, 8000, 15000, 30000, 60000], tabsKept = 20,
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

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(save, delay);
    if (!error) status("Saving…");
  }
  let saving = null, again = false, held = false;
  // Saves every tab with unsaved words; true when none is left. Words typed while a save is under way go with the next.
  function save() {
    clearTimeout(timer);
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
    for (const s of all()) if (s.drafted && !unsaved(s)) draft(s, null);
    held = false;
    for (const s of list) { const e = await saveOne(s); if (e) { ok = false; bad ||= e; } }
    if (bad) {
      status("Not saved");
      if (bad.message !== error) failed(bad);          // said once, not at every try
      error = bad.message || "error";
      clearTimeout(timer);
      timer = setTimeout(save, retries[Math.min(tries++, retries.length - 1)]);
    } else { error = ""; tries = 0; status(held ? "Saving…" : list.length ? "Saved" : ""); }
    return ok;
  }
  function draft(s, d) { s.drafted = !!d; drafts.set(s.tab, d); }
  // Null once it is saved, else what went wrong.
  async function saveOne(s) {
    for (let n = 0; n < 50; n++) {
      const md = textOf(s);
      if (md === s.baseMd) return null;
      try {
        const r = await put(s.tab, md, s.baseHash);
        s.baseMd = md; s.baseHash = r.hash; s.lost = null;
        draft(s, null);
        return null;
      } catch (e) {
        if (e.status === 409 && e.data?.markdown != null) {
          // Letters being composed would break off: it goes on once they are done (composed).
          if (s === cur && E.composing) { waiting ||= {}; held = true; return null; }
          bring(s, e.data.markdown, e.data.hash);
          continue;
        }
        if (!e.status) s.lost = md;          // no answer: it may have been saved all the same
        draft(s, { md, baseMd: s.baseMd, baseHash: s.baseHash });
        if (e.status === 404) gone(s.tab);
        return e;
      }
    }
    return new Error("the text keeps changing");
  }

  // Their text onto ours: blocks only we changed stay ours, blocks only they changed become theirs, a block both
  // changed gets both sides' words. own: the person made it themselves, elsewhere on the page.
  function bring(s, md, hash, own = false) {
    const mine = textOf(s) !== s.baseMd;
    // My own last save, whose answer never came: nothing new. With more of theirs on it, it is where theirs starts.
    if (s.lost != null) {
      const has = new Set(md.split("\n")), was = new Set(s.baseMd.split("\n")), added = s.lost.split("\n").filter((l) => !was.has(l));
      if (hashText(s.lost) === hash || (added.length && added.every((l) => has.has(l)))) s.baseMd = asSaved(s.lost);
      s.lost = null;
      if (s.baseMd === asSaved(md)) { s.baseHash = hash; return; }
    }
    const { blocks, conflicts } = merge3(parseDoc(s.baseMd), s === cur ? E.blocks : s.blocks, parseDoc(md));
    if (s === cur) E.replaceKeepingCaret(blocks, { own });
    else {
      const was = s.history.capture(s.blocks);
      s.blocks = withIds(blocks);
      s.history.absorb(was, s.history.capture(s.blocks));
      s.text = serializeDoc(s.blocks);
    }
    s.baseMd = mine ? asSaved(md) : textOf(s);
    s.baseHash = hash;
    if (s === cur) merged(conflicts);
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
    if (!(s.gone || s.leaving) || unsaved(s)) left.set(s.tab, s);
    // The longest ago left goes first; never one with words still to save.
    for (const [id, x] of left) { if (left.size <= tabsKept) break; if (!unsaved(x)) left.delete(id); }
  }
  // Show a tab. pre: its text, when it was fetched already. Rejects, and stays where it was, when it can't be had.
  function open(tid, pre = null) {
    return turn(async () => {
      await saveAll();
      let r;
      try { r = pre?.tab === tid ? pre : await get(tid); } catch (e) {
        if (e.status || !left.has(tid)) throw e;
        r = { tab: tid };          // no server: the tab as this page has it
      }
      if (cur?.tab === r.tab) { if (r.hash !== cur.baseHash) bring(cur, r.markdown, r.hash); return r; }
      if (cur) leave();          // with the words typed while the other was fetched
      const s = left.get(r.tab);
      if (s) {
        left.delete(s.tab);
        cur = s;
        E.setBlocks(s.blocks, { history: s.history });
        s.blocks = s.history = s.text = null;
        if (r.markdown != null && r.hash !== s.baseHash) bring(s, r.markdown, r.hash);
      } else {
        const d = drafts.get(r.tab);
        cur = { tab: r.tab, baseHash: r.hash, lost: null };
        E.setBlocks(parseDoc(d ? d.baseMd : r.markdown));
        cur.baseMd = E.markdown();
        if (d) {
          // Words a save never got through for, before the page was closed.
          E.replaceKeepingCaret(merge3(parseDoc(d.baseMd), E.blocks, parseDoc(d.md)).blocks, { own: true });
          cur.baseHash = d.baseHash; cur.lost = d.md;
          if (r.hash !== d.baseHash) bring(cur, r.markdown, r.hash);
          draft(cur, unsaved(cur) ? d : null);
        }
      }
      if (all().some(unsaved)) schedule();
      return r;
    });
  }
  // The tab on screen changed elsewhere: fetch it and merge it in. own (a function of its hash): the person did it.
  function pull(tab, { own = null } = {}) {
    return turn(async () => {
      if (cur?.tab !== tab) return;
      if (E.composing) { waiting = { own }; return; }
      let r;
      try { r = await get(tab); } catch { return; }          // the next save finds out
      if (cur?.tab !== tab || r.hash === cur.baseHash) return;
      if (E.composing) { waiting = { own }; return; }
      bring(cur, r.markdown, r.hash, !!own?.(r.hash));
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
    // The person deletes a tab: its words go with it. (false: it wasn't deleted after all.)
    deleting(tab, yes = true) { for (const s of all()) if (s.tab === tab) s.leaving = yes; },
    // The doc's tabs are these now. A tab gone with words in it nobody saved goes on as a new one, made by make(id).
    keepTabs(ids, make) {
      return turn(async () => {
        for (const s of all()) {
          if (ids.includes(s.tab)) continue;
          s.gone = !unsaved(s);
          if (s.gone) { left.delete(s.tab); drafts.set(s.tab, null); continue; }
          const was = s.tab, tab = await make(was);
          if (!tab) continue;
          drafts.set(was, null);
          if (left.delete(was)) left.set(tab, s);
          Object.assign(s, { tab, baseMd: "", baseHash: hashText(""), lost: null });
          schedule();
        }
      });
    },
  };
}
