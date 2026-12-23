// OpenRender: a design system kept in step with the code it came from. The files are read out of the code folder by the
// CLI or the MCP server (lib/ds-from-code.mjs), never by this server: nothing here opens a path somebody sends.
// No dependencies.
//
//   project/design-system.json  source: {name, key, at, files: {path: [hash of what the code gave, hash of what was
//                               saved]}, tokens: the tokens.json the code gave, unread?: what couldn't be read of it}
//       name: the folder's own name, never where it is on the disk; key: a hash that knows the same folder again
//
//   openDsSync({ds}) -> sync(id, {files, source: {name, key}, unread, edits, title}, {author, client})
//       unread paths in the folder that are there and can't be read now. What they gave isn't in files, which must not
//              count as gone: "ask" writes nothing, unless they couldn't be read the last time either
//       edits  what to do where a person and the code both changed the same thing since the last sync:
//              "ask" (the default) writes nothing and says which (409), "mine" keeps the person's, "code" takes the code's
//       -> {wrote, removed, kept: [path], differs: [the tokens kept here that the code has otherwise], took: [what of the person's the code replaced], ...ds.write's answer}
//
// Edits the code didn't touch always stay. tokens.json is put together token by token, so a colour changed here and
// another one changed in the code both come through.

import { contentHash } from "./base.mjs";
import { StoreError } from "./store.mjs";
import { authorPart, checkPath, GENERATED } from "../viewer/ds-compile.js";

