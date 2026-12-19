// A doc an agent writes while a person types in it: where pages end in the PDF and on paper, a forced page break, how
// many pages it is, what it's told of the person's words, moving a section, chart names and a target line, dead links.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { startServer } from "./helpers.mjs";
import { capture } from "../lib/cdp.mjs";
import { findBrowser, launchArgs, sweep } from "../lib/thumbs.mjs";
import { downloaded } from "../mcp/file-tools.mjs";
import { openDocs, pdfPages } from "../lib/docs.mjs";
import { docx, unzipStored } from "../lib/docx.mjs";
import { parseDoc, serializeDoc, docPage } from "../viewer/doc-md.js";
import { applyEdits, suggestionsForEdits, changesSaid } from "../viewer/doc-edits.js";
import { plainText, deadLinks } from "../viewer/doc-text.js";
import { readChart, writeChart, chartPicture } from "../viewer/doc-art.js";
import { makeDocTools, DOC_TOOLS } from "../mcp/doc-tools.mjs";

const fetch = globalThis.fetch;          // the real one: the page's stand-in has its own
const { openDoc } = await import("./doc-dom.mjs");

const browser = findBrowser();
let S;
before(async () => { S = await startServer({ watch: false }); });
after(() => S.stop());
async function j(method, p, body) {
  const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const v = await r.json();
  if (!r.ok) throw new Error(v.error);
  return v;
}
async function newDoc(title, markdown) {
  const a = await j("POST", "/api/artifacts", { type: "doc", title });
  await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown });
  return a.id;
}

// The words on each page of a PDF Chrome printed: its glyphs through each font's ToUnicode table.
function wordsOnPages(buf) {
  const src = buf.toString("latin1"), objs = new Map();
  for (const m of src.matchAll(/(?:^|\n)(\d+) 0 obj\n([^]*?)\nendobj/g)) objs.set(m[1], m[2]);
  const dict = (n) => objs.get(n).split("stream\n")[0];
  const stream = (n) => { const o = objs.get(n), at = o.indexOf("stream\n") + 7, b = Buffer.from(o.slice(at, o.lastIndexOf("\nendstream")), "latin1"); return (/FlateDecode/.test(dict(n)) ? zlib.inflateSync(b) : b).toString("latin1"); };
  const fonts = new Map();
  const font = (n) => {
    if (fonts.has(n)) return fonts.get(n);
    const t = /\/ToUnicode (\d+) 0 R/.exec(dict(n))?.[1], map = new Map(), hex = (s) => Buffer.from(s, "hex").swap16().toString("utf16le");
    for (const [, body] of t ? stream(t).matchAll(/begin(?:bfchar|bfrange)\n([^]*?)end/g) : []) for (const l of body.split("\n")) {
      const c = [...l.matchAll(/<([0-9A-Fa-f]+)>/g)].map((x) => x[1]);
      if (c.length === 2) map.set(parseInt(c[0], 16), hex(c[1]));
      if (c.length === 3) for (let k = parseInt(c[0], 16), u = parseInt(c[2], 16); k <= parseInt(c[1], 16); k++, u++) map.set(k, String.fromCodePoint(u));
    }
    const f = { map, wide: /Type0/.test(dict(n)) };
    fonts.set(n, f);
    return f;
  };
  const tree = (n) => (/\/Type\s*\/Pages/.test(dict(n)) ? [.../\/Kids\s*\[([^\]]*)\]/.exec(dict(n))[1].matchAll(/(\d+) 0 R/g)].flatMap((k) => tree(k[1])) : [n]);
  return tree(/\/Type\s*\/Catalog[^]*?\/Pages (\d+) 0 R/.exec(src)[1]).map((n) => {
    const d = dict(n), res = /\/Font\s*<<([^>]*)>>/.exec(d)?.[1] ?? "", of = new Map([...res.matchAll(/\/(\w+) (\d+) 0 R/g)].map((m) => [m[1], m[2]]));
    let f = null, out = "";
    for (const m of stream(/\/Contents (\d+) 0 R/.exec(d)[1]).matchAll(/\/(\w+) [\d.]+ Tf|<([0-9A-Fa-f]+)>(?=[^\]<>]*(?:\]|T[jJ]|<))/g)) {
      if (m[1]) { f = of.has(m[1]) ? font(of.get(m[1])) : null; continue; }
      if (!f) continue;
      for (let k = 0, w = f.wide ? 4 : 2; k < m[2].length; k += w) out += f.map.get(parseInt(m[2].slice(k, k + w), 16)) ?? "";
    }
    return out.replace(/\s+/g, "");
  });
}

