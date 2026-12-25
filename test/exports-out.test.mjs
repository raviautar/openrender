// What other people see: files that leave OpenRender, read back as their reader would.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs, sweep } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";
import { docx } from "../lib/docx.mjs";
import { pptx } from "../lib/pptx.mjs";
import { pdfOfPngs } from "../lib/pdf-images.mjs";
import { pixels } from "../lib/png.mjs";
import { docsToSend } from "../viewer/dash-page.js";
import { docHtml, parseDoc, isRtl } from "../viewer/doc-md.js";
import { outwardLinks } from "../viewer/doc-text.js";
import { unzip } from "../lib/zip.mjs";
import { imageSize } from "../lib/pptx.mjs";

let S;
before(async () => { S = await startServer({ env: {} }); });
after(() => S.stop());
const chrome = { skip: !findBrowser() && "no Chrome on this computer" };
const api = async (m, p, b) => { const r = await fetch(S.url + p, { method: m, headers: { "content-type": "application/json" }, body: b && JSON.stringify(b) }), j = await r.json(); assert.ok(r.ok, JSON.stringify(j)); return j; };
const bytes = async (p) => { const r = await fetch(S.url + p); assert.ok(r.ok, `${p} ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
const part = (zip, name) => unzip(zip)[name].toString();
const parts = (zip) => Object.keys(unzip(zip));
const png = (w, h, ch = 3) => {
  const crc = (b) => { const n = Buffer.alloc(4); n.writeUInt32BE(zlib.crc32 ? zlib.crc32(b) : 0); return n; };
  const chunk = (t, d) => { const l = Buffer.alloc(4), td = Buffer.concat([Buffer.from(t), d]); l.writeUInt32BE(d.length); return Buffer.concat([l, td, crc(td)]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = ch === 3 ? 2 : 6;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(Buffer.alloc((w * ch + 1) * h, 90))), chunk("IEND", Buffer.alloc(0))]);
};
const html = (md) => docHtml(parseDoc(md));

// ---------- docs

test("a highlight in a file has the highlight's colour, not the colour words take", () => {
  assert.match(html("[x]{bg=yellow} [y]{color=yellow}\n"), /background:#fff3b0">x<[\s\S]*color:#6f5400">y</);
});

test("words from the right stand from the right, in HTML, PDF and Word", () => {
  assert.deepEqual([[{ text: "هذا" }], [{ text: "12% زهו" }], [{ text: "Plan هذا" }], [{ text: "12" }], []].map(isRtl), [true, true, false, false, false]);
  const md = "# عنوان\n\nهذا تقرير (EMEA).\n\n- أولا\n\n> اقتباس\n\n| اسم | قيمة |\n| --- | --- |\n| a | 1 |\n\nPlain.\n";
  const h = html(md);
  for (const re of [/<h1 id="[^"]*" dir="rtl">/, /<p dir="rtl">هذا/, /<ul dir="rtl">\s*<li dir="rtl">/, /<blockquote dir="rtl">/, /<table dir="rtl">/, /<p>Plain/]) assert.match(h, re);
  const w = part(docx("T", parseDoc(md)), "word/document.xml");
  assert.match(w, /<w:p(?: w14:paraId="[0-9A-F]{8}")?><w:pPr><w:bidi\/><\/w:pPr><w:r><w:rPr><w:rtl\/><\/w:rPr><w:t[^>]*>هذا/);
  assert.match(w, /<w:tblPr><w:bidiVisual\/>/);
  assert.match(w, /<w:p(?: w14:paraId="[0-9A-F]{8}")?><w:r><w:t[^>]*>Plain/);
});

test("a word no column can hold breaks, the others don't", () => {
  const h = html(`| A | B |\n| --- | --- |\n| ${"x".repeat(60)} | short |\n`);
  assert.match(h, /<td class="long">x/);
  assert.match(h, /<td>short/);
});

test("a link to another render says no address of this computer", async () => {
  assert.equal(outwardLinks(parseDoc("[Budget](/a/x1)\n"), "")[0].inl[0].link, undefined);
  const a = await api("POST", "/api/artifacts", { type: "doc", title: "Links" });
  await api("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: "See [the budget](/a/abc123).\n\n| A |\n| --- |\n| [cell](/a/abc123) |\n" });
  for (const f of ["html", "txt", "docx"]) {
    const b = await bytes(`/api/artifacts/${a.id}/doc/export?format=${f}`), all = f === "docx" ? Object.values(unzip(b)).join("") : b.toString();
    assert.match(all, /the budget/);
    assert.doesNotMatch(all, /127\.0\.0\.1|localhost|\/a\/abc123/, f);
  }
});

const RPR = ["rStyle", "rFonts", "b", "bCs", "i", "iCs", "strike", "color", "sz", "szCs", "highlight", "u", "shd", "vertAlign", "rtl", "lang"];
const PPR = ["pStyle", "keepNext", "numPr", "pBdr", "shd", "tabs", "bidi", "spacing", "ind", "contextualSpacing", "jc", "outlineLvl"];
test("Word: every setting stands in the order the format asks for", () => {
  const md = "# H\n\n[**_~~<u>all</u>~~_**]{color=red bg=yellow size=20 font=Georgia} [**`c`**](https://x.test)\n\n> q\n\n> [!warning] w {align=center spacing=2}\n\n- [x] done\n- b {align=right}\n\n| **a** |\n| --- |\n| [b]{color=red} |\n\n[^1]: n\n";
  const z = docx("T", parseDoc(md));
  for (const name of ["word/document.xml", "word/styles.xml"]) {
    const xml = part(z, name);
    const inOrder = (tag, order) => { for (const [, body] of xml.matchAll(new RegExp(`<w:${tag}>(.*?)</w:${tag}>`, "gs"))) { const flat = body.replace(/<w:(numPr|pBdr|tabs)>.*?<\/w:\1>/gs, "<w:$1/>"), at = [...flat.matchAll(/<w:(\w+)/g)].map((m) => { assert.ok(order.includes(m[1]), `${m[1]} in ${tag}`); return order.indexOf(m[1]); }); assert.deepEqual(at, at.slice().sort((a, b) => a - b), `${name}: ${flat}`); } };
    inOrder("rPr", RPR); inOrder("pPr", PPR);
  }
});

test("Word: Arabic is as big and as bold as it is here, and an amount in a wide table isn't broken in two", () => {
  const z = docx("T", parseDoc("# العنوان\n\n**مهم**\n"));
  assert.match(part(z, "word/styles.xml"), /w:styleId="Heading1"(?:(?!<\/w:style>).)*<w:sz w:val="36"\/><w:szCs w:val="36"\/>/s);
  assert.match(part(z, "word/document.xml"), /<w:b\/><w:bCs\/>/);
  const row = (x) => `| ${Array(14).fill(x).join(" | ")} |`, wide = part(docx("T", parseDoc(`${row("H")}\n${row("---")}\n${row("€1234.50")}\n`)), "word/document.xml");
  assert.match(wide, /<w:sz w:val="13"\/><w:szCs w:val="13"\/><\/w:rPr><w:t[^>]*>€1234\.50/);
});

test("Word: a column of sentences is wider than a column of numbers", () => {
  const w = part(docx("T", parseDoc("| n | What happened |\n| --- | --- |\n| 1 | The crane stood still for two days in June |\n")), "word/document.xml");
  const [n, words] = [...w.matchAll(/<w:gridCol w:w="(\d+)"/g)].map((m) => +m[1]);
  assert.ok(words > n * 3 && n >= 500 && n + words <= 9360, `${n} ${words}`);
});

test("Word: a column left empty to be filled in has room for a name", () => {
  const w = part(docx("T", parseDoc("| Job | When | Name |\n| --- | --- | --- |\n| Set-up of the tables | 12 to 2 pm | |\n| Clear-up of the street | 6 to 7 pm | |\n")), "word/document.xml");
  const [job, when, name] = [...w.matchAll(/<w:gridCol w:w="(\d+)"/g)].map((m) => +m[1]);
  assert.ok(name > when && name >= 2500 && job > name, `${job} ${when} ${name}`);
});

test("Word: two tables that follow each other stay two, and a list starts again at one after one that began further in", () => {
  const w = part(docx("T", parseDoc("| A |\n| --- |\n| 1 |\n\n| B |\n| --- |\n| 2 |\n")), "word/document.xml");
  assert.doesNotMatch(w, /<\/w:tbl><w:tbl>/);
  const n = part(docx("T", parseDoc("- a\n  1. b\n\n1. c\n2. d\n")), "word/document.xml"), ids = [...n.matchAll(/<w:numId w:val="(\d+)"\/>/g)].map((m) => m[1]);
  assert.equal(ids[2], ids[3]);
  assert.notEqual(ids[1], ids[2]);
});

test("Word: a picture in a line of words and an SVG are in the file", chrome, async () => {
  const a = await api("POST", "/api/artifacts", { type: "doc", title: "Pictures" });
  const put = (n, b) => fetch(`${S.url}/api/artifacts/${a.id}/files/assets/${n}`, { method: "PUT", body: b }).then((r) => assert.ok(r.ok));
  await put("i.png", png(40, 20)); await put("l.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"><rect width="300" height="100" fill="red"/></svg>');
  await api("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: "A ![small](assets/i.png =20x) in a line.\n\n![Logo](assets/l.svg)\n" });
  const z = await bytes(`/api/artifacts/${a.id}/doc/export?format=docx`), w = part(z, "word/document.xml");
  assert.equal(parts(z).filter((n) => n.startsWith("word/media/")).length, 2);
  assert.doesNotMatch(w, /\[Image/);
  assert.match(w, /A <\/w:t><\/w:r><w:r><w:drawing>.*?<wp:extent cx="190500" cy="95250"\/><wp:docPr[^>]*descr="small"/);
  assert.match(w, /<wp:extent cx="2857500" cy="952500"\/><wp:docPr[^>]*descr="Logo"/);
});

test("PDF: a long word doesn't make the whole doc smaller, or go past the paper", chrome, async () => {
  const a = await api("POST", "/api/artifacts", { type: "doc", title: "Long" }), pdf = `/api/artifacts/${a.id}/doc/export?format=pdf`;
  // (The page's own scale, then how big the doc is drawn on it.)
  const scaleOf = (b) => { for (const m of b.toString("latin1").matchAll(/stream\r?\n/g)) { try { const s = zlib.inflateSync(b.subarray(m.index + m[0].length), { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString("latin1"), k = /^\s*[\d.]+ 0 0 -[\d.]+ [\d.]+ [\d.]+ cm\s+q\s+([\d.]+) 0 0 /.exec(s); if (k) return Number(k[1]); } catch {} } return null; };
  await api("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: "Short.\n" });
  const was = scaleOf(await bytes(pdf));
  assert.ok(was > 0);
  await api("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: `Short. https://example.com/${"abcdefghij".repeat(20)}\n\n| A | B |\n| --- | --- |\n| ${"x".repeat(200)} | b |\n` });
  assert.equal(scaleOf(await bytes(pdf)), was);
});

