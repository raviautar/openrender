// What an agent does on a whiteboard beyond adding and changing items: copies, rows and columns, order, the timer, one
// section or an older version read alone; things that join the section they land in; pictures, drawings and stickers that
// come out as a person's; and long answers kept short.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { strokeBox } from "../viewer/board-geom.js";
import { pictureSize } from "../lib/picture-size.mjs";
import { tableWith } from "../viewer/board-ops.js";

let S, T;
let clock = Date.parse("2026-12-19T09:00:00Z");
before(async () => {
  S = await startServer({ watch: false, browser: null, versionClock: () => clock });
  T = makeTools({ link: (p) => p, agent: () => "Tester", client: { async call(method, p, body, { raw = false, type } = {}) {
    const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
    if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
  } } });
});
after(async () => { await S.stop(); });

const ok = async (name, args) => { const s = await T.call(name, args); try { return JSON.parse(s); } catch { return s; } };
const refused = (name, args, ...res) => assert.rejects(T.call(name, args), (e) => { assert.ok(e instanceof ToolError, e.stack); for (const re of res) assert.match(e.message, re); return true; });
const board = async (id) => (await (await fetch(`${S.url}/api/artifacts/${id}/board`)).json()).board;
const make = async () => (await ok("create_artifact", { type: "whiteboard", title: "Ideas" })).id;
const person = (id, ops) => fetch(`${S.url}/api/artifacts/${id}/board/ops`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops }) }).then((r) => r.json());
const sticky = (x, y, more = {}) => ({ kind: "sticky", x, y, w: 100, h: 100, text: "", ...more });

test("a section is copied with what it holds and the connectors in it, clear of the rest; undo takes the copy away", async () => {
  const id = await make();
  await person(id, [
    { op: "item.add", id: "s", item: { kind: "section", x: 0, y: 0, w: 600, h: 300, title: "Now" } },
    { op: "item.add", id: "a", item: sticky(20, 20, { parent: "s", text: "A", locked: true }) }, { op: "item.add", id: "b", item: sticky(300, 20, { parent: "s", text: "B" }) },
    { op: "item.add", id: "c", item: { kind: "connector", from: { item: "a" }, to: { item: "b" } } },
    { op: "item.add", id: "o", item: sticky(0, 600, { text: "Out" }) }, { op: "item.add", id: "co", item: { kind: "connector", from: { item: "o" }, to: { item: "a" } } },
  ]);
  const { results: [{ ids }] } = await ok("whiteboard_ops", { id, ops: [{ op: "item.copy", ids: ["s"] }] });
  assert.deepEqual(Object.keys(ids).sort(), ["a", "b", "c", "s"]);
  let b = await board(id);
  const [s, a, c] = [b.items[ids.s], b.items[ids.a], b.items[ids.c]];
  assert.ok(s.x >= 600, "beside what is there");
  assert.equal(a.x - s.x, 20);
  assert.equal(a.parent, ids.s);
  assert.equal(a.locked, undefined);
  assert.deepEqual([c.from.item, c.to.item], [ids.a, ids.b]);
  clock += 5000;
  // a connector with one end that stays gets a spot there; on a section, the copy is in it
  const { results: [{ ids: two }] } = await ok("whiteboard_ops", { id, ops: [{ op: "item.copy", ids: ["o", "co"], dx: 320, dy: -440 }] });
  b = await board(id);
  assert.equal(b.items[two.o].parent, "s");
  assert.equal(b.items[two.co].from.item, two.o);
  assert.equal(b.items[two.co].to.item, undefined);
  await refused("whiteboard_ops", { id, ops: [{ op: "item.copy", ids: ["nope"] }] }, /no item "nope"/);
  await refused("whiteboard_ops", { id, ops: [{ op: "item.copy", ids: ["s"], page: "nope" }] }, /no page "nope"/);
  const { stillThere } = await ok("undo_change", { id });
  assert.match(stillThere, /^One earlier write of yours/);
  assert.equal(Object.keys((await board(id)).items).length, 10);
  await ok("undo_change", { id });
  assert.deepEqual(Object.keys((await board(id)).items).sort(), ["a", "b", "c", "co", "o", "s"]);
});

