// Home takes many files and a folder in one drop: what can come in comes in, a folder stays a folder (one inside it
// too), a line says how far it is, one dialog at the end names what came in and what didn't with why, and one Undo
// takes the lot back to the Trash and the folders away. In a real Chrome. Needs Chrome (skipped without it);
// OPENRENDER_TEST_BROWSER=0 skips it too.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";
import { writePng } from "../lib/png.mjs";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;

// A drop as the browser hands it over: files, and a folder whose entries are read a batch at a time.
const PNG = writePng(Buffer.alloc(30 * 20 * 4, 90), 30, 20).toString("base64");
const DROP = `(() => {
  const png = (name) => new File([Uint8Array.from(atob("${PNG}"), (c) => c.charCodeAt(0))], name, { lastModified: 1 });
  const f = (name, text) => new File([text], name, { lastModified: 1 });
  const fe = (file) => ({ isFile: true, isDirectory: false, name: file.name, file: (ok) => ok(file) });
  const de = (name, kids) => ({ isFile: false, isDirectory: true, name, createReader() { let left = [kids.slice(0, 2), kids.slice(2)]; return { readEntries(ok) { ok(left.shift() || []); } }; } });
  const folder = de("Moving over", [
    fe(f("Plan.md", "# Plan\\n\\n- Pack\\n- Move\\n")),
    fe(f(".DS_Store", "x")),
    fe(f("Costs.csv", "Item,Cost\\nVan,120\\nBoxes,30\\n")),
    de("Notes", [fe(f("Ideas.md", "# Ideas\\n\\nPaint the hall.\\n")), fe(f("Scan.pdf", "%PDF-1.4"))]),
    de("Pictures", [fe(png("Hall.png")), fe(png("Garden.png"))]),
  ]);
  const loose = [fe(f("Readme.md", "# Readme\\n\\nHello.\\n")), fe(f("Photo.png", "png")), fe(f("Data.xyz", "?")), fe(f("Empty.md", ""))];
  const items = [folder, ...loose].map((e) => ({ kind: "file", webkitGetAsEntry: () => e }));
  const ev = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "dataTransfer", { value: { types: ["Files"], items, files: [f("Moving over", ""), ...loose.map(() => f("x", "x"))] } });
  document.dispatchEvent(ev);
})()`;

test("home: a drop of files and a folder brings in what it can, keeps the folders, says the rest by name, and one Undo takes it back", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-import-many-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const get = async (p) => (await fetch(s.url + p)).json();
  try {
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    await b.load(sessionId, `${s.url}/`, { settle: 1000 });
    await run(DROP);
    let saw = "";
    for (let i = 0; i < 100 && !(await run(`!!document.querySelector("dialog.import-report")`)); i++) { saw ||= await run(`document.querySelector(".oa-im-line")?.textContent || ""`); await wait(100); }
    assert.match(saw, /^Bringing in \d+ of 10: /, "a line says how far it is");
    const said = await run(`(() => { const d = document.querySelector("dialog.import-report"); return { title: d.querySelector("h2").textContent, made: [...d.querySelectorAll(".ir-made li a")].map((a) => a.textContent), kinds: [...d.querySelectorAll(".ir-made .ir-kind")].map((a) => a.textContent), links: [...d.querySelectorAll(".ir-made li a")].every((a) => /^\\/a\\/\\w+(#artboard-[\\w.%-]+)?$/.test(a.getAttribute("href"))), left: [...d.querySelectorAll(".ir-left li")].map((l) => l.textContent), text: d.textContent }; })()`);
    assert.equal(said.title, "Brought in 6 of 10 files");
    assert.deepEqual(said.kinds, ["doc", "sheet", "doc", "design", "a board in “Pictures”", "doc"]);
    assert.deepEqual(said.made.sort(), ["Moving over/Costs.csv", "Moving over/Notes/Ideas.md", "Moving over/Pictures/Garden.png", "Moving over/Pictures/Hall.png", "Moving over/Plan.md", "Readme.md"]);
    assert.deepEqual(said.left, [
      "Moving over/Notes/Scan.pdf: a PDF can't be read yet. Open it and copy its words into a doc, or save it as Word (.docx) and bring that in",
      "Photo.png: the file isn't a picture OpenRender can read: a PNG, JPEG, GIF, WebP, AVIF, BMP or SVG",
      "Data.xyz: OpenRender doesn't bring in .xyz files",
      "Empty.md: the file is empty",
    ]);
    assert.ok(said.links, "each opens from the dialog");
    assert.match(said.text, /In 3 new folders, as on your computer/);
    assert.doesNotMatch(said.text, /DS_Store/, "what a Mac puts in a folder isn't named");
    // The folders as on the disk, and each render in its own.
    const folders = await get("/api/folders"), byName = Object.fromEntries(folders.map((f) => [f.name, f]));
    assert.equal(byName.Notes.parent, byName["Moving over"].id);
    const items = await get("/api/artifacts"), of = (t) => items.find((a) => a.title === t);
    assert.equal(of("Plan").folder, byName["Moving over"].id);
    assert.equal(of("Ideas").folder, byName.Notes.id);
    assert.equal(of("Readme").folder ?? null, null);
    assert.equal(items.filter((a) => a.type === "sheet").length, 1);
    // The two pictures of a folder: one design in that folder, a board each.
    const pics = of("Pictures");
    assert.equal(pics.folder, byName.Pictures.id);
    assert.deepEqual(Object.keys((await get(`/api/artifacts/${pics.id}/canvas`)).canvas.boards), ["Hall.dc.html", "Garden.dc.html"]);
    // One Undo: the five to the Trash, the three folders gone.
    await run(`document.querySelector("dialog.import-report .ir-undo").click()`);
    const mine = (list) => list.filter((a) => a.title !== "Demo canvas");      // the one a new server starts with
    for (let i = 0; i < 50 && mine(await get("/api/artifacts")).length; i++) await wait(100);
    assert.equal(mine(await get("/api/artifacts")).length, 0);
    assert.equal((await get("/api/trash")).length, 5);
    assert.deepEqual(await get("/api/folders"), []);
    for (let i = 0; i < 20 && !(await run(`/Took back/.test(document.querySelector(".oa-im-line")?.textContent || "")`)); i++) await wait(100);
    assert.match(await run(`document.querySelector(".oa-im-line")?.textContent`), /Took back the 5 renders brought in: they're in the Trash/);
    // A folder of that name already there is used as it is, and stays on Undo.
    const had = await (await fetch(s.url + "/api/folders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Moving over" }) })).json();
    await run(DROP);
    for (let i = 0; i < 100 && !(await run(`!!document.querySelector("dialog.import-report")`)); i++) await wait(100);
    assert.match(await run(`document.querySelector("dialog.import-report").textContent`), /In 2 new folders and 1 folder you had already, as on your computer/);
    assert.equal((await get("/api/artifacts")).find((a) => a.title === "Plan" && !a.archived)?.folder, had.id);
    await run(`document.querySelector("dialog.import-report .ir-undo").click()`);
    for (let i = 0; i < 50 && (await get("/api/folders")).length > 1; i++) await wait(100);
    assert.deepEqual((await get("/api/folders")).map((f) => f.name), ["Moving over"]);
    // One file on its own still opens as it comes in.
    await run(`(() => { const ev = new Event("drop", { bubbles: true, cancelable: true }); const file = new File(["# One\\n\\nJust one.\\n"], "One.md", { lastModified: 2 }); Object.defineProperty(ev, "dataTransfer", { value: { types: ["Files"], items: [{ kind: "file", webkitGetAsEntry: () => ({ isFile: true, isDirectory: false, name: "One.md" }) }], files: [file] } }); document.dispatchEvent(ev); })()`);
    for (let i = 0; i < 50 && !(await run(`location.pathname`)).startsWith("/a/"); i++) await wait(100);
    assert.match(await run(`location.pathname`), /^\/a\//);
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});