test("a doc's export says which pictures and videos it doesn't hold, and one .html holds a big photo", async () => {
  const a = await api("POST", "/api/artifacts", { type: "doc", title: "Media" });
  const put = async (name, buf) => { const r = await fetch(`${S.url}/api/artifacts/${a.id}/files/assets/${name}`, { method: "PUT", body: buf }); assert.ok(r.ok, `${r.status} ${await r.text()}`); };
  await put("big.png", Buffer.concat([Buffer.from("iVBORw0KGgo=", "base64"), Buffer.alloc(9 << 20, 1)]));
  await put("clip.mp4", Buffer.from("not a film"));
  await api("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: "![A photo](assets/big.png)\n\n![video](assets/clip.mp4)\n" });
  const get = async (f) => { const r = await fetch(`${S.url}/api/artifacts/${a.id}/doc/export?format=${f}`); return { text: await r.text(), left: JSON.parse(decodeURIComponent(r.headers.get("x-openrender-left-out") || "[]")).map((l) => l.what) }; };
  const html = await get("html");
  assert.deepEqual(html.left, []);
  assert.doesNotMatch(html.text, /src="assets\//);
  assert.deepEqual((await get("md")).left, ["2 pictures and videos"]);
  assert.deepEqual((await get("docx")).left, ["1 video"]);
});

test("a link to another tab goes to its heading where the file has every tab, and is words where it hasn't", async () => {
  const a = await api("POST", "/api/artifacts", { type: "doc", title: "Two" }), base = `/api/artifacts/${a.id}/doc`;
  const t = await api("POST", `${base}/tabs`, { title: "The appendix" }), two = t.tab || t.tabs.at(-1).id;
  await api("PUT", `${base}/tabs/t1`, { markdown: `See the [table](#tab=${two}).\n` });
  await api("PUT", `${base}/tabs/${two}`, { markdown: "Numbers.\n" });
  const html = (q = "") => bytes(`${base}/export?format=html${q}`).then(String);
  const slug = /id="([^"]*)"[^>]*>The appendix</.exec(await html())[1];
  assert.ok((await html()).includes(`<a href="#${slug}"`), slug);
  assert.match(part(await bytes(`${base}/export?format=docx`), "word/document.xml"), /<w:hyperlink w:anchor="[^"]+"[^>]*>(?:(?!<\/w:hyperlink>).)*table/);
  assert.doesNotMatch(await html("&tab=t1"), /<a [^>]*>table/);
});