test("a page is copied with its items, to another page things are copied too, and what isn't there is refused", async () => {
  const id = await make();
  const { added } = await ok("add_items", { id, items: [{ kind: "sticky", text: "One", ref: "x" }, { kind: "sticky", text: "Two" }] });
  const p1 = (await board(id)).pages[0].id;
  const { results: [p] } = await ok("whiteboard_ops", { id, ops: [{ op: "page.copy", id: p1, name: "Next week" }] });
  assert.equal(p.name, "Next week");
  assert.equal(Object.keys(p.ids).length, 2);
  const there = await ok("get_whiteboard", { id, page: p.id });
  assert.deepEqual(there.items.map((i) => i.text), ["One", "Two"]);
  assert.equal(there.items[0].id, p.ids[added[0].id]);
  const { results: [c] } = await ok("whiteboard_ops", { id, ops: [{ op: "item.copy", ids: [added[0].id], page: p.id }] });
  const now = await ok("get_whiteboard", { id, page: p.id }), it = now.items.find((i) => i.id === c.ids[added[0].id]);
  assert.ok(now.items.every((i) => i === it || it.x >= i.x + i.w), "clear of what the page holds");
  await refused("whiteboard_ops", { id, ops: [{ op: "page.copy", id: "nope" }] }, /no page "nope"/);
});

test("things go to the front or the back by their ids, and the rest keep their order", async () => {
  const id = await make();
  await person(id, ["a", "b", "c", "d"].map((k, i) => ({ op: "item.add", id: k, item: sticky(i * 200, 0) })));
  await ok("whiteboard_ops", { id, ops: [{ op: "order.set", ids: ["b", "a"], to: "front" }] });
  assert.deepEqual((await board(id)).order, ["c", "d", "a", "b"]);
  await ok("whiteboard_ops", { id, ops: [{ op: "order.set", ids: ["b"], to: "back" }] });
  assert.deepEqual((await board(id)).order, ["b", "c", "d", "a"]);
  await refused("whiteboard_ops", { id, ops: [{ op: "order.set", ids: ["b"], to: "top" }] }, /to: front or back/);
  await refused("whiteboard_ops", { id, ops: [{ op: "order.set", ids: ["zz"], to: "front" }] }, /no item "zz"/);
});

test("a row and a column go in and out of a table, and the fills, the heat map and what the person typed stay where they belong", async () => {
  const id = await make();
  await person(id, [{ op: "item.add", id: "t", item: { kind: "table", x: 0, y: 0, w: 360, h: 108, rows: [["Name", "Score"], ["Ada", "12"], ["Bo", "7"]], heat: [1], fills: { "2,0": "green" } } }]);
  await ok("whiteboard_ops", { id, ops: [{ op: "row.add", id: "t", at: 1, cells: ["Cy", 9] }, { op: "col.add", id: "t", at: 1, cells: ["Team"] }] });
  let t = (await board(id)).items.t;
  assert.deepEqual(t.rows, [["Name", "Team", "Score"], ["Cy", "", "9"], ["Ada", "", "12"], ["Bo", "", "7"]]);
  assert.deepEqual([t.heat, t.fills, t.w, t.h], [[2], { "3,0": "green" }, 540, 144]);
  await ok("whiteboard_ops", { id, ops: [{ op: "col.remove", id: "t", at: 2 }, { op: "row.remove", id: "t", at: 3 }] });
  t = (await board(id)).items.t;
  assert.deepEqual([t.rows, t.heat, t.fills], [[["Name", "Team"], ["Cy", ""], ["Ada", ""]], undefined, undefined]);
  await refused("whiteboard_ops", { id, ops: [{ op: "row.add", id: "t", at: 9 }] }, /at is a row, from 0 to 3/);
  await refused("whiteboard_ops", { id, ops: [{ op: "row.remove", id: "t" }] }, /at is a row, from 0 to 2/);
  await refused("whiteboard_ops", { id, ops: [{ op: "row.add", id: "t", cells: ["a", "b", "c"] }] }, /a text for each cell/);
  // a table whose cells wrap keeps its widths
  assert.deepEqual(tableWith({ kind: "table", w: 300, h: 80, rows: [["a", "b"], ["c", "d"]], cols: [100, 200] }, "c", 0, -1).cols, [200]);
});