test("home: files OpenRender didn't answer for (the server gone a moment) come in with one Try again, not dropped again", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-import-again-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const get = async (p) => (await fetch(s.url + p)).json();
  try {
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    await b.load(sessionId, `${s.url}/`, { settle: 1000 });
    // the server is gone for the imports: nobody answers them
    let down = true;
    await b.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/artifacts/import*" }] }, sessionId);
    b.on((m) => {
      if (m.method !== "Fetch.requestPaused" || m.sessionId !== sessionId) return;
      b.send(down ? "Fetch.failRequest" : "Fetch.continueRequest", { requestId: m.params.requestId, ...(down ? { errorReason: "ConnectionRefused" } : {}) }, sessionId).catch(() => {});
    });
    await run(`(() => { const ev = new Event("drop", { bubbles: true, cancelable: true }); const files = [new File(["# Rye\\n\\nA long rest.\\n"], "Rye.md", { lastModified: 3 }), new File(["Month,Loaves\\nJan,120\\n"], "Loaves.csv", { lastModified: 3 })]; Object.defineProperty(ev, "dataTransfer", { value: { types: ["Files"], items: files.map((f) => ({ kind: "file", webkitGetAsEntry: () => ({ isFile: true, isDirectory: false, name: f.name, file: (ok) => ok(f) }) })), files } }); document.dispatchEvent(ev); })()`);
    for (let i = 0; i < 100 && !(await run(`!!document.querySelector("dialog.import-report")`)); i++) await wait(100);
    const said = await run(`(() => { const d = document.querySelector("dialog.import-report"); return { title: d.querySelector("h2").textContent, again: d.querySelector(".ir-again")?.textContent || "" }; })()`);
    assert.equal(said.title, "Nothing could be brought in");
    assert.equal(said.again, "Try again", "one button brings them in again");
    down = false;
    await run(`document.querySelector("dialog.import-report .ir-again").click()`);
    for (let i = 0; i < 100 && !(await run(`/Brought in 2 files/.test(document.querySelector("dialog.import-report[open] h2")?.textContent || "")`)); i++) await wait(100);
    assert.equal(await run(`document.querySelector("dialog.import-report[open] h2")?.textContent`), "Brought in 2 files");
    const titles = (await get("/api/artifacts")).map((a) => a.title);
    assert.deepEqual(["Loaves", "Rye"].filter((t) => titles.includes(t)), ["Loaves", "Rye"], "both are there, once each");
    assert.equal(titles.filter((t) => t === "Rye").length, 1);
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