test("a design system's .zip points at the files it holds", async () => {
  const a = await api("POST", "/api/artifacts", { type: "design-system", title: "Brand" });
  await api("POST", `/api/artifacts/${a.id}/ds/files`, { files: { "README.md": "# Brand\n\nCalm.\n", "tokens.json": JSON.stringify({ name: "Brand", color: { tokens: [{ name: "ink", value: "#111" }] } }), "components/Button/preview.html": "<button>Go</button>" } });
  const z = unzip(await bytes(`/api/artifacts/${a.id}/ds/export?format=zip`)), names = Object.keys(z);
  for (const f of ["README.md", "api/components/Button.md"]) {
    const said = [...z[f].toString().matchAll(/[`"]((?:project|components|fonts|assets)\/[\w./-]+\.\w+|tokens\.css)[`"]/g)].map((m) => m[1]);
    assert.ok(said.length && said.every((x) => names.includes(x)), `${f}: ${said} of ${names}`);
  }
  assert.doesNotMatch(z["README.md"].toString(), /@font-face/, "no fonts here to speak of");
  // A card made by an older OpenRender is made again.
  const card = path.join(S.dataDir, "artifacts", a.id, "project/api/components/Button.md");
  fs.writeFileSync(card, "# Button\n\nAs it was.\n");
  assert.doesNotMatch(unzip(S.app.ds.exportFile(a.id, "zip").body)["api/components/Button.md"].toString(), /As it was/);
});

// ---------- sheets

test("Excel: columns nobody sized are as wide as here, rows a filter hides are hidden, and what is hidden is said", async () => {
  const a = await api("POST", "/api/artifacts", { type: "sheet", title: "S" }), ops = (o) => api("POST", `/api/artifacts/${a.id}/sheet/ops`, { ops: o });
  await ops([{ op: "cells.set", at: "A1", values: [["Who", "€"], ["Ann", 1], ["Bo", 2], ["Cy", 3]] }, { op: "table.add", range: "A1:B4", name: "T", id: "t1" }]);
  const t = S.app.sheets.read(a.id).sheets.s1.tables[0].id;
  await ops([{ op: "filter.set", table: t, col: "A", values: ["Ann"] }, { op: "cols.hide", at: "B", hidden: true }, { op: "sheet.add", name: "Pay", id: "s2" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["x"]] }, { op: "sheet.hide", sheet: "s2", hidden: true }]);
  const r = S.app.sheets.exportFile(a.id, "xlsx"), x = part(r.body, "xl/worksheets/sheet1.xml");
  assert.match(x, /<sheetFormatPr defaultColWidth="12\.43"/);
  assert.deepEqual([...x.matchAll(/<row r="(\d)"[^>]* hidden="1"/g)].map((m) => m[1]), ["3", "4"]);
  const said = r.left.map((l) => l.what).join("\n");
  assert.match(said, /2 hidden rows and 1 hidden column on “Sheet1”/);
  assert.match(said, /The hidden sheet “Pay”/);
  const csv = S.app.sheets.exportFile(a.id, "csv");
  assert.equal(csv.body.subarray(0, 3).toString("hex"), "efbbbf", "a CSV with more than plain letters says so to Excel");
  assert.match(csv.left[0].what, /2 hidden rows and 1 hidden column/);
  const b = await api("POST", "/api/artifacts", { type: "sheet", title: "Back" });
  S.app.sheets.importFile(b.id, csv.body, { format: "csv", name: "x" });
  const came = Object.values(S.app.sheets.read(b.id).sheets).map((s) => s.cells?.A1?.v).filter(Boolean);
  assert.deepEqual(came, ["Who"], "and the mark doesn't come back as a letter");
  await ops([{ op: "cells.set", at: "B1", values: [["EUR"]] }]);
  assert.equal(S.app.sheets.exportFile(a.id, "csv").body[0], 0x57, "plain letters need no mark");
});

test("a CSV's codes come in as they are written, its numbers as numbers", async () => {
  const a = await api("POST", "/api/artifacts", { type: "sheet", title: "Codes" }), text = "Postcode,Card,Amount,Share\n01234,4111111111111111,12.50,0.5\n";
  S.app.sheets.importFile(a.id, Buffer.from(text), { format: "csv", name: "x" });
  const book = S.app.sheets.read(a.id), s = Object.entries(book.sheets).find(([, x]) => x.cells?.A1);
  assert.deepEqual(["A2", "B2", "C2", "D2"].map((c) => s[1].cells[c].v), ["01234", "4111111111111111", 12.5, 0.5]);
  assert.match(S.app.sheets.exportFile(a.id, "csv", { sheet: s[0] }).body.toString(), /^01234,4111111111111111,/m);
});

test("a dashboard's source as CSV: numbers without the dust of adding up, and a mark for letters Excel would misread", async () => {
  const a = await api("POST", "/api/artifacts", { type: "data", title: "D" });
  const up = await (await fetch(`${S.url}/api/artifacts/${a.id}/dash/upload?name=r.json`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: JSON.stringify([{ who: "Zoë", v: 0.1 + 0.2 - 0.54, n: 12 }]) })).json();
  await api("POST", `/api/artifacts/${a.id}/dash/write`, { writes: [{ op: "set", path: "datasets/r", data: { title: "R", source: { kind: "file", url: up.url, name: "r.json", format: "json" } } }] });
  const r = await fetch(`${S.url}/api/artifacts/${a.id}/dash/source/r?format=csv`), b = Buffer.from(await r.arrayBuffer()).toString("utf8");
  assert.equal(b, "\ufeffwho,v,n\nZoë,-0.24,12\n");
});

// What "Save as PDF" makes of a page somebody presses ⌘P on.
async function printed(url) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-test-print-")), b = openCdp(findBrowser(), launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--use-mock-keychain", "--disable-features=IsolateSandboxedIframes", `--user-data-dir=${dir}`]));
  try {
    const { sessionId } = await b.page(1280, 900, 1);
    await b.load(sessionId, url, { timeout: 30000, settle: 0 });
    const r = await b.send("Runtime.evaluate", { awaitPromise: true, returnByValue: true, expression: `new Promise((done, no) => {
      window.print = () => { clearInterval(again); done(true); };
      const again = setInterval(() => { if (!document.body.classList.contains("dx-printing")) dispatchEvent(new KeyboardEvent("keydown", { key: "p", code: "KeyP", metaKey: true, ctrlKey: !/Mac/.test(navigator.platform), bubbles: true })); }, 300);
      setTimeout(() => no(new Error("it never printed")), 30000);
    })` }, sessionId);
    assert.ok(r.result?.value, JSON.stringify(r).slice(0, 300));
    return Buffer.from((await b.send("Page.printToPDF", { printBackground: true }, sessionId)).data, "base64");
  } finally { b.close(); await sweep([dir]); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
}

