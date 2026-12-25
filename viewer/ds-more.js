// OpenRender design systems, what few visits need: what windows that are gone left unsaved in this browser, put back on the
// copy read now (ds-saves.js recover), and the files of what is dropped on the page.

import { parseDoc, serializeDoc } from "./doc-md.js";
import { merge3 } from "./doc-merge.js";
import { mergeJson, wordsIn, isObj } from "./ds-saves.js";

// The files of what was dropped, each with the folders it is in: [{file, dirs}]. files: them, where the browser has no entries.
export async function filesIn(entries, files) {
  if (!entries.length) return files.map((file) => ({ file }));
  const out = [];
  const readDir = (dir) => new Promise((res) => { const r = dir.createReader(); const all = []; const next = () => r.readEntries((es) => { if (!es.length) res(all); else { all.push(...es); next(); } }, () => res(all)); next(); });
  const fileOf = (en) => new Promise((res) => en.file(res, () => res(null)));
  async function walk(en, dirs) {
    if (en.isDirectory) { for (const c of await readDir(en)) await walk(c, [...dirs, en.name]); return; }
    const f = await fileOf(en);
    if (f && !f.name.startsWith(".")) out.push({ file: f, dirs });
  }
  for (const en of entries) await walk(en, []);
  return out;
}

// k: what one window kept, {at, words: [{path, base, mine, clear}], tokens: {base, text}}. copy, words, unsaved, broken: as
// ds-saves.js has them; edit(fn): a change to tokens.json, throws when it can't be made.
// -> {at, stayed: {n}}, n: the values that changed somewhere else since, which stay as they are now; null: nothing to put back.
export function putBack(k, { copy, words, unsaved, broken, edit }) {
  let any = false;
  const stayed = { n: 0 };
  for (const w of Array.isArray(k?.words) ? k.words : []) {
    if (typeof w?.path !== "string" || typeof w.mine !== "string" || typeof w.base !== "string") continue;
    const first = unsaved(w.path) ? words.get(w.path) : null, on = (first ? first.get() : wordsIn(w.path, copy.get(w.path))).trimEnd();
    if (on === w.mine) continue;
    // (two windows left words in one text: these go on top of the first's)
    const mine = first ? serializeDoc(merge3(parseDoc(w.base), parseDoc(w.mine), parseDoc(on)).blocks).trimEnd() : w.mine;
    words.set(w.path, { base: first ? first.base : w.base, get: () => mine, note: true, clear: !!w.clear, sent: [] });
    any = true;
  }
  const t = k?.tokens;
  if (t && typeof t.text === "string" && t.text !== copy.get("tokens.json") && !broken) {
    let was = {}, mine = null;
    try { was = t.base?.trim() ? JSON.parse(t.base) : {}; mine = JSON.parse(t.text); } catch {}
    if (isObj(mine) && isObj(was)) try {
      edit((v) => { stayed.n = 0; const m = mergeJson(was, mine, JSON.parse(JSON.stringify(v)), stayed); for (const key of Object.keys(v)) delete v[key]; Object.assign(v, m); });
      any = true;
    } catch {}
  }
  return any ? { at: Number(k.at) || Date.now(), stayed } : null;
}

// Said once they are saved (back: what putBack gave, the newest last): when they were made, and how many values of them
// somebody changed since.
export function savedNow(back) {
  const at = new Date(back.at(-1).at), n = back.reduce((k, b) => k + b.stayed.n, 0), when = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return `What you changed here ${at.toDateString() === new Date().toDateString() ? "at" : `on ${at.toLocaleDateString([], { weekday: "long" })} at`} ${when} wasn't saved then. It is now${n ? `, except ${n === 1 ? "a value" : `${n} values`} changed since somewhere else, which ${n === 1 ? "stays" : "stay"} as ${n === 1 ? "it is" : "they are"}` : ""}.`;
}
