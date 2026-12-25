// A deck whose numbers and charts come from a sheet, open in a real Chrome, when the sheet changes: one line says it once
// for the whole deck (not one slide at a time), Take them all puts every slide's numbers and charts as the sheet says
// now, and one Undo takes it all back. Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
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

test("numbers behind their sheet on several slides: said once for the deck, one click takes them all, one Undo", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-deck-numbers-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const client = {
    async call(method, p, body, { raw = false } = {}) {
      const res = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw new ToolError(j?.error || String(res.status)); }
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
  const T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
  const ok = async (name, args) => JSON.parse(await T.call(name, args));
  const texts = async (deck) => Promise.all((await client.call("GET", `/api/artifacts/${deck}/deck`)).deck.slides.map(async (x) => (await (await fetch(`${s.url}/api/artifacts/${deck}/files/project/${x.file}`)).text())));
  try {
    const sheet = await client.call("POST", "/api/artifacts", { type: "sheet", title: "Made-up shed numbers" });
    await client.call("POST", `/api/artifacts/${sheet.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Month", "Racks", "Waiting"], ["Jan", 41, 58], ["Feb", 47, 64], ["Mar", 66, 79]] }] });
    const { id } = await ok("create_artifact", { type: "slides", title: "Shed talk" });
    await ok("add_slide", { id, html: `<p class="t-display" data-oa-from='{"sheet": "${sheet.id}", "cell": "C4"}'></p>` });
    await ok("add_slide", { id, html: `<p class="t-body">Racks: <span data-oa-from='{"sheet": "${sheet.id}", "sum": "B2:B4"}'></span></p>` });
    await ok("add_slide", { id, html: `<svg width="1400" height="600" data-oa-chart='{"type": "bar", "title": "Racks", "from": {"sheet": "${sheet.id}", "range": "A1:B4"}}'></svg>` });
    const before = await texts(id);
    assert.match(before[0], />79</);
    await client.call("POST", `/api/artifacts/${sheet.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "B2", values: [[50]] }, { op: "cells.set", at: "C4", values: [[91]] }] });

    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (expr, what) => { for (let i = 0; i < 100; i++) { if (await run(expr)) return; await wait(100); } assert.fail(what); };
    await b.load(sessionId, `${s.url}/a/${id}`, { settle: 800 });
    await until("document.querySelectorAll('.strip-item').length === 3", "the deck");
    await until(`document.querySelector(".chart-behind")?.hidden === false`, "the line");
    assert.equal(await run(`document.querySelector(".chart-behind").innerText.replace(/\\s+/g, " ").trim()`),
      "2 numbers and a chart on slides 1, 2 and 3 no longer match their sheet “Made-up shed numbers”: slide 1: 79 (C4) is 91 in the sheet now; slide 2: 154 (the sum of B2:B4) is 163 in the sheet now; slide 3: the chart “Racks”. Take them all");
    // The next slide: the same one line, not one of its own.
    await run(`document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }))`);
    await wait(600);
    assert.equal(await run(`document.querySelectorAll(".chart-behind:not([hidden])").length`), 1);
    assert.match(await run(`document.querySelector(".chart-behind").innerText`), /on slides 1, 2 and 3/);
    await run(`document.querySelector(".chart-behind [data-all]").click()`);
    await until(`[...document.querySelectorAll(".toast")].some((t) => /Undo takes it all back/.test(t.textContent))`, "taken in");
    assert.match(await run(`[...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" ")`), /2 numbers and 1 chart on 3 slides are as the sheets say now\./);
    const after = await texts(id);
    assert.match(after[0], />91</);
    assert.match(after[1], />163</);
    assert.match(after[2], /&quot;values&quot;:\[50,47,66\]|"values":\[50,47,66\]/);
    await until(`document.querySelector(".chart-behind").hidden === true`, "said once");
    await run(`document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", code: "KeyZ", metaKey: true, ctrlKey: !/Mac/.test(navigator.platform), bubbles: true }))`);
    for (let i = 0; i < 50 && (await texts(id))[0] !== before[0]; i++) await wait(100);
    assert.deepEqual(await texts(id), before, "one Undo takes all of it back");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});

// Before the deck goes out (here: Present), numbers older than their sheet are said, with one press to take them first;
// Go on as it is changes nothing, Cancel doesn't go on (25 Dec 2026: a talk or a file went out with old figures silently).
test("before Present: numbers behind their sheet are said, Take them, then go on, or Go on as it is", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-deck-numbers-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (method, p, body) => (await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) })).json();
  const text = async (deck) => { const d = (await call("GET", `/api/artifacts/${deck}/deck`)).deck; return (await fetch(`${s.url}/api/artifacts/${deck}/files/project/${d.slides[0].file}`)).text(); };
  try {
    const sheet = await call("POST", "/api/artifacts", { type: "sheet", title: "Made-up shed numbers" });
    await call("POST", `/api/artifacts/${sheet.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Month", "Waiting"], ["Jan", 58], ["Feb", 79]] }] });
    const deck = await call("POST", "/api/artifacts", { type: "slides", title: "Shed talk" });
    await call("POST", `/api/artifacts/${deck.id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", html: `<p class="t-display" data-oa-from='{"sheet": "${sheet.id}", "cell": "B3"}'>79</p>` }] });
    await call("POST", `/api/artifacts/${sheet.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "B3", values: [[91]] }] });
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (expr, what) => { for (let i = 0; i < 100; i++) { if (await run(expr)) return; await wait(100); } assert.fail(what); };
    await b.load(sessionId, `${s.url}/a/${deck.id}`, { settle: 800 });
    await until("document.querySelectorAll('.strip-item').length === 1", "the deck");
    const press = (label) => run(`[...document.querySelectorAll("dialog.oa-dialog button")].find((x) => x.textContent.trim() === ${JSON.stringify(label)}).click()`);
    // Cancel: no show
    await run(`document.querySelector("#play-btn").click()`);
    await until(`!!document.querySelector("dialog.oa-dialog[open]")`, "the question before it goes out");
    assert.match(await run(`document.querySelector("dialog.oa-dialog").innerText`), /A number on slide 1 no longer matches its sheet[\s\S]*79 \(B3\) is 91 in the sheet now/);
    await press("Cancel");
    await wait(500);
    assert.equal(await run(`!!document.querySelector(".player")`), false, "no show");
    // Go on as it is: the show, nothing changed
    await run(`document.querySelector("#play-btn").click()`);
    await until(`!!document.querySelector("dialog.oa-dialog[open]")`, "asked again");
    await press("Go on as it is");
    await until(`!!document.querySelector(".player")`, "the show");
    assert.match(await text(deck.id), />79</);
    await run(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    await until(`!document.querySelector(".player")`, "the show stops");
    // Take them, then go on: the sheet's number on the slide, and the show
    await run(`document.querySelector("#play-btn").click()`);
    await until(`!!document.querySelector("dialog.oa-dialog[open]")`, "asked a third time");
    await press("Take them, then go on");
    await until(`!!document.querySelector(".player")`, "the show after taking them");
    for (let i = 0; i < 50 && !/>91</.test(await text(deck.id)); i++) await wait(100);
    assert.match(await text(deck.id), />91</);
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