test("a dashboard's PDF has its last words, no row cut in two, no grey blocks, and all of what is wider than the paper", chrome, async () => {
  const a = await api("POST", "/api/artifacts", { type: "data", title: "Plan now" });
  // Drawn by the page's script, which draws again when the frame changes size. Rows 31 px high, blue, each in its own box: one that runs over a page's end would be drawn on both pages.
  const words = "Most of the growth came from the two northern quays that opened in spring. ".repeat(12);
  const html = `<style>body{padding:20px}.c{box-shadow:0 8px 24px rgba(0,0,0,.3);background:#fff}table{border-collapse:collapse;width:1000px}td{padding:0;height:31px}td i{display:block;height:31px;width:50px;background:rgb(0,0,255)}</style><h1>T</h1><p>${words}</p><p>${words}</p><p>${words}</p><div class="c"><table><thead><tr><th>Head</th><th></th></tr></thead><tbody data-draw="rows"></tbody></table></div><svg width="300" height="80"><defs><linearGradient id="g"><stop offset="0" stop-color="red" stop-opacity=".5"/><stop offset="1" stop-color="red" stop-opacity="0"/></linearGradient></defs><rect width="300" height="80" fill="url(#g)"/></svg><div style="width:60px;height:17px;background:rgb(255,0,0)">z</div><script>dash.draw("rows", (el) => { el.innerHTML = '<tr><td><i></i></td><td style="background:rgb(0,255,0)"></td></tr>'.repeat(90); })</script>`;
  await api("POST", `/api/artifacts/${a.id}/dash/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: html } }] });
  const b = await printed(`${S.url}/a/${a.id}`), raw = b.toString("latin1");
  assert.doesNotMatch(raw, /\/S \/Luminosity/, "a mask Preview draws as a grey block");
  assert.match(raw, /\/Title\s*\(Plan now\)/, "its own title, without the app's name");
  // Every page's drawing: where the page starts in the doc, and the boxes of one colour on it, from its top.
  const pages = [];
  for (const m of raw.matchAll(/stream\r?\n/g)) {
    let s; try { s = zlib.inflateSync(b.subarray(m.index + m[0].length), { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString("latin1"); } catch { continue; }
    const at = /^\S+ 0 0 -\S+ 0 \S+ cm\s+q\s+[\d.]+ ([\d.]+) [\d.]+ ([\d.]+) re\s+W\* n\s+q\s+([\d.]+) 0 0 [\d.]+ [\d.]+ (-?[\d.]+) cm/.exec(s);
    if (at) pages.push({ from: (Number(at[1]) - Number(at[4])) / Number(at[3]), high: Number(at[2]) / Number(at[3]), s });
  }
  assert.ok(pages.length >= 3, `${pages.length}`);
  const boxes = (p, rgb) => { let on = false; const out = []; for (const l of p.s.split("\n")) { const c = /^(\S+ \S+ \S+) RG/.exec(l); if (c) on = c[1] === rgb; const r = on && /^(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+) re/.exec(l); if (r) out.push(r.slice(1).map(Number)); } return out; };
  let rows = 0;
  for (const p of pages) for (const [x, y, w, h] of boxes(p, "0 0 1")) { rows++; assert.ok(y >= p.from - 1 && y + h <= p.from + p.high + 1.5, `a row at ${y} on the page from ${p.from}`); }
  assert.equal(rows, 90, "every row, once");
  const wide = pages.flatMap((p) => boxes(p, "0 1 0"));
  assert.ok(wide.length && wide.every(([x, , w]) => x + w <= 741), "what is wider than the paper is drawn smaller");
  assert.equal(pages.flatMap((p) => boxes(p, "1 0 0")).filter(([, , w]) => w < 100).length, 1, "and the last thing on it is there");
});

test("a table's filter goes into Excel with the values picked, and comes back as the filter", async () => {
  const a = await api("POST", "/api/artifacts", { type: "sheet", title: "S" }), ops = (o) => api("POST", `/api/artifacts/${a.id}/sheet/ops`, { ops: o });
  await ops([{ op: "cells.set", at: "A1", values: [["Who", "n"], ["Ann & Co", 1], ["Bo", 2], ["Cy", 3]] }, { op: "table.add", range: "A1:B4", name: "T" }, { op: "filter.set", table: "T", col: "A", values: ["Ann & Co"] }]);
  const r = S.app.sheets.exportFile(a.id, "xlsx");
  assert.match(part(r.body, "xl/tables/table1.xml"), /<autoFilter ref="A1:B4"><filterColumn colId="0"><filters><filter val="Ann &amp; Co"\/><\/filters><\/filterColumn><\/autoFilter>/);
  const b = await api("POST", "/api/artifacts", { type: "sheet", title: "Back" });
  S.app.sheets.importFile(b.id, r.body, { format: "xlsx", name: "x" });
  const back = Object.values(S.app.sheets.read(b.id).sheets).find((x) => x.tables?.length);
  assert.deepEqual([back.tables[0].filters, Object.values(back.rows).filter((x) => x.hidden).length], [{ 0: { values: ["Ann & Co"] } }, 0]);
});

test("a CSV has every digit of a number its cell shows short", async () => {
  const a = await api("POST", "/api/artifacts", { type: "sheet", title: "S" });
  await api("POST", `/api/artifacts/${a.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [[12345678901234, 0.123456789012, 1234.5]] }, { op: "cells.format", range: "C1", fmt: "#,##0" }] });
  assert.equal(S.app.sheets.exportFile(a.id, "csv").body.toString().trim(), '12345678901234,0.123456789012,"1,235"');
  // The dust of adding up isn't a digit of it; what somebody typed is.
  const b = await api("POST", "/api/artifacts", { type: "sheet", title: "D" });
  await api("POST", `/api/artifacts/${b.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["=42505406.7099999*1", 42505406.7099999, "=1/3"]] }] });
  assert.equal(S.app.sheets.exportFile(b.id, "csv").body.toString().trim(), "42505406.71,42505406.7099999,0.333333333333333");
});

test("Excel: a chart's description is its title, and it comes back as the same chart", async () => {
  const a = await api("POST", "/api/artifacts", { type: "sheet", title: "S" });
  await api("POST", `/api/artifacts/${a.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Who", "n"], ["Ann", 1], ["Bo", 2]] }, { op: "chart.add", type: "column", range: "A1:B3", title: "Rent & dues" }] });
  const charts = (id) => Object.values(S.app.sheets.read(id).sheets).flatMap((x) => x.charts || []), was = charts(a.id)[0];
  const x = S.app.sheets.exportFile(a.id, "xlsx").body;
  assert.match(part(x, "xl/drawings/drawing1.xml"), /descr="Rent &amp; dues"/);
  const b = await api("POST", "/api/artifacts", { type: "sheet", title: "Back" });
  S.app.sheets.importFile(b.id, x, { format: "xlsx", name: "x" });
  assert.deepEqual(charts(b.id).map((c) => [c.id, c.title]), [[was.id, "Rent & dues"]]);
});

