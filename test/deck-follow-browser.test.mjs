// A deck made from a doc, open in a real Chrome, when the doc changes: one quiet line says what changed, Take it in puts
// the doc's new words on the slides nobody worked on and adds what is new, and one Undo takes it all back.
// Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;

test("the deck says its doc changed, takes it in slide by slide, and Undo takes it back", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-deck-follow-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (method, p, body) => (await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json();
  const put = async (id, md) => { const { hash } = await call("GET", `/api/artifacts/${id}/doc/tabs/t1`); return call("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: md, base: hash }); };
  const words = async (deck) => Promise.all((await call("GET", `/api/artifacts/${deck}/deck`)).deck.slides.map(async (x) => (await (await fetch(`${s.url}/api/artifacts/${deck}/files/project/${x.file}`)).text()).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()));
  try {
    const doc = await call("POST", "/api/artifacts", { type: "doc", title: "Club ride" });
    await put(doc.id, "# Club ride\n\n## The goal\n\nSixty riders by spring.\n\n## Kit\n\nBring a spare tube.\n");
    const deck = await call("POST", `/api/artifacts/${doc.id}/turn-into`, { to: "slides" });
    const before = await words(deck.id);
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (expr, what) => { for (let i = 0; i < 100; i++) { if (await run(expr)) return; await wait(100); } assert.fail(what); };
    await b.load(sessionId, `${s.url}/a/${deck.id}`, { settle: 800 });
    await until("document.querySelectorAll('.strip-item').length === 3", "the deck");
    await wait(500);
    assert.equal(await run(`document.querySelector(".deck-from-doc")?.hidden ?? true`), true, "nothing to say yet");
    await put(doc.id, "# Club ride\n\n## The goal\n\nSeventy riders by spring.\n\n## Kit\n\nBring a spare tube.\n\n## Food\n\nCake at the cafe.\n");
    await until(`document.querySelector(".deck-from-doc")?.hidden === false`, "the line");
    assert.equal(await run(`document.querySelector(".deck-from-doc").innerText.replace(/\\s+/g, " ").trim()`),
      "The doc “Club ride” changed since this deck was made: The goal has new words; “Food” is new. Take it in");
    await run(`document.querySelector(".deck-from-doc [data-take]").click()`);
    await until(`[...document.querySelectorAll(".toast")].some((t) => /Undo takes it back/.test(t.textContent))`, "it was taken in");
    assert.match(await run(`[...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" ")`), /1 slide took the doc's new words, 1 new slide\./);
    assert.deepEqual(await words(deck.id), ["Club ride", "The goal 70 Riders by spring", "Kit Bring a spare tube.", "Food Cake at the cafe."]);
    assert.equal(await run(`document.querySelector(".deck-from-doc").hidden`), true, "said once");
    await until("document.querySelectorAll('.strip-item').length === 4", "the new slide in the strip");
    await run(`document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "z", code: "KeyZ", metaKey: true, ctrlKey: !/Mac/.test(navigator.platform), bubbles: true }))`);
    for (let i = 0; i < 50 && (await words(deck.id)).length !== 3; i++) await wait(100);
    assert.deepEqual(await words(deck.id), before, "one Undo takes all of it back");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
