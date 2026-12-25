// OpenRender: a PowerPoint file's own masters and layouts, kept with the deck made of it and written into the PowerPoint
// that goes out again, so PowerPoint's New Slide offers that file's layouts by their names (Title Slide, Section Header,
// ...) and each slide is on the layout it came from. No dependencies.
//
// keepTemplate(parts, main, pres) -> {files: [[name, Buffer]], manifest} | null
//   at import (lib/pptx-read.mjs): every part a master reaches (its layouts, themes, pictures, tags), as it is, and what
//   to know of them: manifest {v, size: [cx, cy] of its slides, masters: [{part, id}], layouts: [{part, name, type, master, phs: [{type, idx}]}],
//   parts: [{part, file, ct, rels: [{id, type, to | out}]}]}. part: the path in the file, in lower case; file: where it
//   is kept, under project/pptx/. null when the file has no master or it is too big to keep (TEMPLATE_MOST bytes).
// templateOut(manifest, bytesOf(file), {w, h} of the deck, in pixels) -> {files: [{name, data}], overrides: [[partName, ct]], defaults: [[ext, ct]],
//   masters: [{name, id}], theme, layoutName(part), placesOf(name), layoutFor({part, layout}), partFor({part, layout})}
//   at export (lib/pptx.mjs): those parts again under names of this file, their relationships pointed at the new names,
//   and in the deck's size: a file 10 inches wide (Google Slides) is 13.33 here, so its masters and layouts grow along.
//   layoutFor: a slide's layout, by the part it came from or, for a slide made here, by its layout's kind.
//   placesOf(name): the title and body placeholders a slide on that layout links its words to.

export const TEMPLATE_MOST = 12 * 1024 * 1024;
const SKIP = new Set(["slide", "notesSlide", "notesMaster", "handoutMaster", "presentation", "comments", "commentAuthors"]);
const RELS = "http://schemas.openxmlformats.org/package/2006/relationships";

const lower = (s) => String(s || "").toLowerCase();
const relsPath = (part) => { const i = part.lastIndexOf("/"); return `${part.slice(0, i + 1)}_rels/${part.slice(i + 1)}.rels`; };
const extOf = (p) => (/\.([a-z0-9]{1,8})$/i.exec(p)?.[1] || "bin").toLowerCase();
const attr = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
function resolve(from, target) {
  const t = String(target).split("#")[0];
  if (t.startsWith("/")) return t.slice(1);
  const parts = from.split("/").slice(0, -1);
  for (const seg of t.split("/")) { if (seg === "..") parts.pop(); else if (seg && seg !== ".") parts.push(seg); }
  return parts.join("/");
}
const kidsOf = (node, name) => (node?.c || []).filter((k) => k.n === name);
const kidOf = (node, name) => (node?.c || []).find((k) => k.n === name) || null;
function within(node, name, out = []) { for (const k of node?.c || []) { if (k.n === name) out.push(k); within(k, name, out); } return out; }

// A layout's placeholders: {type, idx}, type "obj" where it names none (PowerPoint's own default).
function placeholders(root) {
  const tree = kidOf(kidOf(root, "p:cSld"), "p:spTree");
  return within(tree, "p:ph").slice(0, 40).map((ph) => ({ type: ph.a.type || "obj", idx: ph.a.idx != null ? Number(ph.a.idx) || 0 : 0 }));
}

