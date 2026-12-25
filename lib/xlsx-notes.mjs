// OpenRender: the notes and links on a sheet's cells in an Excel file, written and read by our own code.
//
//   writeNotes(cells, n) -> null, or {n, at, rels, parts: [{name, data}]}   the n-th sheet with notes: Excel's classic notes,
//                           which every version shows, and the drawing they need; at: what the sheet's XML says of them
//   writeLinks(cells, {book, inFile}) -> {xml, rels}   a sheet's <hyperlinks>; inFile: a tab's id -> its name in the file
//   readNotes(get, path) -> [[a, text]]      notes, and comments with their replies ("Ann: Is this right?" a line each)
//   readLinks(xml, get, path) -> [[a, link]]  as a cell here has them (viewer/sheet-shape.js fitLink); one that leads to a file
//                           on somebody's disk isn't among them

import { addr, parseAddr, parseRange } from "../viewer/sheet-formula.js";
import { fitLink, MAX_NOTE } from "../viewer/sheet-shape.js";
import { relsOf, canonXml } from "./xlsx-charts.mjs";

const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const esc = (s) => String(s).toWellFormed().replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");
const unesc = (s) => String(s).replace(/&(lt|gt|quot|apos|amp|#x[0-9a-f]+|#\d+);/gi, (m, e) => {
  const k = e.toLowerCase(), n = k[0] === "#" ? (k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10)) : null;
  return n != null ? (n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "") : { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[k];
});
const attrs = (s) => { const o = {}; for (const m of String(s).matchAll(/([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) o[m[1]] = unesc(m[2] ?? m[3]); return o; };
const tags = (xml, tag) => [...String(xml ?? "").matchAll(new RegExp(`<${tag}\\b((?:[^>"']|"[^"]*"|'[^']*')*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, "g"))].map((m) => ({ a: attrs(m[1]), body: m[2] ?? "" }));
// row by row, as Excel writes them
const inOrder = (cells, key) => Object.keys(cells).filter((a) => cells[a]?.[key]).map((a) => ({ a, p: parseAddr(a) })).filter((x) => x.p).sort((x, y) => x.p.r - y.p.r || x.p.c - y.p.c);

export function writeNotes(cells, n) {
  const list = inOrder(cells, "note");
  if (!list.length) return null;
  const comments = `${XML}<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors><author></author></authors><commentList>${list.map(({ a }) => `<comment ref="${a}" authorId="0"><text><t xml:space="preserve">${esc(cells[a].note)}</t></text></comment>`).join("")}</commentList></comments>`;
  const shape = ({ a, p }, i) => {
    // about as high as its words need, so nothing has to be stretched to be read
    const lines = Math.min(20, String(cells[a].note).split("\n").reduce((k, l) => k + Math.max(1, Math.ceil(l.length / 28)), 0) + 1), top = Math.max(0, p.r - 1);
    return `<v:shape id="_x0000_s${n * 1024 + 1 + i}" type="#_x0000_t202" style="position:absolute;visibility:hidden" fillcolor="#ffffe1" o:insetmode="auto"><v:fill color2="#ffffe1"/><v:shadow on="t" color="black" obscured="t"/><v:path o:connecttype="none"/><v:textbox style="mso-direction-alt:auto"><div style="text-align:left"></div></v:textbox><x:ClientData ObjectType="Note"><x:MoveWithCells/><x:SizeWithCells/><x:Anchor>${p.c + 1}, 15, ${top}, 4, ${p.c + 3}, 15, ${top + Math.max(3, lines)}, 4</x:Anchor><x:AutoFill>False</x:AutoFill><x:Row>${p.r}</x:Row><x:Column>${p.c}</x:Column></x:ClientData></v:shape>`;
  };
  // (a block of shape numbers holds 1,023, so a sheet with more takes the blocks after it)
  const blocks = Array.from({ length: Math.ceil((list.length + 1) / 1024) }, (_, i) => n + i).join(",");
  const vml = `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="${blocks}"/></o:shapelayout><v:shapetype id="_x0000_t202" coordsize="21600,21600" o:spt="202" path="m,l,21600r21600,l21600,xe"><v:stroke joinstyle="miter"/><v:path gradientshapeok="t" o:connecttype="rect"/></v:shapetype>${list.map(shape).join("")}</xml>`;
  return {
    n, at: '<legacyDrawing r:id="rIdNotes"/>',
    rels: `<Relationship Id="rIdNotes" Type="${REL}/vmlDrawing" Target="../drawings/vmlDrawing${n}.vml"/><Relationship Id="rIdComments" Type="${REL}/comments" Target="../comments${n}.xml"/>`,
    parts: [{ name: `xl/comments${n}.xml`, data: comments }, { name: `xl/drawings/vmlDrawing${n}.vml`, data: vml }],
  };
}

export function writeLinks(cells, { book, inFile }) {
  const rels = [], out = [];
  for (const { a } of inOrder(cells, "link").slice(0, 65000)) {
    const link = fitLink(cells[a].link);
    if (!link) continue;
    if (link.startsWith("#")) {
      // cells of this book, by the name their tab has in the file
      const m = /^#(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(link), tab = m && (m[1] != null ? m[1].replace(/''/g, "'") : m[2]).toLowerCase();
      const s = m && book.sheets.find((x) => x.name.toLowerCase() === tab);
      out.push(`<hyperlink ref="${a}" location="${esc(m ? `'${(s ? inFile.get(s.id) : tab).replace(/'/g, "''")}'!${m[3]}` : link.slice(1))}"/>`);
      continue;
    }
    // Excel keeps the part after # apart
    const i = /^https?:/i.test(link) ? link.indexOf("#") : -1, id = `rIdL${rels.length + 1}`;
    rels.push(`<Relationship Id="${id}" Type="${REL}/hyperlink" Target="${esc(i > 0 ? link.slice(0, i) : link)}" TargetMode="External"/>`);
    out.push(`<hyperlink ref="${a}" r:id="${id}"${i > 0 && link.length > i + 1 ? ` location="${esc(link.slice(i + 1))}"` : ""}/>`);
  }
  return { xml: out.length ? `<hyperlinks>${out.join("")}</hyperlinks>` : "", rels: rels.join("") };
}

const words = (xml) => [...String(xml).replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unesc(m[1])).join("").replace(/\r\n?/g, "\n").trim();

export function readNotes(get, path) {
  const out = new Map(), rels = relsOf(get, path), part = (r) => canonXml(get(r.target) || "") || "";
  const put = (ref, text) => { const p = parseAddr(String(ref || "")); if (p && text) out.set(addr(p.r, p.c), text.slice(0, MAX_NOTE)); };
  for (const r of rels.filter((x) => x.type.endsWith("/comments"))) for (const c of tags(part(r), "comment")) put(c.a.ref, words(c.body));
  // the newer comments, which leave a note in their place that says to get a newer Excel
  const threads = rels.filter((x) => x.type.endsWith("/threadedComment"));
  if (threads.length) {
    const people = new Map(tags(canonXml(get("xl/persons/person.xml") || "") || "", "person").map((p) => [p.a.id, p.a.displayName])), by = new Map();
    for (const r of threads) for (const c of tags(part(r), "threadedComment")) {
      const text = unesc(tags(c.body, "text")[0]?.body ?? "").trim(), who = people.get(c.a.personId);
      if (c.a.ref && text) (by.get(c.a.ref) || by.set(c.a.ref, []).get(c.a.ref)).push(who ? `${who}: ${text}` : text);
    }
    for (const [ref, lines] of by) put(ref, lines.join("\n"));
  }
  return out;
}

export function readLinks(xml, get, path) {
  const list = tags(tags(xml, "hyperlinks")[0]?.body, "hyperlink"), out = new Map();
  if (!list.length) return out;
  // (relsOf reads a target as a part of the file; a web address is none)
  const i = path.lastIndexOf("/"), rels = new Map(tags(get(`${path.slice(0, i)}/_rels/${path.slice(i + 1)}.rels`) || "", "(?:\\w+:)?Relationship").map((r) => [r.a.Id, r.a.Target]));
  for (const h of list) {
    const g = parseRange(h.a.ref || ""), to = h.a["r:id"] ? rels.get(h.a["r:id"]) : null, more = h.a.location;
    // (a scheme that isn't there would make https of a file's name)
    const link = to ? (/^(https?|mailto|tel):/i.test(to) ? fitLink(encoded(more ? `${to}#${more}` : to)) : null) : more ? fitLink(`#${more.replace(/^#/, "").replace(/\$/g, "")}`) : null;
    if (!g || !link) continue;
    for (let r = g.r1; r <= Math.min(g.r2, g.r1 + 999); r++) for (let c = g.c1; c <= Math.min(g.c2, g.c1 + 99); c++) out.set(addr(r, c), link);
  }
  return out;
}
const encoded = (s) => s.trim().replace(/\s/g, "%20");
