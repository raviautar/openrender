#!/usr/bin/env node
// Copy a laptop OpenRender's artifacts into one person's account on the hosted site. Run it again to sync:
// a render with the same id is updated in place (only when something changed), never duplicated.
//
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node site/scripts/import-local.mjs \
//     --email person@example.com --data ~/openrender/data [--canvases ~/openrender/canvases] \
//     [--create-user] [--no-trash] [--dry-run]
//
// What it copies, read only (the local folders are never written):
//   data/artifacts/<id>/   every artifact, whole folder: boards, assets, comments, versions, doc history
//   canvases/<name>/       pulled designs, as the person's own design (source.json becomes artifact.json's origin)
//   data/trash/<id>-<ms>/  the trash, into the hosted trash (deleted_at = when it was trashed), unless --no-trash
// Text files go into the row's content.files; binary or big ones to the render-assets bucket under
// <owner>/<id>/<path>, as the hosted viewer keeps them (lib/supabase/host.mjs). View counts (data/activity/<id>.json)
// go to the row's activity once the database has that column (migration 20261218150000); a sync only ever raises
// them, so views counted on the hosted site stay. Not copied: thumbnails (data/cache), which the site makes itself.
//
// --create-user makes the auth user for --email when there is none, with the email confirmed, so the person's first
// Google or email-link sign-in lands in that account. A render id that belongs to someone else is skipped.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { BUCKET, KINDS, blobPaths, readFolder, isText, safePath } from "../lib/supabase/host.mjs";

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

function args(argv) {
  const out = { trash: true, dryRun: false, createUser: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--email") out.email = argv[++i];
    else if (a === "--data") out.data = argv[++i];
    else if (a === "--canvases") out.canvases = argv[++i];
    else if (a === "--no-trash") out.trash = false;
    else if (a === "--dry-run") out.dryRun = true;
    else if (a === "--create-user") out.createUser = true;
    else throw new Error(`unknown argument ${a}`);
  }
  if (!out.email || !out.data) throw new Error("needs --email and --data");
  const home = (p) => p && path.resolve(p.replace(/^~(?=$|\/)/, os.homedir()));
  out.data = home(out.data);
  out.canvases = home(out.canvases);
  return out;
}

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fallback; } };
const iso = (v) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

// One local artifact as {id, kind, title, pinned, createdAt, updatedAt, openedAt, deletedAt, files: Map<rel, Buffer>}.
function own(dir, id, deletedAt = null) {
  const files = readFolder(dir);
  for (const rel of [...files.keys()]) if (!safePath(rel)) files.delete(rel);
  const meta = readJson(path.join(dir, "artifact.json"), null);
  if (!meta || !KINDS.includes(meta.type)) return null;
  return {
    id, kind: meta.type, title: String(meta.title || "").slice(0, 300), pinned: !!meta.pinned,
    createdAt: iso(meta.createdAt), updatedAt: iso(meta.updatedAt), openedAt: iso(meta.openedAt), deletedAt, files,
  };
}

// A pulled design (canvases/<name>): the person's own design on the hosted site; where it came from stays in
// artifact.json as origin, like a duplicate of it would on the laptop.
function pulled(dir, id, overlayDir) {
  const files = readFolder(dir);
  for (const rel of [...files.keys()]) if (!safePath(rel)) files.delete(rel);
  if (!files.has("project/canvas.json") && !files.has("canvas.json")) return null;
  const src = readJson(path.join(dir, "source.json"), {});
  const overlay = readJson(path.join(overlayDir, `${id}.json`), {});
  files.delete("source.json");
  const pulledAt = iso(src.pulledAt);
  const meta = {
    id, type: "design", title: String(src.title || id).slice(0, 300), createdAt: pulledAt, updatedAt: pulledAt,
    openedAt: iso(overlay.openedAt), pinned: !!overlay.pinned,
    origin: { pulledFrom: src.url || null, version: src.version || null, pulledAt },
  };
  files.set("artifact.json", Buffer.from(JSON.stringify(meta, null, 2) + "\n"));
  return { id, kind: "design", title: meta.title, pinned: meta.pinned, createdAt: pulledAt, updatedAt: pulledAt, openedAt: meta.openedAt, deletedAt: null, files };
}

