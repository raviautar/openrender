// OpenRender design systems: what the person changed on the page and what of it is saved. No DOM: the server and what to
// say come in as options, so the tests run it in Node.
//
// An edit to tokens.json is kept as a function and made again on the newest copy each time it is saved, so what
// somebody else wrote meanwhile stays. Words (the brand book, a section, a component's or a set's notes) go onto the
// newest text block by block. What couldn't be saved stays here and is tried again until it goes through. Everything
// that reads or writes takes its turn, one after the other, so an older answer never replaces a newer one.

import { authorPart } from "./ds-compile.js";
import { parseDoc, serializeDoc, hashText } from "./doc-md.js";
import { merge3 } from "./doc-merge.js";

const TOKENS = "tokens.json";
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
// The same value. An object's keys in another order are the same: one taken out and put back stands last.
export const same = (x, y) => x === y || (Array.isArray(x) && Array.isArray(y)
  ? x.length === y.length && x.every((v, i) => same(v, y[i]))
  : !!isObj(x) && !!isObj(y) && [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => same(x[k], y[k])));
const clone = (v) => JSON.parse(JSON.stringify(v));
const trim = (s) => s.replace(/\s+$/, "");
const jsonText = (v) => JSON.stringify(v, null, 2) + "\n";
const asSaved = (md) => trim(serializeDoc(parseDoc(md)));
// The README's generated sections aren't the person's words.
const wordsIn = (path, text) => (path === "README.md" ? authorPart(text || "") : text || "");

// Two readings of one system say the same. (Times aren't compared: the hosted site may have the files from another
// server. Every save writes its time into design-system.json.)
export function sameSystem(a, b) {
  if (!a || !b || a.files.length !== b.files.length) return false;
  const was = new Map(a.files.map((f) => [f.path, f]));
  return b.files.every((f) => { const w = was.get(f.path); return !!w && w.size === f.size && w.text === f.text; });
}

// Three-way, for tokens.json: what mine changed from base, made on theirs; where both changed the same value, mine, or
// with both ({n}) theirs, counted there (a copy put back a day later never goes over what changed since).
export function mergeJson(b, m, t, both = null) {
  if (same(m, b)) return t;
  if (same(t, b)) return m;
  // a list of named things (colours, steps): one by one, by name; what mine added comes after the one it follows there, and
  // after theirs when nothing of the list comes after it
  const keyOf = (x) => x.id ?? x.name;
  const named = (a) => Array.isArray(a) && a.every((x) => isObj(x) && (typeof x.id === "string" || typeof x.name === "string"));
  if (named(b) && named(m) && named(t)) {
    const was = new Map(b.map((x) => [keyOf(x), x])), mine = new Map(m.map((x) => [keyOf(x), x])), out = [];
    for (const x of t) {
      const k = keyOf(x);
      if (was.has(k) && !mine.has(k)) { if (!same(was.get(k), x)) { out.push(x); if (both) both.n++; } continue; }    // mine took it out
      out.push(mine.has(k) ? mergeJson(was.get(k), mine.get(k), x, both) : x);
    }
    const there = new Set(t.map(keyOf)), lastOld = m.findLastIndex((x) => was.has(keyOf(x)));
    m.forEach((x, i) => {
      const k = keyOf(x);
      if (there.has(k)) return;
      if (was.has(k)) { if (both && !same(was.get(k), x)) both.n++; return; }          // theirs took it out
      const at = i < lastOld ? (i ? out.findIndex((y) => keyOf(y) === keyOf(m[i - 1])) + 1 : 0) : -1;
      if (at > 0 || (at === 0 && i === 0)) out.splice(at, 0, x); else out.push(x);
    });
    return out;
  }
  if (isObj(b) && isObj(m) && isObj(t)) {
    const out = {};
    for (const k of new Set([...Object.keys(t), ...Object.keys(m)])) { const v = mergeJson(b[k], m[k], t[k], both); if (v !== undefined) out[k] = v; }
    return out;
  }
  if (both) { both.n++; return t; }
  return m;
}

// Is a tokens.json that was sent in the one there now: that very text, or all it changed, under what somebody wrote since?
function isIn({ base, text }, now) {
  if (text === now) return true;
  try { const v = JSON.parse(now); return same(mergeJson(base?.trim() ? JSON.parse(base) : {}, JSON.parse(text), v), v); } catch { return false; }
}