test("the timer is set, started and read; one that is under way is never started anew unless the user asks", async () => {
  const id = await make();
  assert.equal((await ok("get_whiteboard", { id })).timer, undefined);
  const r = await ok("whiteboard_ops", { id, timer: { action: "start", minutes: 10 } });
  assert.deepEqual([r.timer.state, r.timer.of, r.was], ["running", "10:00", "never used"]);
  assert.match((await ok("get_whiteboard", { id })).timer.left, /^(10:00|9:5\d)$/);
  await refused("whiteboard_ops", { id, timer: { action: "set", minutes: 5 } }, /the timer is running, so it stays as it is/, /only when the user asks/);
  await refused("whiteboard_ops", { id, timer: { action: "start", minutes: 5 } }, /running/);
  await refused("whiteboard_ops", { id, timer: { action: "reset" } }, /running/);
  assert.equal((await ok("whiteboard_ops", { id, timer: { action: "add", minutes: 2 } })).timer.state, "running");
  assert.equal((await ok("whiteboard_ops", { id, timer: { action: "pause" } })).timer.state, "paused");
  await refused("whiteboard_ops", { id, timer: { action: "reset" } }, /paused part way/);
  assert.deepEqual((await ok("whiteboard_ops", { id, timer: { action: "set", minutes: 5, force: true } })).timer, { state: "not started", left: "5:00", of: "5:00" });
  await refused("whiteboard_ops", { id, timer: { action: "set" } }, /set takes minutes/);
  await refused("whiteboard_ops", { id, timer: { action: "pause", minutes: 3 } }, /takes no minutes/);
  await refused("whiteboard_ops", { id, timer: { action: "start" }, ops: [{ op: "page.add", page: { name: "X" } }] }, /Nothing was done/);
  await refused("whiteboard_ops", { id }, /ops is a list/);
  // the person's own buttons are as they were
  assert.equal((await fetch(`${S.url}/api/artifacts/${id}/timer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "start" }) })).status, 200);
  assert.equal((await fetch(`${S.url}/api/artifacts/${id}/timer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "reset" }) })).status, 200);
});

test("one section is read alone, a long page says how, and an older version is read without bringing it back", async () => {
  const id = await make();
  await person(id, [
    { op: "item.add", id: "s1", item: { kind: "section", x: 0, y: 0, w: 2000, h: 2000, title: "Big" } }, { op: "item.add", id: "s2", item: { kind: "section", x: 3000, y: 0, w: 400, h: 400, title: "Small" } },
    { op: "item.add", id: "in", item: sticky(3010, 10, { parent: "s2", text: "In", rot: 4 }) },
    { op: "item.add", id: "c", item: { kind: "connector", from: { item: "in" }, to: { item: "s1" } } },
    ...Array.from({ length: 200 }, (_, i) => ({ op: "item.add", id: `n${i}`, item: sticky((i % 15) * 120, Math.floor(i / 15) * 120, { parent: "s1", text: `Note ${i}` }) })),
  ]);
  const all = await ok("get_whiteboard", { id });
  assert.match(all.shorter, /section: "<id>" .*s2 \(Small, 1\), s1 \(Big, 200\)/);
  assert.equal(all.items.length, 204);
  const one = await ok("get_whiteboard", { id, section: "s2" });
  assert.deepEqual(one.items.map((i) => i.id).sort(), ["c", "in", "s2"]);
  assert.equal(one.items.find((i) => i.id === "in").rot, 4);
  assert.equal(one.shorter, undefined);
  await refused("get_whiteboard", { id, section: "in" }, /is not a section, it is a sticky/);
  await refused("get_whiteboard", { id, section: "nope" }, /s2 \(Small\)/);
  clock += 10 * 60000;
  await ok("update_items", { id, items: [{ id: "in", text: "Other" }] });
  const vs = await ok("list_versions", { id }), old = await ok("get_whiteboard", { id, section: "s2", version: vs[1].version });
  assert.equal(old.items.find((i) => i.id === "in").text, "In");
  assert.match(old.note, /As it was then/);
  assert.equal((await board(id)).items.in.text, "Other");
});

