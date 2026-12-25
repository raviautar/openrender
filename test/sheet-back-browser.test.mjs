// An Excel file of the sheet open here comes back changed by a bookkeeper: the page says so without moving the sheet (a
// button over it, a line with Look at it); looked at, her changes are marked as a version's are; Take these cells takes
// only the cells picked, Take all the rest with her column, each one Undo; Leave it takes nothing. A real Chrome
// (test/journey-kit.mjs). Made-up figures.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";
import { bookkeeper } from "./fixtures/bookkeeper.mjs";
import { readXlsx, xlsx } from "../lib/xlsx.mjs";
import { readBack } from "../lib/xlsx-back.mjs";

const CSV = "Date,Counterparty,Amount,Category\n2026-01-02,CardPay BV,512.40,Sales\n2026-01-02,Bakkerij Korenaar,-164.20,Bakery\n2026-01-05,Energie Samen,-612.40,Energy\n2026-01-08,Koffiebranderij Noord,-268.14,Coffee\n";

test("her Excel file comes back onto the open sheet: said without moving it, looked at, taken a cell at a time and all, each one Undo; left", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const sheet = await J.reimport("bank.csv", Buffer.from(CSV), "Café bank");
    const id = sheet.body.id;
    const cells = async () => { const s = await J.call(`/api/artifacts/${id}/sheet`); return s.sheets[s.book.sheets[0].id].cells; };
    const sent = Buffer.from(await (await fetch(`${J.s.url}/api/artifacts/${id}/sheet/export?format=xlsx`)).arrayBuffer());
    await J.open(`/a/${id}`);
    await J.until(`document.querySelector(".sx-name")?.value === "A1"`, "the sheet is open");
    const top = await J.run(`document.querySelector(".sg-scroll").getBoundingClientRect().top`);
    // her file, brought in on home (or by an agent): onto this sheet
    const r = await fetch(`${J.s.url}/api/artifacts/import?${new URLSearchParams({ file: "Café bank (Mira).xlsx" })}`, { method: "POST", body: bookkeeper(sent) }).then((x) => x.json());
    assert.equal(r.id, id);
    await J.toast(/^Mira Smit’s Excel file came back: 2 cells changed, a column put in/, "a line says so");
    await J.until(`!document.querySelector(".sx-back-chip").hidden && document.querySelector(".sx-back-chip").textContent === "Mira Smit’s changes"`, "a button over the sheet");
    assert.equal(await J.run(`document.querySelector(".sg-scroll").getBoundingClientRect().top`), top, "the sheet didn't move");
    assert.equal((await cells()).C3.v, -164.2, "nothing changed by itself");

    // looked at: her figure marked, her column put in
    await J.click(`document.querySelector(".sx-back-chip")`, "her changes");
    await J.until(`document.body.classList.contains("sx-viewing") && /Mira Smit’s Excel file/.test(document.querySelector(".sx-version").textContent)`, "shown as a version is");
    // C3 picked, Take these cells: only it
    await J.click(`document.querySelector(".sx-name")`, "the name box"); await J.key("meta+a"); await J.type("C3"); await J.key("Enter");
    await J.click(`document.querySelector(".sx-take-these")`, "Take these cells");
    await J.toast(/^Took 1 cell from Mira Smit’s file/, "said, with Undo");
    await J.server(cells, (c) => c.C3.v === -146.2 && !c.E1 && c.D5.v === "Coffee", "her C3 only");
    await J.key("meta+z");
    await J.server(cells, (c) => c.C3.v === -164.2, "⌘Z: back");
    // all of it: her column too, one Undo; the button goes
    await J.click(`document.querySelector(".sx-back-chip")`, "her changes again");
    await J.until(`document.body.classList.contains("sx-viewing")`, "shown");
    await J.click(`document.querySelector(".sx-take-all")`, "Take all");
    await J.server(cells, (c) => c.C3.v === -146.2 && c.D5.v === "Coffee beans" && c.E1?.v === "VAT code" && c.E5?.v === "L", "all of it");
    await J.until(`document.querySelector(".sx-back-chip").hidden`, "nothing waits any more");
    await J.key("meta+z");
    await J.server(cells, (c) => c.C3.v === -164.2 && !c.E1, "one ⌘Z takes all of it back");

    // her file again, dropped on the sheet: no question where it goes; left, nothing taken
    await J.run(`(() => { const f = new File([new Uint8Array(${JSON.stringify([...bookkeeper(sent)])})], "Café bank (Mira).xlsx"), dt = new DataTransfer(); dt.items.add(f); const at = document.querySelector(".sg-scroll"); for (const type of ["dragenter", "dragover", "drop"]) at.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, clientX: 400, clientY: 300 })); return true; })()`);
    await J.wait(600);
    assert.equal(await J.run(`!!document.querySelector("dialog[open]")`), false, "nothing asked");
    await J.until(`!document.querySelector(".sx-back-chip").hidden`, "it waits");
    await J.click(`document.querySelector(".sx-back-chip")`, "her changes");
    await J.click(`document.querySelector(".sx-version .sx-back-leave")`, "Leave it");
    await J.toast(/^Left Mira Smit’s file\. Nothing in the sheet changed/, "said");
    await J.until(`document.querySelector(".sx-back-chip").hidden && !document.body.classList.contains("sx-viewing")`, "gone");
    assert.equal((await cells()).C3.v, -164.2);
  });
});

