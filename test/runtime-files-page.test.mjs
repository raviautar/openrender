// The files a render keeps, on the page: window.openrender.files in the frame (viewer/render-bridge.js), the page's side
// (viewer/render-host.js, viewer/render-files.js), the previews it makes (viewer/file-preview.js), the question, and the
// list in Details (viewer/files-panel.js). The server is the stand-in of files-page-kit.mjs.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./helpers.mjs";
import { page, press, FakeServer, useServer, openFrame, until, wait, code, words, plain, pic, drawn, MB } from "./files-page-kit.mjs";

let n = 0;
async function setup(t, opts = {}, state = {}) {
  const s = useServer(Object.assign(new FakeServer(`r${++n}`), state));
  const f = await openFrame(s.id, opts);
  t.after(() => f.rt.detach());
  return { s, ...f };
}
const text = (name, body = name) => new File([body], name, { type: "text/plain" });

// ---------- the calls

test("add, list, get, preview, save and delete: what each answers", async (t) => {
  const saved = [];
  const { s, files, urls } = await setup(t, { save: async (f) => { saved.push(f); return true; } });
  const sent = [];
  const a = await plain(files.add(pic(), { onProgress: (now, total) => sent.push([now, total]) }));
  assert.deepEqual({ ...a, id: 0, at: 0 }, { id: 0, name: "lunch.jpg", type: "image/jpeg", size: pic().size, at: 0, shared: false, by: "you", canDelete: true, picture: true });
  assert.deepEqual(sent.at(-1), [pic().size, pic().size]);
  const b = await files.add(new Blob(["a,b"]), { shared: true, name: "prices.csv" });
  assert.deepEqual([b.name, b.shared], ["prices.csv", true]);
  const mine = await plain(files.list()), all = await plain(files.list({ shared: true }));
  assert.deepEqual([mine.files.map((f) => f.name), mine.shared, mine.access, mine.kept], [["lunch.jpg"], false, "yes", 1]);
  assert.deepEqual([mine.used, mine.room], [s.bytes(), 1e9 - s.bytes()]);
  assert.deepEqual(all.files.map((f) => f.name), ["prices.csv"]);
  assert.deepEqual((await files.list(true)).files.map((f) => f.name), ["prices.csv"], "true means shared, as with storage");
  const back = await files.get(b.id);
  assert.ok(back instanceof File);
  assert.deepEqual([back.name, back.type, await back.text()], ["prices.csv", "text/csv", "a,b"]);
  const url = await files.preview(a.id);
  assert.match(url, /^blob:/);
  assert.equal(await files.preview(a.id), url, "one address for each file");
  assert.equal(await files.preview(b.id), null);
  assert.deepEqual(await plain(files.save(b.id)), { saved: true });
  assert.equal(saved[0].name, "prices.csv");
  assert.deepEqual(await plain(files.delete(a.id)), { id: a.id, deleted: true });
  assert.equal(urls.size, 0, "its picture is let go");
  assert.deepEqual(await plain(files.delete(a.id)), { id: a.id, deleted: false });
  assert.equal(await code(files.get(a.id)), "no_file");
  assert.equal(await files.preview(a.id), null);
});

test("a list of files, or something that isn't a file, is refused in words", async (t) => {
  const { s, files, toHost, heard } = await setup(t);
  assert.match(await words(files.add([text("a"), text("b")])), /one file/);
  for (const x of ["text", null, {}, { size: 3, type: "", arrayBuffer() {}, name: "x" }]) assert.equal(await code(files.add(x)), "bad_request");
  // Past the bridge: the page looks again.
  for (const [i, file] of [{ size: 3, type: "text/plain", name: "x" }, "x", null, [new Blob(["x"])]].entries()) toHost({ or: 1, ch: "rt", type: "files.add", id: `q${i}`, value: { file, name: "x" } });
  await until(() => heard.filter((m) => m.type === "answer" && /^q/.test(m.id)).length === 4);
  assert.ok(heard.filter((m) => /^q/.test(m.id)).every((m) => m.ok === false && m.error.code === "bad_request"));
  assert.deepEqual(s.seen("POST", /files/), []);
});

test("another window's messages, odd ids and a path in an id reach no route", async (t) => {
  const { s, toHost, heard, files } = await setup(t);
  toHost({ or: 1, ch: "rt", type: "files.list", id: "z", value: {} }, { postMessage() { throw new Error("answered a stranger"); } });
  for (const id of ["../../other/runtime/files/f000000000000001", "f1", "", "F00000000000000A", null, {}]) {
    assert.equal(await code(files.get(id)), "no_file");
    assert.equal(await files.preview(id), null);
    assert.equal((await files.delete(id)).deleted, false);
  }
  await wait(20);
  assert.deepEqual(s.log, []);
  assert.ok(!heard.some((m) => m.id === "z"));
});

test("too big or empty is said before anything is sent, with the size rounded up", async (t) => {
  const { s, files } = await setup(t);
  const big = new File([new Uint8Array(20 * MB + 1)], "photo.mov");
  assert.equal(await words(files.add(big)), "photo.mov is 20.1 MB. A file can be at most 20 MB.");
  assert.equal(await code(files.add(big)), "too_big");
  assert.equal(await words(files.add(new File([], "notes.txt"))), "notes.txt is empty.");
  assert.deepEqual(s.log, []);
});