function collect(opt) {
  const out = [];
  const artDir = path.join(opt.data, "artifacts");
  for (const id of fs.existsSync(artDir) ? fs.readdirSync(artDir).sort() : []) {
    if (!ID_RE.test(id)) continue;
    const a = own(path.join(artDir, id), id);
    if (a) out.push(a);
  }
  if (opt.canvases && fs.existsSync(opt.canvases)) {
    for (const name of fs.readdirSync(opt.canvases).sort()) {
      if (!ID_RE.test(name) || out.some((a) => a.id === name)) continue;
      const a = pulled(path.join(opt.canvases, name), name, path.join(opt.data, "overlay"));
      if (a) out.push(a);
    }
  }
  if (opt.trash) {
    const trashDir = path.join(opt.data, "trash");
    // Newest trashing first, so an id trashed twice keeps its last copy.
    const entries = (fs.existsSync(trashDir) ? fs.readdirSync(trashDir) : [])
      .map((n) => n.match(/^(.+)-(\d{10,})$/)).filter(Boolean)
      .sort((a, b) => Number(b[2]) - Number(a[2]));
    for (const [name, id, ms] of entries) {
      if (!ID_RE.test(id) || out.some((a) => a.id === id)) continue;
      const a = own(path.join(trashDir, name), id, new Date(Number(ms)).toISOString());
      if (a) out.push(a);
    }
  }
  return out;
}

function pack(files) {
  const text = {}, blobs = {}, bin = new Map();
  for (const [rel, buf] of files) {
    if (isText(buf)) text[rel] = buf.toString("utf8");
    else { blobs[rel] = { size: buf.length, hash: sha(buf) }; bin.set(rel, buf); }
  }
  return { content: { files: text, blobs }, bin };
}

const same = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}

// The laptop's counts merged into the row's: each number is the larger of the two, so a sync never loses views
// counted on the hosted site and running it twice changes nothing.
function mergeActivity(hosted, local) {
  const h = hosted && typeof hosted === "object" ? hosted : {};
  const max = (x, y) => Math.max(Number(x) || 0, Number(y) || 0);
  const days = { ...(h.days || {}) };
  for (const [d, n] of Object.entries(local.days || {})) days[d] = max(days[d], n);
  const viewers = { ...(h.viewers || {}) };
  for (const [k, v] of Object.entries(local.viewers || {})) {
    const o = viewers[k] || {};
    viewers[k] = {
      name: o.name || v.name, views: max(o.views, v.views),
      first: [o.first, v.first].filter(Boolean).sort()[0], last: [o.last, v.last].filter(Boolean).sort().at(-1),
    };
  }
  return { views: max(h.views, local.views), days, viewers };
}

async function findUser(admin, email) {
  const want = email.toLowerCase();
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const hit = data.users.find((u) => (u.email || "").toLowerCase() === want);
    if (hit) return hit;
    if (data.users.length < 1000) return null;
  }
}

