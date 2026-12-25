// OpenRender: several PDFs that Chrome printed made one, their pages in order, words still words. Only for those: a plain
// table of objects (%PDF-1.4, an xref table and a trailer), as Page.printToPDF writes. Anything else throws, and who
// asked makes the PDF another way. No dependencies.
//
//   joinPdfs([Buffer], {title}) -> Buffer

import { pdfFile } from "./pdf-images.mjs";

// A reference to another object, outside the words of a string (which may hold anything).
const REF = /\((?:\\[^]|[^\\()])*\)|<[\da-fA-F\s]*>|\b(\d+) \d+ R\b/g;
const refsIn = (d) => [...d.matchAll(REF)].map((m) => m[1]).filter(Boolean).map(Number);

function read(buf) {
  const s = buf.toString("latin1"), at = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(s.slice(-1024))?.[1]);
  if (!Number.isFinite(at) || !/^xref\s/.test(s.slice(at, at + 6))) throw new Error("no table of objects");
  const where = new Map(), section = /\s*(\d+) (\d+)\s*?\n/y;
  let i = at + 4;
  for (let m; section.lastIndex = i, (m = section.exec(s));) {
    i = section.lastIndex;
    for (let k = 0; k < Number(m[2]); k++, i += 20) if (s[i + 17] === "n") where.set(Number(m[1]) + k, Number(s.slice(i, i + 10)));
  }
  const trailer = /trailer\s*<<([^]*?)>>\s*startxref/.exec(s.slice(i))?.[1], root = Number(/\/Root (\d+) \d+ R/.exec(trailer || "")?.[1]);
  if (!root || /\/Encrypt\b|\/Prev\b/.test(trailer)) throw new Error("no root, or a file changed since it was printed");
  // An object: its text, and what its stream holds when it has one.
  const get = (n) => {
    const from = where.get(n);
    if (from == null) return { text: "null", data: null };
    const head = /\d+ \d+ obj\s*/y;
    head.lastIndex = from;
    if (!head.exec(s)) throw new Error(`object ${n} isn't where the table says`);
    const b = head.lastIndex, end = s.indexOf("endobj", b), st = />>\s*stream\r?\n/g;
    st.lastIndex = b;
    const m = st.exec(s);
    if (end < 0) throw new Error(`object ${n} has no end`);
    if (!m || m.index > end) return { text: s.slice(b, end).trim(), data: null };
    const text = s.slice(b, m.index + 2), len = /\/Length (\d+)( \d+ R)?/.exec(text), size = len?.[2] ? Number(get(Number(len[1])).text) : Number(len?.[1]);
    if (!Number.isFinite(size)) throw new Error(`object ${n} has no length`);
    return { text: text.replace(/\/Length \d+ \d+ R/, `/Length ${size}`), data: buf.subarray(st.lastIndex, st.lastIndex + size) };
  };
  const pages = [];
  const walk = (n, deep = 0) => {
    const { text } = get(n);
    if (/\/Type\s*\/Pages\b/.test(text)) { if (deep > 20) throw new Error("pages in pages"); for (const k of refsIn(/\/Kids\s*\[([^\]]*)\]/.exec(text)?.[1] || "")) walk(k, deep + 1); } else pages.push(n);
  };
  walk(Number(/\/Pages (\d+) \d+ R/.exec(get(root).text)?.[1]));
  if (!pages.length) throw new Error("no pages");
  return { get, pages };
}

export function joinPdfs(list, { title = "" } = {}) {
  const objs = [null, null], kids = [];      // 1: the catalog, 2: the pages (pdfFile fills them in)
  for (const buf of list) {
    const { get, pages } = read(buf), now = new Map(), todo = [];
    const as = (n) => { if (!now.has(n)) { objs.push(null); now.set(n, objs.length); todo.push(n); } return now.get(n); };
    const of = new Set(pages);
    for (const p of pages) kids.push(as(p));
    while (todo.length) {
      const n = todo.pop();
      let { text, data } = get(n);
      // Its page tree is ours now; the marks for a screen reader's tree go, as that tree stays behind.
      if (of.has(n)) text = text.replace(/\/Parent \d+ \d+ R/, "").replace(/\/StructParents \d+/, "").replace(/^<</, "<< /Parent 2 0 R");
      text = text.replace(/\/StructParent \d+/g, "").replace(REF, (all, to) => (to ? `${as(Number(to))} 0 R` : all));
      const head = Buffer.from(text, "latin1");
      objs[now.get(n) - 1] = data ? Buffer.concat([head, Buffer.from("\nstream\n", "latin1"), data, Buffer.from("\nendstream", "latin1")]) : head;
    }
  }
  return pdfFile(objs, kids, title);
}