test("cancel: in words, the upload is stopped, one that waits is never sent", async (t) => {
  let free;
  const { s, files } = await setup(t, {}, { hold: new Promise((r) => { free = r; }) });
  const c = new AbortController(), late = new AbortController();
  const first = files.add(text("a"), { signal: c.signal }), second = files.add(text("b")), third = files.add(text("c"), { signal: late.signal });
  await until(() => s.seen("POST", /files/).length === 2);
  late.abort(); c.abort();
  assert.equal(await words(first), "Adding the file was cancelled.");
  assert.equal(await code(third), "cancelled");
  await until(() => s.aborted === 1);
  free();
  await second;
  await wait(10);
  assert.deepEqual([...s.files.values()].map((f) => f.entry.name).includes("c"), false);
});

test("onChange: what somebody else did, and a change of what is allowed; never this page's own", async (t) => {
  const { s, files, rt } = await setup(t);
  const told = [];
  const off = files.onChange((e) => told.push(e.shared));
  await files.add(text("a"));
  const client = new URL(s.seen("POST", /files/)[0][1], "http://x").searchParams.get("client");
  assert.ok(client);
  const ev = (more) => rt.onEvent({ type: "runtime", id: s.id, change: "files", ...more });
  ev({ scope: "personal", client });
  ev({ scope: "shared" });
  ev({ scope: "personal", client: "other" });
  rt.onEvent({ type: "runtime", id: "another", change: "files", scope: "shared" });
  await wait(20);
  assert.deepEqual(told, [true, false]);
  told.length = 0;
  s.allowed = false;
  rt.onEvent({ type: "runtime", id: s.id, change: "permissions" });
  await until(() => told.length === 2);
  off();
  ev({ scope: "shared" });
  await wait(20);
  assert.equal(told.length, 2);
});

// ---------- many at once

test("100 dropped files and 200 previews at once: all there, two uploads and three small calls at a time", async (t) => {
  const { s, files, win } = await setup(t, {}, { slow: 1 });
  const all = await Promise.all(Array.from({ length: 100 }, (_, i) => files.add(text(`f${i}`), { shared: true })));
  assert.equal(new Set(all.map((f) => f.id)).size, 100);
  assert.equal(s.most, 2);
  for (let i = 0; i < 200; i++) s.put(`p${i}.jpg`, { type: "image/jpeg", preview: new Blob([`small ${i}`]) });
  const { files: pics } = await files.list();
  const urls = await Promise.all(pics.map((f) => files.preview(f.id)));
  assert.equal(new Set(urls).size, 200);
  assert.ok(s.mostSmall <= 3, `${s.mostSmall} at a time`);
  // Files waiting take no place of the other calls.
  const more = Array.from({ length: 80 }, (_, i) => files.add(text(`g${i}`)));
  assert.equal((await win.storage.set("a", "1")).value, "1");
  await Promise.all(more);
});

test("a server that is busy is tried again", async (t) => {
  const { s, files } = await setup(t, {}, { busy: 2 });
  assert.equal((await files.add(text("a"))).name, "a");
  assert.equal(s.seen("POST", /files\?/).length, 3);
});

// ---------- a new frame, a changed render, a page left

test("uploads go on when the frame is swapped after an edit, and the new frame hears of them", async (t) => {
  let free;
  const { s, files, rt } = await setup(t, {}, { hold: new Promise((r) => { free = r; }) });
  for (const x of ["a", "b", "c"]) files.add(text(x)).catch(() => {});
  await until(() => s.seen("POST", /files/).length === 2);
  s.hash = "h2";                       // the same agent wrote: what was allowed still holds
  rt.detach();
  await wait(20);
  const next = await openFrame(s.id, { hash: "h2" });
  t.after(() => next.rt.detach());
  const told = [];
  next.files.onChange((e) => told.push(e.shared));
  free();
  await until(() => s.files.size === 3);
  await until(() => told.length === 3);
  assert.deepEqual(page.toasts(), []);
});

test("what couldn't finish because somebody else changed the render is said once", async (t) => {
  let free;
  const { s, files, rt } = await setup(t, {}, { hold: new Promise((r) => { free = r; }) });
  for (const x of ["a", "b", "c"]) files.add(text(x)).catch(() => {});
  await until(() => s.seen("POST", /files/).length === 2);
  Object.assign(s, { hash: "h2", allowed: false });
  rt.detach();
  const next = await openFrame(s.id, { hash: "h2" });
  t.after(() => next.rt.detach());
  free();
  await until(() => page.toasts().length);
  assert.deepEqual(page.toasts(), ["3 files weren't kept, because the render changed. Add them again."]);
  assert.equal(page.dialogs.length, 0, "no question for code that is gone");
  assert.equal(s.files.size, 0);
});

test("taken back while files go up: each says so, and nobody is asked about the ones in line", async (t) => {
  let free;
  const { s, files } = await setup(t, {}, { hold: new Promise((r) => { free = r; }) });
  const all = ["a", "b", "c", "d"].map((x) => code(files.add(text(x))));
  await until(() => s.seen("POST", /files/).length === 2);
  s.allowed = false;
  free();
  assert.deepEqual(await Promise.all(all), Array(4).fill("not_allowed"));
  assert.equal(page.dialogs.length, 0);
  s.hold = null;
  assert.equal((await files.add(text("e"))).name, "e");
  assert.equal(page.dialogs.length, 1, "a new one asks");
});

