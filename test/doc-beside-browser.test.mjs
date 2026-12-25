// Round 12, beside Claude Artifacts, in a real Chrome: a doc side by side with another one (its shorter version), the
// differences marked, the two scrolling together, a paragraph taken from the other and given back with Undo; a Word
// file brought into the open doc at its end, one Undo; and a word in a table's cell commented on that word.
// Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let s, b, dir;
const j = async (method, p, body) => { const r = await fetch(s.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); const v = await r.json(); if (!r.ok) throw new Error(v.error); return v; };
const md = async (id) => (await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).markdown;
async function doc(title, markdown) { const { id } = await j("POST", "/api/artifacts", { type: "doc", title }); await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown }); return id; }
async function page(url) {
  const { sessionId } = await b.page(1280, 800);
  const send = (m, p = {}) => b.send(m, p, sessionId);
  await b.load(sessionId, url, { settle: 1500 });
  const run = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
  const until = async (expr, what) => { for (let i = 0; i < 60; i++) { if (await run(expr).catch(() => false)) return; await wait(100); } throw new Error(`never: ${what}`); };
  const key = async (k, code, vk, modifiers = 0) => { for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, modifiers }); };
  return { sessionId, send, run, until, key };
}
const saved = async (id, test) => { for (let i = 0; i < 60; i++) { const m = await md(id); if (test(m)) return m; await wait(100); } return md(id); };

before(async () => {
  if (skip) return;
  s = await startServer({ watch: false, browser: null });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-doc-beside-"));
  b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
});
after(async () => { if (skip) return; b.close(); await s.stop(); });

const notes = (v) => Array.from({ length: 40 }, (_, i) => `${i % 8 === 0 ? `## Week ${i / 8 + 1}\n\n` : ""}Note ${i + 1}: bed ${(i % 20) + 1} gets ${["beans", "kale", "leeks", "peas"][i % 4]}${v && i % 3 === 0 ? " and a second sowing in June" : ""}.`).filter((_, i) => !v || i % 7 !== 5).join("\n\n") + "\n";

test("side by side: the other doc marked against this one, scrolling with it, a paragraph taken from it and given back with Undo", { skip, timeout: 120000 }, async () => {
  const mine = await doc("Sowing notes", notes(false)), theirs = await doc("Sowing notes, June", notes(true));
  const P = await page(`${s.url}/a/${mine}#beside=${theirs}`);
  await P.until(`!!document.querySelector(".db-bar .db-sum")`, "the other doc beside it");
  assert.equal(await P.run(`document.querySelector(".db-that").textContent.trim()`), "Sowing notes, June");
  assert.equal(await P.run(`document.querySelector(".db-sum").textContent`), "12 paragraphs differ, 5 only in this one");
  assert.deepEqual(await P.run(`({ chg: document.querySelectorAll(".db-blocks > .blk.v-chg").length, del: document.querySelectorAll(".db-blocks > .blk.v-del").length, ins: [...document.querySelectorAll(".db-blocks ins.v-w")].every((x) => x.textContent.endsWith(" and a second sowing in June")) })`), { chg: 12, del: 5, ins: true });
  // This doc scrolled down: the other follows to the same notes.
  await P.run(`document.querySelector("#doc-stage").scrollTop = 700`);
  await wait(400);
  const tops = await P.run(`(() => { const top = (box, sel) => { const t = box.getBoundingClientRect().top + 8; return [...document.querySelectorAll(sel)].find((x) => x.getBoundingClientRect().bottom > t)?.textContent.replace(/^(Take this|Take out)/, "").match(/Note \\d+|Week \\d+/)?.[0]; }; return [top(document.querySelector("#doc-stage"), ".doc-editor .blk"), top(document.querySelector(".db-scroll"), ".db-blocks > .blk")]; })()`);
  assert.ok(tops[0] && document_near(tops[0], tops[1]), JSON.stringify(tops));
  // Take this: the June note in place of this doc's; Undo gives this one's back.
  const before = await md(mine);
  await P.run(`document.querySelector(".db-blocks > .blk.v-chg .db-take").click()`);
  const took = await saved(mine, (m) => m !== before);
  assert.match(took, /Note 1: bed 1 gets beans and a second sowing in June\./);
  assert.equal(await P.run(`document.querySelector(".db-sum").textContent`), "11 paragraphs differ, 5 only in this one");
  await P.key("z", "KeyZ", 90, 4);
  assert.equal(await saved(mine, (m) => m === before), before);
  // Switch sides: the other doc, with this one beside it.
  await P.run(`document.querySelector(".db-switch").click()`);
  await P.until(`location.pathname === "/a/${theirs}" && document.querySelector(".db-that")?.textContent.trim() === "Sowing notes"`, "the other doc open with this one beside it");
});

// Two notes said the same place when they are the same or next to each other (the line at a side's top may be half shown).
function document_near(a, b) {
  const n = (x) => (/^Week (\d+)/.test(x) ? (Number(x.slice(5)) - 1) * 8 + 0.5 : Number(x.slice(5)));
  return Math.abs(n(a) - n(b)) <= 1.5;
}

test("a picture taken from the other doc is copied into this one: its file is this doc's own, and it shows", { skip, timeout: 120000 }, async () => {
  const { writePng } = await import("../lib/png.mjs");
  const mine = await doc("Garden plan", "Beds by the fence.\n\nWater on Fridays.\n");
  const theirs = await doc("Garden plan, with a map", "Beds by the fence.\n\n![The map of the beds](assets/map.png)\n\nWater on Fridays.\n");
  const r = await fetch(`${s.url}/api/artifacts/${theirs}/files/assets/map.png`, { method: "PUT", body: writePng(Buffer.alloc(20 * 10 * 4, 120), 20, 10) });
  assert.ok(r.ok, String(r.status));
  const P = await page(`${s.url}/a/${mine}#beside=${theirs}`);
  await P.until(`!!document.querySelector(".db-blocks > .blk .db-take")`, "the other doc beside it, with Take this");
  await P.run(`[...document.querySelectorAll(".db-blocks > .blk")].find((b) => b.querySelector("img")).querySelector(".db-take").click()`);
  const took = await saved(mine, (m) => /!\[The map of the beds\]/.test(m));
  const src = took.match(/!\[The map of the beds\]\((assets\/[^)]+)\)/)?.[1];
  assert.ok(src && src !== "assets/map.png", took);
  const f = await fetch(`${s.url}/a/${mine}/files/${src}`);
  assert.equal(f.status, 200, "the file is this doc's own");
  await P.until(`[...document.querySelectorAll(".doc-editor img")].some((i) => i.complete && i.naturalWidth === 20)`, "the picture shows in this doc");
});