test("a dashboard saved as a page takes only the sources the page uses", () => {
  const files = { "index.html": '<p data-source="sales">our budget</p><script>dash.data("team")</script>' }, datasets = { sales: {}, team: {}, pay: {}, late: {} };
  assert.deepEqual(Object.keys(docsToSend({ files, datasets }, new Set(["late"])).datasets), ["sales", "team", "late"]);
});

// ---------- decks and designs

test("a kind of file a design or a whiteboard doesn't have is refused, with the ones it has", async () => {
  const ask = async (type, q) => { const a = await api("POST", "/api/artifacts", { type, title: "X" }); const r = await fetch(`${S.url}/api/artifacts/${a.id}/export?format=${q}`); return `${r.status} ${(await r.json()).error.replace(a.id, "ID")}`; };
  assert.equal(await ask("design", "jpg"), "400 a design is saved as html, source, pptx, pdf, png, not jpg");
  assert.equal(await ask("whiteboard", "docx"), "400 a whiteboard is saved as png, svg, pdf, not docx");
  assert.equal(await ask("doc", "pdf"), "400 a doc is exported at /api/artifacts/ID/doc/export?format=");
});

// A PDF's page sizes, how many pages, and the colours its pages fill with ("r g b rg"), from its unpacked streams.
const pdfLook = (buf) => {
  const t = buf.toString("latin1"), fills = new Set();
  for (const m of t.matchAll(/stream\r?\n/g)) {
    const from = m.index + m[0].length, to = t.indexOf("endstream", from);
    try { for (const f of zlib.inflateSync(buf.subarray(from, to)).toString("latin1").matchAll(/([\d.]+) ([\d.]+) ([\d.]+) rg/g)) fills.add(f.slice(1).map((v) => Math.round(Number(v) * 255)).join(",")); } catch {}
  }
  return { pages: (t.match(/\/Type\s*\/Page[^s]/g) || []).length, box: /\/MediaBox\s*\[([^\]]+)\]/.exec(t)?.[1].trim().split(/\s+/).map(Number), fonts: (t.match(/\/FontFile/g) || []).length, fills };
};

test("one board as a PDF: one page its own size, words as words, as the screen shows it", chrome, async () => {
  const d = await api("POST", "/api/artifacts", { type: "design", title: "Street party" });
  const html = `<!doctype html><html><body style="margin:0"><div style="height:100vh;box-sizing:border-box;border:40px solid #222;background:#ffd43b;display:grid;place-items:center;font:700 120px Georgia">Street party<br>6 June</div><style>@media print{div{background:#ff0000!important}}</style></body></html>`;
  await api("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "Poster.dc.html", entry: { x: 0, y: 0, w: 1123, h: 1587, title: "Poster A3" }, html }] });
  const r = await fetch(`${S.url}/api/artifacts/${d.id}/export?format=pdf&board=Poster.dc.html`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-disposition"), /Poster A3\.pdf/);
  const pdf = Buffer.from(await r.arrayBuffer()), look = pdfLook(pdf), last = pdf.toString("latin1").split("/MediaBox").pop();   // the page as it was written last
  look.box = /^\s*\[([^\]]+)\]/.exec(last)[1].trim().split(/\s+/).map(Number);
  assert.equal(new Set([...pdf.toString("latin1").matchAll(/(\d+) 0 obj\s*<<\s*\/Type\s*\/Page[^s]/g)].map((m) => m[1])).size, 1);
  // A3 at 96 px an inch is 842.25 by 1190.25 points. Chrome's paper is up to a point larger, and the page's ground showed
  // there as a line along the bottom and the right edge.
  assert.ok(look.box[0] === 0 && look.box[1] === 0 && look.box[2] <= 842.25 && look.box[2] > 842 && look.box[3] <= 1190.25 && look.box[3] > 1190, String(look.box));
  assert.ok(look.fonts >= 1, "the words are words, in their font");
  assert.ok(look.fills.has("255,212,59") && look.fills.has("34,34,34"), [...look.fills].join(" "));
  assert.ok(!look.fills.has("255,0,0"), "the screen's look, not the print styles");
  const page = await fetch(`${S.url}/api/artifacts/${d.id}/export?format=pdf&board=Nope.dc.html`);
  assert.equal(page.status, 404);
});

test("PowerPoint: a shape of points is drawn in its own size, so macOS's preview shows it whole", () => {
  const item = { kind: "shape", geom: "poly", points: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], x: 0, y: 0, w: 200, h: 100, fill: "rgb(1, 2, 3)" };
  const s = part(pptx({ title: "T", w: 1920, h: 1080, slides: [{ w: 1920, h: 1080, items: [item] }] }), "ppt/slides/slide1.xml");
  const [, cx, cy] = /<a:ext cx="(\d+)" cy="(\d+)"\/><\/a:xfrm><a:custGeom>/.exec(s);
  assert.ok(s.includes(`<a:path w="${cx}" h="${cy}">`) && s.includes(`<a:pt x="${cx}" y="${cy / 2}"/>`), s.slice(s.indexOf("<a:custGeom>"), s.indexOf("<a:custGeom>") + 300));
});

