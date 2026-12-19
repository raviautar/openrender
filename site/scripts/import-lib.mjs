// Copying a laptop OpenRender's renders into one person's account on the hosted site: what site/scripts/import-local.mjs does,
// over a Supabase client it is handed. The laptop's folder is only read.
//
//   readLaptop({data, canvases?, trash?}) -> {renders, left, apart}
//     renders: [{id, kind, title, deletedAt, pulled, activity, open()}], their files read one render at a time by
//              open() -> {..., pinned, createdAt, updatedAt, openedAt, files, hash, notes}
//              files: rel -> bytes; hash: of all that is copied, opening it aside; notes: what of it doesn't come along
//     left:    [{id, kind, why, title?, deletedAt?}]     renders that can't come
//     apart:   [why]                                     what belongs to no one render and stays
//   importRenders({supabase, owner, laptop, state, copy?, over?, stop?, say?, save?}) -> {done, stopped, check?}
//     copy: false only looks. supabase: the service key's client, or null to look without the site.
//     state: {renders: {id: {rev, hash, pinned, deletedAt, later?}}}, each render as the last run left it on the site, so this run
//            can tell what somebody changed there since. Kept by save(state) after every render, so a run goes on where
//            the last one ended. over: ids to write anyway.
//     done:  [{id, kind, title, deletedAt, what, why?, notes, files, bytes}]
//            what: new, update, same (there already), left, failed
//     check: what is on the site afterwards, against the laptop: {same, left, wrong: [{id, kind, why}], more}
//
// A why says what and how many, never a title, a file's name or other words of the person's.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { BUCKET, KINDS, ROW, blobPaths, isText, jsonbSize, safePath } from "../lib/supabase/host.mjs";
import { TRASH_DAYS } from "../lib/trash-days.mjs";

class Told extends Error {}   // words of this file's own

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const AT_ONCE = 8, TRIES = 3, IN_A_ROW = 3;
const sha = (v) => crypto.createHash("sha256").update(v).digest("hex");
const iso = (v) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
const mb = (n) => `${Math.max(1, Math.round(n / 1048576))} MB`;
const many = (n, one, more = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : more}`;
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
const listDir = (dir) => { try { return fs.readdirSync(dir).sort(); } catch { return []; } };

// ---------- the laptop

// Every file under dir, and how many couldn't come: links, names the site can't keep, files that can't be read.
function readFiles(dir) {
  const files = new Map(), no = { links: 0, names: 0, unread: 0, saved: 0 };
  const walk = (d, pre) => {
    let list;
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { no.unread++; return; }
    for (const e of list) {
      if (e.name.startsWith(".oa-tmp-")) continue;
      const rel = pre ? `${pre}/${e.name}` : e.name, at = path.join(d, e.name);
      if (e.isSymbolicLink()) no.links++;
      else if (rel.startsWith(".runtime/") && e.isFile()) no.saved++;
      else if (e.isDirectory()) walk(at, rel);
      else if (!e.isFile()) continue;
      else if (!safePath(rel)) no.names++;
      else try { files.set(rel, fs.readFileSync(at)); } catch { no.unread++; }
    }
  };
  walk(dir, "");
  return { files, no };
}

const SAVED = "what it saved between visits: the site has no place for that yet";
function notesOf({ files, no }, meta) {
  const out = [];
  if (no.saved) out.push(SAVED);
  if (no.links) out.push(`${many(no.links, "link")} to a file elsewhere on the computer`);
  if (no.names) out.push(`${many(no.names, "file")} with a name the site can't keep`);
  if (no.unread) out.push(`${many(no.unread, "file")} that can't be read`);
  if (meta.folder) out.push("the folder it is in: the site has no folders yet");
  if (meta.archivedAt) out.push("that it is archived: the site has no archive yet, so it shows among the others");
  if (String(meta.title || "").length > 300) out.push("the end of its title: the site keeps 300 characters");
  if (meta.type === "data" && [...files].some(([rel, buf]) => rel.endsWith(".json") && /"kind"\s*:\s*"sqlite"/.test(buf.toString()))) out.push("the database file on the computer that some of its numbers come from");
  return out;
}

