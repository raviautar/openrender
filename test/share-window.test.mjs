// The Share window (viewer/share.js): on the hosted site a link opens a render for its own person only, so what shows it to
// someone else, an export, comes first with its choices open; on a computer the link stays the first thing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

const { document } = makeWindow();
let info = { hosted: true, local: false, export: true, browser: true };
Object.assign(globalThis, {
  document, innerWidth: 390, innerHeight: 844, matchMedia: () => ({ matches: false, addEventListener() {} }),
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  window: { addEventListener() {}, removeEventListener() {} },
  fetch: async () => ({ ok: true, status: 200, json: async () => info, text: async () => JSON.stringify(info) }),
});
const make = document.createElement.bind(document);
document.createElement = (t) => { const e = make(t); if (t === "dialog") Object.assign(e, { showModal() {}, close() { e.remove(); } }); return e; };
const { serverInfo } = await import("../viewer/server-info.js");
const { openShare } = await import("../viewer/share.js");
const until = async (fn) => { for (let i = 0; i < 100; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 10)); } assert.fail("never"); };
const open = async () => { document.querySelector(".share-dialog")?.remove(); openShare({ title: "Letter", link: "https://example.test/a/x1", exportCtx: { type: "doc", docItems: () => [{ label: "PDF" }, { label: "Word (.docx)" }] } }); return until(() => document.querySelector(".share-dialog")); };
const order = (d) => { const all = [...d.querySelectorAll("button")]; return all.indexOf(d.querySelector(".sh-export")) - all.indexOf(d.querySelector(".sh-copy")); };

test("hosted: the export's choices are open and come before the link, which is no big button", async () => {
  Object.assign(await serverInfo(), info);
  const d = await open();
  const list = await until(() => d.querySelector(".sh-export-list button") && d.querySelector(".sh-export-list"));
  assert.match(list.textContent, /PDF/);
  assert.ok(order(d) < 0);
  assert.ok(!d.querySelector(".sh-copy").classList.contains("primary"));
  assert.match(d.textContent, /The link opens it for you alone/);
});

test("on a computer the link comes first, and the export opens when it is pressed", async () => {
  Object.assign(await serverInfo(), { hosted: false, local: true });
  const d = await open();
  assert.ok(order(d) > 0);
  assert.ok(d.querySelector(".sh-copy").classList.contains("primary"));
  assert.equal(d.querySelector(".sh-export-list"), null);
});
