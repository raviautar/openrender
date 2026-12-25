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
import { openDocs, pdfPages, pdfHeadingPages } from "../lib/docs.mjs";
import { docx, unzipStored } from "../lib/docx.mjs";
import { parseDoc, serializeDoc, docPage } from "../viewer/doc-md.js";
import { applyEdits, suggestionsForEdits, changesSaid, acceptInto } from "../viewer/doc-edits.js";
import { plainText, deadLinks, roughPages } from "../viewer/doc-text.js";
import { readChart, writeChart, chartPicture, onPaper, smallPrint } from "../viewer/doc-art.js";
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
  // (Each page's number, at its foot, comes first in its text: left out.)
  return tree(/\/Type\s*\/Catalog[^]*?\/Pages (\d+) 0 R/.exec(src)[1]).map((n, k) => {
    const d = dict(n), res = /\/Font\s*<<([^>]*)>>/.exec(d)?.[1] ?? "", of = new Map([...res.matchAll(/\/(\w+) (\d+) 0 R/g)].map((m) => [m[1], m[2]]));
    let f = null, out = "";
    for (const m of stream(/\/Contents (\d+) 0 R/.exec(d)[1]).matchAll(/\/(\w+) [\d.]+ Tf|<([0-9A-Fa-f]+)>(?=[^\]<>]*(?:\]|T[jJ]|<))/g)) {
      if (m[1]) { f = of.has(m[1]) ? font(of.get(m[1])) : null; continue; }
      if (!f) continue;
      for (let k = 0, w = f.wide ? 4 : 2; k < m[2].length; k += w) out += f.map.get(parseInt(m[2].slice(k, k + w), 16)) ?? "";
    }
    return out.replace(/\s+/g, "").replace(new RegExp(`^${k + 1}(?!\\d)`), "");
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

