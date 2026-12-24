// OpenRender sheets: an Excel file of a sheet here, sent out and come back. No dependencies.
//
// sourceParts({id, sent})  the parts that mark the file as this sheet's: docProps/custom.xml (Excel keeps a workbook's
//                          custom properties when it saves) with the sheet's id and which time it was sent
//                          -> {part: {name, data}, type: <Override/>, rel: <Relationship/>}
// readBack(buf)            -> {source, sent, by, comments: [{sheet, cell, author, text, at, replies: [{author, text, at}]}]}
//                          source, sent: what sourceParts wrote, or null; by: who saved it last (lastModifiedBy);
//                          comments: its cell comments, by tab name: Excel's threaded ones with their replies, else its
//                          notes (the older kind, whose author is the note's).
import { openZip } from "./zip.mjs";
import { relsOf, canonXml } from "./xlsx-charts.mjs";

export const SOURCE_PROP = "OpenRender sheet", SENT_PROP = "OpenRender sent";
const FMTID = "{D5CDD505-2E9C-101B-9397-08002B2CF9AE}";
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const unesc = (s) => String(s).replace(/&(lt|gt|quot|apos|amp|#x[0-9a-f]+|#\d+);/gi, (m, e) => {
  const k = e.toLowerCase();
  return k === "lt" ? "<" : k === "gt" ? ">" : k === "quot" ? '"' : k === "apos" ? "'" : k === "amp" ? "&" : String.fromCodePoint(k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
});
const attr = (tag, name) => { const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag); return m ? unesc(m[1] ?? m[2]) : null; };
const texts = (xml) => [...String(xml).replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => unesc(m[1] ?? "")).join("");

export function sourceParts({ id, sent }) {
  const prop = (pid, name, v) => `<property fmtid="${FMTID}" pid="${pid}" name="${esc(name)}"><vt:lpwstr>${esc(v)}</vt:lpwstr></property>`;
  return {
    part: { name: "docProps/custom.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">${prop(2, SOURCE_PROP, id)}${sent ? prop(3, SENT_PROP, sent) : ""}</Properties>` },
    type: '<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/>',
    rel: '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/>',
  };
}

export function readBack(buf) {
  const parts = new Map();
  for (const f of openZip(buf, { max: 300 << 20, one: 200 << 20, files: 5000 })) parts.set(f.name.replace(/^\//, "").toLowerCase(), f);
  const get = (name) => { const f = parts.get(String(name).replace(/^\//, "").toLowerCase()); if (!f) return null; const d = f.read(); return (d[0] === 0xff && d[1] === 0xfe ? d.toString("utf16le") : d.toString("utf8")).replace(/^\ufeff/, ""); };
  const own = (rel) => relsOf(get, "/").find((r) => r.type.endsWith(rel))?.target;
  const custom = get(own("/custom-properties") || "docProps/custom.xml") || "";
  const propOf = (name) => { for (const m of custom.matchAll(/<(?:\w+:)?property\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?property>/g)) if (attr(m[1], "name") === name) return unesc((/<(?:\w+:)?lpwstr>([\s\S]*?)</.exec(m[2]) || [])[1] ?? "").trim() || null; return null; };
  const core = get(own("/core-properties") || "docProps/core.xml") || "";
  const by = unesc((/<(?:\w+:)?lastModifiedBy>([\s\S]*?)</.exec(core) || [])[1] || "").trim() || null;
  const comments = [];
  try {
    const wbPath = own("/officeDocument") || "xl/workbook.xml", wb = canonXml(get(wbPath) || "");
    const rels = new Map(relsOf(get, wbPath).map((r) => [r.id, r.target]));
    const people = new Map();
    for (const r of relsOf(get, wbPath).filter((x) => x.type.endsWith("/person"))) for (const m of (get(r.target) || "").matchAll(/<(?:\w+:)?person\b[^>]*>/g)) people.set(attr(m[0], "id"), attr(m[0], "displayName"));
    for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
      const name = attr(m[0], "name"), path = rels.get(attr(m[0], "r:id") || attr(m[0], "id"));
      if (!name || !path) continue;
      const srels = relsOf(get, path);
      const threaded = srels.find((r) => r.type.endsWith("/threadedComment"));
      if (threaded) {
        const list = [...(get(threaded.target) || "").matchAll(/<(?:\w+:)?threadedComment\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?threadedComment>/g)].map((x) => ({ id: attr(x[1], "id"), parent: attr(x[1], "parentId"), cell: attr(x[1], "ref"), at: attr(x[1], "dT"), author: people.get(attr(x[1], "personId")) || null, text: unesc((/<(?:\w+:)?text>([\s\S]*?)<\/(?:\w+:)?text>/.exec(x[2]) || [])[1] || "").trim() }));
        for (const c of list.filter((x) => !x.parent && x.cell)) comments.push({ sheet: name, cell: c.cell.toUpperCase(), author: c.author, text: c.text, at: c.at, replies: list.filter((x) => x.parent === c.id).map((x) => ({ author: x.author, text: x.text, at: x.at })) });
        continue;
      }
      const notes = srels.find((r) => r.type.endsWith("/comments"));
      if (!notes) continue;
      const xml = get(notes.target) || "", authors = [...(/<(?:\w+:)?authors>([\s\S]*?)<\/(?:\w+:)?authors>/.exec(xml)?.[1] || "").matchAll(/<(?:\w+:)?author>([\s\S]*?)<\/(?:\w+:)?author>/g)].map((a) => unesc(a[1]).trim());
      for (const x of xml.matchAll(/<(?:\w+:)?comment\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?comment>/g)) {
        const author = authors[Number(attr(x[1], "authorId"))] || null;
        // Excel writes the author's name in bold at the start of a note's words: that is who, not what
        let text = texts(x[2]).trim();
        if (author && text.startsWith(`${author}:`)) text = text.slice(author.length + 1).trim();
        if (attr(x[1], "ref") && text) comments.push({ sheet: name, cell: attr(x[1], "ref").toUpperCase(), author, text, at: null, replies: [] });
      }
    }
  } catch {}
  return { source: propOf(SOURCE_PROP), sent: propOf(SENT_PROP), by, comments: comments.slice(0, 200) };
}