test("a PDF of pictures: as big on paper however sharp, and its title in any letters", () => {
  const pdf = (scale) => pdfOfPngs([{ png: png(200, 100), scale }], { title: "Plan für Köln 🚀" }).toString("latin1");
  assert.match(pdf(1), /MediaBox \[0 0 150 75\]/);
  assert.match(pdf(2), /MediaBox \[0 0 75 37\.5\]/);
  const hex = /\/Title <feff([0-9a-f]+)>/.exec(pdf(1))[1];
  assert.equal(Buffer.from(hex, "hex").swap16().toString("utf16le"), "Plan für Köln 🚀");
  assert.match(pdfOfPngs([{ png: png(2, 2) }], { title: "A (b) \\ c" }).toString("latin1"), /\/Title \(A \\\(b\\\) \\\\ c\)/);
});

const deckOf = async (slides) => { const a = await api("POST", "/api/artifacts", { type: "slides", title: "Deck für alle" }); await api("POST", `/api/artifacts/${a.id}/deck/ops`, { ops: slides.map((s) => ({ op: "slide.add", ...s })) }); return a.id; };
const box = (css, text = "Words") => `<div style="position:absolute;left:100px;top:100px;width:600px;height:300px;font-size:40px;${css}">${text}</div>`;

test("a deck's PDF has no mask that Preview draws as a grey block, keeps its words, and its title", chrome, async () => {
  for (const css of ["box-shadow:0 10px 30px rgba(0,0,0,.4);background:#fff", "box-shadow:inset 0 0 30px rgba(0,0,0,.4)", "text-shadow:0 2px 8px rgba(0,0,0,.5)", "background:linear-gradient(90deg,rgba(0,0,255,1),rgba(0,0,255,0))"]) {
    const id = await deckOf([{ html: box(css, 'Find me <a href="https://example.com/in">here</a>') }]), pdf = (await bytes(`/api/artifacts/${id}/export?format=pdf`)).toString("latin1");
    assert.doesNotMatch(pdf, /\/S \/Luminosity/, css);
    assert.match(pdf, /\/Type \/Font\b/, `${css}: its words are words`);
    assert.match(pdf, /https:\/\/example\.com\/in/, `${css}: its link is a link`);
    assert.equal((pdf.match(/\/Type \/Page\b/g) || []).length, 1);
    assert.doesNotMatch(pdf, /\/Title \(Slides\)/);
  }
  const plain = (await bytes(`/api/artifacts/${await deckOf([{ html: box("background:#eee;box-shadow:0 2px 0 red") }])}/export?format=pdf`)).toString("latin1");
  assert.doesNotMatch(plain, /\/Subtype \/Image/, "a slide without one has no picture in it");
});

test("a slide's pictures in a .zip are numbered as they come, without the hidden one's number", chrome, async () => {
  const id = await deckOf([{ html: "<p>a</p>" }, { html: "<p>b</p>", skip: true }, { html: "<p>c</p>" }]), has = S.app.store.readDeck(id).deck.slides.filter((s) => !s.skip).length;
  assert.deepEqual(parts(await bytes(`/api/artifacts/${id}/export?format=zip`)), Array.from({ length: has }, (_, i) => `${i + 1}.png`));
});

test("a deck's .zip: every slide's own picture, in its place, taken in a few browsers for many slides", chrome, async () => {
  const colours = ["#ff0000", "#00ff00", "#0000ff", "#ffff00", "#00ffff", "#ff00ff", "#000000", "#ffffff", "#808080"];
  const id = await deckOf(colours.map((c) => ({ html: `<div style="position:absolute;inset:0;background:${c}"></div>` })));
  const z = unzip(await bytes(`/api/artifacts/${id}/export?format=zip`)), names = Object.keys(z).sort();
  assert.equal(names.length, colours.length);
  const first = (png) => "#" + [0, 1, 2].map((i) => pixels(png).px[i].toString(16).padStart(2, "0")).join("");
  assert.deepEqual(names.map((n) => first(z[n])), colours);
});

test("PowerPoint: an item with a list in it keeps its number and its styled words together", chrome, async () => {
  const id = await deckOf([{ html: '<ol style="font-size:30px"><li>One</li><li>Two <b>bold</b> words<ul><li>In</li></ul></li><li><b>Three</b> too<ul><li>In</li></ul></li></ol>' }]);
  const z = await bytes(`/api/artifacts/${id}/export?format=pptx`), all = parts(z).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).map((n) => part(z, n)).join("");
  const said = [...all.matchAll(/<p:sp>.*?<\/p:sp>/gs)].map(([s]) => [(/buAutoNum type="arabicPeriod"(?: startAt="(\d+)")?/.exec(s) || []).slice(0, 2).map((v, i) => (i ? v || "1" : "n"))[1] || "", [...s.matchAll(/<a:t>(.*?)<\/a:t>/gs)].map((m) => m[1]).join("")]);
  for (const [n, t] of [["1", "One"], ["2", "Two bold words"], ["3", "Three too"]]) assert.ok(said.some(([a, b]) => a === n && b === t), `${n}. ${t} in ${JSON.stringify(said)}`);
});

test("PowerPoint: linked words in a sentence keep their own colour", chrome, async () => {
  const id = await deckOf([{ html: '<p style="font-size:30px">Or <a href="https://example.com/" style="color:#ffffff">read it</a> later</p>', bg: "#123" }]);
  const z = await bytes(`/api/artifacts/${id}/export?format=pptx`), s = part(z, parts(z).find((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)));
  assert.match(s, /<a:hlinkClick r:id="\w+"><a:extLst><a:ext uri="\{A12FA001-AC4F-418D-AE19-62706E023703\}"><ahyp:hlinkClr [^>]*val="tx"\/><\/a:ext><\/a:extLst><\/a:hlinkClick><\/a:rPr><a:t>read it/);
});