test("the browser asks before the page is left while files go up, and not after", async (t) => {
  let free;
  const { s, files } = await setup(t, {}, { hold: new Promise((r) => { free = r; }) });
  const left = () => { let held = false; page.fire("beforeunload", { preventDefault() { held = true; } }); return held; };
  assert.equal(left(), false);
  const p = files.add(text("a"));
  await until(() => s.seen("POST", /files/).length);
  assert.equal(left(), true);
  free();
  await p;
  assert.equal(left(), false);
});

// ---------- the question

test("a list never asks by itself; add and list({ask: true}) ask once, in words that say what it may do", async (t) => {
  const { s, files } = await setup(t, { title: "My <img src=x> “app”\u202e" }, { allowed: false });
  s.put("old.txt", { size: 48 * MB });
  const l = await plain(files.list());
  assert.deepEqual([l.files, l.access, l.kept], [[], "ask", 1]);
  assert.equal(page.dialogs.length, 0);
  for (const p of [files.get, files.preview, files.save, files.delete]) {
    const e = await p([...s.files.keys()][0]).catch((x) => x);
    assert.equal(e.code, "not_allowed");
    assert.equal(e.message, "The person hasn't let this render keep files. Ask with files.list({ask: true}) from a click.");
  }
  assert.equal(page.dialogs.length, 0);
  const all = await Promise.all(["a", "b", "c"].map((x) => files.add(text(x))));
  assert.equal(all.length, 3);
  assert.equal(page.dialogs.length, 1, "one question for all three");
  const [d] = page.dialogs, says = d.textContent.replace(/\s+/g, " ");
  assert.match(says, /^Let My <img src=x> app keep files\?/);
  assert.match(says, /keep the files you give it, read them again and delete them/);
  assert.match(says, /20 MB each and 1 GB in all/);
  assert.match(says, /everyone who opens it/);
  assert.match(says, /It already keeps 1 file \(48 MB\)\./);
  assert.match(says, /calls itself Claude\..*If somebody else changes it, you're asked again/);
  assert.equal(d.querySelector("img"), null);
  assert.equal((await files.list()).files.length, 4);
});

test("a no holds until a reload: add says denied, list says no, and neither asks again", async (t) => {
  const { s, files } = await setup(t, {}, { allowed: false });
  s.put("old.txt");
  page.reply = () => "no";
  const l = await plain(files.list({ ask: true }));
  assert.deepEqual([l.access, l.files, l.kept], ["no", [], 1]);
  assert.equal(await code(files.add(text("a"))), "denied");
  assert.equal((await files.list({ ask: true })).access, "no");
  assert.equal((await files.list()).access, "no");
  assert.equal(page.dialogs.length, 1);
});

test("list({ask: true}) answers the files after a yes", async (t) => {
  const { s, files } = await setup(t, {}, { allowed: false });
  s.put("old.txt", { shared: true });
  const l = await files.list({ ask: true, shared: true });
  assert.deepEqual([l.access, l.files.length], ["yes", 1]);
});

test("a visitor before the owner allowed it: no question, and who has to allow it", async (t) => {
  const { s, files } = await setup(t, {}, { allowed: false, visitor: true });
  assert.equal((await files.list({ ask: true })).access, "no");
  assert.equal(await words(files.add(text("a"))), "The owner hasn't let this render keep files yet.");
  assert.equal(await code(files.add(text("a"))), "not_here");
  assert.equal(s.asks, 0);
});

// ---------- where there are no files

test("an older or read-only view: access is no, and nothing is written", async (t) => {
  const { s } = await setup(t);
  const id = s.put("a.txt");
  for (const opts of [{ version: "v1", hash: "old" }, { readOnly: true }]) {
    const f = await openFrame(s.id, opts);
    t.after(() => f.rt.detach());
    const l = await plain(f.files.list({ ask: true }));
    assert.deepEqual([l.access, l.files, l.kept], ["no", [], 1]);
    for (const p of [f.files.add(text("x")), f.files.delete(id), f.files.get(id), f.files.save(id), f.files.preview(id)]) assert.equal(await code(p), "read_only");
  }
  assert.equal(s.files.size, 1);
});

test("a dashboard gets a clear no for every call, and no question", async (t) => {
  const { s, files } = await setup(t, { only: ["claude"], web: true });
  for (const p of [files.list(), files.list({ ask: true }), files.add(text("a")), files.get("f000000000000001")]) {
    const e = await p.catch((x) => x);
    assert.deepEqual([e.code, e.message], ["not_here", 'A dashboard can\'t keep files. Its rows are saved with claude.use("db").']);
  }
  assert.deepEqual([s.log, page.dialogs], [[], []]);
});

test("OpenRender running it by itself: what it adds and deletes stays in that page", async (t) => {
  const { s } = await setup(t);
  const kept = s.put("kept.jpg", { type: "image/jpeg", text: "PIC 900x600" });
  const f = await openFrame(s.id, { trial: "saved" });
  t.after(() => f.rt.detach());
  assert.deepEqual((await f.files.list()).files.map((x) => x.name), ["kept.jpg"]);
  const a = await plain(f.files.add(pic("new.jpg")));
  assert.deepEqual([a.name, a.picture, a.canDelete, a.by], ["new.jpg", true, true, "you"]);
  assert.deepEqual((await f.files.list()).files.map((x) => x.name), ["new.jpg", "kept.jpg"]);
  assert.deepEqual((await f.files.list({ shared: true })).files.length, 0);
  assert.equal(await (await f.files.get(a.id)).text(), await pic("new.jpg").text());
  assert.match(await f.files.preview(kept), /^blob:/);
  assert.match(await f.files.preview(a.id), /^blob:/);
  assert.equal((await f.files.delete(kept)).deleted, true);
  assert.deepEqual((await f.files.list()).files.map((x) => x.name), ["new.jpg"]);
  assert.equal(await code(f.files.get(kept)), "no_file");
  assert.equal((await f.files.save(a.id)).saved, false);
  assert.equal(await code(f.files.add(new File([], "x"))), "empty");
  const bare = await openFrame(s.id, { trial: "empty" });
  t.after(() => bare.rt.detach());
  assert.deepEqual([(await bare.files.list()).files, (await bare.files.list()).access], [[], "yes"]);
  assert.equal(await code(bare.files.get(kept)), "no_file");
  assert.ok(s.log.every(([m]) => m === "GET"), "nothing is written");
  assert.equal(s.files.size, 1);
  // Not allowed: the run sees what a person would.
  s.allowed = false;
  const closed = await openFrame(s.id, { trial: "saved" });
  t.after(() => closed.rt.detach());
  assert.deepEqual([(await closed.files.list()).access, (await closed.files.list()).kept], ["ask", 1]);
  assert.equal(page.dialogs.length, 0);
});

// ---------- previews

test("a preview is made once, right after an add or when first asked, and kept on the server", async (t) => {
  const { s, files } = await setup(t);
  const a = await files.add(pic());
  await until(() => s.files.get(a.id).preview);
  assert.equal(await s.files.get(a.id).preview.text(), "small 320x240");
  assert.deepEqual(s.seen("GET", /files\/f/), [], "nothing is read back to make it");
  const old = s.put("old.jpg", { type: "image/jpeg", text: "PIC 100x50" });
  assert.match(await files.preview(old), /^blob:/);
  await until(() => s.files.get(old).preview);
  assert.equal(await s.files.get(old).preview.text(), "small 100x50", "never bigger than it is");
  // One that can't be read here (a HEIC in Chrome): null, and not read again and again.
  const heic = s.put("x.heic", { type: "image/heic", text: "????" });
  await files.list();
  assert.deepEqual([await files.preview(heic), await files.preview(heic)], [null, null]);
  assert.equal(s.seen("GET", new RegExp(`${heic}\\?`)).length, 1);
});

test("a preview's address is let go when its file went elsewhere, and not when another scope is listed", async (t) => {
  const { s, files, urls } = await setup(t);
  const mine = s.put("a.jpg", { type: "image/jpeg", preview: new Blob(["a"]) }), all = s.put("b.jpg", { type: "image/jpeg", shared: true, preview: new Blob(["b"]) });
  await files.list(); await files.list(true);
  const [a, b] = await Promise.all([files.preview(mine), files.preview(all)]);
  await files.list();
  assert.deepEqual([urls.has(a), urls.has(b)], [true, true]);
  s.files.delete(all);
  await files.list(true);
  assert.deepEqual([urls.has(a), urls.has(b)], [true, false]);
});

test("a picture of somebody else's without a preview is null: it isn't read whole to make one", async (t) => {
  const { s, files } = await setup(t);
  const id = s.put("theirs.jpg", { type: "image/jpeg", text: "PIC 100x50", shared: true, by: "visitor", canDelete: false });
  assert.equal(await files.preview(id), null);
  assert.deepEqual(s.seen("GET", new RegExp(`${id}\\?`)), []);
  assert.deepEqual(s.seen("PUT", /./), []);
  assert.equal(await code(files.delete(id)), "not_allowed");
});

test("previewOf: 320 px, null for an SVG, for what isn't a picture and for one too big to draw", async () => {
  const { previewOf } = await import("../viewer/file-preview.js");
  assert.equal(await (await previewOf(pic("a", 1000, 4000))).text(), "small 80x320");
  assert.equal((await previewOf(pic())).type, "image/jpeg");
  drawn.length = 0;
  assert.equal(await previewOf(new Blob(["PIC 10x10"], { type: "image/svg+xml" })), null);
  const png = new Uint8Array(40);
  png.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  new DataView(png.buffer).setUint32(16, 20000); new DataView(png.buffer).setUint32(20, 20000);
  assert.equal(await previewOf(new Blob([png])), null);
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, 0x40, 0, 0x40, 0, 3, 1, 0x11, 0]);
  assert.equal(await previewOf(new Blob([jpeg])), null);
  assert.equal(drawn.length, 0, "never drawn");
  assert.equal(await previewOf(new Blob(["not a picture"])), null);
});

