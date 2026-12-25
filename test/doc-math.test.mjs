// Equations in a doc: LaTeX between $$ lines is an equation block, written back the same way; it is drawn as MathML on
// the page, in the HTML and in the PDF, and goes to Word as an equation Word can edit (OMML). Made-up content.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import { startServer } from "./helpers.mjs";
import { parseDoc, serializeDoc, docHtml } from "../viewer/doc-md.js";
import { mathml, omml, problems } from "../viewer/doc-math.js";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());

const inner = (tex) => mathml(tex).replace(/^<math[^>]*><semantics>|<annotation.*$/g, "");

test("LaTeX reads as MathML", () => {
  assert.equal(inner("T_s = \\beta_0 + \\beta_1 C"), "<mrow><msub><mi>T</mi><mi>s</mi></msub><mo>=</mo><msub><mi>β</mi><mn>0</mn></msub><mo>+</mo><msub><mi>β</mi><mn>1</mn></msub><mi>C</mi></mrow>");
  // x_i^2: x with i below and 2 above; \frac12 is one half; a sum's limits go under and over it
  assert.match(inner("x_i^2"), /^<msubsup><mi>x<\/mi><mi>i<\/mi><mn>2<\/mn><\/msubsup>$/);
  assert.match(inner("\\frac12"), /^<mfrac><mn>1<\/mn><mn>2<\/mn><\/mfrac>$/);
  assert.match(inner("\\sum_{i=1}^{n} x_i"), /^<mrow><munderover><mo largeop="true" movablelimits="true">∑<\/mo>/);
  assert.match(inner("\\int_0^\\infty e^{-x} dx"), /<msubsup><mo largeop="true">∫<\/mo><mn>0<\/mn><mo>∞<\/mo><\/msubsup>/);
  assert.match(inner("\\sqrt[3]{y}"), /<mroot><mi>y<\/mi><mn>3<\/mn><\/mroot>/);
  assert.match(inner("\\left( \\frac{a}{b} \\right)"), /<mo fence="true">\(<\/mo><mfrac>/);
  assert.match(inner("\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}"), /<mtable><mtr><mtd columnalign="center"><mi>a<\/mi><\/mtd><mtd columnalign="center"><mi>b<\/mi><\/mtd><\/mtr><mtr>/);
  assert.match(inner("\\bar{T}"), /<mover><mi>T<\/mi><mo>‾<\/mo><\/mover>/);
  assert.match(inner("\\text{if } x > 0"), /<mtext>if\u00a0<\/mtext>/);
  assert.match(mathml("a < b"), /<annotation encoding="application\/x-tex">a &lt; b<\/annotation>/);
  // What isn't understood is said, and drawn as an error, not dropped.
  assert.deepEqual(problems("\\foo + \\frac{a}{b"), ["\\foo", "a { without its }"]);
  assert.match(inner("\\foo"), /<merror><mtext>\\foo<\/mtext><\/merror>/);
  assert.deepEqual(problems("\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1"), []);
});

test("LaTeX goes to Word as an equation it can edit", () => {
  const f = omml("\\frac{a+b}{2}");
  assert.match(f, /^<m:oMath><m:f><m:num>.*<\/m:num><m:den><m:r><m:t xml:space="preserve">2<\/m:t><\/m:r><\/m:den><\/m:f><\/m:oMath>$/);
  // A sum holds what it sums, up to the = after it.
  const s = omml("\\sum_{i=1}^{n} x_i = y");
  assert.match(s, /<m:nary><m:naryPr><m:chr m:val="∑"\/><m:limLoc m:val="undOvr"\/><\/m:naryPr><m:sub>.*<\/m:sub><m:sup>.*<\/m:sup><m:e><m:sSub>.*<\/m:sSub><\/m:e><\/m:nary><m:r><m:t xml:space="preserve">=<\/m:t>/);
  assert.match(omml("\\sin x"), /<m:func><m:fName>.*sin.*<\/m:fName><m:e><m:r><m:t xml:space="preserve">x<\/m:t><\/m:r><\/m:e><\/m:func>/);
  assert.match(omml("\\sqrt{x}"), /<m:rad><m:radPr><m:degHide m:val="1"\/><\/m:radPr><m:deg><\/m:deg><m:e>/);
  assert.match(omml("\\begin{aligned} y &= 2x \\\\ &= 4 \\end{aligned}"), /<m:eqArr><m:e>.*<m:aln\/>.*<\/m:e><m:e>.*<\/m:e><\/m:eqArr>/);
  assert.match(omml("\\begin{bmatrix} 1 & 0 \\\\ 0 & 1 \\end{bmatrix}"), /<m:d><m:dPr><m:begChr m:val="\["\/><m:endChr m:val="\]"\/><\/m:dPr><m:e><m:m><m:mr>/);
});

test("$$ … $$ is an equation block, written back as it was; ```math stays a fence", () => {
  const md = "Before.\n\n$$\nT_s = \\beta_0 + \\beta_1 C\n$$\n\n$$ E = mc^2 $$\n\n```math\na^2 + b^2 = c^2\n```\n\nCosts $5 and $$6 in a line stay words.\n";
  const blocks = parseDoc(md);
  const eq = blocks.filter((b) => b.type === "code" && b.lang === "math");
  assert.deepEqual(eq.map((b) => b.text), ["T_s = \\beta_0 + \\beta_1 C", "E = mc^2", "a^2 + b^2 = c^2"]);
  assert.equal(blocks.at(-1).type, "p");
  assert.equal(serializeDoc(blocks), md);
  // Changed, each is written as $$ lines (the fence one as its fence).
  for (const b of eq) { b.text += " + 1"; delete b.raw; }
  assert.equal(serializeDoc(blocks), "Before.\n\n$$\nT_s = \\beta_0 + \\beta_1 C + 1\n$$\n\n$$\nE = mc^2 + 1\n$$\n\n```math\na^2 + b^2 = c^2 + 1\n```\n\nCosts $5 and $$6 in a line stay words.\n");
  // Drawn when the caller gives the math; its LaTeX as code otherwise.
  assert.match(docHtml(eq, { math: mathml }), /^<div class="math"><math /);
  assert.match(docHtml(eq), /^<pre><code class="language-math">/);
});

test("the doc's HTML has MathML and its Word file real equations", async () => {
  const post = async (p, body, method = "POST") => (await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  const a = await post("/api/artifacts", { type: "doc", title: "Heat model" });
  await post(`/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: "The model:\n\n$$\nT_s = \\beta_0 + \\beta_1 C\n$$\n\nDone.\n" }, "PUT");
  const html = await (await fetch(`${S.url}/api/artifacts/${a.id}/doc/export?format=html`)).text();
  assert.match(html, /<div class="math"><math xmlns="http:\/\/www.w3.org\/1998\/Math\/MathML" display="block">/);
  const docx = Buffer.from(await (await fetch(`${S.url}/api/artifacts/${a.id}/doc/export?format=docx`)).arrayBuffer());
  const xml = unzipped(docx, "word/document.xml");
  assert.match(xml, /xmlns:m="http:\/\/schemas.openxmlformats.org\/officeDocument\/2006\/math"/);
  assert.match(xml, /<w:p(?: w14:paraId="[0-9A-F]{8}")?>(<w:pPr>.*?<\/w:pPr>)?<m:oMathPara><m:oMath><m:sSub>/);
  assert.ok(!/\\beta/.test(xml), "no raw LaTeX in the Word file");
  // An agent's check names LaTeX it can't read.
  await post(`/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: "$$\nx = \\foo{y}\n$$\n" }, "PUT");
  const check = await (await fetch(`${S.url}/api/artifacts/${a.id}/doc/tabs/t1/check`)).json();
  assert.deepEqual(check.problems, [{ block: "equation", name: "x = \\foo{y}", problem: "not understood: \\foo" }]);
});

// One file out of a .docx (stored or deflated).
function unzipped(buf, name) {
  for (let i = 0; i < buf.length - 30; i++) {
    if (buf.readUInt32LE(i) !== 0x04034b50) continue;
    const method = buf.readUInt16LE(i + 8), size = buf.readUInt32LE(i + 18), n = buf.readUInt16LE(i + 26), extra = buf.readUInt16LE(i + 28);
    const fname = buf.slice(i + 30, i + 30 + n).toString();
    const data = buf.slice(i + 30 + n + extra, i + 30 + n + extra + size);
    if (fname === name) return (method === 8 ? inflateRawSync(data) : data).toString("utf8");
  }
  throw new Error(`no ${name}`);
}

test("lines starting with $$ that never close read fast and stay words", () => {
  const md = Array.from({ length: 20000 }, (_, i) => `$$ price ${i}`).join("\n") + "\n";
  const t = performance.now();
  const blocks = parseDoc(md);
  assert.ok(performance.now() - t < 1500, `took ${Math.round(performance.now() - t)} ms`);
  assert.ok(blocks.every((b) => b.type === "p"));
  assert.equal(serializeDoc(blocks), md);
});

test("a full stop, dots or a } too many in a formula: drawn or shown as typed, and it always ends", () => {
  const m = (tex) => mathml(tex).replace(/<annotation.*/s, "");
  assert.match(m("x = 1."), /<mn>1<\/mn><mo>\.<\/mo>/);
  assert.match(m("1, 2, ..., n"), /<mo>\.<\/mo><mo>\.<\/mo><mo>\.<\/mo><mo>,<\/mo><mi>n<\/mi>/);
  assert.match(m(".5 + 1.25"), /<mn>\.5<\/mn><mo>\+<\/mo><mn>1\.25<\/mn>/);
  // (this one never ended: the page stood still, and so did the server when it was exported or checked)
  for (const tex of ["\\begin{matrix} a & b} \\\\ c & d \\end{matrix}", "\\begin{cases} x} \\end{cases}", "{\\begin{aligned} a }"]) {
    assert.match(m(tex), /<merror>/, tex);
    assert.ok(problems(tex).length && omml(tex), tex);
  }
  for (const part of ["{", "x^{", "\\sqrt", "\\not", "\\begin{matrix}", "\\substack{"]) assert.match(m(part.repeat(1500)), /<merror>/, part);
});
