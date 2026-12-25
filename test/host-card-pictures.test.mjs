// The pictures on the cards of Your renders (site/lib/supabase/host.mjs cardOf, site/app/(app)/renders/pictures.mjs): a
// card with a cover names the cover's picture once it is in its owner's bucket folder, only its owner gets the picture,
// a changed board has a new picture with a new name, and the page draws it as a lazy <img> the board's size. The marks a
// whiteboard's card gets: the words on stickies and boxes as lines, stickers, lines with bends.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { hosted } from "./fake-supabase.mjs";
import { coverPicture, linePath, stickerBox, writtenLines } from "../site/app/(app)/renders/pictures.mjs";

const PICTURE = /^\/thumbs\/[0-9a-f]{16}-390x844\.jpg$/;

// A stand-in for Chrome that writes a picture of whatever it is asked for.
function standIn(dir) {
  const f = path.join(dir, "browser.mjs"), log = path.join(dir, "browser.log");
  fs.writeFileSync(f, `#!${process.execPath}
import fs from "node:fs";
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, a.at(-1) + "\\n");
const shot = a.find((x) => x.startsWith("--screenshot=")).slice(13);
fs.writeFileSync(shot, "PICTURE"); process.stderr.write("7 bytes written to file " + shot + "\\n");
`);
  fs.chmodSync(f, 0o755);
  return f;
}

test("hosted: a cover's picture goes on its card once it is kept, only for its owner, and a changed board gets a new one", async (t) => {
  const s = hosted(t), ann = s.person("ann"), bo = s.person("bo");
  const B = standIn(s.tmpRoot);
  const withBrowser = s.newHost({ browser: { path: B, ready: async () => B } }), plain = s.newHost();
  const id = await ann.make("design", "Poster");
  const board = (n, words) => ({ op: "board.add", file: `b${n}.dc.html`, entry: { x: n * 500, y: 0, w: 390, h: 844, title: `Screen ${n}` }, html: `<!doctype html><p>${words}</p>` });
  assert.equal((await ann.call("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [board(1, "Spring sale"), board(2, "Checkout")] }, withBrowser)).status, 200);
  assert.equal((await ann.call("PATCH", `/api/artifacts/${id}`, { thumbnail: "b1.dc.html" }, withBrowser)).status, 200);

  // Not kept yet: the card has the cover, with no picture (the page shows the live board).
  let card = s.row(id).card;
  assert.equal(card.thumbnail.board, "b1.dc.html");
  assert.equal(card.thumbnail.url, undefined, "no picture before it is in the bucket");

  // After the answer the picture is taken and kept, and the card names it.
  await withBrowser.settle(ann.ctx.supabase, ann.ctx.user, 20000);
  card = s.row(id).card;
  assert.match(card.thumbnail.url, PICTURE);
  assert.deepEqual([card.thumbnail.w, card.thumbnail.h], [390, 844]);
  const name = card.thumbnail.url.slice("/thumbs/".length);
  assert.ok(s.db.files.has(`ann/.thumbs/${name}`), "in the owner's own bucket folder");
  const listed = (await ann.call("GET", "/api/artifacts", null, plain)).body.find((r) => r.id === id);
  assert.equal(listed.card.thumbnail.url, card.thumbnail.url, "the list carries it");

  // Its owner gets it from an instance that never took it; nobody else does, signed in or not.
  const got = await plain.handle({ method: "GET", url: `https://site.example/thumbs/${name}`, headers: {}, body: null }, ann.ctx);
  assert.equal(got.status, 200);
  assert.equal(got.body.toString(), "PICTURE");
  assert.match(String(got.headers["cache-control"]), /^private\b/);
  assert.equal((await bo.call("GET", `/thumbs/${name}`, null, plain)).status, 404);
  const out = await plain.handle({ method: "GET", url: `https://site.example/thumbs/${name}`, headers: {}, body: null }, { supabase: null, user: null });
  assert.notEqual(out.status, 200);

  // A save that leaves the cover as it was keeps the picture, in an instance that never saw it.
  assert.equal((await ann.call("PATCH", `/api/artifacts/${id}`, { title: "Poster, spring" }, plain)).status, 200);
  assert.equal(s.row(id).card.thumbnail.url, card.thumbnail.url);

  // The cover changes: its card has no picture of the old board, and the new one has a new name once taken.
  assert.equal((await ann.call("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.html", file: "b1.dc.html", html: "<!doctype html><p>Summer sale</p>" }] }, plain)).status, 200);
  assert.equal(s.row(id).card.thumbnail.url, undefined, "the old picture is gone from the card");
  assert.equal((await ann.call("GET", `/api/artifacts/${id}/thumbs`, null, withBrowser)).status, 200);
  await withBrowser.settle(ann.ctx.supabase, ann.ctx.user, 20000);
  const fresh = s.row(id).card.thumbnail.url;
  assert.match(fresh, PICTURE);
  assert.notEqual(fresh, card.thumbnail.url, "a new picture, under a new name");
  assert.equal(s.row(id).title, "Poster, spring");
});