const bullets = (n, p) => Array.from({ length: n }, (_, k) => `- ${p}line${k}.`).join("\n");
const table = (p, n) => `| ${p}head | Why |\n| --- | --- |\n${Array.from({ length: n }, (_, k) => `| ${p}row${k}. | x |`).join("\n")}`;
const pdfOf = async (id) => { const r = await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=pdf`); assert.equal(r.status, 200); return Buffer.from(await r.arrayBuffer()); };
const pageOf = (pages, words) => { const k = pages.findIndex((p) => p.includes(words)); assert.ok(k >= 0, `${words} is on a page`); return k; };

test("the PDF: a heading keeps with what follows, a table's header with two rows, and it is said again on the next page", { skip: !browser }, async () => {
  // The same part after more and more lines, so that the foot of the page falls everywhere in it once.
  const sizes = Array.from({ length: 12 }, (_, k) => 30 + k);
  const md = sizes.map((n) => `${bullets(n, `F${n}x`)}\n\n## Head${n}x\n\n${table(`T${n}x`, 6)}`).join("\n\n<!-- pagebreak -->\n\n");
  const pages = wordsOnPages(await pdfOf(await newDoc("Breaks", md + "\n")));
  let broke = 0;
  for (const n of sizes) {
    const at = pageOf(pages, `Head${n}x`);
    for (const w of [`T${n}xhead`, `T${n}xrow0.`, `T${n}xrow1.`]) assert.ok(pages[at].includes(w), `${w} is on the page of its heading`);
    const last = pageOf(pages, `T${n}xrow5.`);
    if (last !== at) { broke++; assert.ok(pages[last].includes(`T${n}xhead`), `the header row again over T${n}x`); }
    assert.ok(pages[pageOf(pages, `F${n}xline0.`)].startsWith(`F${n}xline0.`) || n === 30, "a page break starts a page");
  }
  assert.ok(broke, "one of the tables went on over the page");
});

test("the PDF: a picture under a heading stays whole with it and its caption, a callout isn't cut, long code and a tall row go on", { skip: !browser }, async () => {
  const id = await newDoc("Whole", "x\n"), put = (f, b) => fetch(`${S.url}/api/artifacts/${id}/files/assets/${f}`, { method: "PUT", body: b });
  await put("tall.svg", `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="3000" viewBox="0 0 400 3000"><rect width="400" height="3000" fill="orange"/></svg>`);
  const code = Array.from({ length: 70 }, (_, k) => `code${k}.`).join("\n") + `\n${"long ".repeat(60)}theend.`;
  await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: `${bullets(30, "A")}\n\n## Picture\n\n![tall](assets/tall.svg)\n\n*Thecaption.*\n\n## Code\n\n\`\`\`\n${code}\n\`\`\`\n\n${bullets(12, "B")}\n\n> [!note] Firstwords ${"of a callout ".repeat(40)}lastwords.\n` });
  const pages = wordsOnPages(await pdfOf(id));
  assert.equal(pageOf(pages, "Thecaption."), pageOf(pages, "Picture"));
  assert.ok(pageOf(pages, "theend.") > pageOf(pages, "code0."));
  assert.equal(pageOf(pages, "lastwords."), pageOf(pages, "Firstwords"));
});

test("how many pages a PDF has comes with the export", { skip: !browser }, async () => {
  const id = await newDoc("Count", Array.from({ length: 11 }, (_, k) => `Page ${k}.`).join("\n\n<!-- pagebreak -->\n\n") + "\n");
  const docs = openDocs({ store: S.app.store, browser, origin: () => S.url });
  const r = await docs.exportDoc(id, "pdf");
  assert.equal(r.pages, 11);
  assert.equal(wordsOnPages(r.body).length, 11);
  assert.equal((await docs.exportDoc(id, "html")).pages, undefined);
  assert.equal(pdfPages(Buffer.from("not a pdf")), null);
});