test("a change that could be on either of two rows is listed under Changes and left out by Take all; the file waits until it is in; a row only taken out has the button too", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const id = (await J.reimport("costs.csv", Buffer.from("Item,Amount\nMilk,50\nMilk,50\nRent,1000\nTea,77\n"), "Costs")).body.id;
    const state = async () => { const s = await J.call(`/api/artifacts/${id}/sheet`), c = s.sheets[s.book.sheets[0].id].cells; return ["2", "3", "4", "5"].map((r) => (c[`A${r}`] ? `${c[`A${r}`].v} ${c[`B${r}`].v}` : "")).join(", "); };
    const op = (at, v) => J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at, values: [[v]] }] });
    const excel = async (change) => { const sent = Buffer.from(await (await fetch(`${J.s.url}/api/artifacts/${id}/sheet/export?format=xlsx`)).arrayBuffer()), m = readXlsx(sent), b = readBack(sent); change(m.sheets[m.book.sheets[0].id].cells); return xlsx(m, { source: { id: b.source, sent: b.sent } }); };
    const back = async (buf) => { const r = await fetch(`${J.s.url}/api/artifacts/import?file=costs.xlsx`, { method: "POST", body: buf }).then((x) => x.json()); assert.equal(r.id, id); };
    // hers: sorted, one of the two Milks 55, Rent 1100; his, since: the first Milk 52
    const hers = await excel((c) => { Object.assign(c, { A2: { v: "Rent" }, B2: { v: 1100 }, A4: { v: "Milk" }, B4: { v: 55 } }); });
    await J.open(`/a/${id}`);
    await J.until(`document.querySelector(".sx-name")?.value === "A1"`, "the sheet is open");
    await op("B2", 52);
    await back(hers);
    await J.until(`!document.querySelector(".sx-back-chip").hidden`, "a button over the sheet");
    await J.click(`document.querySelector(".sx-back-chip")`, "the changes");
    await J.until(`document.querySelector(".sx-version .vb-chg-btn")?.textContent === "Changes, 1 to decide"`, "one to decide");
    await J.click(`document.querySelector(".sx-version .vb-chg-btn")`, "Changes");
    assert.match(await J.run(`document.querySelector(".sx-version .vb-chg-pop").textContent`), /not certain which row here it is, row 2 \(Milk, 52\) or row 3 \(Milk, 50\)/);
    await J.shot("back-to-decide");
    await J.click(`document.querySelector(".sx-take-all")`, "Take all");
    await J.toast(/^Took 1 cell from their file\. 1 change waits for you to decide/, "said");
    await J.until(`!document.querySelector(".sx-back-chip").hidden && !document.body.classList.contains("sx-viewing")`, "the file still waits");
    await J.server(state, (s) => s === "Milk 52, Milk 50, Rent 1100, Tea 77", "the rest is in, the Milks as they were");
    await J.click(`document.querySelector(".sx-back-chip")`, "again");
    await J.click(`document.querySelector(".sx-take-all")`, "Take all again");
    await J.toast(/^Not certain where this goes in the sheet: see Changes/, "nothing guessed");
    // put where it belongs by hand: done with
    await op("B2", 55);
    await J.open(`/a/${id}`);
    await J.until(`document.querySelector(".sx-name")?.value === "A1"`, "open again");
    await J.wait(400);
    assert.equal(await J.run(`document.querySelector(".sx-back-chip").hidden`), true, "nothing waits any more");

    // one row taken out, and nothing else
    await back(await excel((c) => { Object.assign(c, { A3: c.A4, B3: c.B4, A4: c.A5, B4: c.B5 }); delete c.A5; delete c.B5; }));
    await J.until(`!document.querySelector(".sx-back-chip").hidden`, "a button for it too");
    await J.click(`document.querySelector(".sx-back-chip")`, "the changes");
    await J.click(`document.querySelector(".sx-take-all")`, "Take all");
    await J.server(state, (s) => s === "Milk 55, Rent 1100, Tea 77, ", "the row is out");
    await J.until(`document.querySelector(".sx-back-chip").hidden`, "and it is done with");
  });
});