test("a Word file into the open doc at its end from the doc's menu, and one Undo takes it out", { skip, timeout: 120000 }, async () => {
  const id = await doc("Plan", "# Plan\n\nOurs.\n");
  const src = await doc("Shed", "## Tool shed rules\n\nPut every tool back **clean**.\n");
  const file = path.join(dir, "shed.docx");
  fs.writeFileSync(file, Buffer.from(await (await fetch(`${s.url}/api/artifacts/${src}/doc/export?format=docx`)).arrayBuffer()));
  const P = await page(`${s.url}/a/${id}`);
  await P.send("Page.setInterceptFileChooserDialog", { enabled: true });
  const pick = (re) => P.run(`(() => { const x = [...document.querySelectorAll("[role=menuitem]")].find((e) => e.offsetParent && ${re}.test(e.textContent)); if (!x) return false; x.click(); return true; })()`);
  // A real click, so the page may open the file chooser.
  const more = await P.run(`(() => { const q = document.querySelector("#more-btn").getBoundingClientRect(); return { x: q.left + q.width / 2, y: q.top + q.height / 2 }; })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x: more.x, y: more.y, button: "left", clickCount: 1 });
  await wait(300);
  assert.ok(await pick("/Bring in a Word file/"));
  await wait(300);
  const chooser = b.once("Page.fileChooserOpened", P.sessionId);
  assert.ok(await pick("/At the end/"));
  const fc = await Promise.race([chooser, wait(5000).then(() => { throw new Error("no file chooser"); })]);
  await P.send("DOM.setFileInputFiles", { files: [file], backendNodeId: fc.backendNodeId });
  assert.equal(await saved(id, (m) => /Tool shed rules/.test(m)), "# Plan\n\nOurs.\n\n## Tool shed rules\n\nPut every tool back **clean**.\n");
  await P.run(`document.querySelector(".doc-editor").focus()`);
  await P.key("z", "KeyZ", 90, 4);
  assert.equal(await saved(id, (m) => !/Tool shed/.test(m)), "# Plan\n\nOurs.\n");
});

test("a word double-clicked in a table's cell is commented on that word, not the row", { skip, timeout: 120000 }, async () => {
  const id = await doc("Beds", "# Beds\n\n| Bed | Crop |\n| --- | --- |\n| 1 to 5 | Vegetables |\n| 6 to 10 | Herbs and flowers |\n");
  const P = await page(`${s.url}/a/${id}`);
  const at = await P.run(`(() => { const t = [...document.querySelectorAll(".cell")].find((c) => c.textContent.startsWith("Herbs")).firstChild; const r = document.createRange(); r.setStart(t, 0); r.setEnd(t, 5); const q = r.getBoundingClientRect(); return { x: q.left + 4, y: q.top + q.height / 2 }; })()`);
  for (const clickCount of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount });
  await wait(200);
  assert.equal(await P.run("getSelection().toString()"), "Herbs");
  await P.key("m", "KeyM", 77, 1 | 4);
  await wait(300);
  for (const ch of "Which herbs?") { await P.send("Input.dispatchKeyEvent", { type: "keyDown", text: ch, key: ch }); await P.send("Input.dispatchKeyEvent", { type: "keyUp", key: ch }); }
  await P.key("Enter", "Enter", 13);
  let t = null;
  for (let i = 0; i < 40 && !t; i++) { await wait(100); t = (await j("GET", `/api/artifacts/${id}/comments`)).threads[0]; }
  assert.deepEqual([t.anchor.quote, t.anchor.after, t.anchor.art], ["Herbs", " and flowers", { type: "table", row: 2, col: 1 }]);
  await P.until(`[...document.querySelectorAll(".cell .dm.cm")].map((e) => e.textContent).join() === "Herbs"`, "the word marked in its cell");
  assert.equal(await P.run(`document.querySelectorAll("tr.dm").length`), 0, "not the row");
});