// ---------- Details

const flat = (el) => el.textContent.replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
async function details(t, fill, opts = {}) {
  const s = useServer(new FakeServer(`d${++n}`));
  fill(s);
  const { openFiles } = await import("../viewer/files-panel.js");
  await openFiles({ id: s.id, title: "Receipts", ...opts });
  const d = page.dialogs[0];
  t.after(() => d?.close());
  const done = () => until(() => d.getAttribute("aria-busy") !== "true");
  return { s, d, done, said: () => flat(d.querySelector('[role="status"]')), rows: () => d.querySelectorAll(".oa-files li") };
}

test("Details lists every file with its kind, size, who and when, and what room is left", async (t) => {
  const { d, rows, s } = await details(t, (s) => {
    s.put("theirs.pdf", { type: "application/pdf", size: 3 * MB, by: "visitor" });
    s.put("prices.csv", { type: "text/csv", size: 14 * 1024, shared: true, by: "agent" });
    s.put("Lunch 4 May.jpg", { type: "image/jpeg", size: 2.1 * MB, preview: new Blob(["x"]) });
  });
  assert.match(flat(d), /^Files this render keeps ?3 files, 5\.1 MB of 1 GB\. This computer has 11 GB free\./);
  assert.deepEqual(rows().map((r) => flat(r.querySelector("small"))), ["JPEG, 2.1 MB · You, May 4", "CSV, 14 KB · Shared · Claude, May 4", "PDF, 3 MB · Visitor, May 4"]);
  const id = [...s.files.keys()].at(-1), [a] = d.querySelectorAll("a[download]");
  assert.equal(a.getAttribute("href"), `/api/artifacts/${s.id}/runtime/files/${id}`);
  assert.equal(a.getAttribute("aria-label"), "Download Lunch 4 May.jpg");
  assert.equal(d.querySelectorAll("img").length, 1, "a picture only where there is one");
  assert.equal(d.querySelector("img").getAttribute("src"), `/api/artifacts/${s.id}/runtime/files/${id}/preview`);
  assert.ok(d.querySelectorAll("button, a").every((b) => flat(b) || b.getAttribute("aria-label")), "every button has a name");
  assert.ok(s.log.every(([, u]) => !/client=|hash=/.test(u)));
});

