// The random slides of test/deck-back-place.test.mjs and test/host-deck-back.test.mjs: a slide of boxes (and sometimes a
// table) with the same words all over it, the file it went out as (its shapes back to front, not in the slide's order),
// and what she does to it in PowerPoint; and a PowerPoint file of her copy, made by hand so its shapes keep their ids.
import { zip } from "../../lib/zip.mjs";
import { pptx, DECK_PROP } from "../../lib/pptx.mjs";
import { readZip } from "../../lib/zip.mjs";
import * as B from "../../viewer/board-source.js";

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

export function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const VOCAB = ["12%", "15%", "Q1", "Q2", "Growth", "Plan", "0", "Open in June", "North", "South", "€9,000", "Close in May"];

// One slide, made at random, and what she does to it in PowerPoint at random. mode: "keyed" (a file from PowerPoint,
// its shapes' ids kept), "ids lost" (made over by another app: only the words in order), "old" (an export from before
// the slide's places were kept). -> {html, section, sent, hers, back, wasSent, rsOf, judge(html, left) -> [what's wrong]}
export function makeCase(rand, mode) {
  const pick = (l) => l[Math.floor(rand() * l.length)];
  const edit = (t) => pick([() => t.replace(/\d/, (d) => String((+d + 3) % 10)), () => `${t} more`, () => pick(VOCAB.filter((v) => v !== t)), () => t.replace(/[a-z]/, "x")])() || "z";
  let q = 0;
  const para = (t) => ({ t, q: q++ });
  // the slide, in its own order: boxes of one to three paragraphs, and sometimes a table
  const shapes = [];
  const nBoxes = 2 + Math.floor(rand() * 4);
  for (let b = 0; b < nBoxes; b++) shapes.push({ id: 2 + b, dom: shapes.length, paras: Array.from({ length: 1 + Math.floor(rand() * 3) }, () => para(pick(VOCAB))) });
  if (rand() < 0.4) { const cols = 2 + Math.floor(rand() * 2); shapes.splice(Math.floor(rand() * shapes.length), 0, { id: 40, table: true, rows: Array.from({ length: 2 }, () => Array.from({ length: cols }, () => para(pick(["0", "0", "12%", "5"])))) }); shapes.forEach((s, i) => (s.dom = i)); }
  const section = `<section>${shapes.map((s) => (s.table ? `<table>${s.rows.map((r) => `<tr>${r.map((c) => `<td data-q="${c.q}">${esc(c.t)}</td>`).join("")}</tr>`).join("")}</table>` : `<div>${s.paras.map((p) => `<p data-q="${p.q}">${esc(p.t)}</p>`).join("")}</div>`)).join("")}</section>`, html = `<!doctype html><html><body>${section}</body></html>`;
  const orig = new Map(shapes.flatMap((s) => (s.table ? s.rows.flat() : s.paras)).map((p) => [p.q, p.t]));
  // the file: the shapes back to front (not the slide's order), each paragraph with its place
  const file = shapes.slice().sort(() => rand() - 0.5);
  const flat = (list) => {
    const paras = [], keys = [], dom = [];
    for (const s of list) {
      if (s.table) s.rows.forEach((r, ri) => r.forEach((c, ci) => { if (c.t) { paras.push(c.t); keys.push(`${s.id}:${ri}.${ci}:0`); dom.push(s.dom); } }));
      else s.paras.filter((p) => p.t).forEach((p, n) => { paras.push(p.t); keys.push(`${s.id}:${n}`); dom.push(s.dom); });
    }
    return { paras, keys, dom };
  };
  const sent = flat(file);
  // what she does in PowerPoint
  const hers = file.map((s) => (s.table ? { ...s, rows: s.rows.map((r) => r.map((c) => ({ ...c }))) } : { ...s, paras: s.paras.map((p) => ({ ...p })) }));
  const boxes = () => hers.filter((s) => !s.table);
  const ops = [];
  for (let n = 1 + Math.floor(rand() * 3); n > 0; n--) {
    // a file whose shapes lost their ids (made over by another app) has only its words in order to go by: a line taken
    // out of one box and another put in the next box at the same spot reads the same as a word changed, so there one
    // line put in or taken out at most, with the other changes
    // (words swapped between two boxes count as such a line too)
    // (and a cell emptied: with a box of the same word put in, the words read as before)
    const structural = ops.some((o) => ["del", "ins", "delbox", "addbox", "swap", "empty"].includes(o));
    const op = pick(mode === "keyed" ? ["edit", "edit", "edit", "del", "ins", "delbox", "addbox", "front", "swap", "cell", "empty", "inbox"] : structural ? ["edit", "edit", "cell"] : ["edit", "edit", "edit", "del", "ins", "delbox", "addbox", "swap", "cell", "empty"]);
    ops.push(op);
    const bx = boxes().filter((s) => s.paras.length), b = bx.length ? pick(bx) : null, tb = hers.find((s) => s.table);
    // (there, words changed into the very words of another line read as those moved: not done)
    const onSlide = () => hers.flatMap((x) => (x.table ? x.rows.flat() : x.paras)).map((p) => p.t);
    const fresh = (t) => { if (mode === "keyed") return edit(t); for (let n = 0; n < 20; n++) { const e = edit(t); if (!onSlide().includes(e) && !orig.has(e) && ![...orig.values()].includes(e)) return e; } return `${t} ${q++}`; };
    // (there too, words put in that stand on the slide already, or swapped with words that stand twice, leave no trace
    // in the words)
    const put = () => (mode === "keyed" ? pick(VOCAB) : fresh(pick(VOCAB)));
    const twice = (t) => onSlide().filter((x) => x === t).length > 1;
    if (op === "edit" && b) { const p = pick(b.paras); p.t = fresh(p.t); }
    else if (op === "del" && b) b.paras.splice(Math.floor(rand() * b.paras.length), 1);
    else if (op === "ins" && b) b.paras.splice(Math.floor(rand() * (b.paras.length + 1)), 0, { t: put(), q: null });
    else if (op === "delbox" && b) hers.splice(hers.indexOf(b), 1);
    else if (op === "addbox") hers.splice(Math.floor(rand() * (hers.length + 1)), 0, { id: 100 + ops.length, paras: [{ t: put(), q: null }] });
    else if (op === "front" && hers.length > 1) { const i = Math.floor(rand() * hers.length); hers.push(hers.splice(i, 1)[0]); }
    else if (op === "swap" && bx.length > 1) { const [x, y] = [pick(bx), pick(bx)]; if (x !== y) { const p1 = pick(x.paras), p2 = pick(y.paras); if (mode === "keyed" || (!twice(p1.t) && !twice(p2.t))) [p1.t, p2.t] = [p2.t, p1.t]; } }
    else if (op === "cell" && tb) { const c = pick(tb.rows.flat()); c.t = fresh(c.t || "0"); }
    else if (op === "empty" && tb) pick(tb.rows.flat()).t = "";
    else if (op === "inbox" && b && b.paras.length > 1) { const p = b.paras.splice(Math.floor(rand() * b.paras.length), 1)[0]; b.paras.splice(Math.floor(rand() * (b.paras.length + 1)), 0, p); }
  }
  const back = flat(hers);
  const truth = new Map([...orig.keys()].map((k) => [k, null]));
  // a box that says word for word what hers says is right, however it got there
  const boxOf = new Map(shapes.flatMap((s) => (s.table ? [] : s.paras.map((p) => [p.q, s]))));
  const sameBox = (k) => { const s = boxOf.get(k), h = s && hers.find((x) => x.id === s.id); return !!s && JSON.stringify(s.paras.map((p) => finals.get(p.q)).filter(Boolean)) === JSON.stringify(h ? h.paras.map((p) => p.t).filter(Boolean) : []); };
  // what her copy has in the same place: the same box (by its id), the same line in it (or the same cell)
  const inPlace = new Map();
  for (const s of shapes) {
    const h = hers.find((x) => x.id === s.id);
    if (!h) continue;
    if (s.table) s.rows.forEach((r, ri) => r.forEach((c, ci) => inPlace.set(c.q, h.rows[ri][ci].t || null)));
    else s.paras.forEach((p, i) => inPlace.set(p.q, h.paras[i]?.t ?? null));
  }
  const added = [];
  for (const s of hers) for (const p of s.table ? s.rows.flat() : s.paras) { if (p.q == null) { if (p.t) added.push(p.t); } else truth.set(p.q, p.t || null); }
  const wasSent = mode === "old" ? { paras: sent.paras } : mode === "ids lost" ? { paras: sent.paras, dom: sent.dom } : sent;
  const rs = mode === "keyed" ? back : { paras: back.paras };
  // the slide after Take it (html) and what stayed on the line (left): a change in the wrong paragraph, or a difference
  // between the slide and her copy that nothing on the line says
  let finals = new Map();
  function judge(html, left) {
    finals = new Map();
    const root = B.parse(html);
    const walk = (n) => { for (const k of B.kids(n)) { const qa = B.attrOf(k, "data-q"); if (qa != null) finals.set(+qa, clean(B.textOf(k, html)) || null); walk(k); } };
    walk(B.nodeAt(root, []));
    const bad = [];
    for (const [k, o] of orig) {
      const f = finals.has(k) ? finals.get(k) : null, t = truth.get(k);
      // a paragraph taken out of a box and another put in its place is the same as one changed: the box says the same
      if (f !== o && f !== t && f !== inPlace.get(k) && !sameBox(k)) bad.push(`wrong place: "${o}" became "${f}" (she made it "${t}")`);
    }
    // what is on the slide now and what her copy says, word for word: each difference is shown on the line
    const now = [...finals.values()].filter(Boolean), hersAll = [...[...truth.values()].filter(Boolean), ...added];
    const minus = (a, b) => { const l = [...b]; return a.filter((x) => { const i = l.indexOf(x); if (i < 0) return true; l.splice(i, 1); return false; }); };
    for (const t of minus(now, hersAll)) if (!left.some((e) => e.was === t)) bad.push(`dropped: "${t}" stays and nothing says it went or changed`);
    for (const t of minus(hersAll, now)) if (!left.some((e) => e.now === t)) bad.push(`dropped: her "${t}" isn't here and nothing says so`);
    return bad;
  }
  return { html, section, sent, hers, back, wasSent, rs, ops, judge, model: { shapes, orig, truth, added, inPlace, q: () => q++ } };
}

