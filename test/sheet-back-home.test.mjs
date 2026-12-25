// A sheet's Excel file come back, brought in on Your renders (viewer/design-files.js importFile, the page drawn in Node):
// one with nothing but comments says where they went; "Open as a new one instead" leaves nothing of it on the sheet it was
// sent from, but what waited there from an earlier time. Made-up figures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { bookkeeper } from "./fixtures/bookkeeper.mjs";
import { openDeck, sleep } from "./deck-page.mjs";
import { openZip, zip } from "../lib/zip.mjs";
import { importFile } from "../viewer/design-files.js";

const CSV = "Date,Counterparty,Amount,Category\n2026-01-02,CardPay BV,512.40,Sales\n2026-01-02,Bakkerij Korenaar,-164.20,Bakery\n2026-01-05,Energie Samen,-612.40,Energy\n2026-01-08,Koffiebranderij Noord,-268.14,Coffee\n";
const until = async (ok) => { for (let k = 0; k < 200; k++) { if (await ok()) return; await sleep(25); } assert.fail("it didn't happen in 5 s"); };

test("on Your renders: a file with only comments, and one opened as a new one instead", async () => {
  const S = await startServer({ watch: false, browser: null });
  const send = async (method, p, body) => (await fetch(S.url + p, { method, headers: Buffer.isBuffer(body) ? { connection: "close" } : { "content-type": "application/json", connection: "close" }, body: body == null || Buffer.isBuffer(body) ? body : JSON.stringify(body) })).json();
  const id = (await send("POST", "/api/artifacts/import?file=bank.csv&title=Bank", Buffer.from(CSV))).id;
  const sent = Buffer.from(await (await fetch(`${S.url}/api/artifacts/${id}/sheet/export?format=xlsx`, { headers: { connection: "close" } })).arrayBuffer()), changed = bookkeeper(sent);
  // the same file with its cells as they went out: only the comments are new
  const own = new Map(openZip(sent).map((p) => [p.name, p])), noted = zip(openZip(changed).map((p) => ({ name: p.name, data: (/^xl\/(worksheets\/sheet1|sharedStrings)\.xml$/.test(p.name) && own.get(p.name) || p).read() })));
  const page = await openDeck(S.url, (await send("POST", "/api/artifacts", { type: "slides", title: "x" })).id), before = globalThis.sessionStorage;
  globalThis.sessionStorage = page.storage;
  const bring = (buf, at) => page.in(() => importFile(new File([buf], "bank (Mira).xlsx", { lastModified: at })));
  const threads = async () => (await send("GET", `/api/artifacts/${id}/comments`)).threads.length, waiting = async () => (await send("GET", `/api/artifacts/${id}/sheet/back`)).length, count = async () => (await send("GET", "/api/artifacts")).length;
  const instead = () => page.click(page.all(".toast button").filter((x) => /as a new one instead/.test(x.textContent)).at(-1));
  try {
    await bring(noted, 1);
    assert.match(page.toasts().join("\n"), /^bank \(Mira\)\.xlsx came back onto “Bank”: 2 new comments\./m);
    assert.deepEqual([await threads(), await waiting()], [2, 0]);
    for (const t of (await send("GET", `/api/artifacts/${id}/comments`)).threads) await send("DELETE", `/api/artifacts/${id}/comments/${t.id}`, {});

    const n = await count();
    await bring(changed, 2);
    assert.deepEqual([await threads(), await waiting(), await count()], [2, 1, n]);
    instead();
    await until(async () => await count() === n + 1 && !(await waiting()) && !(await threads()));

    // brought in once before, and that one still waits: it stays
    await send("POST", "/api/artifacts/import?file=bank%20(Mira).xlsx", changed);
    await bring(changed, 3);
    instead();
    await until(async () => await count() === n + 2);
    await sleep(100);
    assert.deepEqual([await threads(), await waiting()], [2, 1]);
  } finally { page.leave(); globalThis.sessionStorage = before; await S.stop(); }
});
