// What a render's page shows on the hosted site before its styles and scripts are there (site/lib/supabase/first-look.mjs):
// its title, and a doc's first lines, a sheet's first rows or a deck's cover, with nothing in front that holds it back.
import test from "node:test";
import assert from "node:assert/strict";
import { hosted } from "./fake-supabase.mjs";
import { firstLook } from "../site/lib/supabase/first-look.mjs";

const page = async (w, p, url) => { const r = await w.host().handle({ method: "GET", url, headers: {}, body: null }, p.ctx); assert.equal(r.status, 200); return r.body.toString(); };
const lookOf = (html) => /<div id="first-look"[\s\S]*?<\/div>\n(?=<link rel="stylesheet")/.exec(html)?.[0];
const styles = (html) => [...html.matchAll(/<link rel="stylesheet" [^>]*>/g)].map((m) => m[0].replace(/\/of\/[^/]+/, "").replace(/( data-near)? data-href=/, " href="));

test("a sheet's page starts with its title and first rows, and its stylesheets come behind them", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("sheet", "Costs <b>&</b> more");
  assert.equal((await a.call("POST", `/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Item", "Cost"], ["</script><img src=x>", 640]] }] })).status, 200);
  const html = await page(w, a, `/a/${id}`), look = lookOf(html);
  assert.ok(look, "it is there");
  assert.match(look, /Costs &lt;b&gt;&amp;&lt;\/b&gt; more/);
  assert.match(look, /&lt;\/script&gt;&lt;img src=x&gt;<\/td><td class="n">640</);
  assert.doesNotMatch(look, /<img|<b>/);
  assert.doesNotMatch(html.slice(0, html.indexOf('<div id="first-look"')), /rel="stylesheet"/, "a stylesheet before it would hold it back");
  const plain = await page(w, a, `/a/${id}?embed=1`);
  assert.deepEqual(styles(html), styles(plain), "the same stylesheets in the same order");
  assert.deepEqual([...html.matchAll(/<link rel="stylesheet" href="[^"]*\/viewer\/([\w-]+)\.css"/g)].map((m) => m[1]), ["theme", "artifact", "comments", "sheet", "phone-bar", "tabs"], "only what a sheet's first look takes is asked for at once; the others have their address in data-href");
  assert.doesNotMatch(plain, /data-href/);
  for (const q of ["embed=1", "export=1", "version=v1"]) assert.doesNotMatch(await page(w, a, `/a/${id}?${q}`).catch(() => ""), /id="first-look"/, q);
});

test("the page names what comes after the first look, part by part: the ··· menu's first, each with all it brings, and the styles those are drawn with", async (t) => {
  const w = hosted(t), a = w.person("ann");
  const [sheet, doc, deck] = await Promise.all([a.make("sheet", "Costs"), a.make("doc", "Plan"), a.make("slides", "Season")].map(async (id) => page(w, a, `/a/${await id}`)));
  // (what gives a question nobody answers an end is small and comes with the first)
  const parts = (html) => /<meta name="oa-later" content="([^"]*)"/.exec(html)[1].split("||").map((x) => x.split("|").map((l) => l.trim().split(" ")).filter((l) => l[0]));
  const [first, rest] = parts(sheet);
  assert.deepEqual(first.map((l) => l[0]), ["artifact-more.js", "patience.js", "sheet-menus.js"]);
  assert.ok(first[0].includes("details.js") && first[2].includes("sheet-filter.js") && !first[2].includes("sheet-side.js"), "with what each brings");
  assert.ok(rest[0][0] === "sheet-parts.js" && rest[0].includes("sheet-side.js"), "a sheet's charts and comments right after its menus");
  assert.ok(rest.some((l) => l[0] === "chat.js") && rest.at(-1)[0] === "agent-live.js", rest.map((l) => l[0]).join(" "));
  const now = new Set([...sheet.matchAll(/rel="modulepreload" href="[^"]*\/([\w-]+\.js)"/g)].map((m) => m[1]));
  assert.deepEqual([...first, ...rest].flat().filter((f) => now.has(f)), [], "nothing the page has from the start");
  assert.deepEqual(parts(doc)[0].map((l) => l[0]), ["artifact-more.js", "patience.js"]);
  assert.deepEqual([parts(deck)[0].map((l) => l[0]), parts(deck)[1][0][0]], [["artifact-more.js", "patience.js", "frame-in.js"], "slides-more.js"], "a deck's player and charts are the first of the others");
  assert.ok(parts(doc)[1].some((l) => l[0] === "doc-panels.js" && l.includes("versions.js")));
  assert.deepEqual([...sheet.matchAll(/<link rel="stylesheet" data-near data-href="[^"]*\/viewer\/([\w-]+)\.css"/g)].map((m) => m[1]), ["doc", "dash", "agent-live"]);
});

const PAGE = '<html><head><title>x</title><link rel="stylesheet" href="/viewer/a.css">\n</head><body class="opening"><main></main></body></html>';
test("a doc's first look ends where the card doesn't know the rest", () => {
  const long = "Bread ".repeat(20), lines = [{ k: "h2", t: "Menu" }, { k: "bullet", t: "Soup", n: 1 }, { k: "number", t: "Cake", num: 3 }, { k: "p", t: long }, { k: "p", t: "After it" }];
  const html = firstLook(PAGE, { kind: "doc", title: "Supper", look: { doc: true, lines } });
  assert.ok(html.includes('<p class="fl-t">Supper</p><p class="h h2">Menu</p><p class="li bullet in" style="margin-left:26px" data-n="◦">Soup</p><p class="li number" data-n="3.">Cake</p>'), html);
  assert.ok(html.includes(long) && !html.includes("After it"), "under a cut paragraph nothing would stand where it belongs");
  assert.ok(!firstLook(PAGE, { kind: "doc", title: "Supper", look: { lines: [{ k: "table", t: "Course · Cost" }, { k: "p", t: "After it" }] } }).includes("After it"));
  // a card from anywhere: nothing of it breaks the page
  for (const look of [null, [], { lines: "no" }, { lines: [null, 3, { k: "p" }, { k: "__proto__", t: "x" }] }, { rows: [null, 4, [null]] }]) for (const kind of ["doc", "sheet", "slides", "design", "code"]) assert.match(firstLook(PAGE, { kind, title: null, look, cover: 'x"onerror="1' }), /id="first-look"(?![\s\S]*onerror)/);
  assert.equal(firstLook("<html><body>no</body></html>", { kind: "doc", title: "x" }), "<html><body>no</body></html>");
});

test("a deck's first look has its cover, where the slide will be", () => {
  const url = "/thumbs/0123456789abcdef-960x540.jpg";
  assert.ok(firstLook(PAGE, { kind: "slides", title: "Season", cover: url }).includes(`width="960" height="540" src="${url}"`));
  assert.doesNotMatch(firstLook(PAGE, { kind: "slides", title: "Season", cover: "https://elsewhere.test/a.jpg" }), /<img/);
});
