// Two people in one deck, neither having the other's change yet: slides deleted here say what went with them that this
// page hadn't shown, one slide or several, also when the server was away; a save's answer that brings somebody else's
// slide has that slide drawn again (on the hosted site nothing else says so); notes typed on before the first are saved
// raise no alarm. Orders found by deck-random.test.mjs, on the deck page (viewer/slides.js) against a real server.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDeck, until, sleep } from "./deck-page.mjs";

let S = null;
after(async () => { await sleep(200); await S?.stop(); });
const post = (p, body) => fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify(body) }).then(async (r) => { const j = await r.json(); assert.ok(r.ok, JSON.stringify(j)); return j; });
async function deck() {
  S ||= await startServer({ watch: false, browser: null });
  const { id } = await post("/api/artifacts", { type: "slides", title: "T" });
  await post(`/api/artifacts/${id}/deck/ops`, { ops: [["a", "Apple", "one"], ["b", "Pear", "two"], ["c", "Plum", "three"]].map(([k, t, notes]) => ({ op: "slide.add", id: k, html: `<h1>${t}</h1>`, notes })) });
  const p = await openDeck(S.url, id);
  // Somebody else writes: this page hears nothing of it.
  p.theirs = (...ops) => post(`/api/artifacts/${id}/deck/ops`, { ops });
  await p.frame();
  await sleep(60);
  return p;
}
const menu = async (p, n, label) => { p.click(p.all(".strip-item .strip-more")[n]); const it = await until(() => p.all(".menu [role=menuitem], .menu button").find((b) => b.textContent.includes(label)), label); p.click(it); };
const said = (p) => p.toasts().join(" | ");
const words = (t) => ({ op: "slide.html", slide: "b", html: `<h1>${t}</h1>` });

test("a slide deleted right after somebody wrote on it, between the page's last look and its Delete: said, and Undo brings their words", async () => {
  const p = await deck();
  let n = 0;
  p.net = (r) => (r.method === "POST" && /slide\.remove/.test(r.body) && !n++ ? p.theirs(words("Pear late")) : "up");
  await menu(p, 1, "Delete slide");
  await until(() => p.order === "a c");
  await until(() => /Slide 2 deleted, with its words as someone changed them/.test(said(p)), "what went is said");
  p.undo();
  await until(async () => /Pear late/.test((await p.file("slide-b.html")) || ""), "their words back");
  p.closed = true;
});

test("several slides deleted at once, one of them written on since: said", async () => {
  const p = await deck();
  await p.theirs(words("Pear late"), { op: "slide.update", slide: "c", notes: "three late" });
  const rows = p.all(".strip-item .thumb");
  p.click(rows[1]);
  p.click(rows[2], { metaKey: true });
  await sleep(20);
  p.in(() => rows[2].focus());
  p.key("Delete");
  await until(() => p.order === "a");
  await until(() => /2 slides deleted, with words or notes of 2 of them as someone changed them/.test(said(p)), "what went is said");
  p.closed = true;
});

test("a slide deleted while the server is away, and written on by somebody else: said once it is known", async () => {
  const p = await deck();
  p.net = "down";
  await menu(p, 1, "Delete slide");
  await until(() => p.order === "a c");
  assert.doesNotMatch(said(p), /changed/);
  await p.theirs({ op: "slide.update", slide: "b", notes: "two late" });
  p.net = "up";
  p.fire("online");
  await until(() => /went with its notes as someone changed them.*Undo brings it back/.test(said(p)), "what went is said");
  p.undo();
  await until(async () => (await p.server()).slides.find((s) => s.id === "b")?.notes === "two late", "their notes back");
  p.closed = true;
});

test("nobody wrote on it: deleted without another word", async () => {
  const p = await deck();
  await menu(p, 1, "Delete slide");
  await until(() => p.order === "a c");
  await sleep(50);
  assert.doesNotMatch(said(p), /changed/);
  p.closed = true;
});

test("a save's answer that brings somebody else's words on the next slide: that slide is drawn again", async () => {
  const p = await deck();
  const f = await p.frame("slide-b.html"), at = f.loads;
  await p.theirs(words("Pear late"));
  p.write(p.$("#slide-notes textarea"), "one more");
  await until(() => f.loads > at && /Pear late/.test(f.text), "the slide as it is now");
  // ... and only that one
  assert.equal((await p.frame("slide-a.html")).loads, 1);
  p.closed = true;
});

test("notes typed on before the first ones are saved, over somebody else's: both are there, and no alarm", async () => {
  const p = await deck(), ta = p.$("#slide-notes textarea");
  await p.theirs({ op: "slide.update", slide: "a", notes: "late one" });
  let let_go = null, held = 0;
  p.net = (r) => (r.method === "POST" && !held++ ? new Promise((ok) => { let_go = ok; }) : "up");
  p.write(ta, "one mine");
  await until(() => let_go, "the first save is on its way");
  p.write(ta, "one mine too");
  await until(() => p.deck.saving() , "saving");
  await sleep(600);        // (the notes' own half second)
  let_go();
  await until(async () => (await p.server()).slides[0].notes === "late one mine too", "both");
  assert.doesNotMatch(said(p), /not saved/i);
  p.closed = true;
});
