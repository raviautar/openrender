// Any two versions compared, the same way in on a doc, a sheet and a deck: open a version, and "Compared with" says
// the one before, Now, or another. A sheet's version marks its changed cells (their words in both on hover), rows put
// in and taken out, and says a sort as one; a deck's marks its slides new, gone, moved and changed, and on a changed
// slide says which words and boxes. In a real Chrome; needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0
// skips it too. Made-up content.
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

test("compare any two versions: a doc's choice, a sheet's marks and tips, a deck's slides and words", { skip, timeout: 180000 }, async () => {
  const real = Date.now;
  let ahead = 0;
  Date.now = () => real() + ahead;
  const later = () => { ahead += 3 * 60 * 1000; };
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-versions-compare-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const call = async (m, p, body) => { const r = await fetch(s.url + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); const j = await r.json(); assert.ok(r.ok, JSON.stringify(j)); return j; };
    // a sheet: rows, then a cell changed and a row put in, then sorted
    const sh = (await call("POST", "/api/artifacts", { type: "sheet", title: "Stock" })).id;
    const sops = (...ops) => call("POST", `/api/artifacts/${sh}/sheet/ops`, { ops, client: "page" });
    const sid = (await call("GET", `/api/artifacts/${sh}/sheet`)).book.sheets[0].id;
    const rows = [["Item", "Qty"], ["Pens", 59], ["Pads", 36], ["Ink", 4], ["Tape", 41], ["Glue", 66]];
    await sops({ op: "cells.set", sheet: sid, at: "A1", values: rows });
    later();
    await sops({ op: "cells.set", sheet: sid, at: "B3", values: [[20]] }, { op: "rows.insert", sheet: sid, at: 5 }, { op: "cells.set", sheet: sid, at: "A5", values: [["Clips", 12]] });
    later();
    await sops({ op: "cells.set", sheet: sid, at: "A2", values: [["Ink", 4], ["Clips", 12], ["Pads", 20], ["Tape", 41], ["Pens", 59], ["Glue", 66]] });
    later();
    // a deck: five slides, then one changed, one put in, one taken out, one moved
    const dk = (await call("POST", "/api/artifacts", { type: "slides", title: "Review" })).id;
    const dops = (...ops) => call("POST", `/api/artifacts/${dk}/deck/ops`, { ops, client: "page" });
    const html = (t, p) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><link rel="stylesheet" href="./theme.css"><script src="./support.js"></script></head><body class="slide"><h2 class="t-h1">${t}</h2><p class="t-body">${p}</p></body></html>`;
    await dops(...["a", "b", "c", "d", "e"].map((id) => ({ op: "slide.add", id, html: html(`Slide ${id}`, `Words on ${id}`) })));
    later();
    await dops({ op: "slide.html", slide: "b", html: html("Slide b", "Other words on b") }, { op: "slide.add", id: "n", after: "c", html: html("New one", "Fresh") }, { op: "slide.remove", slide: "d" }, { op: "slide.move", slide: "a", after: "e" });
    later();
    await dops({ op: "slide.update", slide: "c", notes: "Say it slowly" });
    later();
    // a doc: two versions
    const doc = (await call("POST", "/api/artifacts", { type: "doc", title: "Plan" })).id;
    const tab = (await call("GET", `/api/artifacts/${doc}/doc`)).tabs[0].id;
    await call("PUT", `/api/artifacts/${doc}/doc/tabs/${tab}`, { markdown: "# Plan\n\nFirst words.\n\nSecond words.\n" });
    later();
    await call("PUT", `/api/artifacts/${doc}/doc/tabs/${tab}`, { markdown: "# Plan\n\nFirst words, changed.\n\nSecond words.\n" });
    later();
    await call("PUT", `/api/artifacts/${doc}/doc/tabs/${tab}`, { markdown: "# Plan\n\nFirst words, changed.\n\nSecond words.\n\nThird.\n" });

    const { sessionId } = await b.page(1400, 900);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (expr, ms = 10000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const v = await run(expr); if (v) return v; } return run(expr); };
    const menu = async (label) => { await run(`document.querySelector("#more-btn").click()`); await until(`!![...document.querySelectorAll(".menu button")].find((e) => e.textContent.trim().startsWith(${JSON.stringify(label)}))`); await run(`[...document.querySelectorAll(".menu button")].find((e) => e.textContent.trim().startsWith(${JSON.stringify(label)})).click()`); };
    const pick = (i) => run(`(() => { const s = document.querySelector(".vb-cmp select"); s.value = s.options[${i}].value; s.dispatchEvent(new Event("change")); return [...s.options].map((o) => o.text).join(" / "); })()`);

    // The doc: the one before, Now, another.
    await b.load(sessionId, `${s.url}/a/${doc}`, { settle: 800 });
    await until(`!!document.querySelector(".doc-editor .blk")`);
    await menu("Version history");
    await until(`document.querySelectorAll(".dp-item.ver").length >= 3`);
    await run(`document.querySelectorAll(".dp-item.ver")[1].click()`);
    assert.match(await until(`document.querySelector(".doc-version-bar .v-said")?.textContent`), /since the version before/);
    assert.equal(await run(`document.querySelector(".vb-cmp > span").textContent`), "Compared with");
    assert.match(await pick(1), /^The version before \/ Now \/ /);
    assert.match(await until(`(() => { const t = document.querySelector(".v-said")?.textContent || ""; return t.includes("to Now") ? t : ""; })()`), /to Now: 1 added/);
    // Now is what is there when it is picked: someone writes while the version is open, and Now takes that in
    await pick(0);
    await until(`(document.querySelector(".v-said")?.textContent || "").includes("since the version before")`);
    later();
    await call("PUT", `/api/artifacts/${doc}/doc/tabs/${tab}`, { markdown: "# Plan\n\nFirst words, changed.\n\nSecond words.\n\nThird.\n\nFourth.\n" });
    await until(`document.querySelectorAll(".dp-item.ver").length >= 4`);
    await pick(1);
    assert.match(await until(`(() => { const t = document.querySelector(".v-said")?.textContent || ""; return /to Now|added/.test(t) && !t.includes("since") ? t : ""; })()`), /to Now: 2 added/);

    // The sheet: the middle version, against the one before: a cell changed and a row put in.
    await b.load(sessionId, `${s.url}/a/${sh}`, { settle: 800 });
    await until(`!!document.querySelector(".sx-tab")`);
    await menu("Version history");
    await until(`document.querySelectorAll(".dp-item.ver").length >= 3`);
    let t0 = Date.now();
    await run(`document.querySelectorAll(".dp-item.ver")[1].click()`);
    const said = await until(`document.querySelector(".sx-version .vb-said")?.textContent`);
    const ms = Date.now() - t0;
    assert.match(said, /^A cell changed, a row put in on “Sheet1”, from /);
    assert.ok(ms < 3000, `${ms} ms`);
    assert.ok(await run(`!!document.querySelector(".sx-tab.v-chg")`), "the tab that changed has its dot");
    // the cell's words in both, on hover: B3, found along its row
    const tip = await run(`(() => { const sc = document.querySelector(".sg-scroll"), r = document.querySelector(".sg-canvas").getBoundingClientRect(); for (let y = r.top + 30; y < r.bottom; y += 4) for (const x of [r.left + 46 + 100 + 40]) { sc.dispatchEvent(new PointerEvent("pointermove", { clientX: x, clientY: y, bubbles: true, pointerType: "mouse" })); const t = document.querySelector(".sx-errtip")?.innerText || ""; if (/36/.test(t)) return t; } return ""; })()`);
    assert.match(tip, /: 36\n.*: 20$/, tip);
    // against now: sorted, and no row marked for it
    await pick(1);
    assert.match(await until(`(() => { const t = document.querySelector(".sx-version .vb-said")?.textContent || ""; return t.includes("to Now") ? t : ""; })()`), /^Rows sorted on “Sheet1”, from .* to Now$/);
    // put back from the compare still works, one Undo takes it back (nothing new there: it is the bar's own)
    assert.ok(await run(`!!document.querySelector(".sx-putback")`));
    await run(`document.querySelector(".sx-back").click()`);
    assert.ok(await until(`!document.body.classList.contains("sx-viewing")`));

    // The deck: the newest older version against the one before.
    await b.load(sessionId, `${s.url}/a/${dk}#slide-b`, { settle: 1000 });
    await until(`!!document.querySelector(".strip-item")`);
    await menu("Version history");
    await until(`document.querySelectorAll(".vh-panel .dp-item").length >= 3`);
    t0 = Date.now();
    await run(`document.querySelectorAll(".vh-panel .dp-item")[1].click()`);
    const dsaid = await until(`document.querySelector(".vh-bar .vb-said")?.textContent`, 15000);
    assert.match(dsaid, /^Slide \d.* is new, slide \d.* is gone, slide \d has moved, slide \d has changed, from /);
    assert.match(await until(`(() => { const t = document.querySelector(".vh-bar .vb-said")?.textContent || ""; return t.includes("“") ? t : ""; })()`), /^Slide \d “[^”]+” is new, slide \d “[^”]+” is gone/, "called by their titles");
    // all of it in sight, though it is wider than what is left of its button
    await run(`document.querySelector(".vb-chg-pop").hidden && document.querySelector(".vb-chg-btn").click()`);
    const pop = await run(`(() => { const r = document.querySelector(".vb-chg-pop").getBoundingClientRect(); return [r.left, r.right, innerWidth]; })()`);
    assert.ok(pop[0] >= 11 && pop[1] <= pop[2], `in sight: ${pop}`);
    await run(`document.querySelector(".vb-chg-btn").click()`);
    const inner = `document.querySelector(".vh-frame").contentDocument`;
    const marks = await until(`(() => { const d = ${inner}; const m = [...d.querySelectorAll(".strip-item")].map((li) => li.className.match(/v-[a-z-]+/g)?.join(" ") || "-"); return m.some((x) => x !== "-") ? m.join(", ") : ""; })()`);
    assert.equal(marks, "v-changed, -, v-new, v-gap-gone, v-moved");
    assert.match(await until(`document.querySelector(".vh-bar .vb-slide")?.textContent`), /On this slide: Text “Words on b” is now “Other words on b”/);
    // against now: the select in the bar, the frame marked again
    assert.match(await pick(1), /^The version before \/ Now/);
    assert.match(await until(`(() => { const t = document.querySelector(".vh-bar .vb-said")?.textContent || ""; return t.includes("to Now") ? t : ""; })()`, 15000), /^The notes of slide \d have changed, from .* to Now$/);
    // and a slide put in meanwhile is in Now when Now is picked again
    await pick(0);
    await until(`!(document.querySelector(".vh-bar .vb-said")?.textContent || "to Now").includes("to Now")`, 15000);
    const listed = await run(`document.querySelectorAll(".vh-panel .dp-item").length`);
    later();
    await dops({ op: "slide.add", id: "z", html: html("Late one", "Put in while the version was open") });
    await until(`document.querySelectorAll(".vh-panel .dp-item").length > ${listed}`, 15000);
    await pick(1);
    assert.match(await until(`(() => { const t = document.querySelector(".vh-bar .vb-said")?.textContent || ""; return t.includes("to Now") ? t : ""; })()`, 15000), /^Slide \d.* is new, the notes of slide \d have changed, from .* to Now$/);
  } finally { Date.now = real; b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