// The shapes of a slide as [words, link on the box, link on words, wrap].
const shapesOf = (s) => [...s.matchAll(/<p:sp>.*?<\/p:sp>/gs)].map(([sp]) => ({ t: [...sp.matchAll(/<a:t>(.*?)<\/a:t>/gs)].map((m) => m[1]).join(""), box: /<p:cNvPr[^>]*>\s*<a:hlinkClick/.test(sp), words: /<a:rPr[^>]*>(?:(?!<\/a:rPr>).)*<a:hlinkClick/s.test(sp), wrap: (/wrap="(\w+)"/.exec(sp) || [])[1], sp }));
const slideXml = async (id) => { const z = await bytes(`/api/artifacts/${id}/export?format=pptx`); return part(z, parts(z).find((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))); };

test("PowerPoint: words beside words keep the room between them, and a button's words its look", chrome, async () => {
  const id = await deckOf([{ html: '<div style="font-size:30px;padding:40px"><p><span><a href="https://example.com/m" style="margin-left:32px;text-decoration:none">Menu</a><a href="https://example.com/v" style="margin-left:32px;text-decoration:none">Visit</a></span></p>'
    + '<p style="margin-top:40px">Pay €19<sup>.99</sup><small style="margin-left:6px">per month</small> with <code style="background:#eeeeee;padding:2px 4px">RYE10</code> today</p>'
    + '<p style="margin-top:40px"><a href="https://example.com/o" style="display:inline-block;background:#123456;color:#fff;padding:16px 32px;text-decoration:none">Order your bread</a></p></div>' }]);
  const all = shapesOf(await slideXml(id)), said = all.map((x) => x.t);
  assert.ok(!said.some((t) => /MenuVisit/.test(t)), `links spaced by their margins stay apart: ${JSON.stringify(said)}`);
  for (const w of ["Menu", "Visit"]) assert.ok(all.some((x) => x.t === w && x.box && !x.words), `${w}: its own box, the link on it (no underline)`);
  const price = all.find((x) => x.t.startsWith("Pay €19"));
  assert.equal(price?.t, "Pay €19.99 per month with RYE10 today", "a few pixels beside an inline element are a space; code on a colour stays in the sentence");
  assert.match(price.sp, /baseline="30000"[^>]*><a:solidFill>.*?<a:t>\.99/s, "raised");
  assert.match(price.sp, /<a:highlight><a:srgbClr val="EEEEEE"\/><\/a:highlight>.*?<a:t>RYE10/s, "the code's colour as a highlight");
  const btn = all.find((x) => x.t === "Order your bread");
  assert.ok(btn.box && !btn.words, "a button's link is on the button, so its words aren't underlined");
  assert.equal(btn.wrap, "none", "a padded button's one line doesn't wrap on a computer whose font is wider");
});

test("PowerPoint: a slide's title is PowerPoint's title, its list the body, where they stand, and both come back as they were", chrome, async () => {
  const id = await deckOf([{ html: '<h2 class="t-h2">What went well</h2><ul class="t-body"><li>Subscriptions up</li><li>Less waste</li></ul>' }, { html: '<h2 class="t-h2">In numbers</h2><div class="t-display">412</div><p class="t-body">sales</p><p class="t-body">more</p>' }]);
  const z = await bytes(`/api/artifacts/${id}/export?format=pptx`), xml = (n) => part(z, n);
  const one = shapesOf(xml("ppt/slides/slide1.xml")), two = shapesOf(xml("ppt/slides/slide2.xml"));
  const ph = (list, type) => list.filter((x) => new RegExp(`<p:ph type="${type}"`).test(x.sp)).map((x) => x.t);
  assert.deepEqual(ph(one, "title"), ["What went well"]);
  assert.deepEqual(ph(one, "body"), ["Subscriptions upLess waste"]);
  assert.deepEqual(ph(two, "title"), ["In numbers"], "the heading, not the big number");
  assert.deepEqual(ph(two, "body"), [], "two texts in the body style: neither is the body");
  assert.match(one.find((x) => x.t === "What went well").sp, /<a:off x="\d+" y="\d+"\/>/, "where it stands on the page");
  assert.match(xml("ppt/slideLayouts/slideLayout1.xml"), /<p:ph type="title"\/>.*<p:ph type="body" idx="1"\/>/s);
  assert.match(xml("ppt/slideMasters/slideMaster1.xml"), /<p:ph type="title"\/>/);
  const back = await fetch(`${S.url}/api/artifacts/import?title=Back&file=back.pptx`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: z }).then((r) => r.json());
  const deck = S.app.store.readDeck(back.id).deck, html = async (i) => (await bytes(`/a/${back.id}/files/project/${deck.slides[i].file}`)).toString();
  assert.match(await html(0), /<h2 class="t-h2"[^>]*>What went well/);
  assert.match(await html(0), /<ul class="t-body"[^>]*><li[^>]*>Subscriptions up/);
  assert.match(await html(1), /class="t-display"[^>]*>412/);
});