test("hosted: another person's picture never goes on a card, nor one the bucket doesn't hold", async (t) => {
  const s = hosted(t), ann = s.person("ann"), bo = s.person("bo");
  const B = standIn(s.tmpRoot);
  const withBrowser = s.newHost({ browser: { path: B, ready: async () => B } });
  const board = { op: "board.add", file: "b1.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Same" }, html: "<!doctype html><p>The same words</p>" };
  const a = await ann.make("design", "Mine");
  await ann.call("POST", `/api/artifacts/${a}/canvas/ops`, { ops: [board] }, withBrowser);
  await withBrowser.settle(ann.ctx.supabase, ann.ctx.user, 20000);
  assert.match(s.row(a).card.thumbnail.url, PICTURE, "a design's first board is its cover");
  // The same board in someone else's design: its picture has the same name, but it isn't in bo's folder, so bo's card
  // doesn't name it until bo's own picture is kept.
  const b = await bo.make("design", "Theirs");
  await bo.call("POST", `/api/artifacts/${b}/canvas/ops`, { ops: [board] }, s.host());
  assert.equal(s.row(b).card.thumbnail.url, undefined);
  assert.ok(![...s.db.files.keys()].some((f) => f.startsWith("bo/.thumbs/")));
});

test("Your renders: a cover's picture as a lazy image the board's size, only from /thumbs/", () => {
  assert.deepEqual(coverPicture({ w: 390, h: 844, src: "/a/x/files/project/b1.dc.html", url: "/thumbs/0123456789abcdef-390x844.jpg" }),
    { src: "/thumbs/0123456789abcdef-390x844.jpg", width: 390, height: 844, alt: "", loading: "lazy", decoding: "async", draggable: false });
  assert.equal(coverPicture({ w: 390, h: 844, src: "/a/x" }), null, "not taken yet: the live board");
  for (const url of ["https://elsewhere.example/thumbs/0123456789abcdef-390x844.jpg", "/thumbs/../a/x", "/thumbs/0123456789abcdef-390x844.jpg?x=1", "javascript:alert(1)", "/a/x/files/b1.dc.html", 7])
    assert.equal(coverPicture({ w: 390, h: 844, url }), null, String(url));
  assert.equal(coverPicture({ w: 0, h: 844, url: "/thumbs/0123456789abcdef-390x844.jpg" }), null);
  assert.equal(coverPicture(null), null);
});

test("Your renders: a whiteboard's card has the words on stickies as lines, stickers and lines with bends", () => {
  const lines = writtenLines({ kind: "rect", x: 0, y: 0, w: 1, h: 1, lines: 3 });
  assert.equal(lines.length, 3);
  assert.ok(lines[2].w < lines[0].w, "the last line is shorter");
  assert.ok(lines.every((l) => l.x > 0 && l.x + l.w < 1 && l.y > 0 && l.y + l.h < 1), "inside the sticky");
  assert.equal(writtenLines({ kind: "sticky", x: 0, y: 0, w: 1, h: 1, lines: 40 }).length, 5, "five at most");
  assert.deepEqual(writtenLines({ kind: "sticky", x: 0, y: 0, w: 1, h: 1 }), []);
  assert.deepEqual(writtenLines({ kind: "sticky", x: "0", y: 0, w: 1, h: 1, lines: 2 }), []);
  assert.equal(linePath({ kind: "line", x: 0, y: 0, x2: 1, y2: 1, d: "M0 0 L0.5 0 L0.5 1 L1 1" }), "M0 0 L0.5 0 L0.5 1 L1 1");
  assert.equal(linePath({ kind: "line", x: 0, y: 0, x2: 1, y2: 1 }), null, "a straight one is a line");
  assert.equal(linePath({ kind: "line", d: "M0 0 L1 1\" onload=\"x" }), null);
  assert.deepEqual(stickerBox({ kind: "sticker", x: 0.1, y: 0.2, w: 0.05, h: 0.05, name: "heart" }), { x: 0.1, y: 0.2, w: 0.05, h: 0.05 });
  assert.equal(stickerBox({ kind: "sticker", x: 0.1, y: 0.2, w: 0.05, h: 0.05 }), null);
  assert.equal(stickerBox({ kind: "sticker", x: "1", y: 0.2, w: 0.05, h: 0.05, name: "heart" }), null);
});