// Where a deck keeps them: pptx/template.json and the parts, in one zip.
export const TEMPLATE_ZIP = "project/pptx/template.zip";
export function keepTemplate(parts, main, pres) {
  const ctXml = parts.xml("[Content_Types].xml");
  const over = new Map(), defs = new Map();
  for (const o of kidsOf(ctXml, "Override")) over.set(lower(String(o.a.PartName || "").replace(/^\//, "")), String(o.a.ContentType || ""));
  for (const d of kidsOf(ctXml, "Default")) defs.set(lower(d.a.Extension), String(d.a.ContentType || ""));
  const presRels = rawRels(parts, lower(main));
  const masters = [];
  for (const m of kidsOf(kidOf(pres, "p:sldMasterIdLst"), "p:sldMasterId").slice(0, 20)) {
    const r = presRels.find((x) => x.id === m.a["r:id"] && x.to);
    if (r && parts.has(r.to)) masters.push({ part: r.to, id: String(m.a.id || "") });
  }
  if (!masters.length) return null;
  const seen = new Map(), queue = masters.map((m) => m.part);
  let bytes = 0;
  while (queue.length) {
    const p = queue.shift();
    if (seen.has(p) || !parts.has(p)) continue;
    if (seen.size >= 400) return null;
    const data = parts.bytes(p);
    if (!data) continue;
    bytes += data.length;
    if (bytes > TEMPLATE_MOST) return null;
    const rels = rawRels(parts, p).filter((r) => r.out || (r.to && !SKIP.has(r.short)));
    seen.set(p, { part: p, data, ct: over.get(p) || defs.get(extOf(p)) || "application/octet-stream", rels });
    for (const r of rels) if (r.to) queue.push(r.to);
  }
  const files = [], list = [];
  for (const [p, it] of seen) {
    const file = `pptx/part-${list.length + 1}.${extOf(p)}`;
    files.push([file, it.data]);
    list.push({ part: p, file, ct: it.ct, rels: it.rels.map(({ id, type, to, out }) => (out ? { id, type, out } : { id, type, to })) });
  }
  const layouts = [];
  for (const m of masters) for (const r of rawRels(parts, m.part)) {
    if (r.short !== "slideLayout" || !seen.has(r.to) || layouts.some((l) => l.part === r.to)) continue;
    const root = parts.xml(r.to);
    if (root?.n !== "p:sldLayout") continue;
    layouts.push({ part: r.to, name: String(kidOf(root, "p:cSld")?.a.name || "").replace(/\s+/g, " ").trim().slice(0, 100), type: root.a.type || "cust", master: m.part, phs: placeholders(root) });
  }
  const sz = kidOf(pres, "p:sldSz")?.a, side = (v, d) => (Number(v) > 0 ? Math.min(51206400, Math.max(914400, Number(v))) : d);
  const manifest = { v: 1, size: [side(sz?.cx, 12192000), side(sz?.cy, 6858000)], masters, layouts, parts: list };
  files.push(["pptx/template.json", Buffer.from(JSON.stringify(manifest, null, 1) + "\n")]);
  return { files, manifest };
}

function rawRels(parts, part) {
  const out = [];
  for (const r of kidsOf(parts.xml(relsPath(part)), "Relationship").slice(0, 2000)) {
    const type = String(r.a.Type || ""), short = type.split("/").pop(), target = String(r.a.Target || "");
    if (!r.a.Id || !type) continue;
    out.push(r.a.TargetMode === "External" ? { id: r.a.Id, type, short, out: target } : { id: r.a.Id, type, short, to: lower(resolve(part, target)) });
  }
  return out;
}

// Which of the file's layouts a slide made here goes on, by its layout of ours (viewer/slide-layouts.js).
const KIND = { title: ["title"], closing: ["title"], section: ["secHead"], "two-columns": ["twoObj", "twoTxTwoObj"], "image-caption": ["picTx", "objTx"], blank: ["blank"], "title-only": ["titleOnly"] };

// A master or a layout in another size: its places and boxes by the slide's width and height, as a deck here takes another
// size (viewer/slide-layouts.js rescaleSlide), its words, lines, insets and shadows by the short side, which every slide
// here has alike. Only whole numbers in these places; the rest of the file stays as it is.
const EMU = 6350;      // a slide pixel (lib/pptx.mjs)
const SIZED = {
  off: { x: "x", y: "y" }, chOff: { x: "x", y: "y" }, ext: { cx: "x", cy: "y" }, chExt: { cx: "x", cy: "y" }, gridCol: { w: "x" }, tr: { h: "y" },
  ln: { w: "f" }, bodyPr: { lIns: "f", tIns: "f", rIns: "f", bIns: "f" }, tcPr: { marL: "f", marR: "f", marT: "f", marB: "f" },
  pPr: { marL: "f", marR: "f", indent: "f", defTabSz: "f" }, tab: { pos: "f" }, rPr: { sz: "f", spc: "f" }, spcPts: { val: "f" }, buSzPts: { val: "f" },
  outerShdw: { blurRad: "f", dist: "f" }, innerShdw: { blurRad: "f", dist: "f" }, reflection: { blurRad: "f", dist: "f" }, glow: { rad: "f" }, softEdge: { rad: "f" }, blur: { rad: "f" }, tile: { tx: "x", ty: "y" },
};
for (const k of ["lnL", "lnR", "lnT", "lnB", "lnTlToBr", "lnBlToTr"]) SIZED[k] = SIZED.ln;
for (const k of ["defPPr", ...Array.from({ length: 9 }, (_, i) => `lvl${i + 1}pPr`)]) SIZED[k] = SIZED.pPr;
for (const k of ["defRPr", "endParaRPr"]) SIZED[k] = SIZED.rPr;
export function sizedXml(xml, by) {
  return xml.replace(/<(?:[\w.-]+:)?(\w+)(\s[^<>]*?)(\/?)>/g, (tag, name, attrs) => {
    const at = Object.hasOwn(SIZED, name) ? SIZED[name] : null;
    return !at ? tag : tag.replace(attrs, () => attrs.replace(/(\s)(\w+)(\s*=\s*)(["'])(-?\d+)\4/g, (m, sp, k, eq, q, v) => (Object.hasOwn(at, k) ? `${sp}${k}${eq}${q}${Math.round(Number(v) * by[at[k]])}${q}` : m)));
  });
}
function sizing(manifest, { w, h } = {}) {
  const [cx, cy] = Array.isArray(manifest.size) ? manifest.size.map(Number) : [];
  if (!(cx > 0 && cy > 0 && w > 0 && h > 0)) return null;
  const by = { x: (w * EMU) / cx, y: (h * EMU) / cy, f: (Math.min(w, h) * EMU) / Math.min(cx, cy) };
  return Object.values(by).every((v) => Math.abs(v - 1) < 0.002) ? null : by;
}

export function templateOut(manifest, bytesOf, deck = {}) {
  if (!manifest || manifest.v !== 1 || !Array.isArray(manifest.parts) || !Array.isArray(manifest.masters) || !manifest.masters.length) return null;
  // (as import keeps it: at most 400 parts, each its own file, TEMPLATE_MOST bytes in all; the zip can be written by hand)
  if (manifest.parts.length > 400 || new Set(manifest.parts.map((p) => p?.file)).size < manifest.parts.length) return null;
  let read = 0;
  const names = new Map(), counts = { master: 0, layout: 0, theme: 0, other: 0 }, used = new Set();
  for (const p of manifest.parts) {
    const ct = String(p.ct || "");
    let name;
    if (/slideMaster\+xml$/.test(ct)) name = `ppt/slideMasters/slideMaster${++counts.master}.xml`;
    else if (/slideLayout\+xml$/.test(ct)) name = `ppt/slideLayouts/slideLayout${++counts.layout}.xml`;
    else if (/theme\+xml$/.test(ct)) name = `ppt/theme/theme${10 + ++counts.theme}.xml`;
    else { const dir = /^ppt\/([a-z0-9]+)\//.exec(p.part)?.[1] || "media"; name = `ppt/${dir}/template${++counts.other}.${extOf(p.part)}`; }
    if (used.has(lower(name))) return null;
    used.add(lower(name));
    names.set(p.part, name);
  }
  const files = [], overrides = [], defaults = new Map(), by = sizing(manifest, deck);
  for (const p of manifest.parts) {
    let data = bytesOf(p.file);
    if (!data || (read += data.length) > TEMPLATE_MOST) return null;
    if (by && /slide(Master|Layout)\+xml$/.test(p.ct)) {
      if (data[0] > 0xf7 || !data[0] || !data[1]) return null;      // (UTF-16: not one to write numbers into)
      data = Buffer.from(sizedXml(data.toString("utf8"), by));
    }
    const name = names.get(p.part);
    files.push({ name, data });
    if (/\+xml$/.test(p.ct) || extOf(name) === "xml") overrides.push([`/${name}`, p.ct]);
    else defaults.set(extOf(name), p.ct);
    const rels = (p.rels || []).map((r) => {
      if (r.out != null) return `<Relationship Id="${attr(r.id)}" Type="${attr(r.type)}" Target="${attr(r.out)}" TargetMode="External"/>`;
      const to = names.get(r.to);
      return to ? `<Relationship Id="${attr(r.id)}" Type="${attr(r.type)}" Target="/${attr(to)}"/>` : "";
    }).join("");
    if (rels) files.push({ name: relsPath(name), data: Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${RELS}">${rels}</Relationships>`) });
  }
  const masters = manifest.masters.map((m) => ({ name: names.get(m.part), id: m.id })).filter((m) => m.name);
  const m0 = manifest.parts.find((p) => p.part === manifest.masters[0].part);
  const theme = names.get(m0?.rels?.find((r) => /\/theme$/.test(r.type))?.to) || null;
  const layouts = (manifest.layouts || []).filter((l) => names.has(l.part));
  const first = layouts.filter((l) => l.master === manifest.masters[0].part);
  const byType = (...types) => types.map((t) => first.find((l) => l.type === t)).find(Boolean);
  const layoutName = (part) => names.get(lower(part)) || null;
  function pick({ part = null, layout = null } = {}) {
    const own = part && layouts.find((l) => l.part === lower(part));
    return own || byType(...(KIND[layout] || []), "obj", "tx") || first[0] || layouts[0] || null;
  }
  const layoutFor = (s) => { const l = pick(s); return l ? names.get(l.part) : null; };
  // the part in the file it came from (deck.json pptxLayouts[].part)
  const partFor = (s) => pick(s)?.part || null;
  // A slide's title and body as that layout's own placeholders: a Title Slide's centred title and subtitle, a Section
  // Header's title and text, a body in the place with the lowest number past the title.
  function placesOf(name) {
    const l = layouts.find((x) => names.get(x.part) === name);
    if (!l) return null;
    const t = l.phs.find((p) => p.type === "ctrTitle") || l.phs.find((p) => p.type === "title");
    const b = l.phs.filter((p) => ["body", "obj", "subTitle"].includes(p.type) && p.idx > 0).sort((a, c) => a.idx - c.idx)[0];
    return {
      title: t ? `<p:ph type="${t.type}"/>` : null,
      body: b ? `<p:ph${b.type === "obj" ? "" : ` type="${b.type}"`} idx="${b.idx}"/>` : null,
    };
  }
  return { files, overrides, defaults: [...defaults], masters, theme, layoutName, placesOf, layoutFor, partFor, names: layouts.map((l) => l.name) };
}

// Whether a slide's shapes from the master and its layout (data-oa-master, lib/pptx-read.mjs) are not the ones its layout
// has (deck.json pptxLayouts[].decor): one changed, taken off or added here, or a slide that hides them in the file. Such
// a slide goes out hiding its layout's shapes, with its own.
export function ownMaster(html, decor) {
  return marked(html) !== marked(decor);
}
// Each element marked data-oa-master, whole: from its tag to the one that closes it, its words on the lines after too
// (one that is never closed: its tag). One pass, however odd the HTML: it is done on the server.
const VOID = /^(img|br|hr|input|meta|link|source|wbr|area|col|embed|param|track)$/i;
function marked(t) {
  const out = [], s = String(t || ""), open = new Map();
  let inside = 0;
  for (const m of s.matchAll(/<(\/?)([a-zA-Z][\w-]*)([^<>]*)>/g)) {
    const [tag, end, name, rest] = m, key = name.toLowerCase(), stack = open.get(key) || open.set(key, []).get(key);
    if (end) {
      const o = stack.pop();
      if (o?.piece) { inside--; o.piece.text = s.slice(o.at, m.index + tag.length); }
      continue;
    }
    // (one inside another goes with it)
    const piece = !inside && /\sdata-oa-master="[^"]*"/.test(rest) ? { text: tag } : null, closed = VOID.test(name) || rest.endsWith("/");
    if (piece) out.push(piece);
    if (!closed) { stack.push({ at: m.index, piece }); if (piece) inside++; }
  }
  return out.map((p) => p.text.replace(/\s+/g, " ").trim()).join("\n");
}