const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const asJson = (t) => { try { return JSON.parse(t); } catch { return null; } };
const short = (h) => String(h).slice(0, 16);
const MAX_BASE = 400 << 10;        // a tokens.json bigger than this is compared as a whole
const own = (o, k) => (isObj(o) && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const oneLine = (v, n) => String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

// A thing's hash: text without the parts a save writes itself, so only somebody's edit changes it.
function hashOf(rel, v) {
  if (v == null) return null;
  const text = typeof v === "string" ? v : typeof v.text === "string" ? v.text : null;
  if (text != null) return short(contentHash(Buffer.from(rel === "README.md" ? authorPart(text).trim() : text)));
  return short(contentHash(Buffer.isBuffer(v) ? v : Buffer.from(String(v.base64 || "").replace(/^\s*data:[^,]*;base64,/i, ""), "base64")));
}

// ---------- tokens.json, three ways: what the code gave last time, what is here now, what the code gives now

const nameIn = (list) => ["id", "name", "file", "family"].find((k) => list.length && list.every((x) => isObj(x) && typeof x[k] === "string") && new Set(list.map((x) => x[k])).size === list.length);
// clash: [where] the two changed differently; mine: whose side such a place takes.
export function mergeTokens(base, here, code, mine, clash = [], at = []) {
  if (same(here, code) || same(code, base)) return here;
  if (same(here, base)) return code;
  if (isObj(here) && isObj(code)) {
    const out = {};
    for (const k of new Set([...Object.keys(here), ...Object.keys(code)])) {
      if (k === "__proto__") continue;
      const v = mergeTokens(own(base, k), own(here, k), own(code, k), mine, clash, [...at, k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (Array.isArray(here) && Array.isArray(code)) {
    const all = [here, code, ...(Array.isArray(base) && base.length ? [base] : [])].filter((l) => l.length), key = all.length ? nameIn(all[0]) : null;
    if (key && all.every((l) => nameIn(l) === key)) {
      const by = (l) => new Map((Array.isArray(l) ? l : []).map((x) => [x[key], x])), B = by(base), H = by(here), C = by(code), out = [];
      // in the code's order, with what was added here after it
      for (const k of new Set([...C.keys(), ...H.keys()])) {
        const v = mergeTokens(B.get(k), H.get(k), C.get(k), mine, clash, [...at, k]);
        if (v !== undefined) out.push(v);
      }
      return out;
    }
  }
  clash.push(at.join(" › ") || "everything");
  return mine ? here : code;
}
// The places where two sets of tokens differ, named the way mergeTokens names a clash.
export function differences(a, b, at = [], out = []) {
  if (same(a, b)) return out;
  if (isObj(a) && isObj(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (k !== "__proto__") differences(own(a, k), own(b, k), [...at, k], out);
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    const key = nameIn(a.length ? a : b);
    if (key && (!a.length || nameIn(a) === key) && (!b.length || nameIn(b) === key)) {
      const A = new Map(a.map((x) => [x[key], x])), B = new Map(b.map((x) => [x[key], x]));
      for (const k of new Set([...B.keys(), ...A.keys()])) differences(A.get(k), B.get(k), [...at, k], out);
      return out;
    }
  }
  out.push(at.join(" › ") || "everything");
  return out;
}
// "color › tokens › accent › themes › dark" as a person says it: "colour accent (dark)".
const NOISE = new Set(["tokens", "themes", "groups", "styles", "values", "value", "fonts"]);
const said = (where) => where.split(" › ").filter((w) => !NOISE.has(w)).slice(0, 4).join(" ") || where;

export function openDsSync({ ds }) {
  function sync(id, { files, source, unread = [], edits = "ask", note } = {}, { author, client } = {}) {
    if (!isObj(files) || !Object.keys(files).length) throw new StoreError(400, "files is what the code folder gave: {path: text | {base64}}");
    if (!isObj(source) || !oneLine(source.name, 80) || !/^[0-9a-f]{8,64}$/.test(String(source.key || ""))) throw new StoreError(400, "source is {name: the folder's name, key: a hash of where it is}");
    if (!["ask", "mine", "code"].includes(edits)) throw new StoreError(400, "edits is ask, mine or code");
    const incoming = new Map();
    for (const [raw, v] of Object.entries(files)) {
      const c = checkPath(String(raw));
      if (c.reason) throw new StoreError(400, `${raw}: ${c.reason}`);
      if (GENERATED(c.path) || c.path === "design-system.json" || v == null) continue;
      incoming.set(c.path, v);
    }
    if (!isObj(asJson(ds.readOne(id, "design-system.json").text))) throw new StoreError(409, "design-system.json isn't JSON that can be read, so nothing was written: put it right, or restore an earlier version, then sync again");
    const now = ds.read(id), index = now.index, was = isObj(index.source) && isObj(index.source.files) ? index.source : null;
    if (was && was.key !== source.key && edits === "ask") throw new StoreError(409, `this design system is synced from ${oneLine(was.name, 80) || "another folder"}, not from ${oneLine(source.name, 80)}; say whose changes win (edits: mine or code) to sync it from here from now on`);
    const missing = (Array.isArray(unread) ? unread : []).map((p) => oneLine(p, 300)).filter(Boolean).slice(0, 200), before = Array.isArray(was?.unread) ? was.unread : [];
    const lost = was ? missing.filter((p) => !before.includes(p)) : [];
    if (lost.length && edits === "ask") throw new StoreError(409, `${lost.slice(0, 5).join(", ")}${lost.length > 5 ? ` and ${lost.length - 5} more` : ""} couldn't be read this time, and what came from there would go from the design system, so nothing was written. Make it readable and sync again, or sync with edits "mine" or "code" to go on without it`);
    const fresh = !was && ds.untouched(id);       // just made: what is in it is nobody's work
    const here = new Map(now.files.filter((f) => !GENERATED(f.path) && f.path !== "design-system.json").map((f) => [f.path, f]));
    const bytes = (rel) => { const r = ds.readOne(id, rel); return r.text ?? r.buf; };
    const write = {}, kept = [], took = [], clashes = [], mixed = new Set(), equal = new Set();      // mixed: written, with edits of theirs still in it
    const differs = [];          // the tokens kept as they are here, where the code has something else

    for (const [rel, v] of incoming) {
      const code = hashOf(rel, v), [gave, saved] = own(was?.files, rel) || [], there = here.has(rel), mineNow = there ? hashOf(rel, bytes(rel)) : null;
      if (mineNow === code) { equal.add(rel); continue; }                                              // the same already
      if (fresh || (there && mineNow === saved) || (!there && !saved)) { write[rel] = v; continue; }      // nobody touched it
      if (code === gave) {                                                         // only the person changed it, or took it out
        kept.push(rel);
        if (rel === "tokens.json" && there && typeof v === "string") { try { differs.push(...new Set(differences(JSON.parse(bytes(rel)), JSON.parse(v)).map(said))); } catch {} }
        continue;
      }
      if (rel === "tokens.json" && there && typeof v === "string") {
        let B = null, H = null, C = null;
        try { H = JSON.parse(bytes(rel)); C = JSON.parse(v); B = typeof was?.tokens === "string" ? JSON.parse(was.tokens) : null; } catch {}
        if (H && C && B) {
          const clash = [], out = mergeTokens(B, H, C, edits === "mine", clash);
          clashes.push(...clash.map((c) => `${rel}: ${said(c)}`));
          write[rel] = JSON.stringify(out, null, 2) + "\n";
          if (edits === "code") took.push(...clash.map((c) => `${rel}: ${said(c)}`));
          if (!same(out, C)) { mixed.add(rel); kept.push(rel); differs.push(...new Set(differences(out, C).map(said))); }
          continue;
        }
      }
      // The brand book is the person's once they have written in it.
      if (rel === "README.md" && edits !== "code") { kept.push(rel); continue; }
      clashes.push(rel);
      if (edits === "code") { write[rel] = v; took.push(rel); } else kept.push(rel);
    }
    // What the code doesn't have any more goes too, unless somebody worked on it here.
    for (const [rel, pair] of Object.entries(was?.files || {})) {
      if (incoming.has(rel) || !here.has(rel) || rel === "README.md" || rel === "tokens.json") continue;
      if (hashOf(rel, bytes(rel)) === pair[1]) write[rel] = null; else kept.push(rel);
    }
    if (edits === "ask" && clashes.length) {
      const e = new StoreError(409, `${clashes.slice(0, 12).join("; ")}${clashes.length > 12 ? ` and ${clashes.length - 12} more` : ""} changed both here and in the code since the last sync, so nothing was written. Sync again with edits "mine" to keep what is here in those places, or "code" to take the code's`);
      e.data = { clashes };
      throw e;
    }

    const n = Object.keys(write).length;
    // What of the person's or an agent's goes can be gone back to.
    const r = n ? ds.write(id, write, { author, client, apart: took.length > 0, note: oneLine(note, 200) || `Synced from ${oneLine(source.name, 80)}` }) : { wrote: [], removed: [], skipped: [], drops: now.drops, notes: [] };
    // What is here now, against what the code gave: the next sync knows an edit by it.
    const marks = {}, after = new Set(ds.read(id).files.map((f) => f.path));
    for (const [rel, v] of incoming) {
      const saved = ((rel in write && !mixed.has(rel)) || equal.has(rel)) && after.has(rel) ? hashOf(rel, bytes(rel)) : own(was?.files, rel)?.[1] ?? null;
      marks[rel] = [hashOf(rel, v), saved];
    }
    const tokens = incoming.get("tokens.json");
    const idx = { ...asJson(ds.readOne(id, "design-system.json").text), source: { name: oneLine(source.name, 80), key: String(source.key), at: new Date().toISOString(), files: marks, ...(missing.length ? { unread: missing } : {}), ...(typeof tokens === "string" && tokens.length < MAX_BASE ? { tokens } : {}) } };
    // As it was the last time: nothing to write.
    const bare = ({ at, ...s } = {}) => s;
    if (!n && was && same(bare(was), bare(idx.source))) return { ...r, title: now.title, seq: now.seq, version: now.version, kept, differs, took, unchanged: true };
    const last = ds.write(id, { "design-system.json": JSON.stringify(idx, null, 2) + "\n" }, { author, client, note: oneLine(note, 200) || `Synced from ${oneLine(source.name, 80)}` });
    return { ...r, title: now.title, seq: last.seq, version: last.version, kept, differs, took, unchanged: !n };
  }
  return { sync };
}

// The mark without what only a sync reads: {name, at} or null.
export const syncedFrom = (index) => (isObj(index?.source) && typeof index.source.name === "string" && index.source.name ? { name: oneLine(index.source.name, 80), at: typeof index.source.at === "string" ? index.source.at : null } : null);