// Her copy as a PowerPoint file: slides [{name, shapes (her shapes, in the file's order), renumber?}], source "<id> <stamp>".
// renumber: the shapes get other ids, as a file made over by another app.
const x = (s) => esc(s).replace(/"/g, "&quot;");
const para = (t) => `<a:p>${t ? `<a:r><a:rPr lang="en-US"/><a:t>${x(t)}</a:t></a:r>` : ""}<a:endParaRPr lang="en-US"/></a:p>`;
export function herFile({ source, slides, by = "Femke Jansen" }) {
  const base = readZip(pptx({ title: "Her copy", slides: [{ id: "x", items: [] }], source }));
  const keep = base.filter((f) => !/^ppt\/slides\/|^ppt\/notesSlides\/|^ppt\/presentation\.xml$|^ppt\/_rels\/presentation\.xml\.rels$/.test(f.name));
  const core = keep.find((f) => f.name === "docProps/core.xml");
  if (core) core.data = Buffer.from(core.data.toString().replace(/<cp:lastModifiedBy>[^<]*<\/cp:lastModifiedBy>|<\/cp:coreProperties>/, (m) => `<cp:lastModifiedBy>${x(by)}</cp:lastModifiedBy>${m.startsWith("</") ? m : ""}`));
  const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
  const rels = [], ids = [];
  slides.forEach((s, i) => {
    const sid = (sh) => (s.renumber ? 700 + sh.id : sh.id);
    const shapes = s.shapes.map((sh) => sh.table
      ? `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${sid(sh)}" name="Table ${sid(sh)}"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl>${sh.rows.map((r) => `<a:tr h="1">${r.map((c) => `<a:tc><a:txBody><a:bodyPr/>${para(c.t)}</a:txBody><a:tcPr/></a:tc>`).join("")}</a:tr>`).join("")}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`
      : `<p:sp><p:nvSpPr><p:cNvPr id="${sid(sh)}" name="TextBox ${sid(sh)}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${sh.paras.map((p) => para(p.t)).join("") || para("")}</p:txBody></p:sp>`).join("");
    keep.push({ name: `ppt/slides/slide${i + 1}.xml`, data: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><p:sld ${NS}><p:cSld${s.name ? ` name="${x(s.name)}"` : ""}><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld></p:sld>`) });
    keep.push({ name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: Buffer.from('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>') });
    rels.push(`<Relationship Id="rIdS${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`);
    ids.push(`<p:sldId id="${256 + i}" r:id="rIdS${i + 1}"/>`);
  });
  keep.push({ name: "ppt/presentation.xml", data: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><p:presentation ${NS}><p:sldIdLst>${ids.join("")}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`) });
  keep.push({ name: "ppt/_rels/presentation.xml.rels", data: Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`) });
  return zip(keep, { deflate: true });
}
export { DECK_PROP };
