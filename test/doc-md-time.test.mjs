// A doc's Markdown is read in time that grows with its length, whatever is in it: marks that open and never close ([, ![,
// [^, <b>, <code>, [[select:, <address, an address after many open stars), a paragraph of many lines, a line of three
// million stars. Each used to read the rest of the text again (a 64 KB doc of [ froze a hosted instance for 7 to 33 s, at
// every read of it). And a doc of one, written, read back and searched through the server, answers at once.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { parseDoc, serializeDoc } from "../viewer/doc-md.js";
import { startServer } from "./helpers.mjs";

const rep = (s, n) => s.repeat(Math.ceil(n / s.length)).slice(0, n);
const KB = 64 * 1024;
const ODD = {
  "open brackets": "[".repeat(KB) + "x" + "](y)".repeat(10),
  "brackets with words": rep("[a ", KB),
  "pictures": rep("![", KB),
  "pictures whose address never ends": rep("![a](", KB),
  "footnotes never closed": rep("[^a", KB),
  "reference links": rep("[a][b ", KB),
  "backtick runs of every length": (() => { let s = "", k = 1; while (s.length < KB) s += "`".repeat(k++) + "a "; return s; })(),
  "bold never closed": rep("<b>a ", KB),
  "bold closed at the very end": rep("<b>a ", KB) + "</b>",
  "code tags": rep("<code>a ", KB),
  "dropdowns never closed": rep("[[select:a|", KB),
  "addresses in <> never closed": rep("[a](<", KB),
  "web addresses in <> never closed": rep("<http://a ", KB),
  "styles in braces never closed": rep("[a]{", KB),
  "an address after many open stars": rep("*a http://a.b ", KB),
  "a paragraph of many lines": rep("a b\n", KB),
  "a paragraph of many hard breaks": rep("a b  \n", KB),
  "stars and underscores": rep("*a **a _a __a ~~a ", KB),
};

test("odd Markdown of 64 KB is read and written back in well under a second, each kind", () => {
  for (const [what, md] of Object.entries(ODD)) {
    const t = performance.now();
    serializeDoc(parseDoc(md));
    const ms = performance.now() - t;
    assert.ok(ms < 1500, `${what}: ${Math.round(ms)} ms`);
  }
});

test("twice as much odd Markdown takes about twice as long, not four times", () => {
  const time = (md) => { const t = performance.now(); serializeDoc(parseDoc(md)); return performance.now() - t; };
  for (const what of ["open brackets", "pictures whose address never ends", "dropdowns never closed", "a paragraph of many lines", "bold never closed"]) {
    const make = (n) => (what === "open brackets" ? "[".repeat(n) + "x" : what === "pictures whose address never ends" ? rep("![a](", n) : what === "dropdowns never closed" ? rep("[[select:a|", n) : what === "bold never closed" ? rep("<b>a ", n) : rep("a b\n", n));
    const one = Math.min(time(make(4 * KB)), time(make(4 * KB))), two = Math.min(time(make(16 * KB)), time(make(16 * KB)));
    // (Four times the length: about four times the time when it grows with the length, sixteen with its square.)
    assert.ok(two < Math.max(one * 9, 60), `${what}: ${Math.round(one)} ms, then ${Math.round(two)} ms for four times as much`);
  }
});

test("a line of three million stars is a line of stars, not a crash", () => {
  const d = parseDoc("*".repeat(3e6) + "a");
  assert.ok(d.length >= 1);
  assert.equal(parseDoc("***")[0].type, "divider");
  assert.equal(parseDoc("   - - -  ")[0].type, "divider");
  assert.notEqual(parseDoc("    ---")[0]?.type, "divider");
  assert.notEqual(parseDoc("**a")[0]?.type, "divider");
});

test("20,000 toggles under each other (a long list of questions) are read in a moment", () => {
  const md = "<details><summary>Q</summary>\n\nAnswer here.\n\n</details>\n\n".repeat(20000), t = performance.now(), blocks = parseDoc(md), ms = performance.now() - t;
  assert.deepEqual([blocks.length, blocks[39998].type, blocks[39999].indent], [40000, "toggle", 1]);
  assert.ok(ms < 5000, `${Math.round(ms)} ms (each toggle copied the rest of the file: 18 s)`);
});

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });

test("a doc of 64 KB of open brackets is written, read back and searched at once, each time", async () => {
  const call = async (method, p, body) => { const t = performance.now(); const r = await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }); const j = await r.json(); return { status: r.status, j, ms: performance.now() - t }; };
  const a = await call("POST", "/api/artifacts", { type: "doc", title: "Brackets" });
  const doc = await call("GET", `/api/artifacts/${a.j.id}/doc`);
  const tab = doc.j.tabs[0];
  const md = "Before. " + ODD["open brackets"] + " After.";
  const put = await call("PUT", `/api/artifacts/${a.j.id}/doc/tabs/${tab.id}`, { markdown: md, base: tab.hash });
  assert.equal(put.status, 200, JSON.stringify(put.j).slice(0, 200));
  assert.ok(put.ms < 3000, `written in ${Math.round(put.ms)} ms`);
  for (let k = 0; k < 2; k++) {
    const got = await call("GET", `/api/artifacts/${a.j.id}/doc/tabs/${tab.id}`);
    assert.equal(got.status, 200);
    assert.ok(got.ms < 2000, `read in ${Math.round(got.ms)} ms`);
    const found = await call("GET", `/api/search?q=${encodeURIComponent("After")}`);
    assert.ok(found.ms < 2000, `searched in ${Math.round(found.ms)} ms`);
  }
});
