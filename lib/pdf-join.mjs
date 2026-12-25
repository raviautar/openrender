// OpenRender: several PDFs that Chrome printed made one, their pages in order, words still words. Only for those: a plain
// table of objects (%PDF-1.4, an xref table and a trailer), as Page.printToPDF writes. Anything else throws, and who
// asked makes the PDF another way. No dependencies.
//
//   joinPdfs([Buffer], {title}) -> Buffer
//   fitPage(Buffer, {w, h}) -> the same PDF, its one page no larger than what is on it (w, h in CSS pixels)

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

// Chrome prints on a page up to a point larger than asked, and the page's ground shows there as a line along the bottom
// and the right edge. The page is made as large as what is on it, and a tenth of a point less at each side, since a viewer
// blends an edge that falls between two of its dots with the ground. The page starts at 0, 0 (some viewers leave a row out
// when it doesn't), so what is on it moves down instead. Written after the end, as a PDF is changed; the rest stays as is.
export function fitPage(pdf, { w, h }) {
  const s = pdf.toString("latin1"), box = /\/MediaBox ?\[0 0 ([\d.]+) ([\d.]+)\]/.exec(s), W = w * 0.75, H = h * 0.75;
  const over = box && [+box[1] - W, +box[2] - H];
  if (!box || s.indexOf("/MediaBox", box.index + 1) > 0 || over.some((v) => v < 0 || v > 2) || over.every((v) => v < 0.02)) return pdf;
  const open = s.lastIndexOf(" 0 obj", box.index), page = /(\d+)$/.exec(s.slice(Math.max(0, open - 12), open))?.[1], from = s.indexOf("<<", open), end = s.indexOf("endobj", box.index);
  const last = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(s.slice(-1024))?.[1], trailer = /trailer\s*<<([^]*?)>>\s*startxref\s+\d+\s+%%EOF\s*$/.exec(s)?.[1], size = Number(/\/Size (\d+)/.exec(trailer || "")?.[1]);
  let text = s.slice(from, end).trim();
  if (!page || !size || !/\/Contents \d+ 0 R/.test(text) || !/\/Type\s*\/Page\b/.test(text)) return pdf;
  const n = (v) => String(+v.toFixed(2)), move = over[1] < 0.02 ? 0 : 0.05, high = move ? H - 0.1 : +box[2];
  const down = `1 0 0 1 0 ${n(high + move - +box[2])} cm\n`;
  text = text.replace(box[0], `/MediaBox [0 0 ${over[0] < 0.02 ? box[1] : n(W - 0.05)} ${n(high)}]`).replace(/\/Contents (\d+) 0 R/, `/Contents [${size} 0 R $1 0 R]`);
  const one = `\n${page} 0 obj\n${text}\nendobj\n`, two = `${size} 0 obj\n<< /Length ${down.length} >>\nstream\n${down}endstream\nendobj\n`;
  const at = pdf.length + 1, row = (o) => `${String(o).padStart(10, "0")} 00000 n \n`;
  const table = `xref\n${page} 1\n${row(at)}${size} 1\n${row(at + one.length - 1)}trailer\n<<${trailer.replace(/\/Size \d+/, `/Size ${size + 1}`)}\n/Prev ${last}>>\nstartxref\n${at - 1 + one.length + two.length}\n%%EOF\n`;
  return Buffer.concat([pdf, Buffer.from(one + two + table, "latin1")]);
}
