// A doc's Word file come back, dropped on Your renders (viewer/design-files.js importFile, the page drawn in Node), goes
// onto that doc as when it is dropped on the doc: its tracked change waits as a suggestion, and the line says which doc.
// "Open as a new one instead" makes a doc of its own and takes back what it had just put on the old one. A doc in the
// Trash: a new one, as any file. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDeck, sleep } from "./deck-page.mjs";
import { readZip, zip } from "../lib/zip.mjs";
import { importFile } from "../viewer/design-files.js";

const until = async (ok) => { for (let k = 0; k < 200; k++) { if (await ok()) return; await sleep(25); } assert.fail("it didn't happen in 5 s"); };

test("on Your renders: a doc's Word file goes back onto that doc, or a new one instead, or a new one when the doc is in the Trash", async () => {
  const S = await startServer({ watch: false, browser: null });
  const send = async (method, p, body) => (await fetch(S.url + p, { method, headers: { "content-type": "application/json", connection: "close" }, body: body == null ? undefined : JSON.stringify(body) })).json();
  const { id } = await send("POST", "/api/artifacts", { type: "doc", title: "Plan" });
  await send("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "Rent goes up in May.\n\nWe hire two people.\n" });
  const files = readZip(Buffer.from(await (await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=docx`, { headers: { connection: "close" } })).arrayBuffer())), d = files.find((f) => f.name === "word/document.xml");
  const A = 'w:author="Mila Okafor" w:date="2026-12-20T10:00:00Z"';
  d.data = Buffer.from(d.data.toString("utf8").replace(/<w:t xml:space="preserve">Rent goes up in May\.<\/w:t><\/w:r>/, `<w:t xml:space="preserve">Rent goes up in </w:t></w:r><w:del w:id="901" ${A}><w:r><w:delText>May</w:delText></w:r></w:del><w:ins w:id="902" ${A}><w:r><w:t>June</w:t></w:r></w:ins><w:r><w:t xml:space="preserve">.</w:t></w:r>`));
  const file = zip(files);
  const page = await openDeck(S.url, (await send("POST", "/api/artifacts", { type: "slides", title: "x" })).id), before = globalThis.sessionStorage;
  globalThis.sessionStorage = page.storage;
  const bring = (at) => page.in(() => importFile(new File([file], "Plan (Mila).docx", { lastModified: at })));
  const waiting = async () => (await send("GET", `/api/artifacts/${id}/doc/suggestions`)).items.length, count = async () => (await send("GET", "/api/artifacts")).length;
  const instead = () => page.click(page.all(".toast button").filter((x) => /as a new one instead/.test(x.textContent)).at(-1));
  try {
    const n = await count();
    await bring(1);
    assert.match(page.toasts().join("\n"), /^Plan \(Mila\)\.docx came back onto “Plan”: 1 tracked change as suggestions/m);
    assert.deepEqual([await waiting(), await count()], [1, n]);
    assert.equal((await send("GET", `/api/artifacts/${id}/doc/tabs/t1`)).markdown, "Rent goes up in May.\n\nWe hire two people.\n", "the doc's words wait for a look");

    // a new one instead: a doc of its own, and the suggestion it had just put on the old one goes
    instead();
    await until(async () => await count() === n + 1 && !(await waiting()));

    // the same file for the old doc after all: its change is offered again, it was never rejected
    await bring(3);
    assert.deepEqual([await waiting(), await count()], [1, n + 1], page.toasts().join("\n"));

    // in the Trash: a new one, as any file
    await send("DELETE", `/api/artifacts/${id}`);
    const m = await count();
    await bring(2);
    await until(async () => await count() === m + 1);
    assert.doesNotMatch(page.toasts().join("\n"), /came back onto “Plan”.*\n?.*came back onto “Plan”/s);
  } finally { page.leave(); globalThis.sessionStorage = before; await S.stop(); }
});
