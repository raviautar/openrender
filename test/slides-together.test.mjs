// Two people in one deck, neither having the other's change yet: slides deleted here say what went with them that this
// page hadn't shown, one slide or several, also when the server was away; a save's answer that brings somebody else's
// slide has that slide drawn again (on the hosted site nothing else says so); notes typed on before the first are saved
// raise no alarm. Orders found by deck-random.test.mjs, on the deck page (viewer/slides.js) against a real server.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDeck, until, sleep } from "./deck-page.mjs";

let S = null;
after(async () => { await sleep(200); await S?.stop(); setTimeout(() => process.exit(), 50); });
const post = (p, body) => fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify(body) }).then(async (r) => { const j = await r.json(); assert.ok(r.ok, JSON.stringify(j)); return j; });
async function deck() {
  S ||= await startServer({ watch: false, browser: null });
  const { id } = await post("/api/artifacts", { type: "slides", title: "T" });
  await post(`/api/artifacts/${id}/deck/ops`, { ops: [["a", "Apple", "one"], ["b", "Pear", "two"], ["c", "Plum", "three"]].map(([k, t, notes]) => ({ op: "slide.add", id: k, html: `<h1>${t}</h1>`, notes })) });
  const p = Object.assign(await openDeck(S.url, id), { id });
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

test("a change that is refused, and the deck read again for it: a slide somebody wrote on meanwhile is drawn again, once", async () => {
  const p = await deck();
  p.click(p.all(".strip-item .thumb")[2]);
  await p.frame("slide-c.html");
  await sleep(60);
  const f = await p.frame("slide-b.html"), at = f.loads;
  await p.theirs(words("Pear late"), { op: "slide.remove", slide: "c" });
  p.write(p.$("#slide-notes textarea"), "on a slide that is gone");
  await until(() => /Notes not saved/.test(said(p)), "refused, and said");
  await until(() => p.order === "a b", "the deck as it is now");
  await until(() => f.loads > at && /Pear late/.test(f.text), "the slide as it is now");
  await sleep(100);
  assert.equal(f.loads, at + 1);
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

test("notes an earlier visit couldn't save, refused once the server is back: said, with their words, and the notes are what the server has", async () => {
  const p = await deck(), id = p.id;
  p.net = "down";
  p.write(p.$("#slide-notes textarea"), "ask about the budget");
  await until(() => [...Array(p.storage.length).keys()].some((i) => /ask about the budget/.test(p.storage.getItem(p.storage.key(i)))), "kept in the browser");
  p.leave();
  await p.theirs({ op: "slide.update", slide: "a", notes: "late one" });
  // The next visit can read, and its first try to save them gets no answer.
  const q = await openDeck(S.url, id, { storage: p.storage, net: (r) => (r.method === "POST" ? "down" : "up") });
  await sleep(60);
  assert.doesNotMatch(said(q), /budget/);
  q.net = "up";
  q.fire("online");
  await until(() => /Speaker notes from your last visit weren't saved.*ask about the budget/.test(said(q)), "the notes are said");
  assert.equal(said(q).match(/budget/g).length, 1, said(q));
  await until(() => q.$("#slide-notes textarea").value === "late one", "theirs shows");
  q.closed = true;
});

test("words typed in one part of a slide and then in the next, the server slow, and the page closed: both parts are saved", async () => {
  const p = await deck();
  await p.theirs({ op: "slide.html", slide: "a", html: "<h1>Apple</h1><p>round</p>" });
  await p.in(() => p.deck.refresh());
  await until(async () => /round/.test((await p.frame("slide-a.html")).text));
  await p.type([0], "Apples"); (await p.frame("slide-a.html")).blur();
  await until(async () => /Apples</.test(await p.file("slide-a.html")), "the first words");
  p.net = (r) => (r.method === "GET" && /slide-a\.html/.test(r.url) ? "hang" : "up");
  for (const [i, t] of [[0, "Apple pie"], [1, "round and warm"]]) { await p.type([i], t); (await p.frame("slide-a.html")).blur(); await sleep(30); }
  p.leave();
  await until(async () => /Apple pie<\/h1><p>round and warm</.test(await p.file("slide-a.html")), "both");
});

test("words typed on a slide while the server is away, then another slide and back: it shows them once they are in", async () => {
  const p = await deck(), go = (n) => p.click(p.all(".strip-item .thumb")[n]);
  p.net = (r) => (r.method === "POST" ? "down" : "up");
  await p.type([0], "Apple pie");
  (await p.frame("slide-a.html")).blur();
  await until(() => p.requests.some((r) => r.method === "POST" && /Apple pie/.test(r.body)), "sent");
  go(2);          // (two on: the first one's frame goes, and is made again)
  await until(() => p.cur.id === "c" && !p.all(".slide-box iframe").some((f) => f.contentWindow.src?.includes("/slide-a.html?")));
  go(0);
  await until(() => p.cur.id === "a");
  p.net = "up";
  p.fire("online");
  await until(async () => /Apple pie/.test(await p.file("slide-a.html")), "saved");
  await until(async () => (await p.frame("slide-a.html")).shown([0]) === "Apple pie", "shown");
  p.closed = true;
});

test("words typed on a slide, then another slide and back while their save is on its way: it shows them once they are in", async () => {
  const p = await deck(), go = (n) => p.click(p.all(".strip-item .thumb")[n]);
  let answer;
  const held = new Promise((r) => { answer = () => r("up"); });
  p.net = (r) => (r.method === "POST" && /Apple pie/.test(r.body || "") ? held : "up");
  await p.type([0], "Apple pie");
  (await p.frame("slide-a.html")).blur();
  await until(() => p.requests.some((r) => r.method === "POST" && /Apple pie/.test(r.body)), "sent");
  go(2);
  await until(() => p.cur.id === "c" && !p.all(".slide-box iframe").some((f) => f.contentWindow.src?.includes("/slide-a.html?")));
  go(0);
  await until(async () => p.cur.id === "a" && (await p.frame("slide-a.html")).shown([0]) === "Apple");
  answer();
  await until(async () => (await p.frame("slide-a.html")).shown([0]) === "Apple pie", "shown");
  p.closed = true;
});