async function main() {
  const opt = args(process.argv.slice(2));
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const local = collect(opt);
  const probe = await admin.from("renders").select("activity").limit(1);
  const hasActivity = !probe.error;
  const hasCard = !(await admin.from("renders").select("card").limit(1)).error;   // a changed render's card is redrawn
  if (!hasActivity) console.log("no activity column yet: view counts are left out");
  for (const a of local) a.activity = hasActivity ? readJson(path.join(opt.data, "activity", `${a.id}.json`), null) : null;
  let user = await findUser(admin, opt.email);
  if (!user && opt.createUser && !opt.dryRun) {
    const { data, error } = await admin.auth.admin.createUser({ email: opt.email, email_confirm: true });
    if (error) throw error;
    user = data.user;
    console.log(`made the account for ${opt.email}: ${user.id}`);
  }
  if (!user && !opt.dryRun) throw new Error(`no account for ${opt.email}; pass --create-user or have them sign in once`);
  const uid = user?.id || "(new user)";

  const tally = { inserted: 0, updated: 0, unchanged: 0, skipped: 0, uploads: 0, removed: 0 };
  for (const a of local) {
    const { content, bin } = pack(a.files);
    const { data: row, error: readErr } = await admin.from("renders")
      .select(`id, owner_id, kind, title, content, rev, pinned, deleted_at${hasActivity ? ", activity" : ""}`).eq("id", a.id).maybeSingle();
    if (readErr) throw readErr;
    if (row && row.owner_id !== uid) { tally.skipped++; console.log(`skip ${a.id}: that id belongs to another account`); continue; }

    const oldBlobs = row?.content?.blobs || {};
    // A file the site stored under a name of its own (key) keeps it while its bytes are the same.
    for (const [rel, info] of Object.entries(content.blobs)) if (oldBlobs[rel]?.key && oldBlobs[rel].hash === info.hash) info.key = oldBlobs[rel].key;
    const toUpload = [...bin.keys()].filter((rel) => oldBlobs[rel]?.hash !== content.blobs[rel].hash);
    const kept = new Set(blobPaths(uid, a.id, content.blobs));
    const toRemove = blobPaths(uid, a.id, oldBlobs).filter((f) => !kept.has(f));
    const deletedSame = (row?.deleted_at ? new Date(row.deleted_at).toISOString() : null) === a.deletedAt;
    const activity = a.activity ? mergeActivity(row?.activity, a.activity) : null;
    const unchanged = row && (!activity || same(row.activity, activity)) && !toUpload.length && !toRemove.length && row.kind === a.kind && row.title === a.title &&
      row.pinned === a.pinned && deletedSame && same(row.content, content);
    const label = `${a.kind.padEnd(13)} ${a.id} ${a.deletedAt ? "(trash) " : ""}${a.title}`;
    if (unchanged) { tally.unchanged++; console.log(`same    ${label}`); continue; }
    console.log(`${row ? "update" : "insert"}  ${label}: ${Object.keys(content.files).length} text files, ${bin.size} binary (${toUpload.length} to upload)`);
    if (opt.dryRun) { tally[row ? "updated" : "inserted"]++; continue; }

    // Binary files first, so the row never points at a file that isn't there yet.
    for (const rel of toUpload) {
      const { error } = await admin.storage.from(BUCKET)
        .upload(`${uid}/${a.id}/${rel}`, bin.get(rel), { upsert: true, contentType: "application/octet-stream" });
      if (error) throw new Error(`upload ${a.id}/${rel}: ${error.message}`);
      tally.uploads++;
    }
    if (row) {
      const { error } = await admin.from("renders").update({
        kind: a.kind, title: a.title, content, pinned: a.pinned, rev: row.rev + 1, deleted_at: a.deletedAt,
        ...(activity ? { activity } : {}),
        ...(hasCard && !same(row.content, content) ? { card: null } : {}),
        ...(a.openedAt ? { opened_at: a.openedAt } : {}),
      }).eq("id", a.id).eq("owner_id", uid);
      if (error) throw new Error(`update ${a.id}: ${error.message}`);
      tally.updated++;
    } else {
      const now = new Date().toISOString();
      const { error } = await admin.from("renders").insert({
        id: a.id, owner_id: uid, kind: a.kind, title: a.title, content, pinned: a.pinned, deleted_at: a.deletedAt,
        created_at: a.createdAt || now, updated_at: a.updatedAt || a.createdAt || now, opened_at: a.openedAt,
        ...(activity ? { activity } : {}),
      });
      if (error) throw new Error(`insert ${a.id}: ${error.message}`);
      tally.inserted++;
    }
    if (toRemove.length) {
      await admin.storage.from(BUCKET).remove(toRemove);
      tally.removed += toRemove.length;
    }
  }

  const byKind = {};
  for (const a of local) {
    const k = `${a.kind}${a.deletedAt ? " (trash)" : ""}`;
    byKind[k] = (byKind[k] || 0) + 1;
  }
  console.log(JSON.stringify({ owner: uid, local: byKind, ...tally, dryRun: opt.dryRun }, null, 2));
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
