// A board drawn before its design system came (the first board sooner): its own look of a shared part sits in
// @layer draft, and once the design uses a system whose components style that part, the system's look takes over
// without the board being written again (lib/ds.mjs useCss puts draft under components). The board's own unlayered
// styles still win over both. In a real Chrome; made-up names.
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
const BOARD = `<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc>
<helmet><style>@layer draft { .app-header { background: var(--tide, rgb(255, 0, 0)); color: rgb(0, 128, 0); } } .own { color: rgb(9, 9, 9); }</style></helmet>
<header class="app-header">Pool</header><p class="own app-header">Mine</p>
</x-dc></body></html>`;

test("a board drawn before its system: its draft look gives way to the system's components, unwritten", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-draft-layer-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const call = (method, p, body) => fetch(s.url + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
  try {
    const d = (await call("POST", "/api/artifacts", { type: "design", title: "Pool" })).id;
    await call("POST", `/api/artifacts/${d}/canvas/ops`, { ops: [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Home" }, html: BOARD }] });
    const { sessionId } = await b.page(390, 844);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const look = () => run(`(() => { const h = getComputedStyle(document.querySelector("header.app-header")), o = getComputedStyle(document.querySelector(".own")); return [h.backgroundColor, h.color, o.color]; })()`);
    await b.load(sessionId, `${s.url}/a/${d}/files/project/home.dc.html`, { settle: 800 });
    assert.deepEqual(await look(), ["rgb(255, 0, 0)", "rgb(0, 128, 0)", "rgb(9, 9, 9)"], "before the system: its own draft look");
    const file = await (await fetch(`${s.url}/a/${d}/files/project/home.dc.html`)).text();
    // the system comes: its colour and its header class
    const sys = (await call("POST", "/api/artifacts", { type: "ds", title: "Tide" })).id;
    const tokens = { color: { tokens: [{ name: "tide", value: "#0000ff" }, { name: "foam", value: "#ffffff" }] } };
    await call("POST", `/api/artifacts/${sys}/ds/files`, { files: { "tokens.json": JSON.stringify(tokens), "components/bundle.css": ".app-header { background: var(--tide); color: var(--foam); }" } });
    await call("PATCH", `/api/artifacts/${d}`, { designSystem: sys });
    await b.load(sessionId, `${s.url}/a/${d}/files/project/home.dc.html`, { settle: 800 });
    assert.deepEqual(await look(), ["rgb(0, 0, 255)", "rgb(255, 255, 255)", "rgb(9, 9, 9)"], "the system's look, the board's own rule still its own");
    assert.equal(await (await fetch(`${s.url}/a/${d}/files/project/home.dc.html`)).text(), file, "the board was not written again");
  } finally { b.close(); await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
