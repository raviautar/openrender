// OpenRender defaults: what a new render starts with. Today one thing: the design system new designs and decks use, for
// people and agents alike. No dependencies.
//
//   <data>/defaults.json   {v: 1, designSystem: id}
//
//   get() -> {designSystem: {id, title} | null}     null too while that system is in the trash; it counts again once it
//                                                   is back
//   set({designSystem: id | null}) -> get()
//
// Nothing is kept until somebody sets one, and then nothing that exists changes: only what is made from then on.

import fs from "./files.mjs";
import path from "node:path";
import { StoreError } from "./store.mjs";
import { writeAtomic } from "./atomic.mjs";

export function openDefaults({ store, dataDir }) {
  const file = path.join(dataDir, "defaults.json");
  const read = () => { try { const v = JSON.parse(fs.readFileSync(file, "utf8")); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
  const system = (id) => { try { const a = store.get(id); return a.type === "design-system" ? { id: a.id, title: a.title } : null; } catch { return null; } };

  function get() {
    const id = read().designSystem;
    return { designSystem: typeof id === "string" ? system(id) : null };
  }
  function set(body) {
    if (!body || typeof body !== "object" || !("designSystem" in body)) throw new StoreError(400, "designSystem is needed: a design system's id, or null for none");
    const id = body.designSystem;
    if (id !== null && (typeof id !== "string" || !system(id))) throw new StoreError(400, `no design system ${JSON.stringify(id)}`);
    const { designSystem: _, ...rest } = read();
    writeAtomic(file, JSON.stringify({ v: 1, ...rest, ...(id ? { designSystem: id } : {}) }, null, 2) + "\n");
    return get();
  }
  return { get, set };
}
