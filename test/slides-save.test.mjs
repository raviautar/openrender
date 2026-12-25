// Slides: nothing typed is lost, and undo takes back only your own change. The undo ops on their own
// (viewer/deck-undo.js), then the deck page (viewer/slides.js) on a fake page against a real server.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDeckOps, undoOf, normalizeDeck, emptyDeck } from "../viewer/deck-ops.js";
import { layoutHtml, rescaleSlide } from "../viewer/slide-layouts.js";

// ---------- undo ops

// A deck and its files, changed by one person and then another, each op as the server applies it.
function deckWith(ops) {
  const d = {
    deck: emptyDeck(), files: {},
    do(list, undo = false) {
      const r = applyDeckOps(d.deck, list.map((op) => (undo ? { ...op, undo: true } : op)), { read: (f) => d.files[f] ?? null });
      d.deck = r.deck;
      for (const f of r.files.remove) delete d.files[f];
      Object.assign(d.files, Object.fromEntries(r.files.write));
      return undoOf(r.results);
    },
    mine: (...list) => d.do(list, true),
    undo: (list) => d.do(list, true),
    get order() { return d.deck.slides.map((s) => s.id).join(" "); },
    slide: (id) => d.deck.slides.find((s) => s.id === id),
  };
  if (ops) d.do(ops);
  return d;
}
const abc = () => deckWith(["a", "b", "c"].map((id) => ({ op: "slide.add", id, layout: "title" })));

test("another slide size and back leaves everything where it was, to the pixel", () => {
  const html = (n) => `<!doctype html><html><head></head><body>${n.map((x) => `<p style="position: absolute; left: ${x}px; top: ${x}px; width: ${x + 7}px">w</p>`).join("")}</body></html>`;
  const all = html(Array.from({ length: 700 }, (_, i) => i));
  for (const [a, b] of [["16:9", "4:3"], ["4:3", "16:9"]]) {
    const there = rescaleSlide(all, a, b);
    assert.notEqual(there, all);
    assert.equal(rescaleSlide(there, b, a), all);
  }
});

test("undo and redo give the deck back, for every op", () => {
  for (const op of [
    { op: "slide.add", id: "x", layout: "quote", after: "a", notes: "hm" },
    { op: "slide.update", slide: "b", skip: true, transition: "push", section: "s", notes: "new" },
    { op: "slide.html", slide: "b", html: "<!doctype html><html><head></head><body><p>own</p></body></html>" },
    { op: "slide.layout", slide: "b", layout: "bullets" },
    { op: "slide.remove", slide: "a" }, { op: "slide.remove", slide: "b" }, { op: "slide.remove", slide: "c" },
    { op: "slide.move", slide: "a", index: 2 }, { op: "slide.move", slide: "c", index: 0 },
    { op: "section.add", id: "t", name: "T", slides: ["b", "c"] }, { op: "section.update", id: "s", name: "S2" }, { op: "section.remove", id: "s" },
    { op: "sections.set", sections: [{ id: "z", name: "Z" }], assign: { a: "z", b: "z" } },
    { op: "deck.update", size: "4:3", background: "#000000" },
  ]) {
    const d = abc();
    d.do([{ op: "section.add", id: "s", name: "S", slides: ["a"] }, { op: "slide.update", slide: "b", notes: "say", transition: "fade" }]);
    const deck0 = normalizeDeck(d.deck), files0 = { ...d.files };
    let back = d.mine(op);
    const deck1 = normalizeDeck(d.deck), files1 = { ...d.files };
    assert.ok(back.length, `${op.op} can be undone`);
    for (let i = 0; i < 2; i++) {
      const again = d.undo(back);
      assert.deepEqual([normalizeDeck(d.deck), d.files], [deck0, files0], `undo ${JSON.stringify(op)}`);
      back = d.undo(again);
      assert.deepEqual([normalizeDeck(d.deck), d.files], [deck1, files1], `redo ${JSON.stringify(op)}`);
    }
  }
});

test("an op that changes nothing leaves nothing to undo", () => {
  const d = abc();
  assert.deepEqual(d.mine({ op: "slide.update", slide: "a", skip: false }), []);
  assert.deepEqual(d.mine({ op: "slide.move", slide: "a", index: 0 }), []);
  assert.deepEqual(d.mine({ op: "deck.update", background: "#ffffff" }), []);
});

test("undo of Delete slide finds its place among slides an agent added, moved or removed meanwhile", () => {
  let d = abc();
  let back = d.mine({ op: "slide.remove", slide: "b" });
  d.do([{ op: "slide.add", id: "x", index: 0 }, { op: "slide.add", id: "y", index: 1 }]);
  d.undo(back);
  assert.equal(d.order, "x y a b c");
  d = abc();
  back = d.mine({ op: "slide.remove", slide: "b" });
  d.do([{ op: "slide.remove", slide: "a" }, { op: "slide.add", id: "x", index: 0 }]);
  d.undo(back);
  assert.equal(d.order, "x b c", "the one before it is gone: before the one after it");
  // Its section went meanwhile: the slide is back all the same.
  d = abc();
  d.do([{ op: "section.add", id: "s", name: "S", slides: ["b"] }]);
  back = d.mine({ op: "slide.remove", slide: "b" });
  d.do([{ op: "section.remove", id: "s" }]);
  d.undo(back);
  assert.equal(d.slide("b").section, undefined);
});

