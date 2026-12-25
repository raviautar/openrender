// A deck's PowerPoint come back from a colleague, dropped on the deck's page: it lands on this deck (one line says so),
// the slide in view shows her words to take or keep, Take it puts them in with one Undo, Keep mine leaves the slide as it
// is, and the line goes when nothing waits. Real Chrome drops (Input.dispatchDragEvent). Made-up words and people.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { journey, skip } from "./journey-kit.mjs";
import { pptx } from "../lib/pptx.mjs";
import { readZip, zip } from "../lib/zip.mjs";
import { openDeckBack } from "../lib/deck-back.mjs";

const text = (t, y) => ({ kind: "text", x: 128, y, w: 1600, h: 80, paras: [{ runs: [{ text: t, size: 40, color: "#152038", font: "Arial" }] }] });
// Opened and changed in PowerPoint by someone else
function edited(body, change) {
  const files = readZip(body);
  for (const f of files) { const s = f.data.toString("utf8"); const t = change(f.name, s); if (t !== s) f.data = Buffer.from(t); }
  return zip(files, { deflate: true });
}

test("a deck's PowerPoint dropped back on it: her words wait on their slides, Take it (one Undo) or Keep mine", { skip, timeout: 180000 }, async () => {
  const dir = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), "or-deck-back-")));
  try {
    await journey(async (J) => {
      const a = await J.call("/api/artifacts", { type: "slides", title: "Shed plan" });
      await J.call(`/api/artifacts/${a.id}/deck/ops`, { ops: [
        { op: "slide.add", id: "one", html: `<h2 class="t-h2">A shed for six bikes</h2><p class="t-body">Paying from month 7</p>` },
        { op: "slide.add", id: "two", html: `<h2 class="t-h2">Three risks</h2><p class="t-body">A builder is hard to find</p>` },
      ] });
      const body = pptx({ title: "Shed plan", slides: [
        { id: "one", items: [text("A shed for six bikes", 100), text("Paying from month 7", 300)] },
        { id: "two", items: [text("Three risks", 100), text("A builder is hard to find", 300)] },
      ], source: `${a.id} k1` });
      openDeckBack({ store: J.s.app.store }).sent(a.id, body, "k1");
      const back = path.join(dir, "Shed plan JN.pptx");
      fs.writeFileSync(back, edited(body, (name, s) => name.startsWith("ppt/slides/slide")
        ? s.replace("Paying from month 7", "First repayment in month 7").replace("A builder is hard to find", "We talk to one already")
        : name === "docProps/core.xml" ? s.replace(/<cp:lastModifiedBy>[^<]*<\/cp:lastModifiedBy>|<\/cp:coreProperties>/, (m) => `<cp:lastModifiedBy>Jo Nieuwland</cp:lastModifiedBy>${m.startsWith("</") ? m : ""}`) : s));
      const file = async (sid) => (await fetch(`${J.s.url}/api/artifacts/${a.id}/files/project/slide-${sid}.html`, { cache: "no-store" })).text();
      const renders = async () => { const r = await J.call("/api/artifacts"); return (Array.isArray(r) ? r : r.artifacts).length; };
      const line = () => J.run(`document.querySelector('.deck-back')?.textContent || ""`);

      await J.open(`/a/${a.id}#slide-one`);
      await J.until(`!!document.querySelector('.slide-box iframe.on.ready') && document.querySelectorAll('.strip-item').length === 2`, "the deck drawn");
      await J.wait(500);
      const had = await renders();
      const at = await J.run(`(() => { const r = document.querySelector('.slide-box iframe.on').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
      const data = { items: [], files: [back], dragOperationsMask: 1 };
      for (const type of ["dragEnter", "dragOver", "drop"]) await J.b.send("Input.dispatchDragEvent", { type, x: at[0], y: at[1], data }, J.S);

      // the line over the slide says whose words came, and nothing says it twice; no second deck; nothing on a slide changed by itself
      await J.until(`/changes this slide/.test(document.querySelector('.deck-back')?.textContent || "")`, "the line over the slide");
      assert.ok(!(await J.run(`[...document.querySelectorAll('.toast')].some((t) => /changed words/.test(t.textContent))`)), "no toast with the same words");
      assert.equal(await renders(), had, "no second deck");
      assert.match(await file("one"), /Paying from month 7/);
      await J.until(`/changes this slide/.test(document.querySelector('.deck-back')?.textContent || "")`, "the line over the slide");
      assert.match(await line(), /Jo Nieuwland's copy/);
      assert.match(await line(), /“Paying from month 7” → “First repayment in month 7”/);

      // Take it: her words in, one Undo takes them back, redo puts them in again
      await J.run(`document.querySelector('.deck-back [data-take]').click()`);
      await J.server(() => file("one"), (t) => /First repayment in month 7/.test(t) && !/Paying from/.test(t), "her words taken");
      await J.until(`[...document.querySelectorAll('.toast')].some((t) => /Took Jo Nieuwland's words/.test(t.textContent))`, "it says whose words it took");
      await J.until(`!/changes this slide/.test(document.querySelector('.deck-back')?.textContent || "")`, "the slide's line goes");
      await J.key("meta+z");
      await J.server(() => file("one"), (t) => /Paying from month 7/.test(t), "Undo takes them back");
      await J.key("meta+shift+z");
      await J.server(() => file("one"), (t) => /First repayment in month 7/.test(t), "Redo puts them in again");

      // the other slide: shown from the line, kept as it is
      await J.run(`document.querySelector('.deck-back [data-go]').click()`);
      await J.until(`location.hash === '#slide-two' && /changes this slide/.test(document.querySelector('.deck-back')?.textContent || "")`, "Show goes to the other slide");
      await J.run(`document.querySelector('.deck-back [data-leave]').click()`);
      await J.until(`!document.querySelector('.deck-back') || !document.querySelector('.deck-back').textContent.trim() || document.querySelector('.deck-back').hidden`, "nothing waits: the line goes");
      assert.match(await file("two"), /A builder is hard to find/);
      assert.deepEqual((await J.call(`/api/artifacts/${a.id}/pptx-back`)).waiting, []);
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("the same figure twice on a slide: Take it changes the one she changed; one that isn't sure stays on the line, apart, until Done", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "slides", title: "Growth plan" });
    await J.call(`/api/artifacts/${a.id}/deck/ops`, { ops: [
      { op: "slide.add", id: "one", html: `<h2 class="t-h2">Growth</h2><p class="t-body">12%</p><p class="t-body">12%</p>` },
    ] });
    const places = [];
    const body = pptx({ title: "Growth plan", slides: [{ id: "one", items: [{ ...text("Growth", 100), n: 0 }, { ...text("12%", 300), n: 1 }, { ...text("12%", 500), n: 2 }] }], source: `${a.id} k1`, places });
    openDeckBack({ store: J.s.app.store }).sent(a.id, body, "k1", places);
    let k = 0;
    const back = edited(body, (name, s) => (name === "ppt/slides/slide1.xml" ? s.replace(/<a:t>12%<\/a:t>/g, (m) => (++k === 1 ? "<a:t>15%</a:t>" : m)) : s));
    const r = await fetch(`${J.s.url}/api/artifacts/import?file=g.pptx`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: back });
    assert.equal((await r.json()).id, a.id);
    const file = async () => (await fetch(`${J.s.url}/api/artifacts/${a.id}/files/project/slide-one.html`, { cache: "no-store" })).text();
    await J.open(`/a/${a.id}#slide-one`);
    await J.until(`!!document.querySelector('.slide-box iframe.on.ready')`, "the deck drawn");
    await J.until(`/changes this slide/.test(document.querySelector('.deck-back')?.textContent || "")`, "the line over the slide");
    assert.match(await J.run(`document.querySelector('.deck-back').textContent`), /“12%” → “15%”/);
    await J.run(`document.querySelector('.deck-back [data-take]').click()`);
    await J.server(() => file(), (t) => /15%<\/p><p class="t-body">12%/.test(t), "the first 12% is 15% now, the second stays");
    await J.until(`!document.querySelector('.deck-back') || document.querySelector('.deck-back').hidden`, "nothing of it left waiting");
    assert.deepEqual((await J.call(`/api/artifacts/${a.id}/pptx-back`)).waiting, []);

    // another file of the same export, with the second 12% changed: the slide has one 12% now, where there were two, so
    // which one isn't sure: nothing is taken, it shows apart with what is here and what came, and Done takes it off
    let k2 = 0;
    const back2 = edited(body, (name, s) => (name === "ppt/slides/slide1.xml" ? s.replace(/<a:t>12%<\/a:t>/g, (m) => (++k2 === 2 ? "<a:t>18%</a:t>" : m)) : s));
    await fetch(`${J.s.url}/api/artifacts/import?file=g2.pptx`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: back2 });
    await J.until(`/18%/.test(document.querySelector('.deck-back')?.textContent || "")`, "the second file's line");
    await J.run(`document.querySelector('.deck-back [data-take]').click()`);
    await J.until(`/Not sure where, to do by hand: one of the “12%” \\(the one after “12%”\\) is “18%” there \\(it stood 2 times there, once here\\)/.test(document.querySelector('.deck-back')?.textContent || "")`, "shown apart, with what is here and what came");
    await J.until(`[...document.querySelectorAll('.toast')].some((t) => /Nothing taken: not sure where/.test(t.textContent))`, "the toast says nothing was taken");
    assert.doesNotMatch(await file(), /18%/, "nothing taken");
    assert.equal(await J.run(`!!document.querySelector('.deck-back [data-take]')`), false, "no Take it for it");
    assert.equal(await J.run(`document.querySelector('.deck-back [data-leave]').textContent`), "Done");
    await J.run(`document.querySelector('.deck-back [data-leave]').click()`);
    await J.until(`!document.querySelector('.deck-back') || document.querySelector('.deck-back').hidden`, "Done: the line goes");
  });
});