test("on the hosted site (no live events) her file dropped on the open sheet still says so, with the button over it", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const info = await J.call("/api/info");
    // the server answers as the hosted site does: hosted, and events that say hello and close
    await J.b.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/info*" }, { urlPattern: "*/api/events*" }] }, J.S);
    const off = J.b.on((m) => {
      if (m.method !== "Fetch.requestPaused" || m.sessionId !== J.S) return;
      const events = /\/api\/events/.test(m.params.request.url);
      const body = Buffer.from(events ? "retry: 5000\nevent: hello\ndata: {}\n\n" : JSON.stringify({ ...info, hosted: true, local: false, home: "/" })).toString("base64");
      J.b.send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: events ? "text/event-stream" : "application/json" }], body }, J.S).catch(() => {});
    });
    try {
      const sheet = await J.reimport("bank.csv", Buffer.from(CSV), "Café bank");
      const id = sheet.body.id;
      const sent = Buffer.from(await (await fetch(`${J.s.url}/api/artifacts/${id}/sheet/export?format=xlsx`)).arrayBuffer());
      await J.open(`/a/${id}`);
      await J.until(`document.querySelector(".sx-name")?.value === "A1"`, "the sheet is open");
      await J.run(`(() => { const f = new File([new Uint8Array(${JSON.stringify([...bookkeeper(sent)])})], "Café bank (Mira).xlsx"), dt = new DataTransfer(); dt.items.add(f); const at = document.querySelector(".sg-scroll"); for (const type of ["dragenter", "dragover", "drop"]) at.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, clientX: 400, clientY: 300 })); return true; })()`);
      await J.toast(/^Mira Smit’s Excel file came back: 2 cells changed, a column put in/, "a line says so");
      await J.until(`!document.querySelector(".sx-back-chip").hidden && document.querySelector(".sx-back-chip").textContent === "Mira Smit’s changes"`, "a button over the sheet");
      assert.equal((await J.toasts()).filter((t) => /came back/.test(t)).length, 1, "said once");
    } finally { off(); await J.b.send("Fetch.disable", {}, J.S); }
  });
});

test("on the hosted site her file brought in elsewhere (Your renders, an agent) shows on the open sheet within a read or two", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const info = await J.call("/api/info");
    const sheet = await J.reimport("bank.csv", Buffer.from(CSV), "Café bank");
    const id = sheet.body.id;
    let bumped = null;      // the row's time the site answers with once the file came back (site/lib/supabase/host.mjs rowTime)
    await J.b.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/info*" }, { urlPattern: "*/api/events*" }, { urlPattern: `*/api/artifacts/${id}`, requestStage: "Response" }] }, J.S);
    const off = J.b.on(async (m) => {
      if (m.method !== "Fetch.requestPaused" || m.sessionId !== J.S) return;
      const u = m.params.request.url, ok = (body, type) => J.b.send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: type }], body: Buffer.from(body).toString("base64") }, J.S).catch(() => {});
      if (/\/api\/events/.test(u)) return ok("retry: 3000\nevent: hello\ndata: {}\n\n", "text/event-stream");
      if (/\/api\/info/.test(u)) return ok(JSON.stringify({ ...info, hosted: true, local: false, home: "/" }), "application/json");
      try {
        const r = await J.b.send("Fetch.getResponseBody", { requestId: m.params.requestId }, J.S), j = JSON.parse(r.base64Encoded ? Buffer.from(r.body, "base64").toString() : r.body);
        return ok(JSON.stringify(bumped ? { ...j, updatedAt: bumped } : j), "application/json");
      } catch { J.b.send("Fetch.continueRequest", { requestId: m.params.requestId }, J.S).catch(() => {}); }
    });
    try {
      const sent = Buffer.from(await (await fetch(`${J.s.url}/api/artifacts/${id}/sheet/export?format=xlsx`)).arrayBuffer());
      await J.open(`/a/${id}`);
      await J.until(`document.querySelector(".sx-name")?.value === "A1"`, "the sheet is open");
      await J.wait(4000);
      const r = await fetch(`${J.s.url}/api/artifacts/import?${new URLSearchParams({ file: "Café bank (Mira).xlsx" })}`, { method: "POST", body: bookkeeper(sent) }).then((x) => x.json());
      assert.equal(r.id, id);
      bumped = new Date(Date.now() + 1000).toISOString();
      await J.toast(/^Mira Smit’s Excel file came back: 2 cells changed, a column put in/, "a line says so", 15000);
      await J.until(`!document.querySelector(".sx-back-chip").hidden`, "a button over the sheet");
    } finally { off(); await J.b.send("Fetch.disable", {}, J.S); }
  });
});
