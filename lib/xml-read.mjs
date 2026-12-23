// OpenRender: XML from a file anyone may have made (a PowerPoint's parts), as a tree. No dependencies.
//
//   readXml(buffer or text, budget) -> {n: "a:off", a: {x: "1"}, c: [nodes], t: "its own words"}   the outer element
//
// Only what such a file needs: elements, attributes, words, CDATA. No DTD: a file with a <!DOCTYPE is refused, so it
// can declare no entity, and the only ones read are the five XML has and characters by number. Nothing is ever loaded.
// Names get the prefixes the readers look for (a: p: r: c: ...) whichever ones the file picked. budget: {nodes, depth},
// nodes counted down over every part read with the same one, so a small file can't fill the memory.

export class XmlError extends Error {}
export const xmlBudget = (nodes = 3e6, depth = 200) => ({ nodes, depth });

const X = "http://schemas.openxmlformats.org/", S = "http://purl.oclc.org/ooxml/";
const PREFIX = new Map(Object.entries({
  [`${X}drawingml/2006/main`]: "a", [`${S}drawingml/main`]: "a", [`${X}presentationml/2006/main`]: "p", [`${S}presentationml/main`]: "p",
  [`${X}officeDocument/2006/relationships`]: "r", [`${S}officeDocument/relationships`]: "r", [`${X}drawingml/2006/chart`]: "c", [`${S}drawingml/chart`]: "c",
  [`${X}drawingml/2006/diagram`]: "dgm", [`${S}drawingml/diagram`]: "dgm", [`${X}markup-compatibility/2006`]: "mc", [`${X}package/2006/relationships`]: "",
  [`${X}package/2006/content-types`]: "", [`${X}officeDocument/2006/extended-properties`]: "", [`${X}package/2006/metadata/core-properties`]: "cp",
  "http://purl.org/dc/elements/1.1/": "dc", "http://schemas.microsoft.com/office/drawing/2008/diagram": "dsp",
  "http://schemas.microsoft.com/office/powerpoint/2010/main": "p14", "http://schemas.microsoft.com/office/powerpoint/2015/09/main": "p159",
  "http://schemas.microsoft.com/office/drawing/2016/SVG/main": "asvg", "http://schemas.microsoft.com/office/drawing/2014/chartex": "cx",
  // Word's (lib/docx-in.mjs)
  [`${X}wordprocessingml/2006/main`]: "w", [`${S}wordprocessingml/main`]: "w", [`${X}drawingml/2006/wordprocessingDrawing`]: "wp", [`${S}drawingml/wordprocessingDrawing`]: "wp",
  [`${X}drawingml/2006/picture`]: "pic", [`${S}drawingml/picture`]: "pic", [`${X}officeDocument/2006/math`]: "m", [`${S}officeDocument/math`]: "m",
  "http://schemas.microsoft.com/office/word/2010/wordml": "w14", "http://schemas.microsoft.com/office/word/2012/wordml": "w15",
  "http://schemas.microsoft.com/office/word/2010/wordprocessingShape": "wps", "http://schemas.microsoft.com/office/word/2010/wordprocessingGroup": "wpg",
  "urn:schemas-microsoft-com:vml": "v", "urn:schemas-microsoft-com:office:office": "o",
}));

const NAMED = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
function words(s) {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|[A-Za-z][\w.-]{0,40});?/g, (m, e) => {
    if (e[0] !== "#") return Object.hasOwn(NAMED, e) ? NAMED[e] : "";
    const n = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return n === 9 || n === 10 || n === 13 || (n >= 32 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) && n !== 0xfffe && n !== 0xffff) ? String.fromCodePoint(n) : "";
  });
}

function textOfPart(data) {
  if (typeof data === "string") return data.replace(/^\ufeff/, "");
  if (data[0] === 0xff && data[1] === 0xfe) return data.toString("utf16le").replace(/^\ufeff/, "");
  if (data[0] === 0xfe && data[1] === 0xff) return Buffer.from(data.subarray(0, data.length - (data.length % 2))).swap16().toString("utf16le").replace(/^\ufeff/, "");
  return data.toString("utf8").replace(/^\ufeff/, "");
}

