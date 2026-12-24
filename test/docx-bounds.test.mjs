// Every step of a Word file's way in and out has a bound of its own: each is fed its worst file here and allowed a
// second. Reading (at the node cap), tracked changes as suggestions (at the cap, and past it), comments (at the cap),
// headers named many times over many sections, the biggest doc out to Word with many comments, many suggestions read
// and accepted, side by side and compare of two big docs. Made-up words.
// A step's worst file is the most of what that step goes through, not of what the file is counted by: one tracked
// change can make thousands of suggestions, a doc holds 1,000 open suggestions (not the 300 a file brings), a block
// taken out is found slower than a word, and the steps after reading (Markdown, the tracked changes compared) go by
// the pieces in one paragraph, which the node cap lets reach 120,000. So each such step is fed that too, the whole
// way in through the server, not only readDocx.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { readDocx, DOCX_LIMITS, SUGGEST_MAX, RUNS_MAX } from "../lib/docx-in.mjs";
import { unzipStored } from "../lib/docx.mjs";
import { zip } from "../lib/zip.mjs";
import { KEEP_LIMITS } from "../lib/docx-keep.mjs";
import { parseDoc, readText } from "../viewer/doc-md.js";
import { diffBlocks } from "../viewer/doc-edits.js";
import { pairBlocks } from "../viewer/doc-compare.js";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const ct = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;
const root = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`;
const pkg = (body, { rels = "", parts = [] } = {}) => zip([{ name: "[Content_Types].xml", data: ct }, { name: "_rels/.rels", data: root },
  { name: "word/document.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}</w:body></w:document>` },
  { name: "word/_rels/document.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>` }, ...parts], new Date(), { deflate: true });
const sect = '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>';
// every paragraph one tracked insertion and one deletion
const tracked = (n) => pkg(Array.from({ length: n }, (_, k) => `<w:p><w:r><w:t xml:space="preserve">Line ${k} of the plan</w:t></w:r><w:del w:id="d${k}" w:author="Mira ${k % 7}" w:date="2025-03-02T10:00:00Z"><w:r><w:delText xml:space="preserve"> old${k}</w:delText></w:r></w:del><w:ins w:id="${k}" w:author="Mira ${k % 7}" w:date="2025-03-02T10:00:00Z"><w:r><w:t xml:space="preserve"> extra${k}</w:t></w:r></w:ins></w:p>`).join("") + sect);
// tracked changes inside a table's cells
const trackedTable = (rows) => pkg(`<w:tbl>${Array.from({ length: rows }, (_, k) => `<w:tr><w:tc><w:p><w:r><w:t>Row ${k}</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>${k}</w:t></w:r><w:ins w:id="${k}" w:author="Tom" w:date="2025-03-03T09:00:00Z"><w:r><w:t>0</w:t></w:r></w:ins></w:p></w:tc></w:tr>`).join("")}</w:tbl>` + sect);
// many comments, each with replies
function comments(n, replies = 0) {
  const body = Array.from({ length: n }, (_, k) => `<w:p><w:commentRangeStart w:id="${k}"/><w:r><w:t xml:space="preserve">Point ${k} of the plan.</w:t></w:r><w:commentRangeEnd w:id="${k}"/><w:r><w:commentReference w:id="${k}"/></w:r></w:p>`).join("") + sect;
  let id = n; const cs = [], ex = [];
  for (let k = 0; k < n; k++) {
    cs.push(`<w:comment w:id="${k}" w:author="Ana" w:date="2025-02-14T08:30:00Z"><w:p w14:paraId="${(k + 1).toString(16).padStart(8, "0")}"><w:r><w:t>Which one, ${k}?</w:t></w:r></w:p></w:comment>`);
    for (let j = 0; j < replies; j++) { id++; cs.push(`<w:comment w:id="${id}" w:author="Tom" w:date="2025-02-15T08:30:00Z"><w:p w14:paraId="${(id + 1).toString(16).padStart(8, "0")}"><w:r><w:t>Reply ${j}</w:t></w:r></w:p></w:comment>`); ex.push([id, k]); }
  }
  const W14 = ' xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"';
  return pkg(body, { rels: `<Relationship Id="rIdC" Type="${R}/comments" Target="comments.xml"/>${replies ? `<Relationship Id="rIdX" Type="http://schemas.microsoft.com/office/2011/relationships/commentsExtended" Target="commentsExtended.xml"/>` : ""}`,
    parts: [{ name: "word/comments.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments ${W}${W14}>${cs.join("")}</w:comments>` },
      ...(replies ? [{ name: "word/commentsExtended.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w15:commentsEx xmlns:w15="http://schemas.microsoft.com/office/word/2012/wordml">${ex.map(([c, p]) => `<w15:commentEx w15:paraId="${(c + 1).toString(16).padStart(8, "0")}" w15:paraIdParent="${(p + 1).toString(16).padStart(8, "0")}"/>`).join("")}</w15:commentsEx>` }] : [])] });
}
// one header named by many relationships, and pictures in it; many sections each naming them
function headers(rels, mb = 1, sections = 1) {
  const header = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${W}><w:p><w:r><w:t>${"Quay draft ".repeat(Math.ceil((mb * 1048576) / 11)).slice(0, mb * 1048576)}</w:t></w:r></w:p></w:hdr>`;
  const r = Array.from({ length: rels }, (_, k) => `<Relationship Id="rIdH${k}" Type="${R}/${k % 2 ? "footer" : "header"}" Target="header1.xml"/>`).join("");
  const s = (k) => `<w:sectPr><w:headerReference w:type="default" r:id="rIdH${(2 * k) % rels}"/><w:footerReference w:type="default" r:id="rIdH${(2 * k + 1) % rels}"/><w:pgSz w:w="${k % 2 ? 15840 : 12240}" w:h="${k % 2 ? 12240 : 15840}"${k % 2 ? ' w:orient="landscape"' : ""}/></w:sectPr>`;
  const body = Array.from({ length: sections - 1 }, (_, k) => `<w:p><w:r><w:t>Part ${k}</w:t></w:r></w:p><w:p><w:pPr>${s(k)}</w:pPr></w:p>`).join("") + `<w:p><w:r><w:t>End.</w:t></w:r></w:p>${s(sections)}`;
  return pkg(body, { rels: r, parts: [{ name: "word/header1.xml", data: header }] });
}

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });
const SECOND = 1000;
// tries: a step that changes nothing may be timed again, the best kept (test files running beside this one take turns
// with it on the machine).
const timed = async (what, fn, tries = 1) => {
  let best = Infinity, r;
  for (let k = 0; k < tries && best >= SECOND; k++) { const t = performance.now(); r = await fn(); best = Math.min(best, performance.now() - t); }
  if (process.env.SHOW_MS) console.log(what, Math.round(best));
  assert.ok(best < SECOND, `${what} took ${Math.round(best)} ms`);
  return r;
};
const j = async (m, p, b) => { const r = await fetch(S.url + p, { method: m, headers: { "content-type": "application/json" }, body: b == null ? undefined : JSON.stringify(b) }); return r.json(); };
const bring = async (name, buf) => (await fetch(`${S.url}/api/artifacts/import?file=${name}`, { method: "POST", headers: { "content-type": "application/zip" }, body: buf })).json();
const out = async (id) => Buffer.from(await (await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=docx`)).arrayBuffer());
const para = (k) => `Paragraph ${k} of a long made-up plan with some words in it.`;

// as many header parts as asked, each its own
function manyHeads(n) {
  const parts = Array.from({ length: n }, (_, k) => ({ name: `word/header${k}.xml`, data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${W}><w:p><w:r><w:t>Header ${k}</w:t></w:r></w:p></w:hdr>` }));
  const rels = parts.map((_, k) => `<Relationship Id="rIdH${k}" Type="${R}/header" Target="header${k}.xml"/>`).join("");
  return pkg(`<w:p><w:r><w:t>One line.</w:t></w:r></w:p><w:sectPr><w:headerReference w:type="default" r:id="rIdH0"/><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>`, { rels, parts });
}

test("reading: a file at the node cap", async () => {
  const buf = tracked(80000);
  const d = await timed("reading 80,000 paragraphs", () => readDocx(buf), 3);
  assert.equal(d.blocks.length, 80000);
  assert.ok(DOCX_LIMITS.nodes <= 8e5);
  assert.throws(() => readDocx(tracked(90000)), /more in it than fits here/);
});

// one paragraph of n pieces, bold and plain in turn, with a tracked change in it (so it is read twice and compared)
const pieces = (n) => pkg(`<w:p><w:ins w:id="1" w:author="Ines" w:date="2025-03-02T10:00:00Z"><w:r><w:t xml:space="preserve">new </w:t></w:r></w:ins>${Array.from({ length: n }, (_, k) => (k % 2 ? `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">w${k} </w:t></w:r>` : `<w:r><w:t xml:space="preserve">w${k} </w:t></w:r>`)).join("")}</w:p>${sect}`);

test("one paragraph of the most pieces comes in, the whole way, and one of more is refused", async () => {
  const r = await timed(`a paragraph of ${RUNS_MAX.toLocaleString("en-US")} pieces with a tracked change`, () => bring("pieces.docx", pieces(RUNS_MAX)));
  assert.ok(r.made?.length, JSON.stringify(r).slice(0, 300));
  await timed("out to Word", () => out(r.made[0]));
  const big = await timed("120,000 pieces, refused", () => bring("more.docx", pieces(120000)));
  assert.match(big.error || "", /more in it than fits here: a paragraph whose look changes more than 20,000 times/);
});

test("tracked changes: as many as come in as suggestions, and many more as they stand", async () => {
  const r = await timed("the most suggestions", () => bring("at-cap.docx", tracked(SUGGEST_MAX / 2)));
  assert.equal((await j("GET", `/api/artifacts/${r.made[0]}/doc/suggestions`)).items.length, SUGGEST_MAX / 2);
  const big = await timed("40,000 tracked changes", () => bring("many.docx", tracked(20000)));
  assert.ok(big.notes.some((n) => /40,000 tracked changes are more than come in as suggestions \(300\): they came in as they stand/.test(n)));
  assert.equal((await j("GET", `/api/artifacts/${big.made[0]}/doc/suggestions`)).items.length, 0);
  // in a table's cells too
  await timed("tracked changes in 2,000 rows", () => bring("table.docx", trackedTable(2000)));
});

test("comments: the most a file brings, each with replies, in one write", async () => {
  const r = await timed("2,000 comments and replies", () => bring("comments.docx", comments(650, 2)));
  assert.equal(r.comments, 650);
  await timed("out to Word with them", () => out(r.made[0]));
});

test("headers: one header named a thousand times over two thousand sections goes out once", async () => {
  const r = await timed("in", () => bring("headers.docx", headers(1000, 1, 2000)));
  const buf = await timed("out", () => out(r.made[0]));
  assert.ok(buf.length < 5 << 20, `${buf.length} bytes`);
  const kept = Object.keys(unzipStored(buf)).filter((n) => n.startsWith("word/kept/"));
  assert.deepEqual(kept, ["word/kept/header1.xml"]);
  // and more header parts than are kept: the Word file is the doc's own
  const big = await bring("many-headers.docx", manyHeads(KEEP_LIMITS.parts + 1));
  assert.ok(!Object.keys(unzipStored(await out(big.made[0]))).some((n) => n.startsWith("word/kept/")));
});

test("the biggest doc: out to Word with comments, its suggestions read and one accepted, side by side and compare", async () => {
  const N = 25000, md = Array.from({ length: N }, (_, k) => para(k)).join("\n\n") + "\n";
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Big" });
  await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: md });
  // (no hint where they are: the slowest to find)
  for (let k = 0; k < 300; k++) await j("POST", `/api/artifacts/${id}/comments`, { text: `Note ${k}`, anchor: { tab: "t1", quote: `Paragraph ${N - 1 - k * 7} of`, before: "", after: " a long" } });
  for (let k = 0; k < 300; k++) await j("POST", `/api/artifacts/${id}/doc/suggestions`, { tab: "t1", quote: "made-up", text: "made up", before: `Paragraph ${N - 1 - k * 11} of a long `, after: " plan" });
  await timed("out to Word", () => out(id));
  const said = await timed("its suggestions read", () => j("GET", `/api/artifacts/${id}/doc/suggestions?describe=1`));
  const items = said.items || said;
  assert.equal(items.length, 300);
  await timed("one accepted", () => j("POST", `/api/artifacts/${id}/doc/suggestions/${items[0].id}/accept`, {}));
  // side by side and compare: two big docs, half the paragraphs changed and many moved
  const a = parseDoc(md), b = parseDoc(Array.from({ length: N }, (_, k) => (k % 2 ? para(k).replace("some", "other") : para((k * 7919) % N))).join("\n\n"));
  const raw = await timed("the blocks compared", () => diffBlocks(a, b), 3);
  await timed("the changed ones paired", () => pairBlocks(raw, (x) => (x.inl ? readText(x.inl) : "")), 3);
});

test("one tracked change around many paragraphs comes in as it stands, and many open suggestions that take blocks out are read and go out fast", async () => {
  // one <w:del> around 4,000 paragraphs: one tracked change, 4,000 suggestions were it read before it
  const wrap = pkg(`<w:p><w:r><w:t>Kept.</w:t></w:r></w:p><w:del w:id="1" w:author="Mira" w:date="2025-03-02T10:00:00Z">${Array.from({ length: 4000 }, (_, k) => `<w:p><w:r><w:delText>${para(k)}</w:delText></w:r></w:p>`).join("")}</w:del>${sect}`);
  const r = await timed("a change around 4,000 paragraphs", () => bring("wrap.docx", wrap));
  assert.ok(r.notes.some((n) => /would be 4,000 suggestions, more than come in \(300\)/.test(n)), JSON.stringify(r.notes));
  assert.equal((await j("GET", `/api/artifacts/${r.made[0]}/doc/suggestions`)).items.length, 0);
  // 1,000 open suggestions (the most a doc holds), each taking out one of 20,000 paragraphs
  const N = 20000, md = Array.from({ length: N }, (_, k) => para(k)).join("\n\n") + "\n";
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Big" });
  await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: md });
  const { suggestionsFor } = await import("../viewer/doc-edits.js");
  const dels = suggestionsFor(md, Array.from({ length: N }, (_, k) => para(k)).filter((_, k) => k % 20).join("\n\n") + "\n").filter((x) => x.kind === "del");
  assert.equal(dels.length, 1000);
  for (const x of dels) await j("POST", `/api/artifacts/${id}/doc/suggestions`, { ...x, tab: "t1" });
  const said = await timed("1,000 taken-out blocks read", () => j("GET", `/api/artifacts/${id}/doc/suggestions?describe=1`));
  assert.equal((said.items || said).filter((s) => !s.gone).length, 1000);
  await timed("out to Word with them as tracked changes", () => out(id));
});

test("suggested blocks go out to Word up to 1 MB of words together; the rest are said", async () => {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Adds" });
  await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "One line.\n" });
  const md = Array.from({ length: 4000 }, (_, k) => `**Bold ${k}** and *it ${k}* words`).join("\n\n").slice(0, 199990);
  for (let k = 0; k < 30; k++) await j("POST", `/api/artifacts/${id}/doc/suggestions`, { tab: "t1", kind: "add", after: null, markdown: md });
  const r = await timed("out to Word with 6 MB of suggested blocks", () => fetch(`${S.url}/api/artifacts/${id}/doc/export?format=docx`), 1);
  const left = JSON.parse(decodeURIComponent(r.headers.get("x-openrender-left-out") || "[]"));
  const out = 30 - Math.floor((1 << 20) / md.length);
  assert.ok(left.some((x) => x.startsWith(`${out} suggestions that add more than 1 MB of words together`)), JSON.stringify(left));
  await r.arrayBuffer();
});
