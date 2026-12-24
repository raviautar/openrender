// OpenRender: what a Word file brought in has that a doc can't show, taken from that file (kept with the doc as
// word/original.docx) for the doc's own Word file: its headers and footers, as they were, and each section's page (size,
// landscape, margins, columns, which header and footer). No dependencies.
//
//   keptOfWord(buf) -> {parts: [{name, data}], types: [[partName, contentType]], defaults: [[ext, contentType]],
//                       rels: [{id, type, target}], sections: [sectPr XML], last: sectPr XML or null} or null
//
// The header and footer parts go in as they were, under word/kept/, with the pictures and links they use; the sections
// are written again from the file's own, their header and footer ids changed to the new ones.

import path from "node:path";
import { openZip, ZIP_LIMITS } from "./zip.mjs";
import { readXml, xmlBudget, kid, kids } from "./xml-read.mjs";

const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
const TYPES = { header: "application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml", footer: "application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml" };
const PICTURE_TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", bmp: "image/bmp", tif: "image/tiff", tiff: "image/tiff", emf: "image/x-emf", wmf: "image/x-wmf", svg: "image/svg+xml" };

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// A section's settings written again: Word's own elements only (w:, and r:id for its header and footer), not who
// changed it when (w:sectPrChange) nor the editing ids Word keeps (w:rsid...).
function writeXml(n, rid) {
  if (!/^w:/.test(n.n) || n.n === "w:sectPrChange") return "";
  const attrs = Object.entries(n.a || {}).filter(([k]) => (/^w:/.test(k) && !/^w:rsid/.test(k)) || k === "r:id").map(([k, v]) => {
    if (k === "r:id") { const to = rid(v); return to ? ` r:id="${esc(to)}"` : null; }
    return ` ${k}="${esc(v)}"`;
  });
  if (attrs.includes(null)) return "";            // a header or footer that isn't in the file: left out
  const inner = (n.c || []).map((c) => writeXml(c, rid)).join("") + (n.t ? esc(n.t) : "");
  return `<${n.n}${attrs.join("")}${inner ? `>${inner}</${n.n}>` : "/>"}`;
}

// What may be kept at most: the parts (headers, footers and their pictures, each copied once however many relationships
// name it) and their bytes; past that nothing is kept and the Word file is the doc's own (a file made to grow on the way
// out can't). The zip is opened within the same bounds as a Word file brought in on the hosted site.
export const KEEP_LIMITS = { parts: 50, bytes: 20 << 20, zip: { max: 120 << 20, one: 20 << 20, files: 5000 } };

export function keptOfWord(buf, limits = {}) {
  if (!buf?.length) return null;
  let entries;
  try { entries = openZip(buf, { ...ZIP_LIMITS, ...KEEP_LIMITS.zip, ...limits }); } catch { return null; }
  const lower = new Map(entries.map((f) => [f.name.replace(/^\/+/, "").toLowerCase(), f]));
  const get = (name) => (lower.get(String(name).replace(/^\/+/, "").toLowerCase()) || null);
  const budget = xmlBudget(2e6, 120);
  const xml = (name) => { const f = get(name); if (!f) return null; try { return readXml(f.read(), budget); } catch { return null; } };
  const relsOf = (of) => {
    const r = xml(path.posix.join(path.posix.dirname(of), "_rels", path.posix.basename(of) + ".rels"));
    return r ? kids(r, "Relationship").map((x) => ({ id: x.a.Id, type: String(x.a.Type || ""), target: x.a.Target || "", external: /external/i.test(x.a.TargetMode || "") })) : [];
  };
  const inside = (dir, t) => path.posix.normalize(t.startsWith("/") ? t.slice(1) : path.posix.join(dir, t)).replace(/^(\.\.\/)+/, "");
  const main = relsOf("").find((r) => r.type.endsWith("/officeDocument"))?.target?.replace(/^\/+/, "") || "word/document.xml";
  const doc = xml(main);
  const body = doc && kid(doc, "w:body");
  if (!body) return null;
  const docDir = path.posix.dirname(main);
  const docRels = relsOf(main);

  const parts = [], types = [], defaults = new Map(), rels = [], newId = new Map(), copied = new Map();
  let k = 0, bytes = 0;
  const room = (f) => { bytes += f.size || 0; return parts.length < KEEP_LIMITS.parts && bytes <= KEEP_LIMITS.bytes; };
  // Each header and footer the document's sections name, once, with what it points at.
  for (const r of docRels) {
    const kind = /\/(header|footer)$/.exec(r.type)?.[1];
    if (!kind || r.external) continue;
    const from = inside(docDir, r.target), f = get(from);
    if (!f) continue;
    // (one part named by many relationships: one copy, every one of them pointing at it)
    if (copied.has(from)) { newId.set(r.id, copied.get(from)); continue; }
    if (!room(f)) return null;
    k++;
    const name = `word/kept/${kind}${k}.xml`;
    parts.push({ name, data: f.read() });
    types.push([`/${name}`, TYPES[kind]]);
    const id = `rIdK${k}`;
    rels.push({ id, type: `${REL}${kind}`, target: `kept/${kind}${k}.xml` });
    newId.set(r.id, id);
    copied.set(from, id);
    // Its own pictures and links: pictures copied next to it, links as they were.
    let over = false;
    const own = relsOf(from).map((x, j) => {
      if (x.external) return `<Relationship Id="${esc(x.id)}" Type="${esc(x.type)}" Target="${esc(x.target)}" TargetMode="External"/>`;
      const src = get(inside(path.posix.dirname(from), x.target));
      if (!src || !/\/image$/.test(x.type)) return "";
      const ext = (path.posix.extname(src.name).slice(1) || "bin").toLowerCase();
      if (!PICTURE_TYPES[ext]) return "";
      if (!room(src)) { over = true; return ""; }
      const pic = `media/k${k}-${j + 1}.${ext}`;
      parts.push({ name: `word/kept/${pic}`, data: src.read() });
      defaults.set(ext, PICTURE_TYPES[ext]);
      return `<Relationship Id="${esc(x.id)}" Type="${esc(x.type)}" Target="${pic}"/>`;
    }).filter(Boolean);
    if (over) return null;
    if (own.length) parts.push({ name: `word/kept/_rels/${kind}${k}.xml.rels`, data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${own.join("")}</Relationships>` });
  }
  const rid = (v) => newId.get(v) || null;
  // The sections in the order they end: each paragraph of the body that ends one (lib/docx-in.mjs makes a section break
  // of it, numbered the same), then the last, the body's own.
  const sections = [];
  for (const c of body.c) if (c.n === "w:p") { const s = kid(kid(c, "w:pPr"), "w:sectPr"); if (s) sections.push(writeXml(s, rid)); }
  const end = kid(body, "w:sectPr");
  return { parts, types, defaults: [...defaults], rels, sections, last: end ? writeXml(end, rid) : null };
}
