// The hosted site: an open page asks one small question every few seconds and reads its render again only when somebody
// else wrote in it (site/lib/supabase/host.mjs hello, viewer/known.js).
import test from "node:test";
import assert from "node:assert/strict";
import { knowing, newsOf } from "../viewer/known.js";
const { hosted } = await import("./fake-supabase.mjs");
const good = (r, what) => { assert.ok(r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r; };
const said = (r) => { const t = String(r.body), of = (k) => new RegExp(`^${k}: ?(.*)$`, "m").exec(t)?.[1]; return { retry: Number(of("retry")), id: of("id"), ...JSON.parse(of("data")) }; };

test("the hello says the render's revision; the page's own saves aren't news, an agent's on another instance is", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("sheet", "Orders"), at = `/api/artifacts/${id}`, two = w.newHost(), known = knowing();
  const hello = async (host, last) => said(good(await a.call("GET", `/api/events?of=${id}`, null, host, last ? { "last-event-id": last } : {}), "hello"));
  const first = await hello();
  assert.ok(Number.isInteger(first.rev));
  assert.equal(known.has(first.rev), false);        // nothing read yet
  known.read(first.rev);
  assert.equal(known.has((await hello()).rev), true);
  for (const v of ["one", "two", "three"]) {
    const r = good(await a.call("POST", `${at}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [[v]] }] }), v);
    known.answered(r.headers["x-openrender-rev"], `${at}/sheet/ops`);
  }
  const mine = await hello();
  assert.ok(mine.rev > first.rev);
  assert.equal(known.has(mine.rev), true);
  good(await a.call("POST", `${at}/sheet/ops`, { ops: [{ op: "cells.set", at: "B1", values: [["agent"]] }] }, two), "an agent, on the other instance");
  const theirs = await hello();
  assert.equal(known.has(theirs.rev), false);
  // a save of the page's own on top of it doesn't hide it
  known.answered(good(await a.call("POST", `${at}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["four"]] }] }), "four").headers["x-openrender-rev"], `${at}/sheet/ops`);
  assert.equal(known.has((await hello()).rev), false);
  known.read((await hello()).rev);
  assert.equal(known.has((await hello()).rev), true);
  // a comment is news too
  good(await a.call("POST", `${at}/comments`, { anchor: { type: "cell", sheet: "s1", cell: "A1" }, text: "Is this right?" }, two), "a comment there");
  assert.equal(known.has((await hello()).rev), false);
});

test("nothing new for a while: asked less often, and at once as often again when something is", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("doc", "Notes");
  const hello = async (last) => said(good(await a.call("GET", `/api/events?of=${id}`, null, undefined, last ? { "last-event-id": last } : {}), "hello"));
  const now = await hello(), ago = (ms) => `${now.id.split("-")[0]}-${Date.now() - ms}`;
  assert.equal(now.retry, 5000);
  assert.equal((await hello(ago(60e3))).retry, 5000);
  assert.equal((await hello(ago(3 * 60e3))).retry, 15000);
  assert.equal((await hello(ago(20 * 60e3))).retry, 30000);
  const long = ago(20 * 60e3);
  assert.equal((await hello(long)).id, long);        // since when it has been the same goes on
  assert.equal((await hello("nonsense")).retry, 5000);
  const old = ago(20 * 60e3);
  good(await a.call("PATCH", `/api/artifacts/${id}`, { title: "Notes 2" }), "renamed");
  assert.equal((await hello(old)).retry, 5000);
});

test("another render of the person's that changed is named, never someone else's; a deleted one changes nothing", async (t) => {
  const w = hosted(t), a = w.person("ann"), b = w.person("bob"), id = await a.make("doc", "Notes"), sheet = await a.make("sheet", "Costs"), his = await b.make("doc", "His"), news = newsOf();
  const hello = async (who = a, of = id) => said(good(await who.call("GET", `/api/events?of=${of}`), "hello"));
  const first = await hello();
  assert.deepEqual(Object.keys(first.others), [sheet]);
  assert.deepEqual(news(first.others), { changed: [], made: true });
  good(await a.call("POST", `/api/artifacts/${sheet}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [[1]] }] }), "the sheet");
  assert.deepEqual(news((await hello()).others), { changed: [sheet], made: false });
  assert.deepEqual(news((await hello()).others), { changed: [], made: false });
  const more = await a.make("doc", "New");
  assert.deepEqual(news((await hello()).others), { changed: [more], made: true });
  good(await a.call("DELETE", `/api/artifacts/${more}`), "deleted");
  assert.deepEqual(news((await hello()).others), { changed: [], made: false });
  // someone else's: no revision, and only their own others
  const theirs = await hello(b, id);
  assert.equal(theirs.rev, null);
  assert.deepEqual(Object.keys(theirs.others), [his]);
});

test("what this page knows: its own saves join up in any order, a gap is somebody else's", () => {
  const k = knowing(), ops = "/api/artifacts/x/deck/ops";
  k.read(10);
  k.answered("11-12", ops);
  assert.equal(k.has(12), false);
  k.answered("10-11", ops);
  assert.equal(k.has(12), true);
  k.answered("13-14", ops);              // somebody wrote 13
  assert.equal(k.has(14), false);
  k.read(13);
  assert.equal(k.has(14), true);
  assert.equal(k.has(15), false);
  assert.equal(k.has(null), false);
  for (const odd of [null, "", "14-14", "x", "15"]) assert.equal(k.answered(odd, ops), null);
  assert.equal(k.has(15), false);
});

test("what this page saved but doesn't draw itself is news to it: a version put back, a file brought in, an agent's change undone", () => {
  const at = "/api/artifacts/x";
  for (const url of [`${at}/canvas/ops`, `${at}/board/ops`, `${at}/deck/ops`, `${at}/sheet/ops`, `${at}/doc/tabs/t1`, `${at}/dash/write`, `${at}/ds/upload?path=a.woff2&client=c`, `${at}/comments/c1/replies`, `${at}/files/assets/a.png`]) {
    const k = knowing(); k.read(5);
    assert.equal(k.answered("5-6", url), "drawn", url);
    assert.equal(k.has(6), true, url);
  }
  for (const url of [`${at}/versions/v1/restore`, `${at}/sheet/versions/v1/restore`, `${at}/dash/versions/v1/restore`, `${at}/doc/tabs/t1/versions/v1/restore`, `${at}/sheet/import?format=xlsx`, "/api/artifacts/import?file=talk.pptx", `${at}/doc/word`, `${at}/changes/c1/undo`, at, new URL(`http://x${at}/versions/v1/restore`)]) {
    const k = knowing(); k.read(5);
    assert.equal(k.answered("5-6", url), "to read", String(url));
    assert.equal(k.has(6), false, String(url));
    assert.equal(k.answered("5-5", url), null);
  }
});
