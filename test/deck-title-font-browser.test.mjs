// A deck on a design system draws its titles in the system's own display face and its body in the system's body
// face, also a deck made before this (its theme.css names no title face). In a real Chrome.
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

test("a deck's title is in its system's display face, its words in the body face", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-deck-font-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const call = (method, p, body) => fetch(s.url + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
  try {
    const sys = (await call("POST", "/api/artifacts", { type: "ds", title: "Harbour" })).id;
    const tokens = { color: { tokens: [{ name: "ink", value: "#1b2330" }] }, type: { families: { sans: '"Gullwing Sans", system-ui, sans-serif', display: '"Kelpmark Serif", Georgia, serif' } } };
    await call("POST", `/api/artifacts/${sys}/ds/files`, { files: { "tokens.json": JSON.stringify(tokens) } });
    const deck = (await call("POST", "/api/artifacts", { type: "slides", title: "Pitch" })).id;
    await call("PATCH", `/api/artifacts/${deck}`, { designSystem: sys });
    const vars = (await call("GET", `/api/artifacts/${deck}/system`)).vars;
    assert.match(vars["font-heading"] || "", /Kelpmark Serif/, "the deck takes the system's display face");
    await call("POST", `/api/artifacts/${deck}/deck/ops`, { ops: [{ op: "slide.add", id: "one", layout: "title" }] });
    const first = (await call("GET", `/api/artifacts/${deck}/deck`)).deck.slides[0].file;
    const { sessionId } = await b.page(1280, 720);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    await b.load(sessionId, `${s.url}/a/${deck}/files/project/${first}`, { settle: 800 });
    const fonts = await run(`(() => { const t = document.querySelector(".t-display, .t-h1, .t-h2"); return { title: t && getComputedStyle(t).fontFamily, body: getComputedStyle(document.body).fontFamily }; })()`);
    assert.match(fonts.title || "", /Kelpmark Serif/, `the title is drawn in the display face: ${fonts.title}`);
    assert.match(fonts.body || "", /Gullwing Sans/, `the words are in the body face: ${fonts.body}`);
    // A face the deck itself gives a title still wins.
    await run(`document.head.insertAdjacentHTML("beforeend", "<style>.t-display, .t-h1, .t-h2 { font-family: Courier; }</style>")`);
    assert.match(await run(`getComputedStyle(document.querySelector(".t-display, .t-h1, .t-h2")).fontFamily`), /Courier/);
    // No system any more: the title goes back to the deck's own font.
    await call("PATCH", `/api/artifacts/${deck}`, { designSystem: null });
    await b.load(sessionId, `${s.url}/a/${deck}/files/project/${first}`, { settle: 800 });
    assert.doesNotMatch(await run(`getComputedStyle(document.querySelector(".t-display, .t-h1, .t-h2")).fontFamily`), /Kelpmark/);
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
