// OpenRender: a design system from a tokens file: what a designer exports from Figma (the Tokens Studio plugin's JSON,
// Figma's own export of variables) or any W3C or Style Dictionary file. Read as text by lib/ds-from-code.mjs, as a code
// folder's tokens are: references, sums, light and dark, colours the plugin changes. No dependencies.
//
// isTokensFile(name)                                    whether a file may be one, by its name
// bring(buf, {title, name, author}) -> {id, found: {colors, type, spacing, ...}, skipped: [sentence], notes: [], made: [id],
//                                                       hashes: {README.md, tokens.json}: to write over them}

import { StoreError } from "./store.mjs";
import { readTokensFile } from "./ds-from-code.mjs";

export const isTokensFile = (name) => /\.(json|tokens)$/i.test(String(name || ""));
const MAX_BYTES = 2 << 20;

export function openTokensIn({ store, ds }) {
  function bring(buf, { title = null, name = null, author } = {}) {
    const called = String(name || "tokens.json").split(/[\\/]/).pop().slice(0, 80);
    if (buf.length > MAX_BYTES) throw new StoreError(413, `Can't read ${called}: it is ${Math.ceil(buf.length / (1 << 20))} MB, and a tokens file up to 2 MB comes in`);
    const text = buf.toString("utf8");
    try { JSON.parse(text.replace(/^\uFEFF/, "")); } catch { throw new StoreError(400, `${called} isn't valid JSON: it may be cut off. Export it again, then bring it in`); }
    const read = readTokensFile(called, text, title ? { title: String(title) } : {}), f = read.found;
    if (!(f.colors || f.type || f.spacing || f.radius || f.shadow || Object.keys(JSON.parse(read.files["tokens.json"]).type?.families || {}).length)) throw new StoreError(400, `There are no design tokens in ${called}: no colour, size or type style as Figma's Tokens Studio plugin or a W3C tokens file writes them`);
    const a = store.create({ type: "design-system", title: read.title });
    let r;
    try { r = ds.write(a.id, read.files, { ...(author ? { author } : {}), note: `Read from ${called}` }); } catch (e) { try { store.unmake(a.id); } catch {} throw e; }
    return { id: a.id, found: f, skipped: read.notes, notes: [], made: [a.id], hashes: Object.fromEntries(Object.entries(r.hashes || {}).filter(([p]) => p === "README.md" || p === "tokens.json")) };
  }
  return { bring };
}
