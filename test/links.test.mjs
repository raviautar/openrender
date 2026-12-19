// The one check for every address that becomes a link (viewer/links.js), and every place that uses it; what a file
// holds, drawn without running it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { safeHref, webHref, typedHref, htmlHref, schemeOf, runsScript } from "../viewer/links.js";
import { docx } from "../lib/docx.mjs";
import { parseDoc, serializeDoc, serializeInline, docHtml, inlineHtml, normRuns, parseInline } from "../viewer/doc-md.js";
import { markRuns, spliceRuns } from "../viewer/doc-edits.js";
import { normalize, applyBoardOps } from "../viewer/board-ops.js";
import { applyChange, applyEdits } from "../viewer/board-source.js";
import { preparePage, pencilEdits, PencilError } from "../viewer/dash-html.js";
import { normalizeSheet } from "../viewer/sheet-ops.js";
import { chartSvg } from "../viewer/sheet-chart.js";
import { parseDelimited, toDelimited, guardCell, unguardCell, importCell } from "../viewer/sheet-io.js";
import { toCsv, parseCsv } from "../lib/dash-sources.mjs";

const BAD = [
  "javascript:alert(1)", " javascript:alert(1)", "\u0001javascript:alert(1)", "\u00a0javascript:alert(1)", "java\tscript:alert(1)", "java\nscript:alert(1)",
  "java\r\nscript:alert(1)", "JaVaScRiPt:alert(1)", "javascript\t:alert(1)", "&#106;avascript:alert(1)", "&#x6A;avascript:alert(1)",
  "&#0000106avascript:alert(1)", "javascript&colon;alert(1)", "java&Tab;script:alert(1)", "&amp;#106;avascript:alert(1)",
  "data:text/html,<script>alert(1)</script>", "DATA:text/html;base64,PHNjcmlwdD4=", "vbscript:msgbox(1)", "file:///etc/passwd", "blob:http://x/1",
  "view-source:http://x", "intent://x#Intent;end",
];
const GOOD = [
  "https://example.com/a?b=c&copy=1#d", "HTTP://example.com", "mailto:a@b.example", "tel:+3112345678", "#heading", "#tab=t1&h=x", "/a/abc#page-2",
  "assets/report.pdf", "Detail.dc.html", "./x", "../y", "?q=a:b", "//example.com/x", "notes/10:30.md",
];

test("one URL check: http, https, mailto, tel and addresses in the app pass; script in any spelling doesn't", () => {
  for (const u of BAD) { assert.equal(safeHref(u), null, JSON.stringify(u)); assert.equal(webHref(u), null, JSON.stringify(u)); }
  for (const u of GOOD) assert.equal(safeHref(u), u, u);
  for (const u of [null, undefined, "", "  ", {}, 5]) assert.equal(safeHref(u), null);
  assert.equal(schemeOf(" Ja\nvaScript:x"), "javascript");
  assert.equal(runsScript("data:image/png;base64,x"), false);
  assert.equal(webHref("/a/x"), null, "a whiteboard item's link is a whole address");
});