test("votes are of the page, and of the section alone when one is read", async () => {
  const id = await make(), vote = (n, x, y) => ({ op: "item.add", id: n, item: { kind: "sticker", name: "thumbs-up", x, y, w: 40, h: 40 } });
  await person(id, [
    { op: "item.add", id: "s1", item: { kind: "section", x: 0, y: 0, w: 400, h: 400, title: "Ideas" } },
    { op: "item.add", id: "in", item: sticky(20, 20, { parent: "s1", text: "In" }) }, { op: "item.add", id: "out", item: sticky(1000, 20, { text: "Out" }) },
    vote("v1", 30, 30), vote("v2", 1010, 30), vote("v3", 1030, 50),
  ]);
  const of = (r) => r.votes?.map((v) => [v.id, v.votes]);
  assert.deepEqual(of(await ok("get_whiteboard", { id })), [["out", 2], ["in", 1]]);
  assert.deepEqual(of(await ok("get_whiteboard", { id, section: "s1" })), [["in", 1]]);
});

test("an item moved onto a section joins it and leaves it again, and a section drawn round things takes them in", async () => {
  const id = await make();
  await person(id, [
    { op: "item.add", id: "s", item: { kind: "section", x: 1000, y: 0, w: 400, h: 400, title: "Later" } },
    { op: "item.add", id: "a", item: sticky(0, 0) }, { op: "item.add", id: "b", item: sticky(0, 200, { group: "g" }) }, { op: "item.add", id: "c", item: sticky(200, 200, { group: "g" }) }, { op: "item.add", id: "l", item: sticky(20, 350, { locked: true }) },
  ]);
  let r = await ok("update_items", { id, items: [{ id: "a", x: 1020, y: 20 }] });
  assert.match(r.notes.join(), /a is in section s now/);
  assert.equal((await board(id)).items.a.parent, "s");
  r = await ok("update_items", { id, items: [{ id: "a", x: 0, y: 0 }] });
  assert.match(r.notes.join(), /a is not in section s any more/);
  assert.equal((await board(id)).items.a.parent, undefined);
  // said outright, it stays where it was said
  await ok("update_items", { id, items: [{ id: "a", x: 1020, y: 20, section: null }] });
  assert.equal((await board(id)).items.a.parent, undefined);
  r = await ok("update_items", { id, items: [{ id: "b", x: 0, y: 220 }] });
  assert.match(r.notes.join(), /b is in a group with c, which stayed where it is/);
  clock += 5000;
  r = await ok("add_items", { id, items: [{ kind: "section", ref: "new", title: "Round them", x: -20, y: 180, w: 500, h: 300 }, sticky(300, 360, { ref: "n" })] });
  const [sec, n] = r.added.map((x) => x.id), b = await board(id);
  assert.deepEqual([b.items.b.parent, b.items.c.parent, b.items[n].parent, b.items.l.parent], [sec, sec, sec, undefined]);
  assert.equal(r.added[1].section, sec);
  assert.match(r.notes.join(), new RegExp(`b, c, ${n} are in section ${sec} now`));
  // resized, it lets go what no longer lies in it
  await ok("update_items", { id, items: [{ id: sec, w: 200 }] });
  assert.equal((await board(id)).items.c.parent, undefined);
  assert.equal((await board(id)).items.b.parent, sec);
  await ok("undo_change", { id, writes: 1 });
  assert.equal((await board(id)).items.c.parent, sec);
});

