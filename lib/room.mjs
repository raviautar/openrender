// OpenRender: what takes the room on the disk, and what of it can go without losing anybody's work. No dependencies.
//
//   look() -> {disk: {free, size}, total, parts: [{what, bytes, n, free?}], renders: [{id, title, type, bytes, versions, pictures}]}
//             free: what free(what) would give back of it
//   free("cards")      the card pictures: taken again when a page shows them
//   free("trash")      what was deleted more than 30 days ago (days: another number), for good
//   free("pictures")   pictures and media no render names any more, in no version, comment or agent's change either, and
//                      put there more than a day ago
//   -> {what, n, bytes}
//
// Versions aren't on the list: they are thinned as they age (lib/versions.mjs), and an old one is somebody's work.

import fs from "./files.mjs";
import path from "node:path";
import { StoreError } from "./store.mjs";

const DAY = 86400000, MAX_TEXT = 64 << 20;
const MEDIA = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico|mp4|webm|mov|ogv|m4v|mp3|wav|pdf)$/i;
const OLD = /^\.[a-z-]*(history|versions)$/;

export function openRoom({ store, dataDir }) {
  const cards = path.join(dataDir, "cache", "thumbs");
  const list = async (dir) => { try { return await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return []; } };
  // Every file under dir: {file, rel, size, at, old: in its history, kept}
  async function files(dir, rel = "", out = [], old = false, kept = false) {
    for (const e of await list(dir)) {
      const file = path.join(dir, e.name), r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) await files(file, r, out, old || OLD.test(e.name), kept || e.name === ".kept");
      else if (e.isFile()) { try { const st = await fs.promises.stat(file); out.push({ file, rel: r, size: st.size, at: Math.max(st.birthtimeMs, st.mtimeMs), old, kept }); } catch {} }
    }
    return out;
  }
  const sum = (l) => l.reduce((n, f) => n + f.size, 0);
  const isPicture = (f) => !f.old && !f.kept && /^(project\/)?assets\/[^/]+$/.test(f.rel) && MEDIA.test(f.rel);

  // The pictures nobody names. A picture can be named from another render (a copied board), so every text is read.
  // (The trash too: what is in it may come back.)
  async function unnamed(all, now) {
    const left = new Map();      // the name without its ending (a board may give the hash alone) -> its files
    for (const [id, l] of all) for (const f of l) if (isPicture(f) && now - f.at > DAY) { const k = path.basename(f.rel).replace(/\.[^.]+$/, ""); left.set(k, [...(left.get(k) || []), { ...f, id }]); }
    for (const l of [...all.values(), await files(store.trashDir)]) for (const f of l) {
      if (!left.size) return [];
      if (f.kept || isPicture(f) && !/\.svg$/i.test(f.rel) || f.size > MAX_TEXT) continue;
      let text;
      try { const b = await fs.promises.readFile(f.file); if (b.subarray(0, 8000).includes(0)) continue; text = b.toString("utf8"); } catch { return []; }      // one that can't be read may name any
      for (const t of [text, /%[0-9a-f]{2}/i.test(text) ? text.replace(/(%[0-9a-f]{2})+/gi, (m) => { try { return decodeURIComponent(m); } catch { return m; } }) : ""])
        for (const k of left.keys()) if (t.includes(k)) left.delete(k);
    }
    return [...left.values()].flat();
  }
  async function everything() {
    const all = new Map();
    for (const e of await list(store.artifactsDir)) if (e.isDirectory() && store.isOwn(e.name)) all.set(e.name, await files(path.join(store.artifactsDir, e.name)));
    return all;
  }
  const oldTrash = (days, now) => store.listTrash().filter((t) => now - Date.parse(t.deletedAt) > days * DAY);

  async function look({ days = 30, now = Date.now() } = {}) {
    const all = await everything(), trash = new Map(), pictures = await files(cards);
    for (const t of store.listTrash()) trash.set(t.trashId, sum(await files(path.join(store.trashDir, t.trashId))));
    const each = [...all.values()].flat(), part = (what, l, more = {}) => ({ what, bytes: sum(l), n: l.length, ...more });
    const gone = await unnamed(all, now);
    const parts = [
      part("renders", each.filter((f) => !f.old && !f.kept && !isPicture(f))),
      part("pictures", each.filter(isPicture), { free: sum(gone) }),
      part("versions", each.filter((f) => f.old)),
      part("kept files", each.filter((f) => f.kept && !f.old)),
      { what: "trash", bytes: [...trash.values()].reduce((a, b) => a + b, 0), n: trash.size, free: oldTrash(days, now).reduce((n, t) => n + (trash.get(t.trashId) || 0), 0) },
      part("cards", pictures, { free: sum(pictures) }),
    ];
    const renders = [...all].map(([id, l]) => { let a = {}; try { a = store.get(id); } catch {} return { id, title: a.title || id, type: a.type || null, bytes: sum(l), versions: sum(l.filter((f) => f.old)), pictures: sum(l.filter(isPicture)) }; }).sort((a, b) => b.bytes - a.bytes);
    let disk = null;
    try { const st = await fs.promises.statfs(dataDir); disk = { free: st.bavail * st.bsize, size: st.blocks * st.bsize }; } catch {}
    return { disk, total: parts.reduce((n, p) => n + p.bytes, 0), parts, renders };
  }

  async function free(what, { days = 30, now = Date.now() } = {}) {
    if (!Number.isFinite(days) || days < 0) throw new StoreError(400, "days is a number, 0 or more");
    let n = 0, bytes = 0;
    if (what === "cards") {
      for (const f of await files(cards)) if (!path.basename(f.rel).startsWith(".") && !f.rel.includes("/")) { try { await fs.promises.unlink(f.file); n++; bytes += f.size; } catch {} }
    } else if (what === "trash") {
      for (const t of oldTrash(days, now)) { const size = sum(await files(path.join(store.trashDir, t.trashId))); store.purge(t.trashId); n++; bytes += size; }
    } else if (what === "pictures") {
      for (const f of await unnamed(await everything(), now)) { store.noteWrite(f.id, f.rel); try { await fs.promises.unlink(f.file); n++; bytes += f.size; } catch {} }
    } else throw new StoreError(400, "what can be freed is cards, trash or pictures");
    return { what, n, bytes };
  }
  return { look, free };
}