test("undo of Add slide is refused once someone wrote on the slide or in its notes", () => {
  let d = abc();
  let back = d.mine({ op: "slide.add", id: "x", layout: "title" });
  d.do([{ op: "slide.html", slide: "x", html: layoutHtml("title", { title: "The agent's" }) }]);
  assert.throws(() => d.undo(back), /changed since/);
  assert.match(d.files["slide-x.html"], /The agent's/);
  d = abc();
  back = d.mine({ op: "slide.add", id: "x", layout: "title" });
  d.do([{ op: "slide.update", slide: "x", notes: "from the agent" }]);
  assert.throws(() => d.undo(back), /changed since/);
});

test("undo of Move slide keeps the order others made: refused when they moved that slide on", () => {
  let d = abc();
  let back = d.mine({ op: "slide.move", slide: "a", index: 2 });
  d.do([{ op: "slide.move", slide: "a", index: 1 }]);
  assert.throws(() => d.undo(back), /moved since/);
  assert.equal(d.order, "b a c");
  d = abc();
  back = d.mine({ op: "slide.move", slide: "c", index: 0 });
  d.do([{ op: "slide.add", id: "x", after: "a" }]);
  d.undo(back);
  assert.equal(d.order, "a x b c");
});

test("undo of a slide's settings, the sections and the deck keeps what others set", () => {
  const d = abc();
  let back = d.mine({ op: "slide.update", slide: "a", skip: true, transition: "fade" });
  d.do([{ op: "slide.update", slide: "a", transition: "push" }]);
  d.undo(back);
  assert.deepEqual([d.slide("a").skip, d.slide("a").transition], [undefined, "push"]);

  back = d.mine({ op: "section.add", id: "s", name: "Mine", slides: ["a"] });
  d.do([{ op: "section.add", id: "t", name: "The agent's", slides: ["b"] }]);
  d.undo(back);
  assert.deepEqual(d.deck.sections, [{ id: "t", name: "The agent's" }]);
  assert.equal(d.slide("b").section, "t");

  back = d.mine({ op: "section.add", id: "s", name: "Mine", slides: ["a"] });
  d.do([{ op: "slide.update", slide: "c", section: "s" }]);
  assert.throws(() => d.undo(back), /changed since/, "a section someone put a slide in stays");
  assert.equal(d.slide("c").section, "s");

  back = d.mine({ op: "deck.update", background: "#111111" });
  d.do([{ op: "deck.update", background: "#222222" }]);
  assert.throws(() => d.undo(back), /changed since/);
  assert.equal(d.deck.background, "#222222");
});

test("slide.layout makes an empty slide again from another layout; one with words gets them in their places, and its Undo puts it back", () => {
  const d = abc();
  d.do([{ op: "slide.update", slide: "b", notes: "keep", skip: true }]);
  const back = d.mine({ op: "slide.layout", slide: "b", layout: "bullets" });
  assert.equal(d.order, "a b c");
  assert.deepEqual([d.slide("b").layout, d.slide("b").notes, d.slide("b").skip], ["bullets", "keep", true]);
  assert.equal(d.files["slide-b.html"], layoutHtml("bullets"));
  d.do([{ op: "slide.html", slide: "b", html: layoutHtml("bullets", { title: "Words" }) }]);
  assert.throws(() => d.undo(back), /not empty any more/, "the empty slide's Undo doesn't move words typed since");
  const words = d.files["slide-b.html"], quote = d.mine({ op: "slide.layout", slide: "b", layout: "quote" });
  assert.equal(d.slide("b").layout, "quote");
  assert.match(d.files["slide-b.html"], /<blockquote class="t-h2 oa-quote"[^>]*>Words<\/blockquote>/);
  d.undo(quote);
  assert.equal(d.files["slide-b.html"], words);
  assert.equal(d.slide("b").layout, "bullets");
  d.do([{ op: "slide.add", id: "own", html: "<p>Own</p>" }]);
  d.do([{ op: "slide.layout", slide: "own", layout: "title" }]);
  assert.match(d.files["slide-own.html"], /<h1 class="t-display" data-oa-placeholder="Presentation title"><\/h1>\s*<p class="t-lead"[^>]*>Own<\/p>/);
});

// ---------- the page, against a real server

import { after } from "node:test";
import { startServer } from "./helpers.mjs";
import { openDeck, until, sleep } from "./deck-page.mjs";

let S = null;
after(async () => { await sleep(200); await S?.stop(); });   // reads under way end first
async function deck(ops = [{ op: "slide.add", id: "a", layout: "title" }, { op: "slide.add", id: "b", layout: "title" }, { op: "slide.add", id: "c", layout: "title" }], opts) {
  S ||= await startServer({ watch: false, browser: null });
  const { id } = await (await fetch(`${S.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify({ type: "slides", title: "T" }) })).json();
  if (ops.length) await fetch(`${S.url}/api/artifacts/${id}/deck/ops`, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify({ ops }) });
  const p = await openDeck(S.url, id, opts);
  p.id = id;
  return p;
}
const done = (p) => { p.closed = true; };

test("words typed on a slide are saved when it is left", async () => {
  const p = await deck();
  const f = await p.type([0], "Hello there");
  p.in(() => f.blur());
  await until(async () => /Hello there/.test(await p.file("slide-a.html")), "the words on the server");
  done(p);
});

const layoutCard = (p, id) => until(() => !p.$("#layout-bar").hidden && p.$(`#layout-bar [data-layout="${id}"]`), "the layouts");
const menuItem = async (p, label) => { const b = p.all(".menu button").find((x) => x.textContent.includes(label)); assert.ok(b, `the menu has ${label}`); p.click(b); };
async function slideMenu(p, n, label) {
  p.click(p.all(".strip-item .strip-more")[n]);
  await menuItem(p, label);
}
const onServer = (p, file, re) => until(async () => re.test((await p.file(file)) || ""), `${re} in ${file}`);

test("another layout clicked while typing: the words are saved, the slide is not made again, and the layouts go when typing starts", async () => {
  const p = await deck();
  const card = await layoutCard(p, "bullets");
  await p.type([0], "My title");
  assert.equal(p.$("#layout-bar").hidden, true, "the layouts go as soon as there are words");
  p.click(card);
  await onServer(p, "slide-a.html", /My title/);
  await until(() => p.toasts().some((t) => /Couldn't change the layout/.test(t)), "it says so");
  assert.match(await p.file("slide-a.html"), /My title/);
  assert.equal((await p.server()).slides[0].layout, "title");
  assert.equal(p.$("#layout-bar").hidden, true);
  p.undo();
  await until(async () => !/My title/.test(await p.file("slide-a.html")), "undo takes back the words");
  p.redo();
  await onServer(p, "slide-a.html", /My title/);
  done(p);
});

test("another layout for a slide an agent filled in a moment ago is refused, and its words stay", async () => {
  const p = await deck();
  const card = await layoutCard(p, "bullets");
  await fetch(`${S.url}/api/artifacts/${p.id}/deck/ops`, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify({ ops: [{ op: "slide.html", slide: "a", html: layoutHtml("title", { title: "From the agent" }) }] }) });
  p.click(card);
  await until(() => p.toasts().some((t) => /Couldn't change the layout/.test(t)));
  assert.match(await p.file("slide-a.html"), /From the agent/);
  await until(() => p.$("#layout-bar").hidden, "the layouts go");
  done(p);
});

test("another layout on an empty slide works, and its undo gives the first one back", async () => {
  const p = await deck();
  p.in(() => p.deck.onChange("project/deck.json", {}));
  p.click(await layoutCard(p, "bullets"));
  await onServer(p, "slide-a.html", /oa-bullet/);
  await p.undo();
  assert.equal(await p.file("slide-a.html"), layoutHtml("title"));
  assert.equal((await p.server()).slides[0].layout, "title");
  done(p);
});

test("speaker notes typed just before the page closes are saved, under the slide and in the grid", async () => {
  let p = await deck();
  p.write(p.$("#slide-notes textarea"), "Say this");
  p.leave();
  await until(async () => (await p.server()).slides[0].notes === "Say this", "the notes on the server");
  p = await deck();
  p.in(() => p.deck.viewItems().find((x) => x.label === "Grid").onSelect());
  p.write(p.all(".grid-notes")[1], "In the grid");
  p.leave();
  await until(async () => (await p.server()).slides[1].notes === "In the grid", "the grid's notes on the server");
});

test("what Turn into reads has the speaker notes just typed", async () => {
  const p = await deck();
  p.write(p.$("#slide-notes textarea"), "Say that");
  assert.equal(await p.in(() => p.deck.settled()), true);
  assert.equal((await p.server()).slides[0].notes, "Say that");
  done(p);
});

test("a section's name typed in the grid when the page closes is saved", async () => {
  const p = await deck();
  p.in(() => p.deck.viewItems().find((x) => x.label === "Grid").onSelect());
  p.write(p.$(".sec-name"), "Opening");
  p.leave();
  await until(async () => (await p.server()).sections[0]?.name === "Opening");
  assert.deepEqual((await p.server()).slides.map((s) => s.section), Array(3).fill((await p.server()).sections[0].id));
});

test("notes being typed stay through another person's change, another slide, undo and delete", async () => {
  const p = await deck();
  const ta = p.$("#slide-notes textarea");
  p.write(ta, "Half a sen");
  await p.agent([{ op: "slide.update", slide: "c", skip: true }]);
  await until(() => p.slides[2].skip, "the agent's change");
  assert.equal(ta.value, "Half a sen");
  assert.equal(p.slides[0].notes, "Half a sen");
  p.write(ta, "Half a sentence");
  p.in(() => ta.blur = () => {});       // the field is not left: the slide changes under it
  p.key("ArrowDown");
  assert.equal(ta.value, "", "the next slide's own notes");
  await until(async () => (await p.server()).slides[0].notes === "Half a sentence");
  p.write(ta, "For b");
  await slideMenu(p, 2, "Delete slide");
  await until(async () => (await p.server()).slides.length === 2);
  assert.equal((await p.server()).slides[1].notes, "For b");
  done(p);
});

test("notes typed on a slide that is deleted at once come back with it", async () => {
  const p = await deck();
  p.write(p.$("#slide-notes textarea"), "Remember");
  await slideMenu(p, 0, "Delete slide");
  await p.undo();
  assert.deepEqual([p.order, p.cur.id], ["a b c", "a"]);
  assert.equal((await p.server()).slides[0].notes, "Remember");
  done(p);
});

test("undo right after Delete, Add and a new layout takes back that one, and quick presses each take one", async () => {
  const p = await deck();
  await slideMenu(p, 1, "Skip slide");
  await slideMenu(p, 0, "Delete slide");
  await p.undo();
  assert.equal(p.order, "a b c");
  assert.equal(p.slides[1].skip, true, "the step before it stays");
  p.key("m", { ctrlKey: true, code: "KeyM" });
  p.key("z", { metaKey: true });
  await p.undo();
  assert.equal(p.order, "a b c");
  assert.equal((await p.server()).slides[1].skip, undefined, "Add and Skip are undone");
  p.key("z", { metaKey: true, shiftKey: true });
  await p.redo();
  assert.equal(p.slides.length, 4);
  assert.equal(p.slides[2].skip, true);
  done(p);
});

test("undo while a slide's words are being written takes back the words", async () => {
  const p = await deck();
  await slideMenu(p, 1, "Skip slide");
  let open;
  const gate = new Promise((r) => { open = r; });
  const f = await p.type([0], "Words on their way");
  p.net = (r) => (r.method === "POST" && /slide\.html/.test(r.body) ? gate : "up");
  p.in(() => f.blur());
  await until(() => p.post().some((r) => /Words on their way/.test(r.body)));
  const undone = p.undo();
  open();
  await undone;
  assert.equal(await p.file("slide-a.html"), layoutHtml("title"));
  assert.equal((await p.server()).slides[1].skip, true);
  done(p);
});

test("a slide that goes by his own Undo isn't said to be deleted somewhere else; one an agent deletes is, also after he had deleted it and brought it back", async () => {
  const p = await deck(), said = () => p.toasts().filter((t) => /was deleted somewhere else/.test(t));
  p.key("m", { ctrlKey: true, code: "KeyM" });
  await until(() => p.slides.length === 4);
  const mine = p.cur.id;
  await p.undo();
  await until(() => p.slides.length === 3);
  assert.deepEqual(said(), []);
  await p.redo();
  await until(() => p.slides.length === 4 && p.cur.id === mine);
  await p.agent([{ op: "slide.remove", slide: mine }]);
  await until(() => said().length === 1, "said when an agent deletes it");
  done(p);
});

test("undo keeps what an agent did: its words on a slide you added, its order", async () => {
  const p = await deck();
  p.key("m", { ctrlKey: true, code: "KeyM" });
  await until(() => p.slides.length === 4);
  const mine = p.cur;
  await p.agent([{ op: "slide.html", slide: mine.id, html: layoutHtml("title-body", { title: "The agent's" }) }]);
  await p.undo();
  assert.ok(p.toasts().some((t) => /Can't undo that: it was changed since/.test(t)), p.toasts().join());
  assert.match(await p.file(mine.file), /The agent's/);
  await slideMenu(p, 0, "Delete slide");
  await until(() => p.slides.length === 3);
  await p.agent([{ op: "slide.add", id: "x", index: 0 }, { op: "slide.move", slide: "c", index: 1 }]);
  await p.undo();
  assert.equal(p.order, `a x c ${mine.id} b`, "first again, the others as the agent left them");
  done(p);
});

test("a slide that can't be read is not copied, duplicated or deleted, and nothing empty is kept for later", async () => {
  const p = await deck([{ op: "slide.add", id: "a", html: "<p>Real words</p>" }, { op: "slide.add", id: "b", layout: "title" }]);
  await p.frame();
  p.net = (r) => (r.method === "GET" && /slide-a\.html(\?|$)/.test(r.url) ? "broken" : "up");
  p.in(() => p.deck.onChange("project/slide-a.html", { files: ["project/slide-a.html"] }));
  await slideMenu(p, 0, "Duplicate slide");
  await until(() => p.toasts().some((t) => /Couldn't duplicate the slide: the slide can't be read right now/.test(t)));
  await slideMenu(p, 0, "Delete slide");
  await until(() => p.toasts().some((t) => /Couldn't delete the slide/.test(t)));
  assert.equal((await p.server()).slides.length, 2);
  p.net = "up";
  await slideMenu(p, 0, "Duplicate slide");
  await until(() => p.slides.length === 3);
  assert.match(await p.file(p.slides[1].file), /Real words/);
  await slideMenu(p, 0, "Delete slide");
  await p.undo();
  assert.ok(p.order.startsWith("a "));
  assert.match(await p.file("slide-a.html"), /Real words/);
  done(p);
});

test("signed out, the sign-in page is never taken for a slide: nothing is copied from it", async () => {
  const p = await deck([{ op: "slide.add", id: "a", html: "<p>Real words</p>" }]);
  await p.frame();
  const was = globalThis.fetch;
  globalThis.fetch = async (u, o) => {
    if (!/slide-a\.html/.test(String(u))) return was(u, o);
    const r = new Response("<h1>Hey there</h1><p>Sign in</p>");
    return Object.defineProperties(r, { redirected: { value: true }, url: { value: "http://site.test/signin?next=x" } });
  };
  try {
    await slideMenu(p, 0, "Duplicate slide");
    await until(() => p.toasts().some((t) => /Couldn't duplicate the slide: You're signed out\. Sign in again/.test(t)));
    assert.equal((await p.server()).slides.length, 1);
  } finally { globalThis.fetch = was; }
  done(p);
});
test("a slide whose file is gone can still be deleted", async () => {
  const p = await deck();
  const fs = await import("node:fs"), path = await import("node:path");
  fs.unlinkSync(path.join(S.dataDir, "artifacts", p.id, "project", "slide-a.html"));
  await slideMenu(p, 0, "Delete slide");
  await until(() => p.order === "b c");
  done(p);
});

// ---------- the server can't be reached, hangs or breaks

for (const net of ["down", "broken", "hang"]) {
  test(`words typed while the server is ${net === "hang" ? "hung" : net} stay, can be added to and undone, and are saved when it is back`, async () => {
    const p = await deck();
    const f = await p.type([0], "First words");
    p.net = net;
    p.in(() => f.blur());
    await until(() => p.post().length, "a try");
    const g = await p.type([1], "Second words");
    p.in(() => g.blur());
    await until(() => p.deck.history.canUndo, "undo works meanwhile", 12000);
    assert.equal(f.shown([0]), "First words", "the slide still shows them");
    assert.equal(g.loads, 1);
    p.net = "up";
    p.fire("online");
    if (net === "hang") { p.leave(); } 
    await onServer(p, "slide-a.html", /First words[\s\S]*Second words/);
    assert.equal((await p.server()).slides.length, 3, "nothing doubled");
    done(p);
  });
}

test("slides added, deleted and moved while the server is away show at once, and are there once when it is back", async () => {
  const p = await deck();
  await p.frame();
  await sleep(200);          // the slides beside it are read too
  p.net = "down";
  await slideMenu(p, 0, "Delete slide");
  await until(() => p.order === "b c", "the deleted slide goes");
  p.key("m", { ctrlKey: true, code: "KeyM" });
  await until(() => p.slides.length === 3, "the added slide is there");
  const added = p.slides.find((s) => !["b", "c"].includes(s.id));
  assert.equal(p.$(".slide-box").classList.contains("unsent"), true, "its file isn't there yet, and the slide says so");
  const at = p.slides.findIndex((s) => s.id === "c");
  await slideMenu(p, at, "Move");
  await menuItem(p, "Move up");
  await until(() => p.slides[at - 1]?.id === "c", "the moved slide is one up");
  const order = p.order;
  assert.equal((await p.server()).slides.map((s) => s.id).join(" "), "a b c", "nothing is there yet");
  p.net = "up";
  p.fire("online");
  await until(async () => (await p.server()).slides.map((s) => s.id).join(" ") === order, "all three are saved");
  await until(() => !p.$(".slide-box").classList.contains("unsent"));
  assert.equal(p.order, order);
  assert.ok(await p.file(added.file));
  done(p);
});

test("a slide deleted while the server is away comes back with its words on Undo, and nothing is lost there", async () => {
  const p = await deck([{ op: "slide.add", id: "a", html: "<p>Real words</p>" }, { op: "slide.add", id: "b", layout: "title" }]);
  await p.frame();
  await sleep(100);
  p.net = "down";
  await slideMenu(p, 0, "Delete slide");
  await until(() => p.order === "b");
  p.undo();
  await until(() => p.order === "a b", "it is back before the server is");
  p.net = "up";
  p.fire("online");
  await onServer(p, "slide-a.html", /Real words/);
  await until(async () => (await p.server()).slides.map((s) => s.id).join(" ") === "a b");
  done(p);
});

test("a change made while the server is away that it then refuses: the page says so and shows the deck as it is", async () => {
  const p = await deck();
  p.in(() => p.deck.editorApi && p.key("End"));
  await sleep(300);
  p.net = "down";
  await slideMenu(p, 2, "Delete slide");
  await until(() => p.order === "a b");
  await fetch(`${S.url}/api/artifacts/${p.id}/deck/ops`, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify({ ops: [{ op: "slide.remove", slide: "c" }, { op: "slide.add", id: "d", layout: "title" }] }) });
  p.net = "up";
  p.fire("online");
  await until(() => p.order === "a b d");
  done(p);
});

test("typed, then the page closed while the server is away: the next visit saves it", async () => {
  const p = await deck();
  const f = await p.type([0], "First words");
  p.net = "down";
  p.in(() => f.blur());
  await until(() => p.deck.history.canUndo);
  await p.type([1], "Still typing");
  p.write(p.$("#slide-notes textarea"), "And notes");
  p.leave();
  assert.equal(await p.file("slide-a.html"), layoutHtml("title"));
  const q = await openDeck(S.url, p.id, { storage: p.storage });
  q.id = p.id;
  await onServer(q, "slide-a.html", /First words[\s\S]*Still typing/);
  assert.equal(q.slides[0].notes, "And notes");
  assert.equal(q.slides.length, 3);
  assert.ok(q.toasts().some((t) => /Saved what was left/.test(t)));
  done(q);
});

test("closed while typing a second text and the first is still being written: both are saved", async () => {
  const p = await deck();
  const f = await p.type([0], "First words");
  p.net = (r) => (r.method === "POST" ? "hang" : "up");
  p.in(() => f.blur());
  await until(() => p.post().length);
  await p.type([1], "Second words");
  p.net = "up";
  p.leave();
  await onServer(p, "slide-a.html", /First words[\s\S]*Second words/);
});

test("closed while typing again in the same text and its first words are still being written: the newest are saved", async () => {
  const p = await deck();
  const f = await p.type([0], "First words");
  p.net = (r) => (r.method === "POST" ? "hang" : "up");
  p.in(() => f.blur());
  await until(() => p.post().length);
  await p.type([0], "First words, and more");
  p.net = "up";
  p.leave();
  await onServer(p, "slide-a.html", /First words, and more/);
});

test("closed while typing on in the notes and the first words are still being written: all of them are saved", async () => {
  const p = await deck();
  p.net = (r) => (r.method === "POST" ? "hang" : "up");
  p.write(p.$("#slide-notes textarea"), "Thank the team");
  await until(() => p.post().length);
  p.write(p.$("#slide-notes textarea"), "Thank the team, then the budget");
  p.net = "up";
  p.leave();
  await until(async () => (await p.server()).slides[0].notes === "Thank the team, then the budget", "the notes on the server", 4000);
});

test("closed right after someone else's notes came between: theirs and yours are both there", async () => {
  const p = await deck([{ op: "slide.add", id: "a", layout: "title", notes: "Say hello\nThe budget" }]);
  await p.agent([{ op: "slide.update", slide: "a", notes: "Say hello\nThe budget\nQuestions" }]);
  p.net = (r) => (r.method === "GET" ? "hang" : "up");
  p.write(p.$("#slide-notes textarea"), "Say hello to Ada\nThe budget");
  await until(() => p.post().length);
  await sleep(150);
  p.leave();
  await until(async () => (await p.server()).slides[0].notes === "Say hello to Ada\nThe budget\nQuestions", "both on the server", 4000);
});

test("an agent rewrote the slide while your words could not reach the server: yours go on a slide after it", async () => {
  const p = await deck();
  const f = await p.type([0], "Mine");
  p.net = "down";
  p.in(() => f.blur());
  await until(() => p.deck.history.canUndo);
  await fetch(`${S.url}/api/artifacts/${p.id}/deck/ops`, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify({ ops: [{ op: "slide.html", slide: "a", html: layoutHtml("title", { title: "The agent's" }) }] }) });
  p.net = "up";
  p.fire("online");
  await until(() => p.slides.length === 4);
  assert.match(await p.file("slide-a.html"), /The agent's/);
  assert.match(await p.file(p.slides[1].file), /Mine/);
  done(p);
});

test("an agent rewrote the slide, the save of your words is refused and the connection goes right then: the words are not dropped", async () => {
  const p = await deck();
  let go;
  const slow = new Promise((r) => { go = r; });
  p.net = (r) => (r.method === "POST" ? slow : "up");
  const f = await p.type([0], "Mine");
  p.in(() => f.blur());
  await until(() => p.deck.history.canUndo);          // (no answer for a while: the page goes on)
  await p.agent([{ op: "slide.html", slide: "a", html: "<h1>Theirs</h1>" }]);
  await slideMenu(p, 1, "Duplicate");
  p.net = "down";
  go();
  await until(() => p.toasts().some((t) => /can't be reached/.test(t)), "away");
  await sleep(100);
  p.net = "up";
  p.fire("online");
  await until(async () => { for (const s of p.slides) if (/Mine/.test((await p.file(s.file)) || "")) return true; }, "the words, on a slide", 8000);
  done(p);
});

test("someone deletes the slide you are typing on: the words are on a new slide, and undo of an edit on a deleted slide makes none", async () => {
  const p = await deck();
  const gone = (slide) => fetch(`${S.url}/api/artifacts/${p.id}/deck/ops`, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify({ ops: [{ op: "slide.remove", slide }] }) });
  const f = await p.type([0], "My long sentence");
  await gone("a");                  // the page hasn't heard
  p.in(() => f.blur());
  await until(() => p.toasts().some((t) => /was deleted meanwhile\. Your words are on a new slide/.test(t)));
  assert.equal(p.slides.length, 3);
  assert.match(await p.file(p.slides.find((s) => !["b", "c"].includes(s.id)).file), /My long sentence/);
  assert.ok(!p.toasts().some((t) => /try again/i.test(t)), p.toasts().join());
  // Undo of words on a slide that is gone by now.
  p.in(() => p.deck.commentHost().go("b"));
  const g = await p.type([0], "On b");
  p.in(() => g.blur());
  await onServer(p, "slide-b.html", /On b/);
  await gone("b");
  p.undo();
  await until(() => p.toasts().some((t) => /That slide was deleted/.test(t)));
  await sleep(200);
  assert.equal((await (await fetch(`${S.url}/api/artifacts/${p.id}/deck`)).json()).deck.slides.length, 2);
  done(p);
});

test("a delete whose answer is lost is done once, and can be undone with its words", async () => {
  const p = await deck([{ op: "slide.add", id: "a", html: "<p>Real words</p>" }, { op: "slide.add", id: "b", layout: "title" }]);
  let n = 0;
  p.net = (r) => (r.method === "POST" && !n++ ? "lost" : "up");
  await slideMenu(p, 0, "Delete slide");
  await until(() => p.order === "b");
  p.undo();
  await until(() => p.order === "a b");
  await onServer(p, "slide-a.html", /Real words/);
  done(p);
});

test("an agent's change to the slide being typed on waits for the words, and both are there", async () => {
  const p = await deck();
  const f = await p.type([0], "Typing on");
  const loads = f.loads;
  const now = await p.file("slide-a.html");
  await p.agent([{ op: "slide.html", slide: "a", html: now.replace("</body>", "<p>Agent</p>\n</body>") }]);
  p.in(() => p.deck.refresh());
  await sleep(300);
  assert.equal(f.loads, loads, "the frame with the words is not loaded again");
  p.in(() => f.blur());
  await onServer(p, "slide-a.html", /Typing on[\s\S]*Agent/);
  await until(() => f.loads > loads && /Agent/.test(f.text) && /Typing on/.test(f.text), "then it is");
  done(p);
});

test("a slide left for one far away while typing: its words are written", async () => {
  const p = await deck(["a", "b", "c", "d", "e"].map((id) => ({ op: "slide.add", id, layout: "title" })));
  await p.type([0], "Left behind");
  p.in(() => p.deck.commentHost().go("e"));
  await onServer(p, "slide-a.html", /Left behind/);
  done(p);
});

test("a deck that can't be read stays as it is, and is read again", async () => {
  const p = await deck();
  p.net = (r) => (r.method === "GET" ? "broken" : "up");
  await p.in(() => p.deck.refresh());
  assert.equal(p.order, "a b c");
  done(p);
});

test("words typed in an element name the ones around it in the layers too, and an undo names them back", async () => {
  const p = await deck([{ op: "slide.add", id: "a", html: "<section><div><h1>Old name</h1><p>Two</p></div></section>" }]);
  const named = async () => { const [s] = await p.in(() => p.deck.editorApi.inside.layers("slide-a.html")); return [s.words, s.kids[0].words, s.kids[0].kids[0].words]; };
  const f = await p.type([0, 0, 0], "New name");
  p.in(() => f.blur());
  await until(async () => /New name/.test(await p.file("slide-a.html")), "saved");
  await until(async () => (await named())[0] === "New name Two", "the section's words");
  assert.deepEqual(await named(), ["New name Two", "New name Two", "New name"]);
  p.undo();
  await until(async () => (await named()).join() === "Old name Two,Old name Two,Old name", "named back");
  done(p);
});

test("with single-key shortcuts off, Shift+0 and Shift+2 leave a deck's zoom alone", async () => {
  const p = await deck();
  const z = () => p.deck.commentHost().z();
  p.in(() => p.storage.setItem("oa-single-keys", "off"));
  p.key("0", { metaKey: true });
  const fit = z();
  assert.notEqual(fit, 1);
  p.key(")", { shiftKey: true, code: "Digit0" });
  assert.equal(z(), fit);
  p.key("@", { shiftKey: true, code: "Digit2" });
  assert.equal(z(), fit);
  p.in(() => p.storage.setItem("oa-single-keys", "on"));
  p.key(")", { shiftKey: true, code: "Digit0" });
  assert.equal(z(), 1);
  done(p);
});

test("keys of a word being composed are the keyboard's: a section's name is not ended, no shortcut runs", async () => {
  const p = await deck();
  p.in(() => p.deck.viewItems().find((x) => x.label === "Grid").onSelect());
  const name = p.$(".sec-name");
  p.write(name, "ほん");
  p.in(() => name.dispatchEvent({ type: "keydown", bubbles: true, key: "Enter", isComposing: true, preventDefault() {}, stopPropagation() {} }));
  p.in(() => name.dispatchEvent({ type: "keydown", bubbles: true, key: "Enter", keyCode: 229, preventDefault() {}, stopPropagation() {} }));
  assert.equal(p.document.activeElement, name);
  p.in(() => name.dispatchEvent({ type: "keydown", bubbles: true, key: "Enter", keyCode: 13, preventDefault() {}, stopPropagation() {} }));
  assert.notEqual(p.document.activeElement, name);
  p.key("ArrowDown", { isComposing: true });
  assert.equal(p.cur.id, "a");
  p.key("ArrowDown");
  assert.equal(p.cur.id, "b");
  done(p);
});

test("Play shows the words typed just before it", async () => {
  const p = await deck();
  await p.type([0], "Typed just now");
  p.in(() => p.deck.present({ mode: "window" }));
  const shown = () => p.all(".player iframe").map((f) => f.contentWindow).find((w) => /slide-a/.test(w.src || ""));
  await until(() => shown()?.text);
  assert.match(shown().text, /Typed just now/);
  p.key("Escape");
  assert.equal(p.$(".player"), null);
  done(p);
});

test("a show of slides nobody wrote on is said to be blank once it is over, and no other", async () => {
  for (const wrote of [false, true]) {
    const p = await deck();
    if (wrote) await p.agent([{ op: "slide.html", slide: "b", html: layoutHtml("title", { title: "Words" }) }]);
    p.in(() => p.deck.present({ mode: "window" }));
    await until(() => p.$(".player iframe"));
    p.key("Escape");
    await (wrote ? sleep(300) : until(() => p.toasts().length));
    assert.equal(p.toasts().some((t) => /These slides are still blank/.test(t)), !wrote);
    done(p);
  }
});

test("a picture goes in the empty place that was selected, or next to it when someone filled that place meanwhile", async () => {
  for (const filled of [false, true]) {
    const p = await deck([{ op: "slide.add", id: "a", layout: "image-caption" }]);
    await p.frame();
    await p.in(() => p.deck.editorApi.inside.select("slide-a.html", [0]));
    let open;
    const gate = new Promise((r) => { open = r; });
    p.net = (r) => (r.method === "PUT" ? gate : "up");
    const file = new File(["x"], "a.mp4", { type: "video/mp4" });
    p.in(() => p.document.dispatchEvent({ type: "paste", target: p.document.body, clipboardData: { files: [file], getData: () => "" }, preventDefault() {}, stopImmediatePropagation() {} }));
    await until(() => p.requests.some((r) => r.method === "PUT"));
    if (filled) await p.agent([{ op: "slide.html", slide: "a", html: layoutHtml("title", { title: "Agent" }) }]);
    open();
    await onServer(p, "slide-a.html", /<video/);
    const text = await p.file("slide-a.html");
    if (filled) assert.match(text, /Agent[\s\S]*<video/); else assert.doesNotMatch(text, /data-oa-image/);
    done(p);
  }
});

test("words that could not reach the server go on the slide next to what an agent wrote elsewhere on it", async () => {
  const p = await deck();
  const f = await p.type([0], "My title");
  p.net = "down";
  p.in(() => f.blur());
  await until(() => p.deck.history.canUndo);
  const now = await p.file("slide-a.html");
  await fetch(`${S.url}/api/artifacts/${p.id}/deck/ops`, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify({ ops: [{ op: "slide.html", slide: "a", html: now.replace("</body>", "<p>Agent</p>\n</body>") }] }) });
  p.net = "up";
  p.fire("online");
  await onServer(p, "slide-a.html", /My title[\s\S]*Agent/);
  assert.equal((await p.server()).slides.length, 3);
  done(p);
});

test("words of an earlier visit that an agent wrote over come back once, on one slide after it", async () => {
  const p = await deck();
  await p.frame();
  await p.in(() => p.deck.editorApi.inside.select("slide-a.html", [0]));   // the slide is read before the server goes
  p.net = "down";
  for (const [path, words] of [[0, "One"], [1, "Two"]]) {
    const f = await p.type([path], words);
    p.in(() => f.blur());
    await until(() => p.deck.editorApi.inside.state.busy === 0 && !p.deck.editorApi.inside.state.editing);
  }
  p.leave();
  await fetch(`${S.url}/api/artifacts/${p.id}/deck/ops`, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify({ ops: [{ op: "slide.html", slide: "a", html: layoutHtml("title", { title: "Agent" }) }] }) });
  const q = await openDeck(S.url, p.id, { storage: p.storage });
  await until(() => q.slides.length === 4);
  await sleep(100);
  assert.equal(q.slides.length, 4);
  assert.match(await q.file("slide-a.html"), /Agent/);
  assert.match(await q.file(q.slides[1].file), /One[\s\S]*Two/);
  done(q);
});

test("undo.removed writes only a slide's own file: no path, no other file, no bad id", async () => {
  const { startServer } = await import("./helpers.mjs");
  const s = await startServer({ watch: false });
  try {
    const post = (u, b) => fetch(s.url + u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
    const a = await (await post("/api/artifacts", { type: "slides", title: "T" })).json();
    for (const slide of [{ id: "x1", file: "../../evil.html" }, { id: "x1", file: "deck.json" }, { id: "x1", file: "theme.css" }, { id: "../x", file: "a.html" }, { id: "x1" }, null]) {
      const r = await post(`/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "undo.removed", slide, html: "<p>x</p>" }] });
      assert.equal(r.status, 400, JSON.stringify(slide));
    }
    const { default: fs } = await import("node:fs");
    assert.deepEqual(fs.readdirSync(s.dataDir, { recursive: true }).filter((f) => /evil/.test(f)), []);
    assert.equal((await post(`/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "undo.removed", slide: { id: "x1", file: "slide-x1.html" }, html: "<p>x</p>" }] })).status, 200);
  } finally { await s.stop(); }
});

test("undo of a change on another slide shows that slide, then takes it back; Move to… takes a slide far by its number", async () => {
  const p = await deck();
  const f = await p.type([0], "Words on the first");
  p.in(() => f.blur());
  await onServer(p, "slide-a.html", /Words on the first/);
  await until(() => p.deck.history.canUndo, "the typing to undo");
  p.click(p.all(".strip-item .thumb")[2]);
  await until(() => p.cur.id === "c", "on the third slide");
  await p.undo();
  assert.equal(p.cur.id, "a", "the slide the undo changes comes up");
  await until(async () => !/Words on the first/.test(await p.file("slide-a.html")), "the words taken back");
  // moved far with Move to… and a number, then the deck looked at elsewhere: undo shows the slide going back
  p.click(p.all(".strip-item .strip-more")[2]);
  await menuItem(p, "Move");
  await menuItem(p, "Move to…");
  const d = await until(() => p.$("dialog.oa-dialog"), "it asks where to");
  d.querySelector("input").value = "1";
  p.click(d.querySelectorAll("button")[1]);
  await until(() => p.order === "c a b", "moved to the first place");
  p.click(p.all(".strip-item .thumb")[2]);
  await until(() => p.cur.id === "b", "on the last");
  await p.undo();
  await until(() => p.order === "a b c", "moved back");
  assert.equal(p.cur.id, "c");
  done(p);
});