// What opening a render changes is no change to it.
const still = (rel, buf) => {
  if (rel !== "artifact.json") return buf;
  try { const { openedAt, ...m } = JSON.parse(buf.toString()); return JSON.stringify(Object.entries(m).sort(([a], [b]) => (a < b ? -1 : 1))); } catch { return buf; }
};
const hashes = (files) => new Map([...files].map(([rel, buf]) => [rel, sha(still(rel, buf))]));
const hashAll = (r, each) => sha(JSON.stringify([r.kind, r.title, r.pinned, r.deletedAt, [...each].sort(([a], [b]) => (a < b ? -1 : 1))]));

const metaOf = (dir) => { const m = readJson(path.join(dir, "artifact.json")); return m && typeof m === "object" && !Array.isArray(m) ? m : null; };
const kindOf = (meta) => (/^[a-z-]{1,30}$/.test(meta?.type || "") ? meta.type : "unknown");
const whole = (r) => ({ ...r, hash: hashAll(r, hashes(r.files)) });
const CHANGED = "it changed on the computer while it was being read: run this again";

function render(dir, id, deletedAt = null) {
  const meta = metaOf(dir), title = String(meta?.title || "").slice(0, 300);
  const no = (why) => ({ left: { id, kind: kindOf(meta), title, deletedAt, why } });
  if (!meta) return no("its artifact.json can't be read");
  if (meta.type === "code") return no(`code renders aren't on the site yet${listDir(path.join(dir, ".runtime", "storage")).length ? `, nor ${SAVED}` : ""}`);
  if (!KINDS.includes(meta.type)) return no("the site doesn't know this kind");
  const open = () => {
    const got = readFiles(dir), now = metaOf(dir);
    if (now?.type !== meta.type) throw new Told(CHANGED);
    return whole({
      id, kind: now.type, title: String(now.title || "").slice(0, 300), pinned: !!now.pinned, deletedAt, files: got.files, notes: notesOf(got, now),
      createdAt: iso(now.createdAt), updatedAt: iso(now.updatedAt), openedAt: iso(now.openedAt),
    });
  };
  return { one: { id, kind: meta.type, title, deletedAt, pulled: false, open } };
}

// A pulled design (canvases/<name>): the person's own design on the site. Where it came from stays in artifact.json as
// origin, like a duplicate of it would on the laptop.
function pulled(dir, id, overlay) {
  const has = () => ["project/canvas.json", "canvas.json"].some((f) => fs.existsSync(path.join(dir, f)));
  const source = () => readJson(path.join(dir, "source.json")) || {};
  const title = String(source().title || id).slice(0, 300);
  if (!has()) return { left: { id, kind: "pulled design", title, why: "there is no design in its folder" } };
  const open = () => {
    const got = readFiles(dir), src = source(), ov = readJson(path.join(overlay, `${id}.json`)) || {}, at = iso(src.pulledAt);
    if (!has()) throw new Told(CHANGED);
    got.files.delete("source.json");
    const meta = { id, type: "design", title: String(src.title || id).slice(0, 300), createdAt: at, updatedAt: at, openedAt: iso(ov.openedAt), pinned: !!ov.pinned, origin: { pulledFrom: src.url || null, version: src.version || null, pulledAt: at } };
    got.files.set("artifact.json", Buffer.from(`${JSON.stringify(meta, null, 2)}\n`));
    const notes = notesOf(got, { ...ov, title: src.title }), threads = readJson(path.join(overlay, id, "comments.json"))?.threads;
    if (fs.existsSync(path.join(overlay, id, "comments.json"))) notes.push(`its comments${Array.isArray(threads) ? ` (${many(threads.length, "thread")})` : ""}: on the computer they are kept beside a pulled design, not in it`);
    return whole({ id, kind: "design", title: meta.title, pinned: meta.pinned, deletedAt: null, files: got.files, notes, createdAt: at, updatedAt: at, openedAt: meta.openedAt });
  };
  return { one: { id, kind: "design", title, deletedAt: null, pulled: true, open } };
}

