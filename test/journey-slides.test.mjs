// A deck, the way through it as a person goes: type in a slide's title, delete, undo and redo, write speaker notes,
// paste words in, add a slide and take it back with Undo, comment on a slide, reply and resolve with its Undo,
// rename, every export opened again, every row of the title menu once, duplicate, Delete and back from the Trash.
// Real mouse, keys, clipboard and downloads (test/journey-kit.mjs); each step checked on the page and on the server.
// Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a deck, the whole way through as a person goes", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "slides", title: "Journey deck" });
    await J.call(`/api/artifacts/${a.id}/deck/ops`, { ops: [
      { op: "slide.add", id: "one", layout: "title", text: { title: "Garden plan", subtitle: "Spring" }, notes: "Start with the beds" },
      { op: "slide.add", id: "two", layout: "bullets", text: { title: "Costs", points: ["Seeds", "Soil"] } },
    ] });
    const deck = async () => (await J.call(`/api/artifacts/${a.id}/deck`)).deck;
    const slideText = async (file = "slide-one.html") => (await fetch(`${J.s.url}/a/${a.id}/files/project/${file}`).then((r) => r.text())).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    // a spot on the slide on the stage, as fractions of its width and height (the slide is a frame of its own)
    const onSlide = async (fx, fy) => J.run(`(() => { const r = document.querySelector(".slide-box iframe.on").getBoundingClientRect(); return [r.left + r.width * ${fx}, r.top + r.height * ${fy}]; })()`);
    await J.open(a.url);
    await J.until(`!!document.querySelector(".slide-box iframe.on.ready")`, "the first slide is on the stage");

    // type at the end of the title
    J.mark("type in the title");
    await J.clickAt(await onSlide(0.4, 0.465), { count: 2 });
    await J.wait(300);
    await J.key("End");
    await J.type(" for May");
    await J.wait(1000);
    await J.key("Escape");
    await J.server(() => slideText(), (t) => t.includes("Garden plan for May"), "typed words in the title are kept");

    // delete, undo, redo
    J.mark("delete, undo, redo");
    await J.clickAt(await onSlide(0.4, 0.465), { count: 2 });
    await J.wait(300);
    await J.key("End");
    await J.key("Backspace", { times: 4 });
    await J.wait(1000);
    await J.key("Escape");
    await J.server(() => slideText(), (t) => t.includes("Garden plan for") && !t.includes("for May"), "Backspace takes letters off");
    await J.key("meta+z");
    await J.server(() => slideText(), (t) => t.includes("for May"), "Undo brings them back");
    await J.key("meta+shift+z");
    await J.server(() => slideText(), (t) => !t.includes("for May"), "Redo takes them off again");
    await J.key("meta+z");
    await J.server(() => slideText(), (t) => t.includes("for May"), "and Undo once more");

    // speaker notes, and words pasted into them
    J.mark("notes and paste");
    await J.click(`document.querySelector(".notes [contenteditable=true], .notes textarea, [aria-label*='notes' i][contenteditable=true], textarea[aria-label*='notes' i]")`, "the speaker notes", { at: { dx: -6, dy: 10 } });
    await J.key("meta+End");
    await J.type(" today.");
    await J.clipboard({ text: " Bring gloves." });
    await J.paste();
    await J.server(async () => (await deck()).slides[0].notes, (n) => /beds today\. ?Bring gloves\./.test(n), "notes typed and pasted are kept");
    await J.key("Escape");

    // a slide added, then taken back with Undo
    J.mark("add a slide, undo");
    await J.click(`document.querySelector("#add-slide-btn")`, "Add slide");
    await J.click(`document.querySelector(".layout-pop .lp-grid button, .layout-pop .lp-grid [role=button], .layout-pop .lp-grid > *")`, "the first layout in Add slide");
    await J.server(async () => (await deck()).slides.length, (n) => n === 3, "Add slide makes a third slide");
    await J.key("Escape");
    await J.click(`document.querySelector(".strip-item")`, "the strip", { at: { dx: 20, dy: 20 } });
    await J.key("meta+z");
    await J.server(async () => (await deck()).slides.length, (n) => n === 2, "Undo takes the new slide back");

    // comment on the slide, reply, resolve and its Undo
    J.mark("comment");
    await J.click(`document.querySelector(".strip-item")`, "the first slide in the strip", { at: { dx: 20, dy: 20 } });
    const t = await J.commentFlow(a.id, async () => {
      await J.click(`document.querySelector("#comments-btn")`, "the comment button");
      await J.wait(300);
      await J.clickAt(await onSlide(0.7, 0.7));
    }, { text: "Is spring the right word?", reply: "Yes, keep it." });
    assert.ok(t.anchor && (t.anchor.slide || t.page), `the comment is on a slide (${JSON.stringify(t.anchor)})`);
    await J.key("Escape");

    J.mark("rename");
    await J.rename(a.id, "Journey deck renamed");

    // every export, opened again where it can be
    J.mark("exports");
    const rows = await J.menuRows();
    const got = await J.exportsAll(rows, async (f) => {
      if (/\.pptx$/i.test(f.name)) {
        const back = await J.reimport(f.name, f.bytes, `Back from ${f.name}`);
        assert.ok(back.status < 300, `${f.name} comes back in (${JSON.stringify(back.body).slice(0, 120)})`);
        const d = (await J.call(`/api/artifacts/${back.body.id}/deck`)).deck;
        assert.equal(d.slides.length, 2, `${f.name} brought back has both slides`);
        assert.match(d.slides[0].notes, /Bring gloves/, `${f.name} brought back has the notes`);
      }
    });
    assert.ok(got.some((n) => /\.pdf$/i.test(n)) && got.some((n) => /\.pptx$/i.test(n)), `PDF and PowerPoint among the exports (${got.join(", ")})`);

    J.mark("menu rows");
    await J.menuPass(rows, a.url);
    assert.ok((await slideText()).includes("Garden plan for May"), "after every menu row the deck still holds its words");

    J.mark("duplicate, trash");
    const copy = await J.duplicate(a.id);
    assert.equal((await J.call(`/api/artifacts/${copy.id}/deck`)).deck.slides.length, 2, "the copy holds both slides");
    await J.open(a.url);
    await J.trashAndBack(a.id, a.url);
    assert.ok((await slideText()).includes("Garden plan for May"), "back from the Trash with its words");
  });
});