// read() -> the system as GET ds answers it; write(files, {bases, leaving}) -> POST ds/files; fresh(data): a newer
// copy was read; failed(e): something isn't saved; over(): all of it is, after that; dropped(e): an edit that can't be made any more; merged(path):
// both changed the same words, and both are there now. keep: {get(), set(v)}, where a copy of what isn't saved yet is
// kept (this browser's storage), so a closed tab, a crash or a server that is gone loses nothing: recover() on the next
// visit saves it, made on what is there by then.
export function createSaves({ read, write, fresh = () => {}, failed = () => {}, over = () => {}, dropped = () => {}, merged = () => {}, keep = null, delay = { edits: 350, words: 700 }, retries = [2000, 4000, 8000, 15000, 30000, 60000] }) {
  let data = null, copy = new Map();          // the newest reading, and its texts (null: a file without one)
  let edits = [], tokens = {}, broken = null; // tokens: the copy's tokens.json with the edits made on it
  let lost = [];                              // each tokens.json sent with no answer: {base, text, edits}, base: what it was made on
  const words = new Map();                    // path -> {base: the text these words started from, get, note, clear, sent}
                                              // sent: the last text saved and those nobody answered for, [{text, mine: the
                                              // words in it}]; one list for what is typed on while a save is under way
  let checks = false;                         // the server checks bases
  let saving = null, again = false, tries = 0, error = "", said = 0, byItself = false, leaving = false;
  let kept = false, tokensBase = null;        // a copy is kept; tokens.json as the first edit not saved found it

  let last = Promise.resolve();
  const turn = (fn) => { const p = last.then(fn); last = p.catch(() => {}); return p; };

  const mineOf = (w) => trim(w.get());
  const unsaved = (path) => { const w = words.get(path); return !!w && mineOf(w) !== w.base; };
  const dirty = () => edits.length > 0 || [...words.keys()].some(unsaved);
  // The copy kept: the words not saved, each with what they started from, and tokens.json with the edits on it.
  function keepNow() {
    if (!keep) return;
    if (!dirty()) { if (kept) { kept = false; tokensBase = null; try { keep.set(null); } catch {} } return; }
    kept = true;
    const ws = [...words].filter(([p]) => unsaved(p)).map(([path, w]) => ({ path, base: w.base, mine: mineOf(w), clear: !!w.clear }));
    try { keep.set({ at: Date.now(), words: ws, tokens: edits.length ? { base: tokensBase ?? copy.get(TOKENS) ?? "", text: jsonText(tokens) } : null }); } catch {}
  }

  // ---------- the copy

  function parse(path) {
    const t = copy.get(path);
    if (!t?.trim()) return {};
    let v;
    try { v = JSON.parse(t); } catch { v = null; }
    if (!isObj(v)) throw new Error(`${path} can't be read as it is now, and a save would replace it. Ask your agent to fix it.`);
    return v;
  }
  function take(d) {
    data = d;
    copy = new Map(d.files.map((f) => [f.path, f.text ?? null]));
    const there = lost.findLast((l) => isIn(l, copy.get(TOKENS)));      // (one of them may have arrived, not only the last)
    if (there) edits = edits.filter((e) => !there.edits.includes(e));
    lost = [];
    remake();
  }
  function remake() {
    broken = null;
    try { tokens = parse(TOKENS); } catch (e) { broken = e; tokens = {}; return; }
    edits = edits.filter((fn) => { try { fn(tokens); return true; } catch (e) { dropped(e); return false; } });
  }
  async function look() { const d = await read(); take(d); fresh(d); }
  const baseOf = (path) => (!copy.has(path) ? "none" : copy.get(path) == null ? undefined : hashText(copy.get(path)));

  // Builds a write on the newest copy and sends it; when that isn't the newest after all (409), builds it again.
  async function send(build) {
    for (let k = 1; ; k++) {
      if (k > 1 || !(checks || leaving)) await look();
      const { files, on = [], lostAs = null } = build();
      if (!files) return null;
      try {
        const r = await write(files, { bases: Object.fromEntries(on.map((p) => [p, baseOf(p)]).filter(([, b]) => b)), leaving });
        checks = !!r?.hashes;
        for (const p of on) if (files[p] === null) copy.delete(p); else copy.set(p, files[p]);
        return r;
      } catch (e) {
        if (e.status === 409 && k < 5) continue;
        if (!e.status && lostAs) lost.push(lostAs);      // no answer: it may have been saved all the same
        throw e;
      }
    }
  }

  // ---------- saving

  const timers = {};
  function later(what, ms) { clearTimeout(timers[what]); timers[what] = setTimeout(() => { byItself = what === "retry"; save(); }, ms); }
  // Saves what there is; true when nothing is left. What is changed while a save is under way goes with the next.
  function save() {
    for (const k of Object.keys(timers)) clearTimeout(timers[k]);
    if (saving) { again = true; return saving; }
    return saving = turn(async () => {
      let ok = true;
      try { do { again = false; ok = await saveAll(); } while (again && ok); } finally { saving = null; leaving = byItself = false; }
      if (!edits.length) tokensBase = null;
      if (ok || kept) keepNow();
      return ok;
    });
  }
  async function saveAll() {
    let bad = null, wrote = false;
    const one = async (fn) => { try { if (await fn()) wrote = true; } catch (e) { bad ||= e; } };
    if (edits.length) await one(saveEdits);
    for (const path of [...words.keys()]) if (unsaved(path)) await one(() => saveWords(path));
    if (wrote) await look().catch(() => {});          // with what the server makes of it
    if (bad) {
      keepNow();
      // said once, not at every try; again when the person changed something since
      if (bad.message !== error || (!byItself && Date.now() - said > 15000)) { said = Date.now(); failed(bad); }
      error = bad.message || "error";
      later("retry", retries[Math.min(tries++, retries.length - 1)]);
    } else { const was = error; error = ""; tries = 0; if (was) over(); }
    return !bad;
  }
  async function saveEdits() {
    let sent = [];
    const r = await send(() => {
      if (broken) throw broken;
      sent = [...edits];
      const text = jsonText(tokens);
      return !sent.length || text === copy.get(TOKENS) ? {} : { files: { [TOKENS]: text }, on: [TOKENS], lostAs: { base: copy.get(TOKENS), text, edits: sent } };
    });
    edits = edits.filter((e) => !sent.includes(e));
    return r;
  }
  async function saveWords(path) {
    const w = words.get(path);
    let mine = null, both = false, sent = null;
    const r = await send(() => {
      mine = mineOf(w);
      const there = copy.get(path) != null, theirs = trim(wordsIn(path, copy.get(path)));
      // one of them is there: those are the person's own words, not somebody else's
      const own = there && w.sent.findLast((s) => s.text === theirs);
      if (own) w.base = own.mine;
      let text = mine;
      both = false;
      if (there && theirs !== w.base && asSaved(theirs) !== asSaved(w.base)) {
        const m = merge3(parseDoc(w.base), parseDoc(mine), parseDoc(theirs));
        text = trim(serializeDoc(m.blocks));
        both = m.conflicts.length > 0;
      }
      if (there ? text === theirs : !text && w.clear) return {};
      sent = { text, mine };
      return { files: { [path]: !text && w.clear ? null : text + "\n" }, on: [path] };
    }).catch((e) => { if (!e.status && sent) { w.sent.push(sent); w.sent.splice(0, w.sent.length - 20); } throw e; });
    w.base = mine;
    if (sent) w.sent.splice(0, w.sent.length, sent);
    if (w.note && words.get(path) === w && !unsaved(path)) words.delete(path);
    if (both) merged(path);
    return r;
  }

  return {
    turn, take, save,
    // tokens.json with every edit on it; why it can't be read, when it can't
    get tokens() { return tokens; }, get broken() { return broken; },
    get dirty() { return dirty(); },
    unsaved,
    // An edit: fn changes the object it is given, or throws before it has. Shows at once, saved a moment later.
    edit(fn, { now = false } = {}) {
      if (broken) throw broken;
      const next = clone(tokens);
      fn(next);
      tokens = next;
      if (!edits.length) tokensBase = copy.get(TOKENS) ?? "";
      edits.push(fn);
      if (kept) keepNow();
      later("edits", now ? 0 : delay.edits);
      return tokens;
    },
    // An editor shows a file's words; get() is its text. With words that aren't saved yet (mine), it goes on with them.
    open(path, get) { const w = words.get(path); if (unsaved(path)) w.get = get; else words.set(path, { base: trim(get()), get, sent: [] }); },
    mine: (path) => (unsaved(path) ? mineOf(words.get(path)) : null),
    typed() { if (kept) keepNow(); later("words", delay.words); },
    // The file says something else by now than the editor that shows it, which has nothing to save.
    moved: (path) => !words.has(path) || (!unsaved(path) && asSaved(wordsIn(path, copy.get(path))) !== asSaved(words.get(path).base)),
    // A note's whole text, written over base. True once it is saved; else it is kept and tried again.
    async put(path, base, text, { clear = false } = {}) {
      const w = words.get(path);
      words.set(path, { base: unsaved(path) ? w.base : trim(base), get: () => text, note: true, clear, sent: w?.sent || [] });
      await save();
      return !unsaved(path);
    },
    get notes() { return [...words].filter(([p, w]) => w.note && unsaved(p)).map(([p, w]) => [p, w.get()]); },
    // One action, saved right away or not at all: files as they are, and json: {path: fn} made on the newest copy.
    act({ files = {}, json = {} }) {
      return turn(async () => {
        const r = await send(() => {
          const out = { ...files };
          for (const [p, fn] of Object.entries(json)) { const v = parse(p); fn(v); out[p] = jsonText(v); }
          return { files: out, on: Object.keys(json) };
        });
        for (const [p, v] of Object.entries(files)) if (v === null) words.delete(p);
        await look().catch(() => {});
        return r;
      });
    },
    refresh: () => turn(look),
    // Reads again and shows it only when something else is there and nothing here waits to be saved: then it wasn't looked
    // at (false).
    refreshIfChanged: () => turn(async () => {
      if (dirty()) return false;
      const d = await read();
      if (dirty()) return false;
      if (sameSystem(data, d)) return true;
      take(d);
      fresh(d);
      return true;
    }),
    // Back online, or back on the page: what couldn't be saved is tried now.
    retry() { if (error) { tries = 0; save(); } },
    // The page is being left: what isn't saved goes out at once, without reading first.
    leave() { if (dirty()) { keepNow(); leaving = true; save(); } },
    // What a visit before left unsaved (keep), put back on this copy and saved: {at, stayed()} when there was some, else
    // null. Words go on the newest text block by block; tokens.json gets what they changed, value by value, except a value
    // changed since somewhere else too: that stays (stayed() says how many, once saved).
    recover() {
      let k = null;
      try { k = keep?.get(); } catch {}
      if (!k || typeof k !== "object") return null;
      let any = false;
      const stayed = { n: 0 };      // his values that changed somewhere else since: those stay as they are now
      for (const w of Array.isArray(k.words) ? k.words : []) {
        if (typeof w?.path !== "string" || typeof w.mine !== "string" || typeof w.base !== "string" || unsaved(w.path)) continue;
        if (trim(wordsIn(w.path, copy.get(w.path))) === w.mine) continue;
        words.set(w.path, { base: w.base, get: () => w.mine, note: true, clear: !!w.clear, sent: [] });
        any = true;
      }
      const t = k.tokens;
      if (t && typeof t.text === "string" && t.text !== copy.get(TOKENS) && !broken) {
        let was = {}, mine = null;
        try { was = t.base?.trim() ? JSON.parse(t.base) : {}; mine = JSON.parse(t.text); } catch {}
        if (isObj(mine) && isObj(was)) {
          const fn = (v) => { stayed.n = 0; const m = mergeJson(was, mine, clone(v), stayed); for (const key of Object.keys(v)) delete v[key]; Object.assign(v, m); };
          try { const next = clone(tokens); fn(next); tokens = next; edits.push(fn); tokensBase = copy.get(TOKENS) ?? ""; any = true; } catch {}
        }
      }
      if (!any) { kept = true; keepNow(); return null; }
      kept = true;
      return { at: Number(k.at) || Date.now(), stayed: () => stayed.n };
    },
  };
}