export function readLaptop({ data, canvases = null, trash = true, now = Date.now() }) {
  const renders = [], left = [], taken = new Set();
  const add = (r) => { if (r.left) left.push(r.left); else renders.push(r.one); };
  const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
  const badId = (kind) => left.push({ id: null, kind, why: "the name of its folder isn't an id the site can keep" });
  if (!isDir(data)) throw new Error("there is no such data folder");
  const live = path.join(data, "artifacts"), overlay = path.join(data, "overlay"), bin = path.join(data, "trash");
  for (const id of listDir(live)) {
    if (id.startsWith(".") || !isDir(path.join(live, id))) continue;
    if (!ID.test(id)) { badId("unknown"); continue; }
    taken.add(id);
    add(render(path.join(live, id), id));
  }
  for (const id of canvases ? listDir(canvases) : []) {
    if (id.startsWith(".") || !isDir(path.join(canvases, id))) continue;
    if (!ID.test(id)) { badId("pulled design"); continue; }
    if (taken.has(id)) { left.push({ id, kind: "pulled design", why: "a render of the person's own has the same id" }); continue; }
    taken.add(id);
    add(pulled(path.join(canvases, id), id, overlay));
  }
  const apart = [], gone = [];
  for (const name of listDir(bin)) {
    const m = /^(.+)-(\d{10,})$/.exec(name);
    if (name.startsWith(".") || !isDir(path.join(bin, name))) continue;
    if (m && ID.test(m[1])) gone.push([name, m[1], Number(m[2])]); else badId("unknown");
  }
  if (!trash && gone.length) apart.push(`the trash (${many(gone.length, "render")}), as asked`);
  // The one deleted last first, so an id deleted twice keeps its last copy.
  if (trash) for (const [name, id, ms] of gone.sort((a, b) => b[2] - a[2])) {
    const dir = path.join(bin, name), deletedAt = new Date(ms).toISOString(), meta = metaOf(dir);
    const no = (why) => left.push({ id, kind: kindOf(meta), title: String(meta?.title || ""), why, deletedAt });
    if (taken.has(id)) no("an older deleted copy of a render that comes along");
    else if (now - ms > TRASH_DAYS * 86400000) no(`deleted more than ${TRASH_DAYS} days ago: the site would clear it at once`);
    else { taken.add(id); add(render(dir, id, deletedAt)); }
  }
  const folders = readJson(path.join(data, "folders.json"))?.folders;
  if (Array.isArray(folders) && folders.length) apart.push(`${many(folders.length, "folder")}: the site has none yet`);
  if (readJson(path.join(data, "defaults.json"))?.designSystem) apart.push("the design system new designs start on: choose it again on the site");
  if (listDir(path.join(data, "runtime")).length) apart.push("what renders were allowed to use on this computer (Claude, tool servers)");
  const known = new Set(["artifacts", "overlay", "trash", "activity", "cache", "runtime", "folders.json", "defaults.json"]);
  const other = listDir(data).filter((n) => !known.has(n) && !n.startsWith("."));
  if (other.length) apart.push(`${many(other.length, "thing")} in the data folder that this script doesn't know`);
  if (!canvases) apart.push("pulled designs, if there are any: their folder wasn't named (--canvases)");
  for (const r of renders) r.activity = readJson(path.join(data, "activity", `${r.id}.json`));
  return { renders, left, apart };
}

// ---------- one render as a row