// Her speaker notes changed there wait on the slide as her words do: Take it puts them in, Undo takes them back
// (25 Dec 2026: they were lost without a word).
test("her changed speaker notes wait on their slide: Take it puts them in, Undo takes them back", { skip, timeout: 180000 }, async () => {
  const dir = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), "or-deck-back-")));
  try {
    await journey(async (J) => {
      const a = await J.call("/api/artifacts", { type: "slides", title: "Shed plan" });
      await J.call(`/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", html: `<h2 class="t-h2">A shed for six bikes</h2>`, notes: "Say what it costs." }] });
      const body = pptx({ title: "Shed plan", slides: [{ id: "one", items: [text("A shed for six bikes", 100)], notes: "Say what it costs." }], source: `${a.id} k1` });
      openDeckBack({ store: J.s.app.store }).sent(a.id, body, "k1");
      const back = path.join(dir, "Shed plan JN.pptx");
      fs.writeFileSync(back, edited(body, (name, s) => (/notesSlide1\.xml$/.test(name) ? s.replace("Say what it costs.", "Say what it costs. And that the grant pays half.") : s)));
      const notes = async () => (await J.call(`/api/artifacts/${a.id}/deck`)).deck.slides[0].notes;
      await J.open(`/a/${a.id}#slide-one`);
      await J.until(`!!document.querySelector('.slide-box iframe.on.ready')`, "the deck drawn");
      await J.wait(500);
      const at = await J.run(`(() => { const r = document.querySelector('.slide-box iframe.on').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
      for (const type of ["dragEnter", "dragOver", "drop"]) await J.b.send("Input.dispatchDragEvent", { type, x: at[0], y: at[1], data: { items: [], files: [back], dragOperationsMask: 1 } }, J.S);
      await J.until(`/the speaker notes, now “…And that the grant pays half\\.”/.test(document.querySelector('.deck-back')?.textContent || "")`, "the line says what her notes say now");
      assert.equal(await notes(), "Say what it costs.", "nothing changed by itself");
      await J.run(`document.querySelector('.deck-back [data-take]').click()`);
      await J.server(notes, (t) => t === "Say what it costs. And that the grant pays half.", "her notes taken");
      await J.until(`document.querySelector('.deck-back').hidden`, "the line goes");
      await J.until(`[...document.querySelectorAll('.toast')].some((t) => /Took Someone's speaker notes/.test(t.textContent))`, "it says what it took");
      assert.deepEqual((await J.call(`/api/artifacts/${a.id}/pptx-back`)).waiting, []);
      await J.run(`document.querySelector('.slide-box')?.focus?.(); document.activeElement?.blur?.()`);
      await J.key("meta+z");
      await J.server(notes, (t) => t === "Say what it costs.", "Undo takes them back");
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
