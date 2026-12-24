// HTML pasted into a doc, read in a real Chrome (htmlToMarkdown needs its DOMParser): Word's lists are lists, not
// paragraphs starting with · and o; Word's footnotes are the doc's; mc², H₂O and 10⁻⁶ keep being raised or lowered;
// the paragraphs and items in a table's cell stay lines; a table pasted into a table's cell is its cells. Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0
// skips it too.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";
import { parseDoc, plainOf } from "../viewer/doc-md.js";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;
const WORD = fs.readFileSync(new URL("./fixtures/word-paste-made-up.html", import.meta.url), "utf8");
const CELLS = `<table><tr><th>H1</th><th>H2</th></tr><tr><td><p>First para</p><p>Second para</p></td><td>One<div>Two</div></td></tr><tr><td>x</td><td><ul><li>item a</li><li>item b</li></ul></td></tr></table>`;
const SCRIPTS = `<p>E = mc<sup>2</sup> and H<sub>2</sub>O and 10<sup>-6</sup>, the 1<sup>st</sup>, Acme<sup>TM</sup> and x<span style="vertical-align:super">n+1</span></p>`;

test("Word's lists, footnotes, raised numbers, and a cell's paragraphs come in as they were", { skip, timeout: 60000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-doc-paste-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const { sessionId } = await b.page(800, 600);
    await b.load(sessionId, `${s.url}/viewer/doc-editor.js`);
    const md = async (html) => (await b.send("Runtime.evaluate", { expression: `import("/viewer/doc-editor.js").then((m) => m.htmlToMarkdown(${JSON.stringify(html)}))`, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const blocks = (text) => parseDoc(text).map((x) => `${x.type}${x.indent ? x.indent : ""}:${plainOf(x)}`);

    const word = await md(WORD);
    const got = blocks(word);
    assert.deepEqual(got.filter((x) => /^(bullet|number)/.test(x)), ["bullet:First bullet from Word", "bullet1:Second-level bullet", "bullet:Third bullet with “quotes”", "number:Numbered one", "number:Numbered two"], word);
    assert.ok(!/[·]|^o /m.test(got.join("\n")), word);
    assert.match(word, /on time\.\[\^w1\] Payment/);
    assert.match(word, /^\[\^w1\]: Delivery means/m);
    assert.match(word, /H₂O and x²/);
    assert.ok(!/_ftn/.test(word), word);

    const cells = parseDoc(await md(CELLS)).find((x) => x.type === "table");
    assert.deepEqual(cells.rows.map((r) => r.map((c) => c.map((x) => x.text ?? "").join(""))), [["H1", "H2"], ["First para\nSecond para", "One\nTwo"], ["x", "item a\nitem b"]]);

    // A web page's table pasted into a table's cell: its cells, a cell each (bold kept); a lone cell or no table is not a grid.
    const grid = async (html, plain) => (await b.send("Runtime.evaluate", { expression: `import("/viewer/doc-editor.js").then((m) => m.gridOf(${JSON.stringify(html)}, ${JSON.stringify(plain)}))`, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const g = await grid("<table><tr><td><b>Plums</b></td><td>8</td></tr><tr><td>Limes</td><td>2</td></tr></table>", "Plums 8\nLimes 2");
    assert.deepEqual(g.map((r) => r.map((c) => c.map((x) => x.text).join(""))), [["Plums", "8"], ["Limes", "2"]]);
    assert.ok(g[0][0].some((x) => x.b), "bold kept");
    assert.equal(await grid("<table><tr><td>One</td></tr></table>", "One"), null);
    assert.equal(await grid("<p>Plain words</p>", "Plain words"), null);

    assert.equal(blocks(await md(SCRIPTS))[0], "p:E = mc² and H₂O and 10⁻⁶, the 1ˢᵗ, Acme™ and xⁿ⁺¹");
  } finally { b.close(); await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
});