const png = (w, h) => { const b = Buffer.alloc(33); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const put = (id, p, data) => fetch(`${S.url}/api/artifacts/${id}/files/${p}`, { method: "PUT", body: data });

test("a picture keeps its shape, one that isn't there is said, and so is an unknown sticker", async () => {
  const id = await make();
  await put(id, "assets/tall.png", png(300, 600));
  await put(id, "assets/wide.svg", '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 200"></svg>');
  const r = await ok("add_items", { id, items: [{ kind: "image", src: "assets/tall.png", alt: "A tower" }, { kind: "image", src: "assets/tall.png", w: 100 }, { kind: "image", src: "assets/wide.svg" }, { kind: "image", src: "assets/none.png" }, { kind: "video", src: "assets/clip.mp4" }, { kind: "sticker", name: "me" }] });
  assert.deepEqual(r.added.slice(0, 4).map((x) => [x.w, x.h]), [[240, 480], [100, 200], [480, 120], [320, 240]]);
  assert.match(r.notes.join("\n"), new RegExp(`${r.added[3].id}: there is no file assets/none\\.png: write_file`));
  assert.match(r.notes.join("\n"), /no file assets\/clip\.mp4/);
  const b = await board(id);
  assert.deepEqual([b.items[r.added[0].id].alt, b.items[r.added[5].id].initial], ["A tower", "T"]);
  const n = Object.keys(b.items).length;
  await refused("add_items", { id, items: [{ kind: "sticky", text: "x" }, { kind: "sticker", name: "thumbsup" }] }, /no sticker "thumbsup"; did you mean thumbs-up\?/, /party, pin/);
  await refused("update_items", { id, items: [{ id: r.added[5].id, name: "tada" }] }, /no sticker "tada"/);
  await refused("whiteboard_ops", { id, ops: [{ op: "item.add", item: { kind: "sticker", x: 0, y: 0, name: "tada" } }] }, /op 1: there is no sticker/);
  assert.equal(Object.keys((await board(id)).items).length, n);
  const u = await ok("update_items", { id, items: [{ id: r.added[0].id, src: "assets/gone.png" }] });
  assert.match(u.notes.join(), /no file assets\/gone\.png/);
  const o = await ok("whiteboard_ops", { id, ops: [{ op: "item.add", id: "raw", item: { kind: "image", x: 0, y: 0, src: "assets/tall.png" } }] });
  assert.equal(o.notes, undefined);
  assert.deepEqual([(await board(id)).items.raw.w, (await board(id)).items.raw.h], [240, 480]);
});

test("how big a picture is comes from its first bytes, a phone's photo turned as it is shown", () => {
  const jpeg = (o) => {
    const exif = Buffer.from(`457869660000${"49492a0008000000"}0100${"12010300010000000"}${o}00000000000000`, "hex");
    const app = Buffer.concat([Buffer.from([0xff, 0xe1, 0, exif.length + 2]), exif]);
    return Buffer.concat([Buffer.from([0xff, 0xd8]), app, Buffer.from([0xff, 0xc0, 0, 17, 8, 0x0b, 0xb8, 0x0f, 0xa0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0]), Buffer.alloc(20)]);
  };
  assert.deepEqual(pictureSize(jpeg(1)), { w: 4000, h: 3000 });
  assert.deepEqual(pictureSize(jpeg(6)), { w: 3000, h: 4000 });
  const webp = Buffer.alloc(40); webp.write("RIFF", 0); webp.write("WEBPVP8X", 8); webp.writeUIntLE(639, 24, 3); webp.writeUIntLE(359, 27, 3);
  assert.deepEqual(pictureSize(webp), { w: 640, h: 360 });
  assert.deepEqual(pictureSize(Buffer.from('<?xml version="1.0"?><svg width="50%" height="100%" viewBox="0 0 10 20"/>')), { w: 10, h: 20 });
  assert.equal(pictureSize(Buffer.from("not a picture at all, only words")), null);
});

test("a drawing gets the box its line fills, wherever its path starts", async () => {
  assert.deepEqual(strokeBox("M0 0 L100 50"), { x: 0, y: 0, w: 100, h: 50, d: "M0 0 L100 50" });
  assert.deepEqual(strokeBox("M10 20 l30 -40 20 5z"), { x: 10, y: -20, w: 50, h: 40, d: "M0 40 l30 -40 l20 5 z" });
  assert.deepEqual([strokeBox("M0 50 A50 50 0 0 1 100 50").h, strokeBox("M0 0 C 0 100 100 100 100 0").h], [50, 75]);
  assert.equal(strokeBox("M0 0 L1 x"), null);
  assert.equal(strokeBox("L5 5"), null);
  const id = await make();
  const { added: [s] } = await ok("add_items", { id, items: [{ kind: "stroke", d: "M20 30 L120 80", x: 100, y: 100, tool: "pen" }] });
  assert.deepEqual([s.x, s.y, s.w, s.h], [120, 130, 100, 50]);
  await ok("update_items", { id, items: [{ id: s.id, d: "M0 0 L10 400" }] });
  const it = (await board(id)).items[s.id];
  assert.deepEqual([it.x, it.y, it.w, it.h], [120, 130, 10, 400]);
  await refused("add_items", { id, items: [{ kind: "stroke", d: "a wavy line" }] }, /item 1: d is an SVG path/);
});

test("many items: the answer is short, and what changed is counted whole", async () => {
  const id = await make();
  clock += 10 * 60000;
  const raw = await T.call("add_items", { id, layout: "grid", items: Array.from({ length: 300 }, (_, i) => ({ kind: "sticky", text: `Note ${i}`, ...(i < 2 ? { ref: `r${i}` } : {}) })) }), r = JSON.parse(raw);
  assert.equal(r.added, 300);
  assert.equal(r.ids.length, 300);
  assert.deepEqual(r.refs, { r0: r.ids[0], r1: r.ids[1] });
  assert.ok(r.area.w > 0);
  assert.ok(raw.length < 6000, String(raw.length));
  const [c] = await ok("list_changes", { id });
  assert.equal(c.what, "300 items added");
  const full = await T.call("list_changes", { id, change: c.change }), f = JSON.parse(full);
  assert.equal(f.parts.length, 30);
  assert.equal(f.more, "270 more parts, 300 in all");
  assert.ok(full.length < 8000, String(full.length));
  clock += 5000;
  await ok("add_items", { id, items: [{ kind: "sticky", text: "One more" }] });
  const [d] = await ok("list_changes", { id });
  assert.deepEqual([d.what, d.lastWrite], ["301 items added", "1 item added"]);
  assert.equal((await ok("undo_change", { id, writes: 1 })).what, "1 item added");
  assert.equal((await ok("undo_change", { id })).what, "300 items added");
  assert.equal(Object.keys((await board(id)).items).length, 0);
});

test("post-its typed up for people: by puts the writer's name on a sticky's tag, update_items changes it, null takes it off", async () => {
  const id = await make();
  const r = await ok("add_items", { id, items: [{ kind: "sticky", text: "Later hours", by: "Bo", ref: "a" }, { kind: "sticky", text: "Mine", ref: "b" }] });
  const ids = r.added.map((x) => x.id);
  let b = await board(id);
  const [a, mine] = [b.items[ids[0]], b.items[ids[1]]];
  assert.equal(a.author, "Bo");
  assert.equal(mine.author, "Tester", "among notes with names on them: the agent's own");
  const alone = await make(), one = (await ok("add_items", { id: alone, items: [{ kind: "sticky", text: "Route Canal" }] })).added[0].id;
  assert.equal((await board(alone)).items[one].author, undefined, "on a board it makes for someone no note carries the agent's name");
  await ok("update_items", { id, items: [{ id: ids[0], by: "Ama" }, { id: ids[1], by: null }] });
  b = await board(id);
  assert.equal(b.items[ids[0]].author, "Ama");
  assert.equal(b.items[ids[1]].author, undefined);
  await refused("add_items", { id, items: [{ kind: "section", title: "S", by: "Bo" }] }, /has no field "by"/);
});
