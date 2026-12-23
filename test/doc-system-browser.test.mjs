// A doc that uses a design system: made on one by an agent, its headings in the system's display face, its words in its
// body face and its links in a colour of the system that reads on white (not a pale accent); a change to the system
// reaches the open doc, and the page's own accent outside the doc stays its own. In a real Chrome.
// Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;
const tokens = (hex) => JSON.stringify({
  color: { tokens: [{ name: "color-primary", value: hex }, { name: "accent", value: "#f6c56a" }] },
  type: { families: { display: '"Gullwing Display", Georgia, serif', body: '"Gullwing Sans", system-ui, sans-serif' } },
});

test("a doc on a design system has its faces and a readable colour of it for links, and follows a change while it is open", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-doc-system-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const client = { async call(method, p, body, { raw = false, type } = {}) { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status, data: j }); } return raw ? Buffer.from(await r.arrayBuffer()) : r.json(); } };
  const agent = makeTools({ client, link: (p) => p, agent: () => "Builder" });
  try {
    const sys = (await client.call("POST", "/api/artifacts", { type: "design-system", title: "Shop brand" })).id;
    await agent.call("write_design_system", { id: sys, files: { "tokens.json": tokens("#2456c7") } });
    const doc = JSON.parse(await agent.call("create_artifact", { type: "doc", title: "Workshop handbook", design_system: sys }));
    assert.equal(doc.designSystem, sys);
    assert.match(doc.build_with, /Markdown as usual/, "the agent is told it writes Markdown, not tokens");
    await agent.call("write_doc", { id: doc.id, markdown: "# Workshop handbook\n\nRead the [booking page](https://example.test/book) first.\n" });
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    await b.load(sessionId, `${s.url}/a/${doc.id}`, { settle: 1500 });
    await run("window.__sameLoad = 1");
    const look = () => run(`(() => {
      const h = document.querySelector(".doc-page [data-type=h1] .tx"), p = document.querySelector(".doc-page [data-type=p] .tx"), a = document.querySelector(".doc-page a");
      return { head: h && getComputedStyle(h).fontFamily, body: p && getComputedStyle(p).fontFamily, link: a && getComputedStyle(a).color, page: getComputedStyle(document.body).getPropertyValue("--accent").trim(), same: window.__sameLoad === 1 };
    })()`);
    let got = null;
    for (let i = 0; i < 40 && got?.link !== "rgb(36, 86, 199)"; i++) { await wait(150); got = await look(); }
    assert.match(got.head || "", /Gullwing Display/, `headings in its display face: ${JSON.stringify(got)}`);
    assert.match(got.body || "", /Gullwing Sans/, "words in its body face");
    assert.equal(got.link, "rgb(36, 86, 199)", "links in its blue, not its pale accent");
    assert.notEqual(got.page.toLowerCase(), "#2456c7", "the page's own accent is still its own");
    await agent.call("write_design_system", { id: sys, files: { "tokens.json": tokens("#1d6f50") } });
    for (let i = 0; i < 60 && got.link !== "rgb(29, 111, 80)"; i++) { await wait(150); got = await look(); }
    assert.equal(got.link, "rgb(29, 111, 80)", "the new colour reaches the open doc");
    assert.ok(got.same, "without a reload");
    // And taken off: the doc's own look again.
    await agent.call("use_design_system", { id: doc.id, system: null });
    for (let i = 0; i < 60 && /Gullwing/.test(got.head || ""); i++) { await wait(150); got = await look(); }
    assert.doesNotMatch(got.head || "", /Gullwing/);
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
