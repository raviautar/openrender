// OpenRender folders: where a person keeps renders on the home page. No dependencies.
//
//   <data>/folders.json      {v: 1, folders: [{id, name, parent?, createdAt}]}
//
// A render names its folder itself (folder in its artifact.json, or in the overlay of a pulled canvas), so it keeps its
// place through the trash and back. A folder can sit in another one. Deleting a folder never deletes what is in it:
// its renders and folders move to the folder above it, or to none.
//
//   list() -> [{id, name, parent, renders}]     renders: how many are in it, archived ones aside
//   find(ref) -> folder                          by id, or by name (an agent's way); throws 404
//   create({name, parent?, id?, renders?}) / update(ref, {name?, parent?}) / remove(ref)

import fs from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { StoreError, newId } from "./store.mjs";

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MAX_NAME = 80;
const MAX_FOLDERS = 500;
const MAX_DEPTH = 5;

export function openFolders({ store, dataDir }) {
  const file = path.join(dataDir, "folders.json");

  function load() {
    let j = null;
    try { j = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) {
      // A file that can't be read is never written over with an empty list.
      if (e.code !== "ENOENT") throw new StoreError(500, "folders.json can't be read right now; fix or remove it");
    }
    const all = (Array.isArray(j?.folders) ? j.folders : []).filter((f) => f && ID.test(f.id || "") && typeof f.name === "string");
    const ids = new Set(all.map((f) => f.id));
    const out = all.map((f) => ({ id: f.id, name: f.name, parent: ids.has(f.parent) && f.parent !== f.id ? f.parent : null, createdAt: f.createdAt || null }));
    // A loop written by hand is cut, so nothing that walks up ever goes round.
    for (const f of out) if (up(out, f).includes(f.id)) f.parent = null;
    return out;
  }
  function save(list) {
    const tmp = path.join(dataDir, `.oa-tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`);
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, folders: list.map(({ parent, ...f }) => ({ ...f, ...(parent ? { parent } : {}) })) }, null, 2) + "\n");
    fs.renameSync(tmp, file);
  }

  // The ids of the folders a folder sits in, nearest first (its own again when they go round).
  function up(list, f) {
    const out = [];
    for (let p = f.parent; p && !out.includes(p); p = list.find((x) => x.id === p)?.parent) out.push(p);
    return out;
  }
  const fold = (s) => s.normalize("NFC").toLowerCase();

  function nameOf(v) {
    const name = typeof v === "string" ? v.replace(/[\s\u0000-\u001f]+/g, " ").trim() : "";
    if (!name) throw new StoreError(400, "a folder needs a name");
    if (name.length > MAX_NAME) throw new StoreError(400, `a folder's name is at most ${MAX_NAME} characters`);
    return name;
  }
  function pick(list, ref) {
    const s = String(ref ?? "").trim();
    const byId = list.find((f) => f.id === s);
    if (byId) return byId;
    const named = list.filter((f) => fold(f.name) === fold(s));
    if (named.length > 1) throw new StoreError(409, `there are ${named.length} folders called ${JSON.stringify(s)}; use the id: ${named.map((f) => f.id).join(", ")}`);
    if (!named.length) throw new StoreError(404, `no folder ${JSON.stringify(s)}`);
    return named[0];
  }
  // One name once in one place, so a person (and an agent naming it) can tell them apart.
  function free(list, name, parent, but = null) {
    if (list.some((f) => f.id !== but && f.parent === parent && fold(f.name) === fold(name))) throw new StoreError(409, `there's already a folder called ${JSON.stringify(name)} here`);
  }
  function parentOf(list, ref, moving = null) {
    if (ref == null) return null;
    const p = pick(list, ref), above = [p.id, ...up(list, p)];
    if (moving && above.includes(moving)) throw new StoreError(400, "a folder can't go inside itself");
    const below = moving ? depthUnder(list, moving) : 1;
    if (above.length + below > MAX_DEPTH) throw new StoreError(400, `folders go ${MAX_DEPTH} deep at most`);
    return p.id;
  }
  const depthUnder = (list, id) => 1 + Math.max(0, ...list.filter((f) => f.parent === id).map((f) => depthUnder(list, f.id)));
  const shown = ({ createdAt, ...f }) => f;

  function list() {
    const n = new Map();
    for (const a of store.list()) if (a.folder && !a.archivedAt) n.set(a.folder, (n.get(a.folder) || 0) + 1);
    return load().map((f) => ({ ...shown(f), renders: n.get(f.id) || 0 })).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }

  return {
    list,
    ids: () => new Set(load().map((f) => f.id)),
    find: (ref) => shown(pick(load(), ref)),
    create({ name, parent, id, renders } = {}) {
      const list = load();
      if (list.length >= MAX_FOLDERS) throw new StoreError(400, `there can be ${MAX_FOLDERS} folders at most`);
      name = nameOf(name);
      parent = parentOf(list, parent);
      free(list, name, parent);
      // Its old id again (the undo of a delete), so links to the folder still work.
      if (id != null && (typeof id !== "string" || !ID.test(id) || list.some((f) => f.id === id))) throw new StoreError(400, "that folder id can't be used");
      if (renders != null && !Array.isArray(renders)) throw new StoreError(400, "renders is a list of ids");
      // All there, or nothing changes; an undo takes the ones still there (one may be in the trash by now).
      const there = (r) => { try { store.get(r); return true; } catch { return false; } };
      if (id != null) renders = renders?.filter(there); else for (const r of renders || []) store.get(r);
      const f = { id: id ?? newId(), name, parent, createdAt: new Date().toISOString() };
      save([...list, f]);
      for (const r of renders || []) store.update(r, { folder: f.id });
      return shown(f);
    },
    update(ref, patch = {}) {
      const bad = Object.keys(patch).filter((k) => k !== "name" && k !== "parent");
      if (bad.length) throw new StoreError(400, `cannot change ${bad.join(", ")}; only name and parent`);
      const list = load(), f = pick(list, ref);
      const name = "name" in patch ? nameOf(patch.name) : f.name;
      const parent = "parent" in patch ? parentOf(list, patch.parent, f.id) : f.parent;
      free(list, name, parent, f.id);
      Object.assign(f, { name, parent });
      save(list);
      return shown(f);
    },
    // What went where, so it can be put back: the renders and the folders that were in it.
    remove(ref) {
      const list = load(), f = pick(list, ref);
      const inside = store.list().filter((a) => a.folder === f.id).map((a) => a.id);
      const below = list.filter((x) => x.parent === f.id);
      const names = {};                  // what the folders that had to be renamed were called
      for (const id of inside) store.update(id, { folder: f.parent });
      for (const x of below) {
        x.parent = f.parent;
        // Two of one name would end up side by side.
        const taken = (n) => list.some((y) => y !== x && y !== f && y.parent === x.parent && fold(y.name) === fold(n));
        for (let n = 2, was = x.name; taken(x.name); n++) (names[x.id] = was), x.name = `${was.slice(0, MAX_NAME - 5)} ${n}`;
      }
      save(list.filter((x) => x !== f));
      return { ...shown(f), deleted: true, renders: inside, folders: below.map((x) => x.id), names };
    },
  };
}
