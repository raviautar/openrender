// Files dropped into an open doc, deck and whiteboard, as people's computers have them: a plain CSV from Excel (Western
// European letters, ; between the cells), a text file in UTF-16, an iPhone's HEIC that Chrome can't show, and a photo that
// is more than the hosted site takes in one request. Real Chrome drops. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { journey, skip } from "./journey-kit.mjs";
import { writePng } from "../lib/png.mjs";

test("old letters, a HEIC and a big photo dropped on a doc, a deck and a whiteboard", { skip, timeout: 240000 }, async () => {
  const dir = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), "or-files-dropped-")));      // (Chrome reads the dropped file by this path)
  try {
    const at = (name, bytes) => { const p = path.join(dir, name); fs.writeFileSync(p, bytes); return p; };
    const csv = at("preise.csv", Buffer.from('Getränk;Preis\nCafé crème;1,50\n"Tee, grün;2,00\nMüsli;3,10\n', "latin1"));
    const note = at("notiz.txt", Buffer.from("\ufeffÄpfel aus Köln\n\nりんご\n", "utf16le"));
    const heic = at("IMG_2031.heic", Buffer.concat([Buffer.from("\0\0\0\x18ftypheic\0\0\0\0mif1heic", "latin1"), Buffer.alloc(200, 7)]));
    const photo = at("harbour.png", writePng(crypto.randomBytes(1500 * 1200 * 4), 1500, 1200));      // noise: about 7 MB, nothing makes it smaller
    assert.ok(fs.statSync(photo).size > 5e6);
    await journey(async (J) => {
      const drop = async (p, [x, y]) => { const data = { items: [], files: [p], dragOperationsMask: 1 }; for (const type of ["dragEnter", "dragOver", "drop"]) await J.b.send("Input.dispatchDragEvent", { type, x, y, data }, J.S); await J.wait(300); };
      const middle = (sel) => J.run(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + Math.min(r.height / 2, 200)]; })()`);
      // the page is told it is the hosted site's: its server takes 4.5 MB at most
      const hosted = () => J.run(`(() => { const f = window.fetch; window.fetch = async (u, o) => { if (u === "/api/info") { const j = await (await f(u, o)).json(); return new Response(JSON.stringify({ ...j, hosted: true })); } if (/\\/files\\/assets\\//.test(u)) (window.sent ||= []).push((o.body.size ?? o.body.byteLength)); return f(u, o); }; return 1; })()`);
      const clear = () => J.run(`document.querySelectorAll(".toast").forEach((t) => t.remove()), 1`);
      const noHeic = async (what) => { await J.toast(/can't open HEIC pictures\. Save it as a JPEG or PNG/, `${what}: says why the HEIC doesn't go in`); await clear(); };
      const small = async (what) => { const s = await J.run(`window.sent`); assert.ok(s?.length === 1 && s[0] < 4.4 * 1048576, `${what}: ${s}`); };

      const doc = await J.call("/api/artifacts", { type: "doc", title: "Prices" });
      await J.open(`/a/${doc.id}`);
      await J.until(`!!document.querySelector('.doc-editor[contenteditable="true"]')`, "the doc open");
      await hosted();
      const words = () => J.run(`document.querySelector('.doc-editor').textContent`);
      await drop(csv, await middle('.doc-editor'));
      await J.toast(/preise\.csv: a table of 4 rows/, "the CSV is a table");
      assert.match(await words(), /Getränk[\s\S]*Café crème[\s\S]*1,50[\s\S]*"Tee, grün[\s\S]*2,00[\s\S]*Müsli/);
      await clear();
      await drop(note, await middle('.doc-editor'));
      await J.toast(/notiz\.txt: its words put in/, "the text file's words");
      assert.match(await words(), /Äpfel aus Köln[\s\S]*りんご/);
      await clear();
      await drop(photo, await middle('.doc-editor'));
      await J.until(`!!document.querySelector('.doc-editor img') && !!window.sent`, "the photo in the doc");
      await small("doc");
      await J.server(async () => (await J.call(`/api/artifacts/${doc.id}/doc/tabs/t1`)).markdown, (t) => /harbour[^)]*\.jpg/.test(t), "the photo in the doc's file, as a JPEG");
      await J.wait(500);

      const deck = await J.call("/api/artifacts", { type: "slides", title: "Harbour" });
      await J.call(`/api/artifacts/${deck.id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", html: '<h2 class="t-h2">The harbour</h2>' }] });
      const slide = async () => (await fetch(`${J.s.url}/api/artifacts/${deck.id}/files/project/slide-one.html`, { cache: "no-store" })).text();
      await J.open(`/a/${deck.id}#slide-one`);
      await J.until(`!!document.querySelector('.slide-box iframe.on.ready')`, "the deck drawn");
      await J.wait(500);
      await hosted();
      const beside = await J.run(`(() => { const r = document.querySelector('.slide-box iframe.on').getBoundingClientRect(); return [Math.max(r.left - 30, 5), r.top + r.height / 2]; })()`);
      await drop(heic, beside);
      await noHeic("deck");
      assert.doesNotMatch(await slide(), /<img/);
      await drop(photo, beside);
      await J.server(slide, (t) => /<img\b[^>]*\.jpg/.test(t), "the photo on the slide, as a JPEG");
      await small("deck");

      const board = await J.call("/api/artifacts", { type: "whiteboard", title: "Harbour ideas" });
      const items = async () => Object.values((await (await fetch(`${J.s.url}/api/artifacts/${board.id}/board`)).json()).board.items);
      await J.open(`/a/${board.id}`);
      await J.until(`!!document.querySelector(".wb-stage, #stage")`, "the board open");
      await J.wait(800);
      await hosted();
      const mid = await J.run(`[innerWidth / 2, innerHeight / 2]`);
      await drop(heic, mid);
      await noHeic("board");
      assert.equal((await items()).length, 0);
      await drop(photo, mid);
      await J.server(items, (l) => l.some((i) => i.kind === "image" && /\.jpg$/.test(i.src)), "the photo on the board, as a JPEG");
      await small("board");
      await drop(csv, mid);
      const table = (await J.server(items, (l) => l.some((i) => i.kind === "table"), "the CSV as a table")).find((i) => i.kind === "table");
      assert.deepEqual(table.rows, [["Getränk", "Preis"], ["Café crème", "1,50"], ['"Tee, grün', "2,00"], ["Müsli", "3,10"]]);
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