test("the PDF's contents say the page each heading is on, after a line of dots", { skip: !browser }, async () => {
  const fill = "Words that fill the page and push the next heading along. ".repeat(45);
  const id = await newDoc("Contents", `[[toc]]\n\n## Alpha\n\n${fill}\n\n## Beta\n\n${fill}\n\n${fill}\n\n### Beta two\n\n${fill}\n\n## Gamma\n\n${fill}\n`);
  const pdf = await pdfOf(id), pages = wordsOnPages(pdf), at = pdfHeadingPages(pdf);
  assert.deepEqual(Object.keys(at), ["alpha", "beta", "beta-two", "gamma"]);
  for (const [slug, text] of [["alpha", "Alpha"], ["beta", "Beta"], ["beta-two", "Betatwo"], ["gamma", "Gamma"]]) {
    assert.ok(pages[at[slug] - 1].includes(text), `${text} is on page ${at[slug]}`);
    assert.ok(pages[0].includes(`${text}${at[slug]}`), `the contents say ${text} ${at[slug]}: ${pages[0].slice(0, 120)}`);
  }
  assert.ok(new Set(Object.values(at)).size > 1, "the headings are on more than one page");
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
  } finally { await sweep([profile]); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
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

test("a heading that is there more than once: refused with the names that tell them apart, never the first one by itself", () => {
  const md = "# Plan\n\n## Leiden\n\n### Costs\n\n2.400 a month\n\n## Delft\n\n### Costs\n\n900 a month\n\n## Costs\n\nboth\n\n## Notes\n\none\n\n## Notes\n\ntwo\n";
  for (const e of [{ replace_section: "Costs", markdown: "new" }, { after_heading: "Costs", insert: "new" }, { move_section: "Costs", after: "Leiden" }, { move_section: "Leiden", after: "Costs" }]) assert.throws(() => applyEdits(md, [e]), /3 headings read "Costs": name the one you mean, "Leiden > Costs" or "Delft > Costs" or "## Costs"/);
  assert.equal(applyEdits(md, [{ replace_section: "Delft > Costs", markdown: "950 a month" }]), md.replace("900", "950"));
  assert.equal(applyEdits(md, [{ replace_section: "## Costs", markdown: "new" }]), md.replace("both", "new"));
  assert.equal(applyEdits(md, [{ after_heading: "Plan > Leiden > Costs", insert: "new" }]), md.replace("2.400", "new\n\n2.400"));
  assert.throws(() => applyEdits(md, [{ replace_section: "Notes", markdown: "new" }]), /2 headings read "Notes": nothing over them tells them apart, so use find and replace/);
  assert.throws(() => suggestionsForEdits(md, [{ replace_section: "Costs", markdown: "new" }]), /3 headings read/);
  assert.throws(() => applyEdits(md, [{ after_heading: "", insert: "new" }]), /no heading ""/);
  // the start of a heading still does, when one starts so; all its words come before a start
  assert.equal(applyEdits(md, [{ after_heading: "Lei", insert: "new" }]), md.replace("## Leiden\n", "## Leiden\n\nnew\n"));
  assert.throws(() => applyEdits("## Planning\n\n## Plan B\n", [{ after_heading: "Pl", insert: "new" }]), /2 headings read "Pl"/);
  assert.equal(applyEdits("## Planning\n\n## Plan\n", [{ after_heading: "Plan", insert: "new" }]), "## Planning\n\n## Plan\n\nnew\n");
  assert.equal(applyEdits("## A > B\n", [{ after_heading: "A > B", insert: "new" }]), "## A > B\n\nnew\n");
  const many = Array.from({ length: 1500 }, () => "## Costs\n\nx").join("\n\n"), t = performance.now();
  assert.throws(() => applyEdits(many, [{ after_heading: "Costs", insert: "new" }]), /1500 headings/);
  assert.ok(performance.now() - t < 1500);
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

// Walk, round 10: the agent read "…pay and collect." as a paragraph's end and put its new paragraph after it, while the
// person typed a sentence after those words: the person's sentence went into the agent's paragraph.
test("an agent's new paragraph after words the user typed onto since its read goes after the user's words, not between", async () => {
  const tool = agentTools(), id = await newDoc("Beside", "# Shop\n\nPeople book, pay and collect.\n\n## Rules\n\nNo calls.\n");
  await tool("get_doc", { id });
  await types(id, "pay and collect.", "pay and collect. Nobody has to call the shop.");
  await types(id, "No calls.", "Mine first. No calls.");
  await tool("edit_doc", { id, edits: [{ find: "pay and collect.", replace: "pay and collect.\n\nThe pain: calls." }, { find: "No calls.", replace: "Before the rules.\n\nNo calls." }] });
  const md = (await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).markdown;
  assert.equal(md, "# Shop\n\nPeople book, pay and collect. Nobody has to call the shop.\n\nThe pain: calls.\n\n## Rules\n\nBefore the rules.\n\nMine first. No calls.\n");
  // Without the agent's read (a new connection) the words are where it said, as before.
  assert.equal(applyEdits("A. Typed.\n", [{ find: "A.", replace: "A.\n\nNew." }]), "A.\n\nNew. Typed.\n");
  // Words that went on in the paragraph when it read them: the agent meant there.
  assert.equal(applyEdits("A. B. Typed.\n", [{ find: "A.", replace: "A.\n\nNew." }], { read: "A. B.\n" }), "A.\n\nNew. B. Typed.\n");
});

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
  const props = (n) => { const t = DOC_TOOLS.find((x) => x.name === n); return (t.reads || t.inputSchema.properties).edits.items.properties; };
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

// ---------- what a second long doc showed

const steps = (n, width = "") => `\`\`\`mermaid\n${width ? `%% width: ${width}\n` : ""}graph TD\n${Array.from({ length: n }, (_, i) => `  N${i}[Step ${i}] --> N${i + 1}[Step ${i + 1}]`).join("\n")}\n\`\`\``;

test("a tall diagram on paper: at most 60% of the page, its width counts, and print too small to read is a problem", { skip: !browser }, async () => {
  const id = await newDoc("Tall", `Above.\n\n${steps(14)}\n\nUnder.\n`), pdf = async (markdown) => { await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown }); return wordsOnPages(await pdfOf(id)); };
  let pages = wordsOnPages(await pdfOf(id));
  assert.equal(pageOf(pages, "Above."), pageOf(pages, "Under."));
  pages = await pdf(`First.\n\n${[30, 30, 30].map((w) => steps(14, w)).join("\n\n")}\n\nLast.\n`);
  assert.equal(pageOf(pages, "First."), pageOf(pages, "Last."), "three at width 30 fit one page");
  const { problems } = await j("GET", `/api/artifacts/${id}/doc/tabs/t1/check`);
  assert.equal(problems.length, 3);
  assert.match(problems[0].problem, /[12]\.\d pt on paper.*Take its width out/);
  await pdf(`${steps(4)}\n`);
  assert.deepEqual((await j("GET", `/api/artifacts/${id}/doc/tabs/t1/check`)).problems, []);
});

test("a diagram's size on paper is worked out in one place, for PDF, Word and the warning", () => {
  const tall = { w: 180, h: 1400 }, flat = { w: 1187, h: 312 }, round = (o) => [Math.round(o.w), Math.round(o.h)];
  assert.deepEqual(round(onPaper(tall, 0)), [76, 589]);
  assert.ok(onPaper(tall, 99).h > 800 && onPaper(tall, 50).h < 420 && onPaper(tall, 58).h > onPaper(tall, 57).h);
  assert.deepEqual(round(onPaper(flat, 60)), [445, 117]);
  assert.deepEqual(round(onPaper({ w: 300, h: 200 }, 0)), [300, 200]);
  assert.match(smallPrint(flat, 0), /6\.6 pt.*fewer boxes in a row, or graph TD/);
  assert.match(smallPrint(tall, 0), /one under another, or graph LR/);
  assert.equal(smallPrint({ w: 1000, h: 250 }, 0), null);
  assert.match(smallPrint({ w: 1000, h: 250 }, 0, false), /wide page/);
  const b = parseDoc(steps(14)), png = Buffer.from("iVBORw0KGgo=", "base64");
  const high = (bs) => Number(/<wp:extent cx="\d+" cy="(\d+)"/.exec(unzipStored(docx("T", bs, { art: new Map([[bs[0].text, { png, ...tall }]]) }))["word/document.xml"].toString())[1]) / 9525;
  assert.equal(Math.round(high(b)), 480);
  assert.equal(Math.round(high(parseDoc(steps(14, 50)))), 340);
});

test("a wide page in the PDF: the right line of a table is on the paper", { skip: !browser }, async () => {
  const id = await newDoc("Wide", `${table("W", 4)}\n`);
  await j("PATCH", `/api/artifacts/${id}/doc`, { wide: true });
  const src = (await pdfOf(id)).toString("latin1"), n = /\/Type \/Page\n[^]*?\/Contents (\d+) 0 R/.exec(src)[1], o = new RegExp(`\\n${n} 0 obj\\n([^]*?)\\nendobj`).exec(src)[1], at = o.indexOf("stream\n") + 7;
  const ops = zlib.inflateSync(Buffer.from(o.slice(at, o.lastIndexOf("\nendstream")), "latin1")).toString("latin1");
  const k = Number(/q\n([\d.]+) 0 0 \1 /.exec(ops)[1]), clip = Number(/ ([\d.]+) [\d.]+ re\nW/.exec(ops)[1]) / k;
  const lines = [...ops.matchAll(/([\d.]+) [\d.]+ ([\d.]+) ([\d.]+) re/g)].map((m) => m.slice(1).map(Number)).filter(([, w, h]) => w <= 2 && h > 20);
  assert.ok(lines.length >= 5, `${lines.length} upright lines`);
  const right = Math.max(...lines.map(([x, w]) => x + w));
  assert.ok(right > clip - 5 && right <= clip, `${right} of ${clip}`);
});

test("two placeholders that say the same: told apart by their heading, and the error says how", () => {
  const md = "## Costs\n\n[[pending: Chart: items a month]]\n\n## Success\n\n[[pending: Chart: items a month]]\n";
  assert.throws(() => applyEdits(md, [{ fill: "Chart: items", markdown: "x" }]), /under “Costs”.*under “Success”.*say which with under, e\.g\. \{fill: "Chart: items", under: "Costs", markdown\}/);
  assert.equal(applyEdits(md, [{ fill: "Chart: items", under: "success", markdown: "Here." }]), md.replace(/(Success\n\n).*/, "$1Here."));
  assert.equal(applyEdits(md, [{ fill: "Chart: items a month", under: "## Costs", markdown: "Here." }]), md.replace(/(Costs\n\n).*/, "$1Here."));
  assert.throws(() => applyEdits(md, [{ fill: "Chart", under: "Roles", markdown: "x" }]), /no placeholder under “Roles”/);
  // Nothing tells them apart: the first.
  const same = "## Costs\n\n[[pending: A]]\n\n[[pending: A]]\n";
  assert.equal(applyEdits(same, [{ fill: "A", markdown: "One." }]), "## Costs\n\nOne.\n\n[[pending: A]]\n");
  assert.equal(DOC_TOOLS.find((t) => t.name === "edit_doc").reads.edits.items.properties.under.type, "string");
});

test("a find that an earlier edit of the same call put there twice, or took away, says so", () => {
  const md = "Cover these:\n\nEnd.\n";
  assert.throws(() => applyEdits(md, [{ find: "End.", replace: "Cover these:\n\nEnd." }, { find: "Cover these:", replace: "x" }]), /edit 2: find text is there 2 times.*The tab has it once: an earlier edit in this call added the other/);
  assert.throws(() => applyEdits(md, [{ append: "New. New." }, { find: "New.", replace: "x" }]), /doesn't have it: an earlier edit in this call added 2 of them/);
  assert.throws(() => applyEdits(md, [{ find: "End.", replace: "Stop." }, { find: "End.", replace: "x" }]), /edit 2: .*an earlier edit in this call changed or removed it/);
  assert.throws(() => applyEdits("a a\n", [{ append: "b" }, { find: "a", replace: "x" }]), (e) => !/earlier edit/.test(e.message));
});

test("a suggestion ends at a whole bracket, never inside one, and still lands", () => {
  const was = "It matters most (P1x). Please keep (P6x).\n", now = "It matters (P1x, P6x). Keep them (P2x).\n";
  const [s] = suggestionsForEdits(was, [{ find: was.trim(), replace: now.trim() }]);
  assert.deepEqual([s.quote, s.text, s.after], ["most (P1x). Please keep (P6x)", "(P1x, P6x). Keep them (P2x)", "."]);
  const b = parseDoc(was);
  acceptInto(b, s);
  assert.equal(serializeDoc(b), now);
  const one = (a, c) => { const [x] = suggestionsForEdits(a, [{ find: a, replace: c }]); return [x.quote, x.text]; };
  assert.deepEqual(one("See (a) now", "See (b) now"), ["a", "b"]);
  assert.deepEqual(one("Say (one two) so", "Say (one two three) so"), ["", " three"]);
  assert.deepEqual(one("Go (left) here", "Go left) here"), ["(left)", "left)"]);
});

test("the length of a long tab comes with a write, about as many pages as the PDF has", { skip: !browser }, async () => {
  const tool = agentTools(), prose = "People bring us things that are broken, and we try to mend them together while they sit with us and watch. ".repeat(3).trim();
  const part = (k) => `## Part ${k}\n\n${prose}\n\n${prose}\n\n${table(`P${k}`, 6)}\n\n- ${prose}\n- one\n- two\n\n### More\n\n${prose}`;
  const id = await newDoc("Long", "x\n"), long = Array.from({ length: 12 }, (_, k) => part(k)).join("\n\n") + "\n";
  await tool("get_doc", { id });
  for (const wide of [false, true]) {
    await j("PATCH", `/api/artifacts/${id}/doc`, { wide });
    const r = await tool("write_doc", { id, markdown: long.replace("Part 0", wide ? "Part zero" : "Part nought") }), said = Number(/about (\d+) pages/.exec(r.length)[1]), real = pdfPages(await pdfOf(id));
    assert.match(r.length, /^[\d,]+ words, /);
    assert.ok(Math.abs(said - real) <= 1, `said ${said}, is ${real}`);
  }
  assert.match((await tool("edit_doc", { id, edits: [{ append: "End." }] })).length, /pages/);
  assert.equal((await tool("write_doc", { id, markdown: "Short.\n" })).length, undefined);
  assert.equal(roughPages(parseDoc("a\n\n<!-- pagebreak -->\n\nb\n")), 2);
});

test("Word: a link to a heading goes to its bookmark, the table of contents too; one that goes nowhere is words", () => {
  const xml = unzipStored(docx("T", parseDoc("[[toc]]\n\n[See roles](#my-roles), [gone](#gone), [out](https://x.test)\n\n## My roles\n\n## My roles\n\n[second](#my-roles-1)\n")))["word/document.xml"].toString();
  const marks = [...xml.matchAll(/<w:bookmarkStart w:id="(\d+)" w:name="([^"]+)"\/>/g)].map((m) => m.slice(1));
  assert.deepEqual(marks, [["1", "_Heading1"], ["2", "_Heading2"]]);
  assert.equal(xml.split("<w:bookmarkEnd ").length, 3);
  assert.deepEqual([...xml.matchAll(/<w:hyperlink w:anchor="([^"]+)"[^>]*>.*?<w:t[^>]*>([^<]*)</g)].map((m) => m.slice(1)), [["_Heading1", "My roles"], ["_Heading2", "My roles"], ["_Heading1", "See roles"], ["_Heading2", "second"]]);
  const rels = unzipStored(docx("T", parseDoc("[a](#b)\n\n## B\n")))["word/_rels/document.xml.rels"].toString();
  assert.doesNotMatch(rels, /hyperlink/);
});