test("printed from its own page, a doc ends its pages the same way", { skip: !browser }, async () => {
  const id = await newDoc("On the page", `${bullets(31, "A")}\n\n## Headone\n\n${table("T", 60)}\n\n<!-- pagebreak -->\n\nLastwords.\n`);
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "or-docprint-"));
  let pages;
  try {
    pages = wordsOnPages(await capture(browser, launchArgs(["--headless", "--disable-gpu", "--no-first-run", `--user-data-dir=${profile}`]), { url: `${S.url}/a/${id}`, width: 1280, height: 900, budget: 1000, kind: "pdf", until: "document.querySelector('.doc-blocks .blk')" }));
  } finally { await sweep([profile]); fs.rmSync(profile, { recursive: true, force: true }); }
  const at = pageOf(pages, "Headone");
  assert.ok(pages[at].includes("Trow1."));
  for (let k = pageOf(pages, "Trow0."); k <= pageOf(pages, "Trow59."); k++) assert.ok(pages[k].includes("Thead"), `the header row on page ${k + 1}`);
  assert.ok(pageOf(pages, "Trow59.") > at);
  assert.ok(pages.at(-1).startsWith("Lastwords."), pages.at(-1));
});

test("a page break: kept as it was written, read as other tools write it, and in no other block", () => {
  for (const l of ["<!-- pagebreak -->", "<!--pagebreak-->", "<!-- page-break -->", "<!-- newpage -->", "\\newpage", "\\pagebreak", '<div style="page-break-after: always;"></div>', '<div style="break-before: page"></div>']) {
    const md = `Above\n${l}\nUnder\n`, b = parseDoc(md);
    assert.deepEqual(b.map((x) => [x.type, !!x.page]), [["p", false], ["divider", true], ["p", false]], l);
    assert.equal(serializeDoc(b), md);
    b[1].dirty = true;
    assert.equal(serializeDoc(b), "Above\n\n<!-- pagebreak -->\n\nUnder\n");
  }
  for (const l of ["<!-- a note -->", "\\newpage here", "`<!-- pagebreak -->`", "<div style=\"color: red\"></div>"]) assert.ok(!parseDoc(l + "\n").some((b) => b.page), l);
  assert.ok(!parseDoc("```\n<!-- pagebreak -->\n```\n").some((b) => b.page));
  assert.match(docPage("T", parseDoc("a\n\n<!-- pagebreak -->\n\nb\n")), /<hr class="pagebreak">/);
});

test("the page shows a page break as a line that says so, and it stays while someone types beside it and in undo", () => {
  const md = "One\n\n<!-- pagebreak -->\n\nTwo\n\n[[toc: 1]]\n\n# A\n\n## B\n", d = openDoc(md), el = (i) => d.E.els.get(d.E.blocks[i].id);
  assert.ok(el(1).querySelector("hr.pagebreak"));
  assert.match(el(1).textContent, /New page/);
  assert.deepEqual(el(3).querySelectorAll(".toc a").map((x) => x.textContent), ["A"]);
  d.caret(0, 3); d.E.insertInline([{ text: " more" }]);
  assert.equal(d.md(), md.replace("One", "One more"));
  d.bars.run("pagebreak");
  assert.equal(d.md().split("<!-- pagebreak -->").length, 3);
  d.E.undo();
  assert.equal(d.md(), md.replace("One", "One more"));
});

test("Word: the page break, the header row with the rows under it, rows that stay whole, a table of contents of one level", () => {
  const md = "Above.\n\n<!-- pagebreak -->\n\n[[toc: 1]]\n\n# Parta\n\n## Partb\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n| 5 | 6 |\n";
  const xml = unzipStored(docx("T", parseDoc(md)))["word/document.xml"].toString();
  assert.equal(xml.split('<w:br w:type="page"/>').length, 2);
  const rows = [...xml.matchAll(/<w:tr>[^]*?<\/w:tr>/g)].map((m) => m[0]);
  assert.deepEqual(rows.map((r) => [/<w:cantSplit\/>/.test(r), /<w:tblHeader\/>/.test(r), /<w:keepNext\/>/.test(r)]), [[true, true, true], [true, false, true], [true, false, false], [true, false, false]]);
  assert.equal(xml.split("Parta").length, 3);
  assert.equal(xml.split("Partb").length, 2);
});

