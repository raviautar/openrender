// A doc's deck sees its doc change (lib/turn-into.mjs docChanges, planDocChanges, followDone; viewer/deck-follow.js):
// what changed, slide by slide; a slide somebody worked on is never written over; said once; a copy of the deck follows
// nothing; the ops refuse a slide changed meanwhile.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { sayDocChanges } from "../viewer/deck-follow.js";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
const call = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, ...(await r.json()) }; };
const put = async (id, md) => { const { hash } = await call("GET", `/api/artifacts/${id}/doc/tabs/t1`); return call("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: md, base: hash }); };
const fileOf = async (deck, s) => (await fetch(`${S.url}/api/artifacts/${deck}/files/project/${s.file}`)).text();
const words = (html) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const FIRST = "# Club ride\n\n## The goal\n\nSixty riders by spring.\n\n## Route\n\n- Up the hill\n- Coffee at the top\n\n## Kit\n\nBring a spare tube.\n";

async function deckOfDoc(md = FIRST) {
  const doc = await call("POST", "/api/artifacts", { type: "doc", title: "Club ride" });
  await put(doc.id, md);
  const deck = await call("POST", `/api/artifacts/${doc.id}/turn-into`, { to: "slides" });
  return { doc: doc.id, deck: deck.id, slides: (await call("GET", `/api/artifacts/${deck.id}/deck`)).deck.slides };
}
const changes = async (deck) => (await call("GET", `/api/artifacts/${deck}/deck/doc`)).changes;

test("what the doc changed, slide by slide; taken in, a worked-on slide stays, and nothing is said again", async () => {
  const { doc, deck, slides } = await deckOfDoc();
  assert.equal(await changes(deck), null, "just made: nothing to say");
  assert.ok(fs.readdirSync(path.join(S.dataDir, "artifacts", deck)).includes(".from-doc.json"), "kept, hidden");
  assert.ok(!JSON.stringify(await call("GET", `/api/artifacts/${deck}`)).includes("from-doc"), "not one of the deck's files");
  // Somebody works on the Kit slide.
  const kit = slides[3];
  await call("POST", `/api/artifacts/${deck}/deck/ops`, { ops: [{ op: "slide.html", slide: kit.id, html: (await fileOf(deck, kit)).replace("Bring a spare tube.", "Bring a spare tube and a pump.") }] });
  await put(doc, "# Club ride\n\n## The goal\n\nSeventy riders by spring.\n\n## Route\n\n- Up the hill\n- Coffee at the top\n\n## Kit\n\nBring two spare tubes.\n\n## Food\n\nCake at the cafe.\n");
  const c = await changes(deck);
  assert.deepEqual(c.changed.map((x) => [x.title, x.worked]), [["The goal", false], ["Kit", true]]);
  assert.deepEqual(c.added.map((x) => x.title), ["Food"]);
  assert.deepEqual(c.gone, []);
  assert.deepEqual(sayDocChanges(c), { text: "The goal has new words; “Food” is new; Kit was changed here, so it stays as it is.", take: true });
  const plan = await call("POST", `/api/artifacts/${deck}/deck/doc`, { do: "plan" });
  assert.deepEqual(plan.kept, ["Kit"]);
  assert.deepEqual(plan.ops.map((o) => [o.op, o.slide || o.after]), [["slide.html", slides[1].id], ["slide.update", slides[1].id], ["slide.add", kit.id]]);
  const r = await call("POST", `/api/artifacts/${deck}/deck/ops`, { ops: plan.ops });
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal((await call("POST", `/api/artifacts/${deck}/deck/doc`, { do: "done", hash: plan.hash })).ok, true);
  const now = (await call("GET", `/api/artifacts/${deck}/deck`)).deck.slides;
  assert.deepEqual(await Promise.all(now.map(async (s) => words(await fileOf(deck, s)))), ["Club ride", "The goal 70 Riders by spring", "Route Up the hill Coffee at the top", "Kit Bring a spare tube and a pump.", "Food Cake at the cafe."]);
  assert.match(now[1].notes, /Seventy riders/);
  assert.equal(await changes(deck), null, "taken in: nothing to say");
  // Later changes to a slide taken in are taken in again; the worked-on one still stays.
  await put(doc, "# Club ride\n\n## The goal\n\nEighty riders by spring.\n\n## Route\n\n- Up the hill\n- Coffee at the top\n\n## Kit\n\nBring three spare tubes.\n\n## Food\n\nCake at the cafe.\n");
  assert.deepEqual((await changes(deck)).changed.map((x) => [x.title, x.worked]), [["The goal", false], ["Kit", true]]);
});

test("No says it once: not again for the doc as it is, again when it changes", async () => {
  const { doc, deck } = await deckOfDoc();
  await put(doc, FIRST.replace("Sixty", "Seventy"));
  const c = await changes(deck);
  assert.equal(c.changed.length, 1);
  await call("POST", `/api/artifacts/${deck}/deck/doc`, { do: "no", hash: c.hash });
  assert.equal(await changes(deck), null);
  await put(doc, FIRST.replace("Sixty", "Ninety"));
  assert.equal((await changes(deck)).changed.length, 1);
});

test("a part gone from the doc leaves its slide; a slide changed after the plan refuses its new words", async () => {
  const { doc, deck, slides } = await deckOfDoc();
  await put(doc, FIRST.replace("## Kit\n\nBring a spare tube.\n", "").replace("Up the hill", "Up the long hill"));
  const c = await changes(deck);
  assert.deepEqual(c.gone.map((x) => [x.title, x.slide]), [["Kit", slides[3].id]]);
  assert.match(sayDocChanges(c).text, /Kit isn't in the doc any more/);
  const plan = await call("POST", `/api/artifacts/${deck}/deck/doc`, { do: "plan" });
  assert.ok(!plan.ops.some((o) => o.op === "slide.remove"), "nothing is taken away");
  // The person changes Route between the plan and its ops: the new words are refused, theirs stay.
  const route = slides[2];
  const mine = (await fileOf(deck, route)).replace("Up the hill", "Up the hill, slowly");
  await call("POST", `/api/artifacts/${deck}/deck/ops`, { ops: [{ op: "slide.html", slide: route.id, html: mine }] });
  assert.equal((await call("POST", `/api/artifacts/${deck}/deck/ops`, { ops: plan.ops })).status, 409);
  assert.match(words(await fileOf(deck, route)), /slowly/);
});

test("a copy of the deck, a deck made by hand and a doc in the trash follow nothing", async () => {
  const { doc, deck } = await deckOfDoc();
  const copy = await call("POST", `/api/artifacts/${deck}/duplicate`, {});
  const own = await call("POST", "/api/artifacts", { type: "slides", title: "By hand" });
  await put(doc, FIRST.replace("Sixty", "Seventy"));
  assert.equal(await changes(copy.id), null);
  assert.equal(await changes(own.id), null);
  assert.ok(await changes(deck));
  await call("DELETE", `/api/artifacts/${doc}`);
  assert.equal(await changes(deck), null);
  assert.equal((await call("GET", `/api/artifacts/${doc}/deck/doc`)).status, 404);
});