test("PowerPoint: a deck's export says which fonts the other computer needs", chrome, async () => {
  const a = await api("POST", "/api/artifacts", { type: "slides", title: "F" });
  await api("POST", `/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", html: "<h1>Words</h1>" }] });
  const said = async (fonts) => JSON.parse(decodeURIComponent((await fetch(`${S.url}/api/artifacts/${a.id}/export?format=pptx&fonts=${fonts}`)).headers.get("x-openrender-left-out") || "[]")).map((l) => l.what);
  assert.deepEqual(await said("current"), ["The font Public Sans"]);
  assert.deepEqual(await said("basic"), []);
});

test("a design's PDF is twice as sharp as the screen", chrome, async () => {
  const a = await api("POST", "/api/artifacts", { type: "design", title: "D" });
  await api("POST", `/api/artifacts/${a.id}/canvas/ops`, { ops: [{ op: "board.add", file: "One.dc.html", html: "<main>Hi</main>", entry: { x: 0, y: 0, w: 390, h: 400, title: "One" } }] });
  const pdf = (await bytes(`/api/artifacts/${a.id}/export?format=pdf`)).toString("latin1");
  const w = Number(/\/Subtype \/Image \/Width (\d+)/.exec(pdf)[1]), paper = Number(/MediaBox \[0 0 ([\d.]+)/.exec(pdf)[1]);
  assert.equal(Math.round(w / (paper / 0.75)), 2);
});

test("a page's picture is as big as the page, with even margins, and a web page inside an artboard fills its frame in a page's picture", chrome, async () => {
  const other = http.createServer((q, r) => r.writeHead(200, { "content-type": "text/html" }).end('<body style="margin:0;background:rgb(0,200,0)">')).listen(0, "127.0.0.1");
  await new Promise((r) => other.once("listening", r));
  try {
    const a = await api("POST", "/api/artifacts", { type: "design", title: "Frame" });
    S.app.store.writeFile(a.id, "project/Home.dc.html", `<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc><div style="width:400px;height:300px;background:#fff"><iframe src="http://localhost:${other.address().port}/" style="border:0;width:400px;height:300px;display:block"></iframe></div></x-dc></body></html>`);
    const c = S.app.store.readCanvas(a.id).canvas;
    S.app.store.writeFile(a.id, "project/canvas.json", JSON.stringify({ ...c, boards: { "Home.dc.html": { x: 0, y: 0, w: 400, h: 300, title: "Home", page: c.pages[0].id } }, order: ["Home.dc.html"] }));
    const p = pixels(await bytes(`/api/artifacts/${a.id}/export?format=png`));
    const at = [];
    for (let i = 0; i < p.px.length; i += 4) if (p.px[i] < 60 && p.px[i + 1] > 150 && p.px[i + 2] < 60) at.push(i / 4);
    const xs = at.map((i) => i % p.w), left = xs.reduce((a, b) => Math.min(a, b)), right = xs.reduce((a, b) => Math.max(a, b));
    const top = Math.floor(at[0] / p.w), bottom = Math.floor(at.at(-1) / p.w);
    assert.ok(at.length > 0.9 * 400 * 300 * 4, `${at.length} of ${400 * 300 * 4}`);
    // The page is as big as it is, with the same room on every side.
    assert.deepEqual([p.w, p.h, left, p.w - 1 - right, top, p.h - 1 - bottom].map((n) => Math.round(n / 40) * 40), [960, 760, 80, 80, 80, 80]);
  } finally { other.close(); }
});

test("a picture of an artboard is the same on a computer in dark mode", chrome, async () => {
  const a = await api("POST", "/api/artifacts", { type: "design", title: "D" });
  await api("POST", `/api/artifacts/${a.id}/canvas/ops`, { ops: [{ op: "board.add", file: "One.dc.html", html: "<style>body{margin:0;background:#ffffff}@media (prefers-color-scheme:dark){body{background:#000000}}</style><main>.</main>", entry: { x: 0, y: 0, w: 60, h: 60, title: "One" } }] });
  const r = await fetch(`${S.url}/api/artifacts/${a.id}/export`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ board: "One.dc.html" }) });
  const p = pixels(Buffer.from(await r.arrayBuffer()));
  assert.equal(p.px[0], 255);
  // (And one this low is taken at all: Chrome waits for good on a window under about 120 pixels.)
  assert.deepEqual([p.w, p.h], [120, 120]);
});

test("the picture that goes with a link shows no comment and no suggestion", chrome, async () => {
  const words = "We offer two million for the harbour.\n\nThe second part follows in May.\n", plain = new Set(), talked = new Set();
  const shot = async (talk) => {
    const a = await api("POST", "/api/artifacts", { type: "doc", title: "Offer" });
    await api("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: words });
    if (talk) {
      await api("POST", `/api/artifacts/${a.id}/comments`, { anchor: { tab: "t1", quote: "two million", before: "", after: "" }, page: "t1", text: "We would go to three" });
      await api("POST", `/api/artifacts/${a.id}/doc/tabs/t1/edits`, { suggest: true, as: "agent", name: "Agent", edits: [{ find: "in May", replace: "in June" }] });
    }
    const b = await bytes(`/a/${a.id}/picture.jpg`);
    assert.ok(b.length > 5000);
    return b.toString("base64");
  };
  // The same picture to the last byte, with them and without. (On a busy computer one is taken before its font is there:
  // then both are taken again. With a comment on it, it is never the same as one without.)
  for (let i = 0; i < 4 && ![...plain].some((x) => talked.has(x)); i++) { plain.add(await shot(false)); talked.add(await shot(true)); }
  assert.ok([...plain].some((x) => talked.has(x)), "the same picture with them and without");
});

test("a whiteboard's link picture is twice as sharp, so its thin lines hold", chrome, async () => {
  const a = await api("POST", "/api/artifacts", { type: "whiteboard", title: "Board" });
  const b = await bytes(`/a/${a.id}/picture.jpg`);
  assert.deepEqual(imageSize(b), { w: 2400, h: 1260 });
});

// A Mac's Chrome can end at its start while another one opens or closes ("Library not loaded", its own framework).
test("a picture is made although the browser ended by itself right at its start; one that keeps ending is said", chrome, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-ends-")), said = console.error, own = findBrowser();
  const ends = (name, times) => {
    const f = path.join(dir, name), log = path.join(dir, `${name}.log`);
    fs.writeFileSync(f, `#!/bin/sh\ncase "$*" in *"/f-"*) echo start >> "${log}"; [ "$(wc -l < "${log}")" -le ${times} ] && kill -ABRT $$;; esac\nexec "${own}" "$@"\n`, { mode: 0o755 });
    return { browser: f, starts: () => fs.readFileSync(log, "utf8").trim().split("\n").length };
  };
  const picture = async (b) => {
    const s = await startServer({ watch: false, browser: b.browser });
    try {
      const send = async (m, p, body) => (await fetch(s.url + p, { method: m, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) })).json();
      const a = await send("POST", "/api/artifacts", { type: "code", kind: "svg", title: "Dot" }), url = `/api/artifacts/${a.id}/code`;
      await send("PUT", url, { text: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 40"><rect width="80" height="40" fill="#c33"/></svg>`, base: (await send("GET", url)).hash });
      const r = await fetch(`${s.url}/api/artifacts/${a.id}/export?format=png`);
      return { status: r.status, body: Buffer.from(await r.arrayBuffer()) };
    } finally { await s.stop(); }
  };
  console.error = () => {};
  try {
    const once = ends("once", 1), always = ends("always", 99), [a, b] = [await picture(once), await picture(always)];
    assert.equal(a.status, 200, a.body.toString().slice(0, 200)); assert.equal(a.body.toString("latin1", 1, 4), "PNG"); assert.equal(once.starts(), 2);
    assert.equal(b.status, 500); assert.match(b.body.toString(), /did not make the png; try again/); assert.equal(always.starts(), 2);
  } finally { console.error = said; fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
});