// Where each file goes, as the site itself puts them (host.mjs pack): text in the row, the rest in the bucket, and old
// versions there too once there is much of them. was: the row's blobs now, null when there is no row.
// A new render's files go under their paths. A row that is there may be open on the site right now, so what is new to it
// gets a name nobody else writes to, and goes under its path too once the row says so (later).
function place(r, owner, was = null) {
  const files = {}, blobs = {}, first = [], later = [], history = [], keys = new Map();
  let aside = 0;
  const store = (rel, buf, h) => {
    const old = was && Object.hasOwn(was, rel) ? was[rel] : null, can = ROW.storable.test(rel);
    if (old?.hash === h) { blobs[rel] = { ...old, size: buf.length }; return; }
    const info = (blobs[rel] = { size: buf.length, hash: h });
    if (!was && can) { first.push([blobPaths(owner, r.id, { [rel]: info })[0], buf]); return; }
    if (can) { info.twin = true; later.push(rel); }
    if (!keys.has(h)) { keys.set(h, `.blobs/${h}-${crypto.randomBytes(4).toString("hex")}`); first.push([`${owner}/${r.id}/${keys.get(h)}`, buf]); }
    info.key = keys.get(h);
  };
  for (const [rel, buf] of r.files) {
    if (rel.startsWith(".kept/") || !isText(buf)) { store(rel, buf, sha(buf)); continue; }
    files[rel] = buf.toString("utf8");
    if (ROW.history.test(rel)) { aside += buf.length; history.push([rel, buf]); }
  }
  if (aside > ROW.historyMax) for (const [rel, buf] of history) { delete files[rel]; store(rel, buf, sha(buf)); }
  return { content: { files, blobs }, first, later };
}

// Why the site can't take it, or null.
function tooBig(r, content) {
  const big = [...r.files.values()].filter((b) => b.length > ROW.fileMax);
  if (big.length) return `it doesn't fit: ${many(big.length, "file")} over ${mb(ROW.fileMax)}, the biggest ${mb(Math.max(...big.map((b) => b.length)))}`;
  const size = jsonbSize(content);
  return size > ROW.max ? `it doesn't fit: ${mb(size)} of text, and a render on the site holds ${mb(ROW.max)}` : null;
}

// What a row holds, as hashes to set against the laptop's.
function rowHashes(content) {
  const out = new Map(Object.entries(content?.files || {}).map(([rel, text]) => [rel, sha(still(rel, Buffer.from(String(text))))]));
  for (const [rel, info] of Object.entries(content?.blobs || {})) out.set(rel, info?.hash);
  return out;
}
// A file moved between the row and the bucket is the same file, and artifact.json is never one that moves.
const sameAs = (r, row, content) => row.kind === r.kind && hashAll({ kind: row.kind, title: row.title, pinned: row.pinned, deletedAt: iso(row.deleted_at) }, rowHashes(content)) === r.hash;

// The laptop's counts merged into the row's: each number is the larger of the two, so nothing counted on the site is lost
// and a second run changes nothing.
export function mergeActivity(site, local) {
  const h = site && typeof site === "object" ? site : {}, max = (x, y) => Math.max(Number(x) || 0, Number(y) || 0);
  const days = { ...h.days }, viewers = { ...h.viewers };
  for (const [d, n] of Object.entries(local.days || {})) days[d] = max(days[d], n);
  for (const [k, v] of Object.entries(local.viewers || {})) {
    const o = viewers[k] || {};
    viewers[k] = { name: o.name || v.name, views: max(o.views, v.views), first: [o.first, v.first].filter(Boolean).sort()[0], last: [o.last, v.last].filter(Boolean).sort().at(-1) };
  }
  return { views: max(h.views, local.views), days, viewers };
}
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const alike = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

// ---------- the run

class Away extends Told {}       // the site didn't answer, or not now: worth another try
const refusal = ({ code, status, statusCode }) => {
  const n = Number(statusCode || status) || 0;
  if (/^(08|25|40|53|55|57|58|XX)...$|^PGRST00/.test(code || "")) return false;
  return /^([0-9A-Z]{5}|PGRST\d+)$/.test(code || "") || (n >= 400 && n < 500 && ![408, 425, 429].includes(n));
};
// In our words: the database's and the bucket's own can hold a file's name.
const wordsFor = (what, e) => {
  const mark = /^\w{3,20}$/.test(e?.code || "") ? e.code : Number(e?.statusCode || e?.status) || "";
  return new (refusal(e || {}) ? Told : Away)(`${what}${mark ? ` (${mark})` : ""}`);
};