const MOST = 65536;                        // characters of one attribute: nothing read here is longer
const NONE = Object.freeze(Object.create(null));
const NAME = /[^\s\/>=]+/y, SPACE = /\s*/y;
export function readXml(data, budget = xmlBudget()) {
  const s = textOfPart(data);
  const bad = (why) => new XmlError(`its XML is damaged (${why})`);
  const top = { n: "", a: {}, c: [], t: "" }, stack = [top], names = [Object.create(null)], raw = [""];
  let p = 0;
  while (p < s.length) {
    const lt = s.indexOf("<", p);
    const text = s.slice(p, lt < 0 ? s.length : lt), here = stack[stack.length - 1];
    if (text && stack.length > 1) here.t += words(text);
    if (lt < 0) break;
    if (s.startsWith("<!--", lt)) { const e = s.indexOf("-->", lt + 4); if (e < 0) throw bad("a comment has no end"); p = e + 3; continue; }
    if (s.startsWith("<![CDATA[", lt)) { const e = s.indexOf("]]>", lt + 9); if (e < 0) throw bad("a CDATA has no end"); here.t += s.slice(lt + 9, e); p = e + 3; continue; }
    if (s[lt + 1] === "!") throw new XmlError("it declares its own XML (a DOCTYPE), which isn't read");
    if (s[lt + 1] === "?") { const e = s.indexOf("?>", lt + 2); if (e < 0) throw bad("an instruction has no end"); p = e + 2; continue; }
    if (s[lt + 1] === "/") {
      const e = s.indexOf(">", lt);
      if (e < 0) throw bad("a tag has no end");
      if (stack.length < 2 || s.slice(lt + 2, e).trim() !== raw[raw.length - 1]) throw bad("its tags don't match");
      stack.pop(); names.pop(); raw.pop();
      p = e + 1;
      continue;
    }
    // an opening tag: its name, then its attributes
    NAME.lastIndex = lt + 1;
    const nm = NAME.exec(s)?.[0];
    if (!nm) throw bad("a tag has no name");
    let q = NAME.lastIndex, own = null, closed = false, count = 0;
    const at = [];
    for (;;) {
      SPACE.lastIndex = q; SPACE.exec(s); q = SPACE.lastIndex;
      if (q >= s.length) throw bad("a tag has no end");
      if (s[q] === ">") { q++; break; }
      if (s[q] === "/" && s[q + 1] === ">") { closed = true; q += 2; break; }
      NAME.lastIndex = q;
      const k = NAME.exec(s)?.[0];
      if (!k) throw bad("an attribute has no name");
      SPACE.lastIndex = NAME.lastIndex; SPACE.exec(s); q = SPACE.lastIndex;
      if (s[q] !== "=") throw bad("an attribute has no value");
      SPACE.lastIndex = q + 1; SPACE.exec(s); q = SPACE.lastIndex;
      const quote = s[q];
      if (quote !== '"' && quote !== "'") throw bad("an attribute has no quotes");
      const e = s.indexOf(quote, q + 1);
      if (e < 0) throw bad("an attribute has no end");
      const v = words(s.slice(q + 1, Math.min(e, q + 1 + MOST)));
      q = e + 1;
      if (++count > 400) throw bad("a tag has too many attributes");
      if (k === "xmlns" || k.startsWith("xmlns:")) { own ||= Object.create(names[names.length - 1]); own[k === "xmlns" ? "" : k.slice(6)] = PREFIX.has(v) ? PREFIX.get(v) : `?${k.slice(6)}`; }
      else at.push([k, v]);
    }
    const ns = own || names[names.length - 1];
    const called = (k, attr) => {
      const i = k.indexOf(":"), pre = i < 0 ? "" : k.slice(0, i), local = i < 0 ? k : k.slice(i + 1);
      if (attr && i < 0) return k;
      const to = ns[pre] ?? pre;
      return to ? `${to}:${local}` : local;
    };
    const a = at.length ? Object.create(null) : NONE;
    for (const [k, v] of at) a[called(k, true)] = v;
    if (--budget.nodes < 0) throw new XmlError("there is more in it than fits here");
    const node = { n: called(nm, false), a, c: [], t: "" };
    if (stack.length === 1 && top.c.length) throw bad("it has two outer elements");
    here.c.push(node);
    if (!closed) {
      if (stack.length > budget.depth) throw bad("it is nested too deep");
      stack.push(node); names.push(ns); raw.push(nm);
    }
    p = q;
  }
  if (stack.length > 1) throw bad("its end is missing");
  if (!top.c.length) throw bad("there is nothing in it");
  return top.c[0];
}

// Looking things up: kid(node, "p:spPr", "a:xfrm") the first by that path, kids(node, name) all of one name.
export const kid = (node, ...path) => { let x = node; for (const n of path) { x = x?.c.find((k) => k.n === n); if (!x) return null; } return x || null; };
export const kids = (node, name) => (node ? node.c.filter((k) => k.n === name) : []);
// Every element of a name inside, however deep, in order.
export function within(node, name) {
  const out = [], todo = node ? [...node.c].reverse() : [];
  while (todo.length) { const x = todo.pop(); if (x.n === name) out.push(x); for (let i = x.c.length - 1; i >= 0; i--) todo.push(x.c[i]); }
  return out;
}
