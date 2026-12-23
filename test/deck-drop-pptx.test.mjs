// A PowerPoint file dropped on an open deck becomes a deck of its own (WALKS.md 39). The deck's drop called canImport
// and importFile without importing them: the drop threw and nothing happened, without a word.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDeck, ev, until } from "./deck-page.mjs";

let S, page, id;
const call = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: { "content-type": "application/json", connection: "close" }, body: body ? JSON.stringify(body) : undefined }); return r.json(); };
before(async () => {
  S = await startServer({ watch: false, browser: null });
  id = (await call("POST", "/api/artifacts", { type: "slides", title: "Drop on me" })).id;
  await call("POST", `/api/artifacts/${id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", layout: "title", text: { title: "Bikes" } }] });
  page = await openDeck(S.url, id);
});
after(async () => { await S.stop(); setTimeout(() => process.exit(), 50); });

test("a .pptx dropped on the slide goes to the import, which answers (here: a text file with that name)", async () => {
  const file = { name: "list.pptx", size: 30, lastModified: 1, type: "", toString: () => "Shopping list\n- bread\n" };
  const drop = ev("drop", { dataTransfer: { files: [file], types: ["Files"] } });
  page.in(() => page.deck.editorApi.stage.dispatchEvent(drop));
  assert.equal(drop.defaultPrevented, true);
  await until(() => page.requests.some((r) => r.url.includes("/api/artifacts/import?file=list.pptx")), "the import asked");
  await until(() => page.toasts().includes("Not imported. The file list.pptx isn't a PowerPoint file. It may be another kind of file given a PowerPoint name."), "its answer said, the name as it is");
});
