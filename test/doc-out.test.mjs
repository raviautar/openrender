// A doc with charts and diagrams going out and coming back: plain text, Markdown, HTML and Word without a browser, with
// one when this computer has it; the wide page; what an agent is told; the command line; the frame Mermaid runs in.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT, ageLastVersion } from "./helpers.mjs";
import { findBrowser } from "../lib/thumbs.mjs";
import { docx, unzipStored } from "../lib/docx.mjs";
import { parseDoc, serializeDoc } from "../viewer/doc-md.js";
import { plainText, outwardLinks, plainMarkdown } from "../viewer/doc-text.js";
import { frameHtml } from "../viewer/doc-diagram.js";

const CHART = "```chart\ntype: bar\ntitle: Signups by month\ncaption: From the sign-up form.\nid: ch1\n\nMonth,People\nJan,40\nFeb,60\n```";
const DIAGRAM = "```mermaid\n%% caption: Who does what\ngraph LR\n  A[Draft] --> B[Review]\n```";
const MD = `# Plan\n\nWords with **bold** and [a link](https://example.com).\n\n${CHART}\n\n- one\n- two\n\n${DIAGRAM}\n\n###### Small\n`;

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
async function j(method, p, body, s = S) {
  const r = await fetch(s.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let v; try { v = JSON.parse(t); } catch { v = t; }
  return { status: r.status, v };
}
async function newDoc(title, markdown, s = S) {
  const a = (await j("POST", "/api/artifacts", { type: "doc", title }, s)).v, base = `/api/artifacts/${a.id}/doc`;
  const h = (await j("GET", `${base}/tabs/t1`, null, s)).v.hash;
  assert.equal((await j("PUT", `${base}/tabs/t1`, { markdown, base: h }, s)).status, 200);
  return { a, base };
}
const out = async (base, format, s = S) => { const r = await fetch(`${s.url}${base}/export?format=${format}`); return { status: r.status, type: r.headers.get("content-type"), name: r.headers.get("content-disposition"), body: Buffer.from(await r.arrayBuffer()) }; };
function cli(...args) {
  return new Promise((ok) => {
    const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...args], { env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "" } });
    let said = "";
    p.stdout.on("data", (d) => (said += d)); p.stderr.on("data", (d) => (said += d));
    p.on("exit", (code) => ok({ code, said }));
  });
}