export async function importRenders({ supabase = null, owner = null, laptop, state = { renders: {} }, copy = false, over = [], stop = () => false, say = () => {}, save = () => {}, wait = 1000 }) {
  if (copy && !(supabase && owner)) throw new Error("copying needs the site and a person");
  const seen = state.renders ||= {}, anyway = new Set(over), done = [];
  const bucket = supabase?.storage.from(BUCKET), table = () => supabase.from("renders");
  const pause = (n) => new Promise((ok) => setTimeout(ok, wait * n));
  const ask = async (what, fn) => {
    for (let n = 1; ; n++) {
      let error;
      try { const r = await fn(); if (!r.error) return r.data; error = { code: r.error.code, statusCode: r.error.statusCode, status: r.error.status || r.status }; } catch (e) { error = e; }
      const e = wordsFor(what, error);
      if (!(e instanceof Away) || n >= TRIES) throw e;
      await pause(n);
    }
  };
  let counts = false;
  if (supabase && owner) {
    const { error } = await table().select("activity").limit(1).then((r) => r, (e) => ({ error: e }));
    counts = !error;
    if (error && !["42703", "PGRST204"].includes(error.code)) throw new Error("the site doesn't answer, or doesn't take the key");
  }
  const COLS = () => `id, owner_id, kind, title, rev, pinned, deleted_at${counts ? ", activity" : ""}`;
  const rowOf = (id, cols) => ask("the site couldn't be read", () => table().select(cols).eq("id", id).maybeSingle());

  // What this run does with one render, and the row it is about: nothing is written yet.
  async function decide(r) {
    if (!supabase || !owner) return { what: "new", p: place(r, "-") };
    const row = await rowOf(r.id, COLS()), last = Object.hasOwn(seen, r.id) ? seen[r.id] : null, told = anyway.has(r.id);
    if (!row) return last && !told ? { what: "left", why: "it was deleted for good on the site since" } : { what: "new", p: place(r, owner) };
    if (row.owner_id !== owner) return { what: "left", why: "its id is taken on the site, by another account" };
    if (iso(row.deleted_at)?.startsWith("1970-")) return { what: "left", why: "it is being deleted for good on the site right now" };
    // Told to: all of it goes there again, every file too, so this also mends a render that lost some.
    if (told) return { what: "update", row, p: place(r, owner, {}), was: (await rowOf(r.id, "content"))?.content?.blobs || {} };
    const touched = last && (last.rev !== row.rev || last.pinned !== row.pinned || last.deletedAt !== iso(row.deleted_at));
    if (last && !touched && last.hash === r.hash && !last.later) return { what: "same", row };
    const content = (await rowOf(r.id, "content"))?.content;
    // As it should be, but maybe a run stopped right after its row: the files that go under their paths too go there again.
    if (sameAs(r, row, content)) return { what: "same", row, later: Object.entries(content?.blobs || {}).filter(([, info]) => info.twin).map(([rel]) => rel) };
    if (!last) return { what: "left", why: "it is on the site already and different, and this script doesn't know who changed it", row };
    if (touched) return { what: "left", why: `it was changed on the site since${last.hash === r.hash ? "" : ", and on the computer too"}`, row };
    return { what: "update", row, p: place(r, owner, content?.blobs || {}), was: content?.blobs || {} };
  }

  async function upload(list) {
    let next = 0;
    const one = async () => { while (next < list.length) { const [name, buf] = list[next++]; try { await ask("a file couldn't be stored", () => bucket.upload(name, buf, { upsert: true, contentType: "application/octet-stream" })); } catch (e) { next = list.length; throw e; } } };
    const no = (await Promise.allSettled(Array.from({ length: Math.min(AT_ONCE, list.length) }, one))).find((x) => x.status === "rejected");
    if (no) throw no.reason;
  }
  const remove = async (names) => { for (let i = 0; i < names.length; i += 500) await bucket.remove(names.slice(i, i + 500)).then(() => {}, () => {}); };
  const remember = async (r, rev, later = false) => { seen[r.id] = { rev, hash: r.hash, pinned: r.pinned, deletedAt: r.deletedAt, ...(later ? { later } : {}) }; await save(state); };
  const under = (r, rels) => upload((rels || []).filter((rel) => r.files.has(rel)).map((rel) => [`${owner}/${r.id}/${rel}`, r.files.get(rel)]));

  async function write(r, d) {
    const views = counts && r.activity ? mergeActivity(d.row?.activity, r.activity) : null;
    if (d.what === "same") {
      if (views && !alike(views, d.row.activity)) await ask("the views couldn't be saved", () => table().update({ activity: views }).eq("id", r.id).eq("owner_id", owner).select("id"));
      await under(r, d.later);
      return remember(r, d.row.rev);
    }
    const { content, first, later } = d.p, mine = first.map(([name]) => name);
    let rev;
    // The files first, so a row never names one that isn't there.
    await upload(first);
    if (d.what === "new") {
      const now = new Date().toISOString();
      const row = { id: r.id, owner_id: owner, kind: r.kind, title: r.title, content, pinned: r.pinned, deleted_at: r.deletedAt, created_at: r.createdAt || now, updated_at: r.updatedAt || r.createdAt || now, opened_at: r.openedAt, ...(views ? { activity: views } : {}) };
      try { rev = (await ask("its row couldn't be saved", () => table().insert(row).select("rev").single())).rev; } catch (e) {
        // The answer may be what got lost: then it is there, just as it was sent.
        const there = await rowOf(r.id, `${COLS()}, content`);
        if (there?.owner_id === owner && sameAs(r, there, there.content)) rev = there.rev;
        else { if (!(e instanceof Away) && there?.owner_id !== owner) await remove(mine); throw e; }
      }
      return remember(r, rev);
    }
    rev = d.row.rev + 1;
    const set = { kind: r.kind, title: r.title, content, pinned: r.pinned, rev, deleted_at: r.deletedAt, ...(views ? { activity: views } : {}), ...(r.openedAt ? { opened_at: r.openedAt } : {}) };
    let hit;
    try { hit = await ask("its row couldn't be saved", () => table().update(set).eq("id", r.id).eq("owner_id", owner).eq("rev", d.row.rev).eq("pinned", d.row.pinned)[d.row.deleted_at ? "eq" : "is"]("deleted_at", d.row.deleted_at).select("rev")); } catch (e) { if (!(e instanceof Away)) await remove(mine); throw e; }
    if (!hit.length) {
      const there = await rowOf(r.id, `${COLS()}, content`);
      if (there?.rev !== rev || !sameAs(r, there, there.content)) { await remove(mine); return "it was changed on the site while it was being copied"; }
    }
    await remember(r, rev, later.length > 0);
    await under(r, later);
    const kept = new Set(blobPaths(owner, r.id, content.blobs));
    await remove(blobPaths(owner, r.id, d.was).filter((f) => !kept.has(f)));
    // Its picture in Your renders is drawn again; a database from before those has no such column.
    await table().update({ card: null }).eq("id", r.id).eq("owner_id", owner).then(() => {}, () => {});
    await remember(r, rev);
  }

  const note = (x) => { done.push(x); say(x); };
  for (const x of laptop.left) note({ notes: [], files: 0, bytes: 0, ...x, what: "left" });
  // What others point at first: design systems, then sheets, then the rest.
  const first = (r) => (r.kind === "design-system" ? 0 : r.kind === "sheet" ? 1 : 2);
  const read = new Map();   // id -> {kind, hash} as it was read for this run
  let stopped = null, away = 0;
  for (const x of [...laptop.renders].sort((a, b) => first(a) - first(b))) {
    const line = { id: x.id, kind: x.pulled ? "pulled design" : x.kind, title: x.title, deletedAt: x.deletedAt, notes: [], files: 0, bytes: 0 };
    if (!stopped && stop()) stopped = "stopped, as asked";
    if (stopped) { done.push({ ...line, what: "waiting", why: "not looked at any more" }); continue; }
    try {
      const r = Object.assign(x.open(), { activity: x.activity });
      read.set(r.id, { kind: r.kind, hash: r.hash });
      Object.assign(line, { title: r.title, notes: r.notes, files: r.files.size, bytes: [...r.files.values()].reduce((n, b) => n + b.length, 0) });
      const d = await decide(r), big = d.p && tooBig(r, d.p.content);
      if (big) note({ ...line, what: "left", why: big });
      else {
        const why = copy && d.what !== "left" ? await write(r, d) : d.why;
        note({ ...line, what: why ? "left" : d.what, ...(why ? { why } : {}) });
      }
      away = 0;
    } catch (e) {
      // A folder that can't be read says its path, so only its code.
      note({ ...line, what: "failed", why: e instanceof Told ? e.message : `it couldn't be read or sent (${e.code || e.name})` });
      away = e instanceof Away ? away + 1 : 0;
      if (away >= IN_A_ROW) stopped = "the site doesn't answer any more";
    }
  }
  return { done, stopped, check: copy && away < IN_A_ROW ? await compare(done) : null };

  // ---------- at the end: the site against the laptop, read again

  async function sizes(prefix) {
    const out = new Map();
    for (let offset = 0; ; offset += 1000) {
      const data = await ask("the files on the site couldn't be listed", () => bucket.list(prefix, { limit: 1000, offset }));
      for (const e of data) { const p = `${prefix}/${e.name}`; if (e.id) out.set(p.toLowerCase(), e.metadata?.size ?? null); else for (const [k, v] of await sizes(p)) out.set(k.toLowerCase(), v); }
      if (data.length < 1000) return out;
    }
  }
  async function compare(all) {
    const out = { same: 0, left: 0, wrong: [], more: 0 }, at = new Map(all.map((x) => [x.id, x]));
    let rows = null;
    try {
      rows = [];
      for (let last = ""; ;) {
        const page = await ask("the site couldn't be read", () => table().select("id").eq("owner_id", owner).gt("id", last).order("id", { ascending: true }).limit(500));
        rows.push(...page.map((x) => x.id));
        if (page.length < 500) break;
        last = page.at(-1).id;
      }
      out.more = rows.filter((id) => !laptop.renders.some((r) => r.id === id)).length;
    } catch { out.more = null; }
    for (const { id } of laptop.renders) {
      const x = at.get(id), r = { id, ...read.get(id) }, no = (why) => out.wrong.push({ id: r.id, kind: x.kind, why });
      if (x.what === "left") { out.left++; continue; }
      if (x.what === "failed" || x.what === "waiting") { no(x.what === "failed" ? `it wasn't copied: ${x.why}` : "its turn didn't come"); continue; }
      try {
        const row = await rowOf(r.id, `${COLS()}, content`);
        if (!row || row.owner_id !== owner) { no("it isn't on the site"); continue; }
        if (!sameAs(r, row, row.content)) { no("it is different on the site"); continue; }
        const there = Object.keys(row.content.blobs || {}).length ? await sizes(`${owner}/${id}`) : new Map();
        const gone = Object.entries(row.content.blobs || {}).filter(([rel, info]) => blobPaths(owner, id, { [rel]: info }).map((p) => p.toLowerCase()).some((p) => !there.has(p) || (there.get(p) != null && there.get(p) !== info.size)));
        if (gone.length) no(`${many(gone.length, "file")} missing on the site`); else out.same++;
      } catch (e) { no(`it couldn't be looked at: ${e instanceof Told ? e.message : e.name}`); }
    }
    return out;
  }
}
