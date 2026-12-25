// A page's words without its tags, and what looks different after a change, are worked out in one pass over the page, also
// when it was cut off in the wrong place: on the hosted site others wait meanwhile (viewer/tags-out.js, lib/undo-files.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { firstPart, withoutParts, withoutTags } from "../viewer/tags-out.js";
import { boardWords, nodeAt, parse, pathOf } from "../viewer/board-source.js";
import { dashPreview } from "../lib/dash-files.mjs";
import { backgroundOf } from "../lib/store.mjs";
import { looksOf, placesOf } from "../lib/undo-files.mjs";

test("the same as the patterns it stands for", () => {
  let h = 11;
  const R = (n) => Math.floor(((h = (h * 48271) % 2147483647) / 2147483647) * n);
  const bits = ["<", ">", "<>", "<p>", "</p>", "<style>", "</style>", "<STYLE a='>'>", "</Style>", "<script>", "</script>", "<styles>", "<head", "</head>", "a", " ", "\"", "</", "<head>", "é", "\n"];
  for (let k = 0; k < 30000; k++) {
    const t = Array.from({ length: R(14) }, () => bits[R(bits.length)]).join("");
    assert.equal(withoutParts(t, ["script", "style", "head"]), t.replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, " "), t);
    assert.equal(withoutTags(t), t.replace(/<[^>]+>/g, " "), t);
    const h = t.replace(/style/gi, "h1").replace(/script/gi, "h2");
    assert.equal(firstPart(h, "h[1-3]"), /<(?:h[1-3])\b[^>]*>([\s\S]*?)<\/(?:h[1-3])\s*>/i.exec(h)?.[1] ?? null, h);
  }
});

test("a page's background: its outer element's, else its body's, also with rules inside that rule", () => {
  assert.equal(backgroundOf('<head><style>body{background:#eee}</style></head><body><script style="background:red"></script><div class="a" style="background: #fff">x</div></body>'), "#fff");
  assert.equal(backgroundOf('<style>html, body { background: var(--ink, #123); & p { color: red } }</style><body><p>x</p></body>'), "#123");
  assert.equal(backgroundOf('<style>body{background:linear-gradient(red, blue)}</style><body><p title="style=">x</p></body>'), null);
});

test("elements in each other: read as a browser does, no deeper than 512, and what comes after them stays in its place", () => {
  const page = (n) => `<main>${"<div>".repeat(n)}<b>in</b>${"</div>".repeat(n)}<p>after</p></main>`;
  const two = (n) => { const root = parse(page(n)), main = root.children[0], p = main.children.at(-1); return [main.children.length, p.tag, page(n).slice(p.start, p.end), nodeAt(root, pathOf(p)) === p]; };
  for (const n of [1, 300, 510, 511, 512, 513, 5000]) assert.deepEqual(two(n), [2, "p", "<p>after</p>", true], `${n} in each other`);
});

test("what looks different: rules and elements, past comments, quotes and brackets", () => {
  const page = (css, tag) => `<style>@media print{.a{color:red;${css}}}/* .b{x:y} */</style><!-- <p style="z:1"> --><p ${tag}>Found them</p>`;
  assert.deepEqual(looksOf(page("top:1px", 'style="left:1px" title="a > b"'), page("top:2px", 'style="left:3px" title="a > b"')), ["@media print .a: top 1px → 2px", "p “Found them”: left 1px → 3px"]);
  assert.deepEqual(looksOf(".a{background:url(data:a;b);top:0}", ".a{background:url(data:a;c);top:0}", { css: true }), [".a: background url(data:a;b) → url(data:a;c)"]);
  assert.deepEqual(looksOf('<a class="x" href=a.html>Go</a>', "<a class='y' href=\"b.html\">Go</a>"), ["a “Go”: class x → y", "a “Go”: href a.html → b.html"]);
});

test("a page cut off anywhere is read at once", () => {
  const index = Buffer.from(JSON.stringify({ v: 2, pages: [{ id: "p1", name: "A" }], boards: { "Home.dc.html": { page: "p1", x: 0, y: 0, w: 10, h: 10 } }, notes: {}, order: [] }));
  for (const [what, t] of Object.entries({
    "tags with a quote that isn't closed": "<a '".repeat(100000), "styles that aren't closed": "<style>".repeat(60000), "comments that aren't closed": `<style>${"/* ".repeat(130000)}</style>`,
    "one rule of thousands of lines": `<style>x{${"a:b;".repeat(100000)}}</style>`, "one style of thousands": `<p style="${"a:b;".repeat(100000)}">hi</p>`,
  })) {
    const at = performance.now();
    assert.equal(placesOf("design", { "project/Home.dc.html": { was: Buffer.from(t), now: Buffer.from(`${t}<p>More</p>`) } }, index).length, 1);
    assert.ok(performance.now() - at < 3000, `${what}: ${Math.round(performance.now() - at)} ms`);      // (each took minutes)
  }
});

test("a page cut off anywhere is searched, shown on its card and exported at once", async (t) => {
  const s = await startServer({ watch: false, browser: null });
  t.after(() => s.stop());
  const call = async (method, p, body) => { const r = await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }); return { status: r.status, text: await r.text() }; };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-odd-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const many = (x) => x.repeat(Math.ceil(240000 / x.length));
  for (const [what, part] of Object.entries({
    "headings that aren't closed": many("<h1>"), "lines that aren't closed": many("<p "), "lists in lists": many("<ul><li>"), "tables in tables": many("<table>"), "tags that aren't closed": many("<a "),
    "addresses that aren't closed": `<style>a{b:${many("url(")}}</style>`, "imports that aren't closed": `<style>${many("@import ")}</style>`, "fonts that aren't closed": `<style>${many("@font-face{")}</style>`,
    "rules that aren't closed": `<style>${many("body{")}</style>`, "one picture thousands of times": many('<img src="a.png">'),
  })) {
    const html = `<!doctype html><html><body>${part}</body></html>`, took = {};
    const timed = async (k, f) => { const at = performance.now(); const r = await f(); took[k] = Math.round(performance.now() - at); return r; };
    await timed("words", () => boardWords(html));
    await timed("background", () => backgroundOf(html));
    fs.mkdirSync(path.join(dir, "project/files"), { recursive: true });
    fs.writeFileSync(path.join(dir, "project/files/index.html"), html);
    await timed("card", () => dashPreview(dir));
    const { id } = JSON.parse((await call("POST", "/api/artifacts", { type: "design", title: "Odd" })).text);
    const put = await call("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.add", file: "P.dc.html", entry: { x: 0, y: 0, w: 800, h: 600 }, html }] });
    assert.equal(put.status, 200, put.text.slice(0, 200));
    assert.equal((await timed("export", () => call("GET", `/api/artifacts/${id}/export?format=html`))).status, 200, what);
    for (const [k, ms] of Object.entries(took)) assert.ok(ms < 4000, `${what}: ${k} ${ms} ms`);      // (most took 10 to 30 s)
  }
});