test("[[toc: 2]] lists the headings down to ##", () => {
  const md = "[[toc: 2]]\n\n# One\n\n## Two\n\n### Three\n", b = parseDoc(md);
  assert.equal(b[0].depth, 2);
  assert.equal(serializeDoc(b), md);
  assert.equal(serializeDoc([{ ...b[0], raw: null }]), "[[toc: 2]]\n");
  const html = docPage("T", b);
  assert.deepEqual([...html.matchAll(/<li class="l(\d)">/g)].map((m) => m[1]), ["1", "2"]);
  assert.equal(plainText("", b).split("Three").length, 2);
  assert.ok(!parseDoc("[[toc: 9]]\n").some((x) => x.type === "toc"));
});

const DOC = "# Book\n\nIntro.\n\n## Calendar\n\nDates, *mine*.\n\n### May\n\n* one\n* two\n\n## Tools\n\nHammer.\n\n## Contacts\n\nSam.\n";
test("move_section moves the words as they are now, with the parts under it", () => {
  const cal = "## Calendar\n\nDates, *mine*.\n\n### May\n\n* one\n* two\n\n", tools = "## Tools\n\nHammer.\n\n", con = "## Contacts\n\nSam.\n\n", top = "# Book\n\nIntro.\n\n";
  const is = (edit, ...parts) => assert.equal(applyEdits(DOC, [edit]), parts.join("").trimEnd() + "\n");
  is({ move_section: "Calendar", before: "Contacts" }, top, tools, cal, con);
  is({ move_section: "Calendar", after: "Tools" }, top, tools, cal, con);
  is({ move_section: "Contacts", before: "Calendar" }, top, con, cal, tools);
  is({ move_section: "Tools", after: "Contacts" }, top, cal, con, tools);
  is({ move_section: "Tools", before: "Contacts" }, top, cal, tools, con);
  assert.throws(() => applyEdits(DOC, [{ move_section: "Calendar", before: "May" }]), /that heading is in it/);
  assert.throws(() => applyEdits(DOC, [{ move_section: "Calendar" }]), /before or after/);
  assert.throws(() => applyEdits(DOC, [{ move_section: "Calendar", before: "Tools", after: "Contacts" }]), /one of them/);
  assert.throws(() => applyEdits(DOC, [{ move_section: "Nothing", before: "Tools" }]), /no heading/);
  assert.throws(() => suggestionsForEdits(DOC, [{ move_section: "Calendar", after: "Tools" }]), /can't be a suggestion.*edit_doc/);
});

test("a section inside a toggle ends with the toggle, and one in a toggle ends no section outside it", () => {
  const md = "## A\n\n<details><summary>More</summary>\n\n# In\n\ninside\n\n</details>\n\nafter\n\n## B\n\nb\n";
  assert.equal(applyEdits(md, [{ replace_section: "In", markdown: "new" }]), md.replace("inside", "new"));
  assert.equal(applyEdits(md, [{ after_heading: "In", insert: "new" }]), md.replace("inside", "new\n\ninside"));
  assert.equal(applyEdits(md, [{ move_section: "A", after: "B" }]), "## B\n\nb\n\n" + md.slice(0, md.indexOf("\n## B")));
});

// ---------- charts

const year = (names) => names.map((m, i) => `${m},${40 + i},50`).join("\n");
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const shown = (svg, names) => names.filter((n) => svg.includes(`>${n}</text>`));
test("a chart's names: all twelve months at 75%, long or short; where there is no room, the first and the last stay", () => {
  const short = MONTHS.map((m) => m.slice(0, 3));
  for (const type of ["bar", "line", "stacked", "area"]) for (const names of [short, MONTHS]) for (const w of [540, 480, 380]) {
    assert.deepEqual(shown(chartPicture(`type: ${type}\n\nMonth,Repaired,Target\n${year(names)}`, { w }).svg, names), names, `${type} ${w}`);
  }
  const days = Array.from({ length: 31 }, (_, k) => `2026-03-${String(k + 1).padStart(2, "0")}`);
  for (const w of [300, 480, 640]) {
    const svg = chartPicture(`type: line\n\nDay,N,M\n${year(days)}`, { w }).svg, got = shown(svg, days);
    assert.ok(got.includes(days[0]) && got.includes(days[30]) && got.length < 31, `${w}: ${got}`);
    // None over another: each some 59 px wide.
    const xs = days.map((d) => new RegExp(`<text x="([\\d.]+)"[^>]*>${d}</text>`).exec(svg)?.[1]).filter(Boolean).map(Number);
    xs.slice(1).forEach((x, i) => assert.ok(x - xs[i] >= 57, `${w}: ${xs}`));
    assert.ok(xs.at(-1) + 29 <= w);
  }
});

test("line: a column drawn as a line over the bars, in the key too; a name that is none of them is a problem", () => {
  const text = "type: bar\ntitle: Repaired against target\nline: Target\nid: r1\n\nMonth,Repaired,Target\nJan,40,50\nFeb,60,50";
  const c = readChart(text), svg = chartPicture(c).svg;
  assert.equal(c.problem, undefined);
  assert.equal(writeChart(c), text);
  const bars = [...svg.matchAll(/<rect x="([\d.]+)"[^>]*><title>([^<]*)</g)];
  assert.deepEqual(bars.map((m) => m[2]), ["Repaired · Jan: 40", "Repaired · Feb: 60"]);
  assert.match(svg, /<path d="M[^"]*" fill="none"/);
  assert.match(svg, /<circle[^>]*><title>Target · Jan: 50</);
  assert.match(svg, /height="3"[^>]*\/><text[^>]*>Target</);
  // Over stacked bars it isn't added to them, and the axis reaches it.
  const stacked = chartPicture("type: stacked\nline: target\n\nM,A,B,Target\nJan,10,10,90").svg;
  assert.match(stacked, />100<\/text>/);
  assert.doesNotMatch(stacked, />120<\/text>/);
  assert.match(readChart(text.replace("line: Target", "line: Goal")).problem, /“Goal”.*“Repaired” and “Target”/);
  assert.match(readChart(text.replace("type: bar", "type: pie")).problem, /bar or a stacked chart/);
  // Nothing else changed: without the setting both are bars.
  assert.equal([...chartPicture(text.replace("line: Target\n", "")).svg.matchAll(/<rect [^>]*><title>/g)].length, 4);
});

// ---------- links

test("a link to a heading or a tab that isn't there is a problem, with the address it should have", () => {
  const md = "## What we don't repair\n\n[a](#what-we-dont-repair) [b](#What-we-don't-repair) [c](#nope) [d](#tab=t9) [e](#tab=t1) [@Sam](#person=Sam) [w](https://x.test/#y)\n\n| [f](#gone) | x |\n| --- | --- |\n| a | b |\n";
  const p = deadLinks(parseDoc(md), [{ id: "t1", title: "Main" }]);
  assert.deepEqual(p.map((x) => x.name), ["b", "c", "d", "f"]);
  assert.match(p[0].problem, /write #what-we-dont-repair/);
  assert.match(p[1].problem, /The headings are #what-we-dont-repair/);
  assert.match(p[2].problem, /t1 \(Main\)/);
});

// ---------- what an agent is told

function agentTools() {
  class ToolError extends Error {}
  const client = { async call(method, p, body, { raw } = {}) {
    const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw Object.assign(new ToolError((await r.json()).error), { status: r.status });
    return raw ? Buffer.from(await r.arrayBuffer()) : r.json();
  } };
  const { handlers } = makeDocTools({ client, artifactLink: (id) => `/a/${id}`, agent: () => "Helper", ToolError });
  return async (name, args) => { const t = await handlers[name](args); try { return JSON.parse(t); } catch { return t; } };
}
const types = async (id, from, to) => {
  const t = await j("GET", `/api/artifacts/${id}/doc/tabs/t1`);
  assert.ok(t.markdown.includes(from));
  await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: t.markdown.replace(from, to), base: t.hash });
};

test("edit_doc says what the user wrote in the tab since the agent's last read or write, once", async () => {
  const tool = agentTools(), id = await newDoc("Told", DOC);
  await tool("get_doc", { id });
  let r = await tool("edit_doc", { id, edits: [{ find: "Hammer.", replace: "Hammer, saw." }] });
  assert.equal(r.changedSinceYouRead, undefined);
  await types(id, "Dates, *mine*.", "Dates, *mine*. Ask finance about this one.");
  await types(id, "Sam.", "Sam.\n\nCall me first.");
  r = await tool("edit_doc", { id, edits: [{ replace_section: "Calendar", markdown: "Shorter." }] });
  assert.equal(r.changedSinceYouRead.by, "the user");
  assert.deepEqual(r.changedSinceYouRead.where, ["under “Calendar”, “Dates, mine.”: added “Ask finance about this one.”", "under “Contacts”: new “Call me first.”"]);
  // Told once; its own write is no news.
  assert.equal((await tool("edit_doc", { id, edits: [{ append: "End." }] })).changedSinceYouRead, undefined);
  await types(id, "End.", "The end.");
  assert.match(await tool("get_doc", { id }), /Changed by the user since you last read it:\n- under “Contacts”, “End\.”: “End” is now “The end”/);
  assert.doesNotMatch(await tool("get_doc", { id }), /since you last read/);
  await types(id, "The end.", "The very end.");
  assert.match((await tool("suggest_doc", { id, edits: [{ find: "Sam.", replace: "Sam Lee." }] })).changedSinceYouRead.where[0], /very/);
});

test("edits sent side by side are no news to each other, and a connection that never read the tab is told nothing", async () => {
  const tool = agentTools(), id = await newDoc("Side", DOC);
  assert.equal((await tool("edit_doc", { id, edits: [{ append: "A." }] })).changedSinceYouRead, undefined);
  const rs = await Promise.all(["B.", "C.", "D."].map((append) => tool("edit_doc", { id, edits: [{ append }] })));
  assert.deepEqual(rs.map((r) => r.changedSinceYouRead), [undefined, undefined, undefined]);
});

test("a table and a chart the user changed are told by their rows; many places end in a count", () => {
  const was = "## N\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n\n```chart\ntype: bar\ntitle: S\nid: q\n\nM,N\nJan,1\n```\n";
  const { said } = changesSaid(was, was.replace("| 3 | 4 |", "| 3 | 5 |").replace("Jan,1", "Jan,9"));
  assert.deepEqual(said, ["under “N”, the table: now has “3 | 5”", "under “N”: change the chart “S”: Jan, N: 1 is now 9"]);
  const ps = (x) => Array.from({ length: 10 }, (_, k) => `Paragraph ${k}${x}.`).join("\n\n") + "\n";
  assert.equal(changesSaid(ps(""), ps(" more")).more, 4);
  assert.deepEqual(changesSaid(was, was), { said: [], more: 0 });
});

test("edit_doc moves a section and lists dead links; suggest_doc refuses a move; their schemas take the same fields", async () => {
  const tool = agentTools(), id = await newDoc("Links", DOC);
  const r = await tool("edit_doc", { id, edits: [{ move_section: "Calendar", after: "Tools" }, { append: "See [tools](#tool-list)." }] });
  assert.match(r.problems[0].problem, /goes nowhere/);
  assert.ok((await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).markdown.indexOf("## Tools") < (await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).markdown.indexOf("## Calendar"));
  await assert.rejects(tool("suggest_doc", { id, edits: [{ move_section: "Calendar", before: "Tools" }] }), /can't be a suggestion/);
  const props = (n) => DOC_TOOLS.find((t) => t.name === n).inputSchema.properties.edits.items.properties;
  const own = Object.keys(props("edit_doc")).filter((k) => !["move_section", "before", "after"].includes(k));
  assert.deepEqual(Object.keys(props("suggest_doc")), own);
  for (const k of own) assert.equal(props("suggest_doc")[k].type, props("edit_doc")[k].type);
});

test("what is in a closed toggle is on paper too, and the agent is told how many pages it got", { skip: !browser }, async () => {
  const id = await newDoc("Toggles", "# One\n\n<details><summary>More</summary>\n\nHiddenwords here.\n\n</details>\n\n<!-- pagebreak -->\n\nLast.\n");
  assert.ok(wordsOnPages(await pdfOf(id)).some((p) => p.includes("Hiddenwords")));
  const r = await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=pdf`);
  await r.arrayBuffer();
  assert.equal(downloaded(r.headers).pages, 2);
});