test("a file's name is text, whatever is in it", async (t) => {
  const { d } = await details(t, (s) => s.put('<img src=x onerror=alert(1)>"\u202egpj.exe', { by: "agent", byName: '<b onclick="x">“Claude”</b>' }));
  assert.equal(d.querySelector("img, b[onclick]"), null);
  assert.match(flat(d.querySelector("bdi")), /^<img src=x onerror=alert\(1\)>/);
  assert.doesNotMatch(d.innerHTML, /\u202e/);
});

test("Delete asks first, says what went, and the next file's button has the focus", async (t) => {
  const { s, d, rows, said, done } = await details(t, (s) => { for (const x of ["a.txt", "b.txt", "c.txt"]) s.put(x); });
  const bin = (i) => rows()[i].querySelector("button");
  page.reply = () => "no";
  press(bin(1));
  await wait(20);
  assert.match(flat(page.dialogs[1]), /Delete “b\.txt”\?.*can't be undone/);
  assert.equal(s.files.size, 3);
  page.reply = () => "yes";
  press(bin(1));
  await until(() => rows().length === 2);
  await done();
  assert.equal(said(), "Deleted b.txt.");
  assert.equal(document.activeElement, bin(1));
  const [, url] = s.seen("DELETE", /./)[0];
  assert.doesNotMatch(url, /client=/, "so the open render hears of it");
  press(d.querySelector('[data-do="all"]'));
  await until(() => s.files.size === 0);
  assert.match(flat(page.dialogs.at(-1)), /Delete all 2 files\?/);
  await done();
  assert.match(flat(d), /No files are kept\./);
});

test("cleared sets: who, how much, until when, put back or deleted for good one by one", async (t) => {
  const { s, d, said, done } = await details(t, (s) => {
    s.put("a.txt");
    s.cleared = [{ set: "newest00", files: 4, bytes: 9 * MB, at: "2026-12-03T10:00:00Z", until: "2027-01-02T10:00:00Z", by: "Claude" }, { set: "older000", files: 1, bytes: 1 * MB, at: "2026-12-01T10:00:00Z", until: "2026-12-31T10:00:00Z", by: "<i>X" }];
  });
  const sets = () => d.querySelectorAll(".oa-cleared li");
  assert.match(flat(sets()[0]), /^Claude cleared 4 files \(9 MB\) on Dec 3\. They can be put back until Jan 2(, 2027)?\./);
  assert.match(flat(sets()[1]), /^<i>X cleared 1 file \(1 MB\) on Dec 1\. It can be put back until Dec 31\./);
  assert.match(flat(d), /1 file, 1 byte of 1 GB, and 10 MB cleared\./);
  press(sets()[1].querySelector('[data-do="back"]'));
  await until(() => sets().length === 1);
  await done();
  assert.deepEqual(JSON.parse(s.seen("PUT", /files$/)[0][2]), { restore: true, set: "older000" });
  assert.equal(said(), "1 file is back.");
  press(sets()[0].querySelector('[data-do="gone"]'));
  await until(() => sets().length === 0);
  assert.match(s.seen("DELETE", /./)[0][1], /files\?cleared=newest00$/);
});

test("5,000 files: never more than 100 rows at a time, with a way through them", async (t) => {
  const { d, rows } = await details(t, (s) => { for (let i = 0; i < 250; i++) s.put(`f${i}.txt`); });
  const go = (w) => press(d.querySelector(`[data-do="${w}"]`)), at = () => flat(d.querySelector(".oa-files-pages span"));
  assert.deepEqual([rows().length, at()], [100, "1 to 100 of 250"]);
  go("next"); go("next");
  assert.deepEqual([rows().length, at()], [50, "201 to 250 of 250"]);
  assert.equal(d.querySelector('[data-do="next"]').getAttribute("aria-disabled"), "true");
  go("next"); go("prev");
  assert.equal(at(), "101 to 200 of 250");
});

test("a list that didn't load says so, and an error on a delete stays on the screen", async (t) => {
  const { s, d, rows, said, done } = await details(t, (s) => s.put("a.txt"));
  const was = s.route;
  s.route = async () => s.no(500, "failed", "That didn't work.");
  press(rows()[0].querySelector("button"));
  await until(() => said());
  await done();
  assert.equal(said(), "That didn't work.");
  assert.equal(rows().length, 1);
  d.close();
  const { openFiles } = await import("../viewer/files-panel.js");
  await openFiles({ id: s.id });
  assert.match(flat(page.dialogs.at(-1)), /That didn't work/);
  page.dialogs.at(-1).close();
  s.route = was;
});

test("what this render may do has a row for files, taken back there; the files stay", async (t) => {
  const { openRuntimePermissions } = await import("../viewer/render-permissions.js");
  const s = useServer(new FakeServer(`d${++n}`));
  s.put("a"); s.put("b", { shared: true });
  await openRuntimePermissions({ id: s.id, title: "T" });
  const [d] = page.dialogs;
  t.after(() => d.close());
  assert.match(flat(d), /Keep files 2 files, which stay when you take this back ?Take back/);
  press(d.querySelector("[data-n]"));
  await until(() => !s.allowed);
  assert.deepEqual(JSON.parse(s.seen("DELETE", /allow$/)[0][2]), { what: "files" });
  await until(() => /Nothing yet/.test(flat(d)));
  assert.equal(s.files.size, 2);
});

test("the Storage menu: files have their row and their list, and clearing data says they stay", async (t) => {
  const { detailsItems, loadStorage } = await import("../viewer/details.js");
  const s = useServer(new FakeServer(`d${++n}`));
  s.put("a");
  const { fetch } = globalThis;
  t.after(() => { globalThis.fetch = fetch; });
  globalThis.fetch = async (u, o) => (/\/storage$/.test(u) && !/runtime/.test(u) ? Response.json({ total: 48e6, parts: [{ label: "Saved data", bytes: 100 }, { label: "Files", bytes: 48e6 }] }) : fetch(u, o));
  const A = { id: s.id, type: "code", title: "T" };
  await loadStorage(s.id);
  const menu = () => detailsItems(A).find((i) => i.label === "Storage").items.filter((i) => i !== "-");
  assert.deepEqual(menu().map((i) => [i.label, i.hint]), [["Saved data", "100 B"], ["Files", "1, 48 MB"], ["Show the files it keeps", undefined], ["Clear saved data", undefined]]);
  menu()[2].onSelect();
  await until(() => page.dialogs.length);
  assert.match(flat(page.dialogs[0]), /Files this render keeps/);
  page.dialogs[0].close();
  s.overview = () => ({ storage: { personal: { keys: 2, bytes: 10 }, shared: { keys: 0, bytes: 0 } }, files: { personal: { files: 11 }, shared: { files: 1 } } });
  page.reply = () => "no";
  menu().at(-1).onSelect();
  await until(() => page.dialogs.length > 1);
  assert.match(flat(page.dialogs[1]), /The 12 files it keeps stay\./);
  // A visitor is told of the shared ones only, and has no list to open.
  s.overview = () => ({ storage: {}, files: { allowed: true, shared: { files: 3 }, limit: {} } });
  await loadStorage(s.id);
  assert.deepEqual(menu().map((i) => [i.label, i.hint]), [["Saved data", "100 B"], ["Files", "3, 48 MB"], ["Clear saved data", undefined]]);
});

test("a copy says which files came along", async () => {
  const { copiedWords } = await import("../viewer/render-call.js");
  assert.equal(copiedWords(null), "");
  assert.equal(copiedWords({ copied: 0, left: 0 }), "");
  assert.equal(copiedWords({ copied: 3, left: 9 }), "3 shared files came along. Your own 9 stay with the original.");
  assert.equal(copiedWords({ copied: 1, left: 1 }), "1 shared file came along. Your own 1 stays with the original.");
  assert.equal(copiedWords({ copied: 0, left: 2 }), "The 2 files it keeps stay with the original.");
});

test("Delete all asks about the files there are now, and deletes only those", async (t) => {
  const { s, d, said, done } = await details(t, (s) => { s.put("a.txt"); s.put("b.txt"); });
  s.put("late.txt", { by: "visitor" });
  page.reply = () => "no";
  press(d.querySelector('[data-do="all"]'));
  await until(() => page.dialogs.length === 2);
  assert.match(flat(page.dialogs.at(-1)), /Delete all 3 files\?/);
  await done();
  page.reply = (el) => { if (/Delete all/.test(el.textContent)) s.put("later.txt"); return "yes"; };
  press(d.querySelector('[data-do="all"]'));
  await until(() => /Nothing was deleted/.test(said()));
  assert.equal(s.files.size, 4);
  assert.match(flat(d), /later\.txt/, "the list shows what came in");
});

test("a render deleted while a file goes up is said so", async (t) => {
  const { s, files } = await setup(t);
  s.deleted = true;
  assert.equal(await words(files.add(text("a"))), "This render was deleted.");
});

test("a file that can't be read is named; a server away for a moment is tried again", async (t) => {
  const { s, files } = await setup(t), folder = text("Holiday");
  s.away = 1;
  assert.equal((await files.add(text("b.txt"))).name, "b.txt");
  s.away = 99;
  assert.match(await words(files.add(text("c.txt"))), /^c\.txt wasn't kept: OpenRender can't be reached\. Check that it's running, then try again\.$/);
  s.away = 0;
  const { whyNotRead } = await import("../viewer/render-files.js");
  folder.slice = () => ({ arrayBuffer: async () => { throw new DOMException("x", "NotFoundError"); } });
  assert.match(await whyNotRead(folder), /^Holiday can't be read\. A folder can't be kept, and a file that was moved has to be picked again\.$/);
  assert.equal(await whyNotRead(text("d")), null);
});

// ---------- the skill's two examples, as they are written there

const SKILL = fs.readFileSync(path.join(ROOT, "skills", "render-runtime", "SKILL.md"), "utf8");
const EXAMPLES = fs.readFileSync(path.join(ROOT, "skills", "render-runtime", "examples.md"), "utf8");
const example = (title) => EXAMPLES.slice(EXAMPLES.indexOf(`## ${title}`)).match(/```html\n([\s\S]*?)```/)[1];
async function runExample(t, title, state = {}, server = null) {
  const s = useServer(server || Object.assign(new FakeServer(`e${++n}`), { allowed: false, ...state }));
  const html = example(title), script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  const f = await openFrame(s.id, { hash: s.hash, window: { html: html.replace(/^<!doctype html>|<(title|style|script)>[\s\S]*?<\/\1>/g, "") }, save: async () => true });
  t.after(() => f.rt.detach());
  f.win.claude.complete = async (q, o) => { s.asked = (s.asked || 0) + 1; if (s.claudeSays instanceof Error) throw s.claudeSays; const name = o.files[0].name; return { shop: `Shop of ${name}`, date: "2026-05-04", total: 12.5 }; };
  f.run(script, title);
  const $ = (id) => f.document.getElementById(id);
  const button = (text, k = 0) => f.document.querySelectorAll("button").filter((b) => b.textContent === text)[k];
  const has = (id, re) => until(() => re.test(flat($(id)))).catch(() => assert.match(flat($(id)), re));
  const pick = async (...files) => { f.win.openrender.pickFiles = null; const before = f.document.createElement; f.document.createElement = (tag) => { const el = before.call(f.document, tag); if (tag === "input") { el.click = () => { el.files = files; el.dispatchEvent({ type: "change" }); }; } return el; }; };
  return { s, ...f, $, button, has, pick, click: (b) => b.onclick({}) };
}

test("the skill's receipt tracker: from empty, through a no, a file too big, Claude away, a change made elsewhere, a delete", async (t) => {
  const r = await runExample(t, "A receipt tracker"), { s, $, has } = r;
  await has("sum", /^No receipts yet\.$/);
  assert.equal(page.dialogs.length, 0, "nothing is asked on load");
  const big = new File([new Uint8Array(21 * MB)], "huge.jpg");
  await r.pick(pic("a.jpg"), big, pic("b.jpg"));
  r.click($("add"));
  await has("sum", /^Total 25\.00$/);
  assert.equal(page.dialogs.length, 1);
  await has("say", /^huge\.jpg is 21 MB\. A file can be at most 20 MB\.$/);
  assert.match(flat($("list")), /Shop of b\.jpg, 2026-05-04.*Shop of a\.jpg, 2026-05-04/);
  await until(() => $("list").querySelectorAll("img").every((i) => /^blob:/.test(i.src)));
  // Claude is signed out: the photo stays, with a button that works later.
  s.claudeSays = new Error("Claude Code is signed out.");
  await r.pick(pic("c.jpg"));
  r.click($("add"));
  await has("say", /signed out/);
  await has("list", /c\.jpg: not read yet/);
  s.claudeSays = null;
  r.click(r.button("Read it"));
  await has("sum", /^Total 37\.50$/);
  // An agent puts one there and takes one away.
  s.put("agent.jpg", { type: "image/jpeg", by: "agent" });
  s.files.delete([...s.files.keys()][0]);
  r.rt.onEvent({ type: "runtime", id: s.id, change: "files", scope: "personal" });
  await has("list", /^agent\.jpg: not read yet/);
  await has("sum", /^Total 25\.00$/);
  r.click(r.button("Delete", 1));
  await has("sum", /^Total 12\.50$/);
  assert.equal(s.store.size, 2, "its details went with it; those of the file taken away are left alone");
});

test("the skill's receipt tracker says how many are kept, shows them after a yes, and says a no", async (t) => {
  const r = await runExample(t, "A receipt tracker");
  for (const x of ["a.jpg", "b.jpg"]) r.s.put(x, { type: "image/jpeg" });
  r.rt.onEvent({ type: "runtime", id: r.s.id, change: "files", scope: "personal" });
  await r.has("sum", /^2 kept, but this page has to ask you before it shows them\.$/);
  assert.equal(r.$("show").hidden, false);
  page.reply = () => "no";
  r.click(r.$("show"));
  await r.has("sum", /^2 kept, but this page can't show them here\.$/);
  assert.equal(r.$("show").hidden, true);
  await r.pick(pic("c.jpg"), pic("d.jpg"));
  r.click(r.$("add"));
  await r.has("say", /^You said no to that\. Reload the page to be asked again\.$/);
  assert.equal(r.s.files.size, 2);
  const again = await runExample(t, "A receipt tracker", {}, Object.assign(new FakeServer(`e${++n}`), { allowed: false, files: r.s.files }));
  await again.has("sum", /^2 kept/);
  again.click(again.$("show"));
  await again.has("list", /a\.jpg: not read yet/);
});

test("the skill's receipt tracker: photos picked together are kept though the render is edited, and the rest can be read later", async (t) => {
  let free;
  const r = await runExample(t, "A receipt tracker", { allowed: true, hold: new Promise((f) => { free = f; }) }), { s, $, has } = r;
  const photos = Array.from({ length: 6 }, (_, i) => pic(`p${i}.jpg`));
  await r.pick(...photos);
  r.click($("add"));
  await until(() => s.seen("POST", /files\?/).length === 2);
  s.hash = "h2";
  r.rt.detach();
  const next = await runExample(t, "A receipt tracker", {}, s);
  free();
  await until(() => s.files.size === 6);
  assert.deepEqual(page.toasts(), []);
  next.rt.onEvent({ type: "runtime", id: s.id, change: "files", scope: "personal" });
  await next.has("list", /p0\.jpg: not read yet/);
  // Claude takes ten a minute: what it didn't get to has one button.
  let asked = 0;
  next.f = next.win.claude.complete;
  next.win.claude.complete = async (q, o) => { if (++asked > 4) throw Object.assign(new Error("This render is asking Claude too often. Wait a minute."), { code: "rate" }); return { shop: "S", date: "2026-05-04", total: asked === 1 ? "12,50" : 2 }; };
  assert.equal(next.$("rest").textContent, "Read the 6 new ones");
  next.click(next.$("rest"));
  await next.has("say", /too often/);
  await until(() => next.$("rest").textContent === "Read the 2 new ones");
  assert.equal(next.$("rest").hidden, false);
  await next.has("sum", /^Total 6\.00$/);
});

test("the skill's file drop: from empty, a drop with one too big, a CSV opened, saved, deleted, another's file", async (t) => {
  const r = await runExample(t, "A shared file drop"), { s, $, has } = r;
  await has("none", /^Nothing here yet\.$/);
  const drop = (...files) => r.document.ondrop({ preventDefault() {}, dataTransfer: { files } });
  drop(text("notes.txt"), new File([new Uint8Array(21 * MB)], "huge.mov"), new File(['name;price\n"Tea; ""green""";3\nCoffee;2\n'], "prices.csv"), new File([], "none.txt"));
  await until(() => s.files.size === 2);
  await has("files", /^NameSizeAddedBy.*prices\.csv1 KB.*You.*notes\.txt1 KB/);
  await has("say", /huge\.mov is 21 MB\. A file can be at most 20 MB\./);
  await has("say", /none\.txt is empty\./);
  assert.equal($("up").children.length, 0, "no bar is left behind");
  assert.equal(page.dialogs.length, 1);
  assert.equal([...s.files.values()].every((f) => f.entry.shared), true);
  r.click(r.button("Open"));
  await until(() => $("csv").querySelectorAll("tr").length === 3);
  assert.deepEqual($("csv").querySelectorAll("tr").map((x) => x.children.map((c) => c.textContent)), [["name", "price"], ['Tea; "green"', "3"], ["Coffee", "2"]]);
  // A visitor's file comes in: its name is text, and who it's from is said.
  s.put("<img src=x>.txt", { shared: true, by: "visitor", canDelete: false });
  r.rt.onEvent({ type: "runtime", id: s.id, change: "files", scope: "shared" });
  await has("files", /<img src=x>\.txt.*A visitor/);
  assert.equal($("files").querySelector("img"), null);
  const rows = $("files").querySelectorAll("tr");
  assert.deepEqual(rows.slice(1).map((x) => x.querySelectorAll("button").map((b) => b.textContent)), [["Save"], ["Save", "Open", "Delete"], ["Save", "Delete"]]);
  r.click(r.button("Save"));
  r.click(r.button("Delete"));
  await until(() => s.files.size === 2);
  await until(() => $("files").querySelectorAll("tr").length === 3);
});

test("the skill's file drop: 100 files at once, and a no said once", async (t) => {
  const r = await runExample(t, "A shared file drop", { slow: 1 });
  const all = Array.from({ length: 100 }, (_, i) => text(`f${i}.txt`));
  r.document.ondrop({ preventDefault() {}, dataTransfer: { files: all } });
  await until(() => r.$("files").querySelectorAll("tr").length === 101, 10000);
  assert.equal(flat(r.$("say")), "");
  const no = await runExample(t, "A shared file drop");
  page.reply = () => "no";
  no.document.ondrop({ preventDefault() {}, dataTransfer: { files: all.slice(0, 5) } });
  await no.has("say", /^You said no to keeping files\. Reload the page to be asked again\.$/);
  await until(() => no.$("up").children.length === 0);
  assert.equal(page.dialogs.length, 1);
});

test("the skill uses only calls that are there", async (t) => {
  const { win } = await setup(t);
  const calls = new Set([...SKILL.matchAll(/\bfiles\.([a-zA-Z]+)\(/g)].map((m) => m[1]).filter((c) => !["map", "filter"].includes(c)));
  for (const c of calls) assert.equal(typeof win.openrender.files[c], "function", c);
  assert.deepEqual([...Object.keys(win.openrender.files)].sort(), [...calls].sort(), "and names every one");
});
