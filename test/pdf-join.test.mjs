// Several printed PDFs made one (lib/pdf-join.mjs): the pages in order, each with its own things, streams byte for byte,
// words in a string left alone, and a file that isn't of that plain kind refused. No browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fitPage, joinPdfs } from "../lib/pdf-join.mjs";
import { pdfPages } from "../lib/docs.mjs";

// A PDF of the kind Chrome writes: objects, a table, a trailer. objs: ["text" or ["text", stream]] from object 1 on.
function pdf(objs, root = 1) {
  const parts = [Buffer.from("%PDF-1.4\n%\xd3\xeb\xe9\xe1\n", "latin1")], at = [];
  let n = parts[0].length;
  objs.forEach((o, i) => {
    const [text, data] = Array.isArray(o) ? o : [o, null];
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n${text}`, "latin1"), ...(data ? [Buffer.from("\nstream\n", "latin1"), data, Buffer.from("\nendstream", "latin1")] : []), Buffer.from("\nendobj\n", "latin1")]);
    at.push(n); n += b.length; parts.push(b);
  });
  parts.push(Buffer.from(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size ${objs.length + 1}\n/Root ${root} 0 R>>\nstartxref\n${n}\n%%EOF\n`, "latin1"));
  return Buffer.concat(parts);
}
const one = (words, w, more = "") => pdf([
  "<</Type /Catalog\n/Pages 2 0 R\n/StructTreeRoot 7 0 R>>", "<</Type /Pages\n/Count 1\n/Kids [3 0 R]>>",
  `<</Type /Page\n/Resources <</Font <</F4 4 0 R>>>>\n/MediaBox [0 0 ${w} 300]\n/Contents 5 0 R\n/StructParents 0\n/Tabs /S\n/Parent 2 0 R${more}>>`,
  "<</Type /Font\n/Subtype /Type3\n/ToUnicode 6 0 R>>", [`<</Length ${Buffer.byteLength(words)}>>`, Buffer.from(words)], ["<</Length 8 0 R>>", Buffer.from("cmap \n endobj \x00\xff", "latin1")], "<</Type /StructTreeRoot /K 3 0 R>>", "16",
]);

test("pages in order, each with its own font and words; streams as they were; a reader's tree left behind", () => {
  const a = one("(Order seeds) Tj", 400), b = one("(Greenhouse) Tj", 700, "\n/Annots [<</Type /Annot /A <</URI (https://a.example/3 0 R)>>>>]"), out = joinPdfs([a, b, a], { title: "Garden ☘" }), s = out.toString("latin1");
  assert.equal(pdfPages(out), 3);
  assert.deepEqual([...s.matchAll(/\/MediaBox \[0 0 (\d+)/g)].map((m) => m[1]).sort(), ["400", "400", "700"]);
  const kids = /\/Kids \[([^\]]*)\]/.exec(s)[1].match(/\d+(?= 0 R)/g), body = (n) => s.split(new RegExp(`(?:^|\\n)${n} 0 obj\\n`))[1].split("\nendobj")[0];
  const words = kids.map((k) => body(/\/Contents (\d+)/.exec(body(k))[1]).split("stream\n")[1].split("\n")[0]);
  assert.deepEqual(words, ["(Order seeds) Tj", "(Greenhouse) Tj", "(Order seeds) Tj"]);
  assert.ok(s.includes("https://a.example/3 0 R"), "what looks like a reference inside words is words");
  assert.equal((s.match(/cmap \n endobj \x00\xff/g) || []).length, 3, "a stream that holds the word endobj comes along whole");
  assert.doesNotMatch(s, /StructTreeRoot|StructParents/);
  assert.match(s, /\/Title <feff/);
  // every reference leads to an object, and the table says where each stands
  const at = [...s.matchAll(/^(\d{10}) 00000 n/gm)].map((m) => Number(m[1]));
  at.forEach((p, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, p), `object ${i + 1}`));
  for (const [, n] of s.replace("https://a.example/3 0 R", "").matchAll(/\b(\d+) 0 R\b/g)) assert.ok(Number(n) >= 1 && Number(n) <= at.length, n);
  assert.equal(pdfPages(joinPdfs([out, b])), 4, "one made here can be joined again");
});

test("a file of another kind is refused, not half read", () => {
  for (const bad of [Buffer.from("not a pdf"), Buffer.from("%PDF-1.7\nstartxref\n5\n%%EOF"), one("x", 5).subarray(0, 200)]) assert.throws(() => joinPdfs([bad]));
});

test("a page is made as large as what is on it, written after the end; one that fits stays as it was", () => {
  const one = (w, h) => { const objs = [`<</Type /Pages /Kids [2 0 R] /Count 1>>`, `<</Type /Page\n/MediaBox [0 0 ${w} ${h}]\n/Contents 3 0 R\n/Parent 1 0 R>>`, `<</Length 2>> stream\nq \nendstream`, `<</Type /Catalog /Pages 1 0 R>>`];
    let s = "%PDF-1.4\n"; const at = objs.map((o, i) => { const n = s.length; s += `${i + 1} 0 obj\n${o}\nendobj\n`; return n; }), x = s.length;
    return Buffer.from(`${s}xref\n0 5\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size 5\n/Root 4 0 R>>\nstartxref\n${x}\n%%EOF\n`, "latin1"); };
  const was = one(842.88, 1191.12), now = fitPage(was, { w: 1123, h: 1587 }), s = now.toString("latin1");
  assert.ok(now.subarray(0, was.length).equals(was), "nothing of it changed");
  const x = Number(/startxref\s+(\d+)\s+%%EOF\s*$/.exec(s)[1]);
  assert.match(s.slice(x), /^xref\n2 1\n/);
  for (const [, n, at] of s.slice(x).matchAll(/^(\d+) 1\n(\d{10}) 00000 n/gm)) assert.ok(s.slice(Number(at)).startsWith(`${n} 0 obj\n`), `object ${n} is where the table says`);
  assert.match(s.slice(was.length), /\/MediaBox \[0 0 842\.2 1190\.15\]\s*\/Contents \[5 0 R 3 0 R\]/);
  assert.match(s.slice(was.length), /1 0 0 1 0 -0\.92 cm/);
  assert.ok(fitPage(one(1080, 810), { w: 1440, h: 1080 }).equals(one(1080, 810)));
  assert.ok(fitPage(one(700, 300), { w: 400, h: 400 }).equals(one(700, 300)), "a page of another size is not ours to cut");
});