test("an address typed in a link card: a host with a port is a web address, not a scheme", () => {
  const t = {
    "localhost:3000": "http://localhost:3000", "localhost": "http://localhost", "app.localhost:3000/x": "http://app.localhost:3000/x",
    "127.0.0.1:4321/a": "http://127.0.0.1:4321/a", "[::1]:8080": "http://[::1]:8080",
    "example.com:8080/x": "https://example.com:8080/x", "example.com": "https://example.com", " example.com/a b ": "https://example.com/a b",
    "https://example.com": "https://example.com", "mailto:a@b.example": "mailto:a@b.example", "tel:3000": "tel:3000", "#top": "#top", "/a/x": "/a/x",
    "javascript:1": null, "javascript:alert(1)": null, "data:text/html,x": null, "": null,
  };
  for (const [k, v] of Object.entries(t)) {
    if (k === "javascript:1") continue;
    assert.equal(typedHref(k), v, k);
  }
  // "javascript:1" reads as a host with a port: a web address, never a script
  assert.equal(typedHref("javascript:1"), "https://javascript:1");
  for (const u of BAD) { const r = typedHref(u); assert.ok(r === null || /^https?:\/\//.test(r), `${JSON.stringify(u)} -> ${r}`); }
  // a board's link keeps a page's name as it is
  assert.equal(htmlHref("Detail.dc.html"), "Detail.dc.html");
  assert.equal(htmlHref("localhost:3000"), "http://localhost:3000");
  assert.equal(htmlHref(" javascript:alert(1)"), null);
});

const hrefs = (html) => [...html.matchAll(/<a[^>]*\bhref="([^"]*)"/g)].map((m) => m[1]);

const isScript = (u) => /^(javascript|vbscript)$/.test(schemeOf(u));
const APPS = ["vscode://file/x.js:3", "slack://channel?id=1", "PROJ:123", "foo.md:12", "ftp://x.example/a", "sms:123", "doi:10.1/x", "file:///a"];

test("docs and design-system notes: a script or another app's address is never a link, and nothing is lost on save", () => {
  for (const u of [...BAD, ...APPS]) {
    const md = `See [the report](<${u.replace(/[\r\n]/g, "\t")}>) now`;
    const blocks = parseDoc(md);
    // (a tab in a line is read as spaces, which a browser doesn't drop: what's left is an address in the app)
    const live = (bs) => hrefs(docHtml(bs)).filter((h) => !/^java( {2,}script|script {2,}):/.test(h));
    assert.deepEqual(live(blocks), [], JSON.stringify(u));
    for (const b of blocks) delete b.src;
    const again = serializeDoc(blocks);
    assert.match(again, /the report/);
    assert.deepEqual(live(parseDoc(again)), []);
    assert.equal(serializeDoc(parseDoc(again)), again, "saving twice changes nothing");
  }
  // A script's address leaves the words as they were written; another app's stays in the doc, unseen.
  assert.deepEqual(parseInline("[x](javascript:alert(1))"), [{ text: "[x](javascript:alert(1))" }]);
  for (const u of APPS) {
    assert.deepEqual(parseInline(`[x](${u})`), [{ text: "x", link: u }]);
    assert.equal(serializeInline(parseInline(`[x](${u})`)), `[x](${u})`);
    assert.equal(inlineHtml(parseInline(`[x](${u})`)), "x");
  }
  assert.equal(inlineHtml(parseInline("a ![logo](data:image/png;base64,AAAA) b")), `a <img src="data:image/png;base64,AAAA" alt="logo"> b`, "a picture's data doesn't spill into the words");
  for (const u of ["https://example.com/a", "#heading", "/a/x", "assets/x.pdf", "mailto:a@b.example", "tel:+31", "./a:b", "a/b:c", "?t=10:30"]) {
    assert.deepEqual(hrefs(docHtml(parseDoc(`[x](${u})`))), [u]);
    assert.equal(serializeDoc(parseDoc(`[x](${u})`)).trim(), `[x](${u})`);
  }
  // In a Word file too.
  const file = docx("T", parseDoc(`[x](vscode://a) [y](https://y.example)`)).toString("latin1");
  assert.ok(Buffer.isBuffer(docx("T", [])) && !file.includes("vscode://a"));
});

test("docs: a script link set on words, typed in or read back from the page never becomes one", () => {
  for (const u of BAD) {
    assert.doesNotMatch(inlineHtml([{ text: "a", link: u }]), /<a/);
    if (!isScript(u)) continue;
    assert.deepEqual(markRuns([{ text: "hello" }], 0, 5, "link", u), [{ text: "hello" }]);
    assert.deepEqual(normRuns([{ text: "a", link: u }, { text: "b" }]), [{ text: "ab" }]);
    assert.deepEqual(spliceRuns([{ text: "ab" }], 1, 1, [{ text: "x", link: u }]), [{ text: "axb" }]);
  }
  assert.deepEqual(markRuns([{ text: "hello" }], 0, 5, "link", "https://x.example"), [{ text: "hello", link: "https://x.example" }]);
});

test("whiteboards: a file's script link goes, any other stays, and its numbers are numbers", () => {
  const item = (o) => normalize({ v: 2, pages: [{ id: "p1", name: "P" }], items: { a: { kind: "sticky", x: 0, y: 0, text: "x", ...o } }, order: ["a"] }).items.a;
  for (const u of BAD) if (isScript(u)) assert.equal("link" in item({ link: u }), false, JSON.stringify(u));
  for (const u of ["https://x.example/a", "/a/abc", "//x.example/y", "http://a.example/c d", "slack://x"]) assert.equal(item({ link: u }).link, u, "an honest one stays in the file");
  assert.equal("link" in item({ link: { a: 1 } }), false);
  const it = item({ size: '"><img src=x onerror=alert(1)>', x: "12", h: "180px", w: "wide", border: 2, link: null });
  assert.equal("size" in it, false);
  assert.equal(it.x, 12);
  assert.equal(it.h, 180);
  assert.equal("w" in it, false);
  assert.equal(it.border, 2);
  const b = normalize({});
  const add = (link) => applyBoardOps(b, [{ op: "item.add", id: "i1", item: { kind: "sticky", x: 0, y: 0, w: 100, h: 100, text: "a", link } }]);
  for (const u of BAD) assert.throws(() => add(u), /link is an http/, JSON.stringify(u));
  add("tel:+31");
  add("HTTPS://x.example");
});

test("designs and slides: an element's link can't be set to a script", () => {
  const s = '<div><a href="#x">go</a><img src="a.png"></div>';
  for (const u of BAD) {
    assert.throws(() => applyChange(s, { path: [0, 0], attrs: { href: u } }), /must be a web address/, JSON.stringify(u));
    assert.throws(() => applyEdits(s, [{ path: [0, 0], attrs: { HREF: u } }]), /must be a web address|can't set/);
  }
  assert.throws(() => applyChange(s, { path: [0, 1], attrs: { src: " javascript:alert(1)" } }));
  assert.match(applyChange(s, { path: [0, 1], attrs: { src: "data:image/png;base64,AA" } }), /src="data:image/);
  assert.match(applyChange(s, { path: [0, 0], attrs: { href: "Detail.dc.html" } }), /href="Detail.dc.html"/);
  assert.doesNotMatch(applyChange(s, { path: [0, 0], attrs: { href: null } }), /href/);
});

test("dashboards: a script address is dropped from the page whatever its spelling, and a hand edit can't add one", () => {
  for (const u of ["javascript:alert(1)", " java\tscript:alert(1)", "&#106;avascript:alert(1)", "JAVASCRIPT:alert(1)"]) {
    const r = preparePage(`<p><a href="${u}">x</a> <a href="https://x.example">y</a> <a download href="data:text/csv,a">z</a></p>`, {});
    const html = typeof r === "string" ? r : r.html;
    assert.equal((html.match(/href=/g) || []).length, 2, JSON.stringify(u));
    const t = "<p>hello</p>";
    assert.throws(() => pencilEdits(t, [{ n: 0, old: t, inner: `<a href="${u}">x</a>` }]), PencilError);
  }
  const t = "<p>hello</p>";
  assert.throws(() => pencilEdits(t, [{ n: 0, old: t, inner: "<b/onclick=alert(1)>x</b>" }]), PencilError);
  assert.equal(pencilEdits(t, [{ n: 0, old: t, inner: "<b>hi</b>" }]).text, "<p><b>hi</b></p>");
});

test("sheet charts: a size or colour from a file is a number or escaped, never markup", () => {
  const evil = '1"><img src=x onerror=alert(1)>';
  const s = normalizeSheet({ charts: [{ id: "c1", type: "bar", range: "A1:B2", at: "D1", w: evil, h: "300", dx: evil, dy: 5 }, "nope", { id: "c2", type: "bar", range: "A1:B2", at: "D1", w: 1e9, h: -4 }] });
  assert.deepEqual(s.charts.map(({ w, h, dx, dy }) => [w, h, dx, dy]), [[400, 300, 0, 5], [2400, 120, 0, 0]]);
  const d = { labels: ["a<b"], series: [{ name: "n<", values: [3] }] };
  for (const type of ["bar", "line", "pie", "column", "scatter", "area", "stacked"]) {
    const svg = chartSvg({ type, title: "<t>", range: "<r>" }, d, { w: evil, h: evil, ink: evil, muted: evil, line: evil, bg: evil });
    assert.doesNotMatch(svg, /<img|<t>|<b/);
    assert.match(svg, /^<svg [^>]*width="400" height="240"/);
  }
});

test("CSV and TSV out: a text that starts like a formula is guarded, plain negative numbers aren't, and ours reads back the same", () => {
  for (const s of ['=HYPERLINK("http://evil.example","x")', "=1+1", "+cmd|' /C calc'!A0", "-2+3+cmd|' /C calc'!A0", "@SUM(1)", " =1", "\t=1", "\n=1", "＝1+1", "-A1", "--x", "- cmd|' /C calc'!A0", "@evil(1)"]) {
    assert.equal(guardCell(s).length, s.length + 1, s);
    assert.match(guardCell(s), /^[\s]?'\s?[=+\-@＝]/, s);
    assert.equal(unguardCell(guardCell(s)), s);
  }
  for (const s of ["-5", "-0.5", "-.5", "+3", "-1,234.50", "-$1,234.50", "$-5", "-12%", "-1.5E+10", "-1 234,5 €", "-1:30", "-", "--", "+", "- item", "- one\n- two", "-5 kr", "-₹500", "-12.3K", "@ravi", "+1 (555) 123", "+1-555-1234", "a; b", "+31 6 1234 5678", "hello", "'tis", "'90s", "", "a=b", "x@y.example"]) {
    assert.equal(guardCell(s), s, s);
    assert.equal(unguardCell(s), s, s);
  }
  const rows = [["name", "n"], ["=A1", "-5"], ["@x, y", "-$2.00"]];
  assert.equal(toDelimited(rows), "name,n\r\n'=A1,-5\r\n\"'@x, y\",-$2.00\r\n");
  assert.equal(toDelimited(rows, "\t"), "name\tn\n'=A1\t-5\n'@x, y\t-$2.00");
  assert.deepEqual(parseDelimited(toDelimited(rows)).map((r) => r.map(unguardCell)), rows);
  const csv = toCsv(["=k", "v"], [{ "=k": "=1+1", v: -5 }, { "=k": "-x", v: "-5" }]);
  assert.equal(csv, "'=k,v\n'=1+1,-5\n'-x,-5\n");
  assert.deepEqual(parseCsv(csv), { columns: ["=k", "v"], rows: [{ "=k": "=1+1", v: "-5" }, { "=k": "-x", v: "-5" }] });
  // Where ; separates cells, what follows one inside a text is a cell of its own.
  for (const [t, safe] of [["note;=1+1", "note;'=1+1"], ["a\n=HYPERLINK(1)", "a\n'=HYPERLINK(1)"], ["a;-5;@SUM(1)", "a;-5;'@SUM(1)"]]) {
    assert.equal(toDelimited([[t, "x"]]), `"${safe}",x\r\n`);
    assert.equal(unguardCell(safe), t);
    assert.equal(importCell(safe), t);
  }
  assert.equal(importCell("'=1+1"), "'=1+1", "a sheet types it as text");
  // a long run of spaces doesn't stall it
  const t0 = performance.now();
  guardCell("-1" + " ".repeat(200000) + "x");
  guardCell("-" + " ".repeat(200000) + "=");
  assert.ok(performance.now() - t0 < 200);
});
