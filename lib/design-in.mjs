// OpenRender: a design brought in from a .zip, the one "Download the source" makes (lib/design-out.mjs source): its pages,
// artboards, notes, pictures, tweaks and design system, as a new design. No dependencies.
//
// A folder of artboards zipped by hand works too: project/ may be missing, one folder may hold it all (as the Finder
// zips), and without a canvas.json the artboards are laid out side by side.
//
// The file can be from anyone, so nothing in it is taken at its word: canvas.json goes through the same checks as an edit
// (viewer/canvas-ops.js), item by item, and what doesn't pass is left out and said; names can't lead out of the new
// design's folder; and a picture that calls itself one another render already has, but isn't it, gets a name of its own.
//
// bring(buf, {title}) -> {id, boards, pages, skipped: [sentence]}

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { StoreError, isBlobId, safeRel } from "./store.mjs";
import { readZip } from "./zip.mjs";
import { applyOps, OpError, BOARD_FILE } from "../viewer/canvas-ops.js";

const TMP = "or-first";            // the page an empty design starts with, until its own are in
const MAX = 300 << 20, MAX_SYSTEM = 100 << 20;      // unpacked: all of it, and the design system's own .zip in it
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const json = (f) => { try { const v = JSON.parse(f.data.toString("utf8").replace(/^﻿/, "")); return isObj(v) ? v : null; } catch { return null; } };