test("plain text: the words as you'd read them, a chart as its numbers, a link as its address", async () => {
  const { base } = await newDoc("Plan", MD);
  const r = await out(base, "txt");
  assert.equal(r.status, 200);
  assert.match(r.type, /text\/plain/);
  assert.match(r.name, /Plan\.txt/);
  const t = r.body.toString();
  assert.ok(!/\*\*|```|%%|^#/m.test(t), t);
  for (const w of ["Words with bold and a link (https://example.com).", "Signups by month", "From the sign-up form.", "Who does what"]) assert.ok(t.includes(w), w);
  assert.match(t, /Jan\b.*40/);
  assert.equal(plainText("", parseDoc("")).trim(), "");
});

test("Markdown out is the file as it was, so it comes back as the same blocks", async () => {
  const { base } = await newDoc("Plan", MD);
  const md = (await out(base, "md")).body.toString();
  assert.equal(md, MD);
  assert.deepEqual(parseDoc(md).map((b) => b.type), ["h1", "p", "chart", "bullet", "bullet", "diagram", "h6"]);
});

test("a forced new page goes out to Markdown as the comment readers hide, however it was written, and a contents list with a depth goes", () => {
  const out = serializeDoc(plainMarkdown(parseDoc("[[toc: 2]]\n\na\n\n\\newpage\n\nb\n\n<!-- pagebreak -->\n\nc\n\n---\n\nd\n")));
  assert.equal(out.trim(), "a\n\n<!-- pagebreak -->\n\nb\n\n<!-- pagebreak -->\n\nc\n\n---\n\nd");
});

test("Markdown out reads as plain Markdown anywhere: dates and choices are words, the contents list and settings are gone; the doc keeps them", async () => {
  const own = `[[toc]]

Due @2026-12-10, [red]{color=#c0392b} and [[select: A | *B]]. {align=center}

> [!tip] Careful

| A | B |
| --- | --- |
| 1 | @2026-12-10 |
{borders=rows width=full}

- one {spacing=1.5}

Set in. {indent=1}

*  odd   spacing
`;
  const { base } = await newDoc("Plan", own);
  assert.equal((await out(base, "md")).body.toString(), `# Plan

Due Dec 10, 2026, red and B.

> [!TIP]
> Careful

| A | B |
| --- | --- |
| 1 | Dec 10, 2026 |

- one

Set in.

*  odd   spacing
`);
  assert.equal((await j("GET", `${base}/tabs/t1`)).v.markdown, own);
});

test("every tab as one Markdown file: the title, then each tab under its name, its headings below that", async () => {
  const { base } = await newDoc("Plan", "# Plan\n\nIntro.\n\n## Goals\n\nMore.\n");
  await j("POST", `${base}/tabs`, { title: "Notes" });
  await j("PUT", `${base}/tabs/t2`, { markdown: "# Monday\n\n## Who\n\nAll.\n" });
  await j("PUT", `${base}/tabs/t1`, { markdown: "# Plan\n\nIntro.\n\n## Goals\n\nMore.\n\n```\n# code\n```\n" });
  const name = (await j("GET", base)).v.tabs[0].title;
  assert.equal((await out(base, "md")).body.toString(), `# Plan\n\n## ${name}\n\nIntro.\n\n### Goals\n\nMore.\n\n\`\`\`\n# code\n\`\`\`\n\n## Notes\n\n### Monday\n\n#### Who\n\nAll.\n`);
  // In the other files too: a tab is never level with a heading in one.
  const heads = [...(await out(base, "html")).body.toString().matchAll(/<h(\d)[^>]*>([^<]+)</g)].map((m) => `${m[1]} ${m[2]}`);
  assert.deepEqual(heads, ["1 Plan", `1 ${name}`, "2 Plan", "3 Goals", "1 Notes", "2 Monday", "3 Who"]);
});

test("every tab in one file: each tab's footnotes keep their own number and their own note", async () => {
  const { base } = await newDoc("Plan", "One[^1] and[^1-2].\n\n[^1]: first\n\n[^1-2]: odd\n");
  await j("POST", `${base}/tabs`, { title: "Notes" });
  await j("PUT", `${base}/tabs/t2`, { markdown: "Two[^1].\n\n| a |\n| --- |\n| b[^x] |\n\n[^1]: second\n\n[^x]: third\n" });
  const txt = (await out(base, "txt")).body.toString(), html = (await out(base, "html")).body.toString(), md = (await out(base, "md")).body.toString();
  assert.match(txt, /One\[1\] and\[2\][\s\S]*Two\[3\][\s\S]*\[1\] first\n\[2\] odd\n\[3\] second/);
  const ids = [...html.matchAll(/class="footnote" id="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual([ids.length, new Set(ids).size], [4, 4]);
  for (const [, to] of html.matchAll(/fn-ref"[^>]*><a href="#([^"]+)"/g)) assert.ok(ids.includes(to), to);
  assert.equal([...html.matchAll(/id="fnref-/g)].length, 4, "each note leads back to its place");
  assert.ok(md.includes("Two[^1-3].") && md.includes("[^1-3]: second") && md.includes("b[^x]"), md);
});

test("a footnote in a table's cell is numbered in its turn in every file", async () => {
  const md = "One[^a].\n\n| x |\n| --- |\n| y[^b] |\n\nTwo[^c].\n\n[^a]: A\n\n[^b]: B\n\n[^c]: C\n", { base } = await newDoc("Plan", md);
  assert.match((await out(base, "txt")).body.toString(), /y\[2\][\s\S]*Two\[3\][\s\S]*\[2\] B\n\[3\] C/);
  assert.deepEqual([...(await out(base, "html")).body.toString().matchAll(/<sup[^>]*>(?:<a[^>]*>)?(\w+)</g)].map((m) => m[1]), ["1", "2", "3", "1", "2", "3"]);
  // Word numbers its own footnotes by where they are cited: the one in the cell is the second.
  const z = unzipStored((await out(base, "docx")).body);
  assert.deepEqual([...z["word/document.xml"].toString().matchAll(/<w:footnoteReference w:id="(\d+)"\/>/g)].map((m) => m[1]), ["1", "2", "3"]);
  assert.deepEqual([...z["word/footnotes.xml"].toString().matchAll(/<w:footnote w:id="(\d+)">.*?<w:t xml:space="preserve">(\w)<\/w:t>/g)].map((m) => m[1] + m[2]), ["1A", "2B", "3C"]);
});

test("without a browser: HTML has the chart inline and the diagram's code; Word has both in words, nothing lost", async () => {
  const { base } = await newDoc("Plan", MD);
  const html = (await out(base, "html")).body.toString();
  assert.match(html, /<svg[\s\S]*Signups by month/);
  assert.ok(html.includes("A[Draft] --&gt; B[Review]"));
  assert.ok(!/<script/i.test(html));
  const xml = unzipStored((await out(base, "docx")).body)["word/document.xml"].toString();
  for (const w of ["Signups by month", "Jan", "60", "A[Draft]", "From the sign-up form."]) assert.ok(xml.includes(w), w);
  assert.match(xml, /Heading6/);
});

test("Word: a picture for each block, with its alt text, its caption under it and no bigger than the page", () => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const blocks = parseDoc(MD), art = new Map(blocks.filter((b) => b.text && b.type !== "code").map((b) => [b.text, { png, w: 4000, h: 2000 }]));
  const z = unzipStored(docx("Plan", blocks, { art })), xml = z["word/document.xml"].toString();
  assert.equal(Object.keys(z).filter((n) => /^word\/media\//.test(n)).length, 2);
  const alts = [...xml.matchAll(/<wp:docPr [^>]*descr="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(alts.length, 2);
  assert.match(alts[0], /Signups by month.*Jan/s);
  assert.ok(alts[1].length > 5);
  for (const [, cx] of xml.matchAll(/<wp:extent cx="(\d+)"/g)) assert.ok(Number(cx) <= 6.6 * 914400, cx);
  assert.ok(xml.includes("Who does what") && xml.includes("From the sign-up form."));
});

test("links inside OpenRender go out as addresses, or as words where an address says nothing", () => {
  const bs = outwardLinks(parseDoc("[T](#tab=t2) [R](/a/x1) [@Sam](#person=Sam) [W](https://w.test)\n"), "https://o.test");
  assert.deepEqual(bs[0].inl.filter((r) => r.link).map((r) => [r.text, r.link]), [["R", "https://o.test/a/x1"], ["W", "https://w.test"]]);
  assert.equal(bs[0].inl.map((r) => r.text).join(""), "T R @Sam W");
});

test("a wide page: kept with the doc, in its exports, in a copy; narrow again leaves no trace", async () => {
  const { a, base } = await newDoc("Wide", "Words.\n");
  const narrow = (await out(base, "html")).body.toString();
  assert.equal((await j("PATCH", base, { wide: true })).v.wide, true);
  assert.equal((await j("GET", base)).v.wide, true);
  assert.notEqual((await out(base, "html")).body.toString(), narrow);
  assert.notEqual((await out(base, "print")).body.toString().length, narrow.length);
  const copy = (await j("POST", `/api/artifacts/${a.id}/duplicate`, {})).v;
  assert.equal((await j("GET", `/api/artifacts/${copy.id}/doc`)).v.wide, true);
  // A new tab and a new name keep it.
  await j("POST", `${base}/tabs`, { title: "Two" });
  await j("PATCH", `/api/artifacts/${a.id}`, { title: "Wider" });
  assert.equal((await j("GET", base)).v.wide, true);
  assert.equal((await j("PATCH", base, { wide: "yes" })).status, 400);
  assert.equal((await j("PATCH", base, { fonts: { body: "mono" }, wide: false })).v.wide, false);
  assert.equal((await j("GET", base)).v.wide, false);
  assert.equal((await out(`/api/artifacts/${copy.id}/doc`, "html")).status, 200);
});

test("an agent hears what it got wrong in a chart or a diagram, by name", async () => {
  const { base } = await newDoc("Check", "```chart\ntype: bar\ntitle: Empty\n\nMonth,People\nJan,lots\n```\n\n```chart\ntype: bar\ntitle: Fine\n\nA,B\nx,1\n```\n");
  const p = (await j("GET", `${base}/tabs/t1/check`)).v.problems;
  assert.deepEqual(p.map((x) => [x.block, x.name]), [["chart", "Empty"]]);
  assert.ok(p[0].problem.length > 10);
});

test("on Home's card a chart is its first numbers and a diagram its name", async () => {
  const { a } = await newDoc("Card", MD.replace("# Plan", "# Other"));
  const lines = (await j("GET", "/api/artifacts")).v.find((x) => x.id === a.id).preview.lines;
  assert.deepEqual(lines.find((l) => l.k === "chart"), { k: "chart", t: "Signups by month", as: "bars", v: [0.67, 1] });
  assert.ok(lines.find((l) => l.k === "diagram").t);
});

test("a comment on a chart keeps which one it is on; a version put back brings the block back", async () => {
  const { a, base } = await newDoc("Plan", MD);
  const c = await j("POST", `/api/artifacts/${a.id}/comments`, { text: "Which form?", anchor: { tab: "t1", quote: "Signups by month", art: { type: "chart", id: "ch1", junk: 1 } }, author: { name: "Sam", kind: "person" } });
  assert.ok(c.status < 300, JSON.stringify(c.v));
  const list = (await j("GET", `/api/artifacts/${a.id}/comments`)).v, t = (list.threads || list)[0];
  assert.deepEqual(t.anchor.art, { type: "chart", id: "ch1" });
  ageLastVersion(S.dataDir, a.id, "doc/.history");
  const h = (await j("GET", `${base}/tabs/t1`)).v.hash;
  await j("PUT", `${base}/tabs/t1`, { markdown: "Gone.\n", base: h });
  const versions = (await j("GET", `/api/artifacts/${a.id}/versions`)).v, vs = versions.versions || versions;
  for (const v of vs) {
    await j("POST", `/api/artifacts/${a.id}/versions/${v.id ?? v.v}/restore`, {});
    if ((await j("GET", `${base}/tabs/t1`)).v.markdown === MD) return;
  }
  assert.fail("no version has the doc with its chart");
});

test("the command line: a doc out as a file, and its page's width", async () => {
  const { a, base } = await newDoc("Plan", MD);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-doc-out-")), file = path.join(dir, "plan.txt");
  try {
    const r = await cli("doc-export", a.id, "--format", "txt", "-o", file);
    assert.equal(r.code, 0, r.said);
    assert.match(fs.readFileSync(file, "utf8"), /Signups by month/);
    assert.equal((await cli("doc-page", a.id, "--wide")).code, 0);
    assert.equal((await j("GET", base)).v.wide, true);
    assert.equal((await cli("doc-page", a.id, "--narrow")).code, 0);
    assert.equal((await j("GET", base)).v.wide, false);
    assert.notEqual((await cli("doc-page", a.id)).code, 0);
    assert.equal((await cli("undo", a.id, "--last", "1")).code, 0);
    assert.equal((await j("GET", base)).v.wide, true, "the width is an agent's change, and goes back as one");
    await j("PUT", `${base}/tabs/t1`, { markdown: "[[toc]]\n\n# One\n" });
    const md = await cli("doc-export", a.id, "--format", "md", "-o", file);
    assert.match(md.said, /The contents list: Markdown has none\./);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("Mermaid's frame: no network, no form, no base, and only the scripts it is given", () => {
  const html = frameHtml([{ code: "var a = '</script><img src=x onerror=1><!--';", nonce: "n1" }], "'nonce-n1'");
  const policy = /content="([^"]+)"/.exec(html)[1];
  assert.match(policy, /default-src 'none'/);
  assert.match(policy, /script-src 'nonce-n1'/);
  assert.ok(!/connect-src|img-src|unsafe-eval/.test(policy), policy);
  assert.equal(html.match(/<\/script>/g).length, 1, "code can't end its own tag");
});

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER !== "1" ? "set OPENRENDER_TEST_BROWSER=1 to run" : !chrome ? "no Chrome here" : false;
test("with a browser: Word and HTML have the diagram as a picture, hostile code stays in its frame, a broken one is named", { skip }, async () => {
  const s = await startServer({ watch: false, browser: chrome });
  try {
    const hostile = "```mermaid\ngraph LR\n  A[\"<img src=x onerror='fetch(String.fromCharCode(47))'>\"] --> B[ok]\n  click B call alert(1)\n```";
    const { base } = await newDoc("Plan", `${MD}\n${hostile}\n\n\`\`\`mermaid\ngraph LR\n  A -->\n\`\`\`\n`, s);
    const html = (await out(base, "html", s)).body.toString();
    assert.match(html, /Draft/);
    assert.ok(!/<script|onerror\s*=|javascript:/i.test(html.replace(/<pre[\s\S]*?<\/pre>/g, "").replace(/alt="[^"]*"/g, "")), "nothing that runs");
    const z = unzipStored((await out(base, "docx", s)).body);
    assert.equal(Object.keys(z).filter((n) => /^word\/media\//.test(n)).length, 3, "the chart and two diagrams; the broken one is its code");
    const p = (await j("GET", `${base}/tabs/t1/check`, null, s)).v.problems;
    assert.equal(p.length, 1, JSON.stringify(p));
    assert.equal(p[0].block, "diagram");
  } finally { await s.stop(); }
});