test("hosted: a picture of a board as it was doesn't go on a card a later save wrote elsewhere", async (t) => {
  const s = hosted(t), ann = s.person("ann");
  const B = standIn(s.tmpRoot);
  const withBrowser = s.newHost({ browser: { path: B, ready: async () => B } }), plain = s.newHost();
  const id = await ann.make("design", "Menu");
  await ann.call("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.add", file: "b1.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Menu" }, html: "<!doctype html><p>Soup</p>" }] }, withBrowser);
  // Saved again in another instance before the first one's picture is kept.
  await ann.call("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.html", file: "b1.dc.html", html: "<!doctype html><p>Salad</p>" }] }, plain);
  await withBrowser.settle(ann.ctx.supabase, ann.ctx.user, 20000);
  assert.ok([...s.db.files.keys()].some((f) => f.startsWith("ann/.thumbs/")), "the old board's picture is kept");
  assert.equal(s.row(id).card.thumbnail.url, undefined, "but not named on the newer card");
});

test("hosted: a render deleted for good takes the pictures taken of it along, and nothing else: not another's, not a copy's cover, not a file of hers with such a name", async (t) => {
  const s = hosted(t), ann = s.person("ann"), B = standIn(s.tmpRoot), h = s.newHost({ browser: { path: B, ready: async () => B } });
  const design = async (title, words) => {
    const id = await ann.make("design", title);
    const r = await ann.call("POST", `/api/artifacts/${id}/canvas/ops`, { ops: words.map((x, n) => ({ op: "board.add", file: `b${n}.dc.html`, entry: { x: n * 500, y: 0, w: 390, h: 844 }, html: `<!doctype html><p>${x}</p>` })) }, h);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return id;
  };
  const look = async (id) => { assert.equal((await ann.call("GET", `/api/artifacts/${id}/thumbs`, null, h)).status, 200); await h.settle(ann.ctx.supabase, ann.ctx.user, 20000); };
  const kept = () => [...s.db.files.keys()].filter((f) => f.startsWith("ann/.thumbs/")).map((f) => f.slice("ann/.thumbs/".length)).sort();
  const one = await design("Poster", ["Spring sale", "Checkout"]); await look(one);
  const before = kept(); assert.equal(before.length, 2);
  const cover = s.row(one).card.thumbnail.url.slice("/thumbs/".length), copy = (await ann.call("POST", `/api/artifacts/${one}/duplicate`, {}, h)).body.id;
  await look(copy);
  assert.equal(s.row(copy).card.thumbnail.url, `/thumbs/${cover}`, "the copy has the same cover");
  const two = await design("Menu", ["Soup of the day"]); await look(two);
  const mine = "0123456789abcdef-10x10.jpg", put = await ann.call("PUT", `/api/artifacts/${two}/files/assets/${mine}`, Buffer.from("her own"), h);
  assert.ok(put.status < 300, JSON.stringify(put.body));
  s.db.files.set(`ann/.thumbs/${mine}`, Buffer.from("from before pictures had a mark"));
  assert.equal(kept().length, 4);

  assert.equal((await ann.call("DELETE", `/api/artifacts/${one}`, undefined, h)).status, 200);
  await h.purge(ann.ctx.supabase, ann.ctx.user, one, { trashedOnly: true });
  const after = kept();
  assert.deepEqual(before.filter((n) => !after.includes(n)), before.filter((n) => n !== cover), "its other board's picture is gone, the cover its copy shows stays");
  assert.ok(after.includes(mine), "one without a mark stays");
  assert.deepEqual([...s.db.files.keys()].filter((f) => f.startsWith(`ann/${one}/`)), []);
  assert.equal(String((await ann.call("GET", `/a/${two}/files/assets/${mine}`, null, h)).body), "her own");

  // The copy's second board shows the picture that went: it is taken again when somebody looks.
  const gone = before.find((n) => n !== cover);
  assert.equal((await ann.call("GET", `/thumbs/${gone}`, null, s.newHost())).status, 404);
  const other = s.newHost({ browser: { path: B, ready: async () => B } });
  await ann.call("GET", `/api/artifacts/${copy}/thumbs`, null, other); await other.settle(ann.ctx.supabase, ann.ctx.user, 20000);
  assert.ok(kept().includes(gone), "taken again");
});