export function openDesignIn({ store, ds }) {
  // The .zip's files by their place in a design: project/..., assets/..., openrender.json, design-system.zip.
  function unpack(buf) {
    let list;
    try { list = readZip(buf, { max: MAX }); } catch (e) { throw new StoreError(400, `Can't read this file: ${e.message}`); }
    list = list.filter((f) => !/(^|\/)(__MACOSX\/|\.DS_Store$|\._|Thumbs\.db$)/.test(f.name));
    const tops = new Set(list.map((f) => f.name.split("/")[0]));
    if (tops.size === 1 && list.every((f) => f.name.includes("/")) && !tops.has("project")) { const n = [...tops][0].length + 1; list = list.map((f) => ({ ...f, name: f.name.slice(n) })); }
    const flat = !list.some((f) => f.name.startsWith("project/"));
    const files = new Map(), skipped = [];
    for (const f of list) {
      let name = f.name;
      if (flat && !/^(assets\/|openrender\.json$|design-system\.zip$|README\.txt$)/.test(name)) name = `project/${name}`;
      if (name === "README.txt") continue;
      const rel = safeRel(name);
      if (!rel || !/^(project|assets)\/|^(openrender\.json|design-system\.zip)$/.test(rel)) { skipped.push(`${f.name.slice(0, 100)}: not a place in a design`); continue; }
      files.set(rel, f.data);
    }
    return { files, skipped };
  }

  // The canvas, made item by item with the same operations an edit is made of.
  function canvasFrom(src, boards, title, skipped) {
    let canvas = { title, v: 1, pages: [{ id: TMP, name: "Page 1" }], launch: { page: TMP }, boards: {}, order: [], notes: {}, noteOrder: [] };
    const put = (ops, name) => {
      if (!ops.length) return;
      try { canvas = applyOps(canvas, ops, { defaultPage: canvas.pages[1]?.id }).canvas; } catch (e) {
        if (!(e instanceof OpError)) throw e;
        if (ops.length > 1) return ops.forEach((op, i) => put([op], (j) => name(i + j)));
        skipped.push(`${name(0)}: ${e.message.replace(/^op \d+[^:]*: /, "")}`);
      }
    };
    const some = (ops, name) => { for (let i = 0; i < ops.length; i += 500) put(ops.slice(i, i + 500), (j) => name(i + j)); };
    const pages = (Array.isArray(src?.pages) ? src.pages : []).filter(isObj);
    some((pages.length ? pages : [{ id: "p1", name: "Page 1" }]).map((page) => ({ op: "page.add", page })), (i) => `Page ${pages[i]?.name ?? i + 1}`);
    if (canvas.pages.length < 2) some([{ op: "page.add", page: { id: "p1", name: "Page 1" } }], () => "Page 1");
    const first = canvas.pages[1].id, known = new Set(canvas.pages.map((p) => p.id));
    const onPage = (it) => ({ ...it, page: known.has(it.page) && it.page !== TMP ? it.page : first });
    const entries = isObj(src?.boards) ? src.boards : {};
    const order = [...new Set([...(Array.isArray(src?.order) ? src.order : []), ...Object.keys(entries)])].filter((f) => typeof f === "string" && isObj(entries[f]));
    const here = order.filter((f) => { if (boards.has(f)) return true; skipped.push(`${f}: its file isn't in the .zip`); return false; });
    some(here.map((file) => ({ op: "board.add", file, entry: onPage(entries[file]) })), (i) => here[i]);
    // Artboards the canvas doesn't name: after the others, side by side.
    const rest = [...boards.keys()].filter((f) => !order.includes(f)).sort();
    let x = Math.max(0, ...Object.values(canvas.boards).filter((b) => b.page === first).map((b) => b.x + b.w + 80));
    some(rest.map((file) => { const at = x, size = sizeIn(boards.get(file)); x += size.w + 80; return { op: "board.add", file, entry: { page: first, x: at, y: 0, ...size, title: file.replace(/\.dc\.html$/, "").replace(/[-_]+/g, " ") } }; }), (i) => rest[i]);
    const all = isObj(src?.notes) ? src.notes : {};
    const keys = [...new Set([...(Array.isArray(src?.noteOrder) ? src.noteOrder : []), ...Object.keys(all)])].filter((k) => typeof k === "string" && isObj(all[k]));
    some(keys.map((id) => ({ op: "note.add", id, note: onPage(all[id]) })), (i) => `A ${all[keys[i]].kind || "note"}`);
    const launch = known.has(src?.launch?.page) && src.launch.page !== TMP ? src.launch.page : first;
    canvas = applyOps(canvas, [{ op: "page.remove", id: TMP, force: true }]).canvas;
    canvas.launch = { page: launch };
    return canvas;
  }
  // The size an artboard's file says it has, for one the canvas doesn't place.
  function sizeIn(buf) {
    const s = buf.toString("utf8", 0, 20000), m = /\bwidth\s*:\s*(\d{2,4})px[^{}"]{0,80}?\bheight\s*:\s*(\d{2,4})px/.exec(s);
    const w = m ? Number(m[1]) : 0, h = m ? Number(m[2]) : 0;
    return w >= 200 && h >= 200 ? { w, h } : { w: 1280, h: 800 };
  }

  function system(m, files, skipped) {
    if (!isObj(m?.designSystem)) return null;
    const { id, title } = m.designSystem;
    try { if (typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id) && store.get(id).type === "design-system") return id; } catch {}
    const z = files.get("design-system.zip");
    if (!z) { skipped.push("Its design system: it isn't in the .zip"); return null; }
    const made = store.create({ type: "design-system", title: typeof title === "string" && title.trim() ? title : "Design system" });
    try {
      const list = readZip(z, { max: MAX_SYSTEM });
      ds.write(made.id, Object.fromEntries(list.map((f) => [f.name, { base64: f.data.toString("base64") }])));
      return made.id;
    } catch (e) {
      store.remove(made.id);
      skipped.push(`Its design system: ${e.message}`);
      return null;
    }
  }

  function bring(buf, { title = null } = {}) {
    const { files, skipped } = unpack(buf);
    const manifest = files.has("openrender.json") ? json({ data: files.get("openrender.json") }) : null;
    if (manifest?.type && manifest.type !== "design") throw new StoreError(400, "This .zip isn't a design; only designs can be imported");
    const boards = new Map();
    for (const [rel, data] of files) { const f = /^project\/([^/]+\.dc\.html)$/.exec(rel)?.[1]; if (f && BOARD_FILE.test(f)) boards.set(f, data); }
    const raw = files.get("project/canvas.json"), src = raw ? json({ data: raw }) : null;
    if (raw && !src) throw new StoreError(400, "Can't read this design: its canvas.json is damaged");
    if (!src && !boards.size) throw new StoreError(400, "There is no design in this .zip: it has no canvas.json and no .dc.html artboards");
    const text = (v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null);
    const name = text(manifest?.title) || text(src?.title) || text(title) || "Imported design";
    const canvas = canvasFrom(src, boards, name, skipped);

    // A picture named by a hash is found in any render (/_blob/<hash>), so one that isn't what its name says there is renamed.
    const renamed = new Map();
    for (const [rel, data] of [...files]) {
      const m = /^assets\/([^/]+?)(\.[A-Za-z0-9]{1,8})?$/.exec(rel);
      if (!m || !isBlobId(m[1])) continue;
      const other = store.sharedBlob(m[1]);
      if (!other || Buffer.compare(fs.readFileSync(other), data) === 0) continue;
      const own = crypto.createHash("sha256").update(data).digest("hex").slice(0, 32);
      files.delete(rel);
      files.set(`assets/${own}${m[2] || ""}`, data);
      renamed.set(m[1], own);
    }
    const fix = (s) => { for (const [a, b] of renamed) s = s.replace(new RegExp(`(?<![\\w-])${a}(?![\\w-])`, "g"), b); return s; };

    const had = new Set([manifest?.designSystem?.id]);      // already here, so not this import's to take away
    const sys = system(manifest, files, skipped);
    const a = store.create({ type: "design", title: name });
    try {
      for (const [rel, data] of files) {
        if (/^project\/(canvas|tweaks|comments|timer|artifact|source)\.json$|^project\/support\.js$|^(openrender\.json|design-system\.zip)$/i.test(rel)) continue;
        if (/^project\/[^/]+\.dc\.html$/.test(rel) && !canvas.boards[path.posix.basename(rel)]) continue;
        store.writeFile(a.id, rel, renamed.size && /\.(html|css|js|svg|json)$/i.test(rel) ? fix(data.toString("utf8")) : data);
      }
      store.writeFile(a.id, "project/canvas.json", fix(JSON.stringify({ ...canvas, title: a.title }, null, 2)) + "\n");
      const tw = files.has("project/tweaks.json") ? json({ data: files.get("project/tweaks.json") }) : null;
      if (tw?.tweaks?.length) {
        try { store.setTweaks(a.id, tw.tweaks); if (isObj(tw.values)) store.setTweakValues(a.id, { values: tw.values }); } catch (e) { skipped.push(`Its tweaks: ${e.message}`); }
      }
      if (sys) store.update(a.id, { designSystem: sys });
      if (typeof manifest?.thumbnail === "string" && canvas.boards[manifest.thumbnail]) store.update(a.id, { thumbnail: manifest.thumbnail });
    } catch (e) {
      store.remove(a.id);
      if (sys && !had.has(sys)) store.remove(sys);
      if (/^(EEXIST|ENOTDIR|EISDIR|ENAMETOOLONG)$/.test(e.code)) throw new StoreError(400, "Can't read this file: two things in it have the same name, or a name is too long");
      throw e;
    }
    return { id: a.id, boards: Object.keys(canvas.boards).length, pages: canvas.pages.length, skipped, ...(sys ? { designSystem: sys } : {}) };
  }
  return { bring };
}
