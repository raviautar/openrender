// A file dropped anywhere on a deck's page is the deck's, never Chrome's: on the bar above or beside the slide a picture
// goes on the slide in view, on a picture it takes that one's place, on the words being typed it goes on the slide
// too; a CSV is a sheet of its own (one line says so, the deck stays open), a PDF says in one line why it can't come
// in; while presenting a drop does nothing. Real Chrome drops (Input.dispatchDragEvent), so a file the page left to the
// browser would open in place of the deck. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { journey, skip } from "./journey-kit.mjs";

// a 4 x 3 picture
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAEklEQVR4nGNgYGD4z8DAwMDAAAAMAAH0OvX9AAAAAElFTkSuQmCC", "base64");

test("a file dropped on a deck's page: a picture on the slide, other files as docs and sheets take them, never Chrome opening it", { skip, timeout: 180000 }, async () => {
  const dir = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), "or-slides-drop-")));      // (Chrome reads the dropped file by this path)
  try {
    const pic = path.join(dir, "bridge.png"), pic2 = path.join(dir, "river.png"), csv = path.join(dir, "counts.csv"), pdf = path.join(dir, "minutes.pdf");
    fs.writeFileSync(pic, PNG); fs.writeFileSync(pic2, PNG);
    fs.writeFileSync(csv, "Year,Walkers\n2016,40\n2026,120\n");
    fs.writeFileSync(pdf, "%PDF-1.4\n%made-up\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n");
    await journey(async (J) => {
      const a = await J.call("/api/artifacts", { type: "slides", title: "Path talk" });
      await fetch(`${J.s.url}/api/artifacts/${a.id}/files/assets/old.png`, { method: "PUT", body: PNG, headers: { "content-type": "image/png" } });
      await J.call(`/api/artifacts/${a.id}/deck/ops`, { ops: [
        { op: "slide.add", id: "one", html: `<h2 class="t-h2">The bridge</h2><img src="../assets/old.png" alt="" style="position: absolute; left: 960px; top: 300px; width: 800px; height: 600px; object-fit: cover">` },
        { op: "slide.add", id: "two", layout: "title", text: { title: "Ten years of the path", subtitle: "For the town meeting" } },
      ] });
      const file = async (sid) => (await fetch(`${J.s.url}/api/artifacts/${a.id}/files/project/slide-${sid}.html`, { cache: "no-store" })).text();
      const pics = async (sid) => ((await file(sid)).match(/<img\b/g) || []).length;
      const renders = async () => { const r = await J.call("/api/artifacts"); return (Array.isArray(r) ? r : r.artifacts); };
      const drop = async (p, [x, y]) => { const data = { items: [], files: [p], dragOperationsMask: 1 }; for (const type of ["dragEnter", "dragOver", "drop"]) await J.b.send("Input.dispatchDragEvent", { type, x, y, data }, J.S); await J.wait(300); };
      // a point on the slide shown (1920 x 1080), where it is on the page
      const on = (x, y) => J.run(`(() => { const r = document.querySelector('.slide-box iframe.on').getBoundingClientRect(), k = r.width / 1920; return [r.left + ${x} * k, r.top + ${y} * k]; })()`);
      const stays = async (what) => { assert.equal(await J.run(`window.__stays === 1 && location.pathname`), `/a/${a.id}`, `${what}: the deck stays open`); };

      await J.open(`/a/${a.id}#slide-one`);
      await J.until(`!!document.querySelector('.slide-box iframe.on.ready') && document.querySelectorAll('.strip-item').length === 2`, "the deck drawn");
      await J.wait(500);
      await J.run(`window.__stays = 1`);
      const had = (await renders()).length;

      // 1. on the bar above: a new picture on the slide in view
      const bar = await J.run(`(() => { const r = document.querySelector("#more-btn, .topbar, header").getBoundingClientRect(); return [Math.min(innerWidth - 300, r.right + 300), r.top + r.height / 2]; })()`);
      await drop(pic, bar);
      await J.server(() => pics("one"), (n) => n === 2, "the picture on the slide in view");
      await stays("on the bar above");

      // 2. beside the slide (the grey round it): one more on it
      const beside = await J.run(`(() => { const r = document.querySelector('.slide-box iframe.on').getBoundingClientRect(); return [Math.max(r.left - 30, 5), r.top + r.height / 2]; })()`);
      await drop(pic2, beside);
      await J.server(() => pics("one"), (n) => n === 3, "a picture dropped beside the slide goes on it");
      await stays("beside the slide");

      // 3. on the old picture: it takes that one's place, its size kept
      await drop(pic, await on(1700, 850));
      await J.server(() => file("one"), (t) => !/old\.png/.test(t) && (t.match(/<img\b/g) || []).length === 3 && /left: 960px; top: 300px; width: 800px; height: 600px/.test(t), "the old picture swapped");
      await stays("on a picture");

      // 4. a CSV beside the slide: a sheet of its own, one line says so, the deck stays
      await drop(csv, beside);
      await J.toast(/counts\.csv is a sheet of its own now, in your files/, "a line says the CSV is a sheet of its own");
      await J.server(renders, (l) => l.length === had + 1 && l.some((x) => x.type === "sheet"), "the sheet made");
      await stays("a CSV");

      // 5. a PDF: one line says why, nothing made
      await J.run(`document.querySelectorAll(".toast").forEach((t) => t.remove()), 1`);
      await drop(pdf, bar);
      await J.toast(/minutes\.pdf isn't brought in: a PDF can't be read yet/, "a line says why a PDF can't come in");
      assert.equal((await renders()).length, had + 1);
      await stays("a PDF");

      // 6. on the words while they are typed (a new slide's heading waits for them; the slide's frame has the pointer):
      // the picture goes on that slide
      await J.key("ctrl+m");
      await J.until(`!!document.querySelector('.slide-box.inspect-editing') && document.querySelectorAll('.strip-item').length === 3`, "a new slide, its heading ready to type");
      await J.wait(400);
      const sid = await J.run(`location.hash.replace("#slide-", "")`);
      assert.equal(await pics(sid), 0);
      // the slide's frame says a file was let go: one line asks first, then it goes on the slide
      await J.run(`document.querySelectorAll(".toast").forEach((t) => t.remove()), 1`);
      await drop(pic, await on(1400, 800));
      await J.toast(/^Dropped on the slide: “bridge\.png”/, "a line asks before the picture goes on");
      await J.wait(600);
      assert.equal(await pics(sid), 0, "nothing on the slide before the line is clicked");
      await J.run(`[...document.querySelectorAll(".toast")].find((t) => /^Dropped on the slide/.test(t.textContent)).querySelector("button").click(), 1`);
      await J.server(() => pics(sid), (n) => n === 1, "a picture dropped on the slide while its words are typed goes on it");
      await stays("on the words being typed");
      await J.key("Escape"); await J.key("Escape");

      // a slide whose own script keeps saying files were dropped on it: one line asks, nothing goes on it or into
      // your files by itself
      const before = (await renders()).length;
      const says = `setInterval(function () { parent.postMessage({ source: "oa-board", type: "files", x: 100, y: 100, files: [new File(["a,b\\n1,2"], "made.csv", { type: "text/csv" }), new File([new Uint8Array(8)], "made.png", { type: "image/png" })] }, "*"); }, 700);`;
      await J.call(`/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", id: "says", html: `<h2 class="t-h2">Says things</h2><script>${says}</script>` }] });
      await J.until(`document.querySelectorAll('.strip-item').length === 4`, "the slide with a script in the strip");
      assert.match(await file("says"), /setInterval/, "the slide keeps its script");
      await J.run(`document.querySelectorAll(".toast").forEach((t) => t.remove()), location.hash = "#slide-says", 1`);
      await J.toast(/^Dropped on the slide: 2 files/, "a line asks about the files the slide's script said were dropped");
      await J.wait(1500);
      assert.equal(await pics("says"), 0, "the slide's script put nothing on the slide");
      assert.equal((await renders()).length, before, "the slide's script made nothing in your files");
      await J.run(`document.querySelectorAll(".toast").forEach((t) => t.remove()), location.hash = "#slide-" + ${JSON.stringify(sid)}, 1`);
      await J.until(`location.hash === "#slide-${sid}"`, "back on the new slide");

      // 7. presenting: a drop does nothing
      await J.run(`document.querySelector("#play-btn").click(), 1`);
      await J.until(`!!document.querySelector(".player")`, "presenting");
      await J.wait(600);
      const now = await file(sid), n = (await renders()).length;
      await drop(pic, await J.run(`[innerWidth / 2, innerHeight / 2]`));
      await drop(csv, await J.run(`[innerWidth / 2, innerHeight / 2]`));
      await J.wait(1200);
      assert.equal(await file(sid), now, "presenting: nothing on the slide");
      assert.equal((await renders()).length, n, "presenting: nothing made");
      assert.ok(await J.run(`!!document.querySelector(".player")`), "still presenting");
      await stays("presenting");
      await J.key("Escape");
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
