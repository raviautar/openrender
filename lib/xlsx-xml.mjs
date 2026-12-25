// OpenRender: the XML of an Excel file, for lib/xlsx.mjs and its parts: text put in and taken out, and tags found by name.
//
//   esc(text), escText(text)   text for an attribute, and a cell's text; unesc, unescText: back
//   attrs(text) -> {name: value}; on(value): whether one says yes
//   tagEach(xml, tag), tagAll, tagOne -> {a: attributes, body}
//   textOf(xml)                the words in <t>, without how they are said (<rPh>)

// Characters XML can't hold are dropped.
export const esc = (s) => String(s).toWellFormed().replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "");
// A cell's text: at most 32,767 characters, and those XML can't hold as Excel spells them (_x000D_).
const MAX_TEXT = 32767;
export const escText = (s) => esc(String(s).slice(0, MAX_TEXT).replace(/_(?=x[0-9A-Fa-f]{4}_)/g, "_x005F_").replace(/[\u0000-\u0008\u000b-\u001f\ufffe\uffff]/g, (c) => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}_`));
export const unescText = (s) => unesc(s).replace(/_x([0-9A-Fa-f]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
export const unesc = (s) => String(s).replace(/&(lt|gt|quot|apos|amp|#x[0-9a-f]+|#\d+);/gi, (m, e) => {
  const k = e.toLowerCase();
  if (k === "lt") return "<"; if (k === "gt") return ">"; if (k === "quot") return '"'; if (k === "apos") return "'"; if (k === "amp") return "&";
  return String.fromCodePoint(k[1] === "x" ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10));
});
export const attrs = (s) => { const o = {}; for (const m of String(s).matchAll(/([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) o[m[1]] = unesc(m[2] ?? m[3]); return o; };
// (an attribute that is a yes or a no)
export const on = (v) => v === "1" || v === "true";
// One at a time, as a sheet can have a million of them.
export function* tagEach(xml, tag) { for (const m of String(xml).matchAll(new RegExp(`<${tag}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, "g"))) yield { a: attrs(m[1]), body: m[2] ?? "" }; }
export const tagAll = (xml, tag) => [...tagEach(xml, tag)];
export const tagOne = (xml, tag) => tagEach(xml, tag).next().value || null;

// a text in pieces (rich text), without the reading aid over it (rPh)
export const textOf = (xml) => [...String(xml).replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => unescText(m[1] ?? "")).join("");
