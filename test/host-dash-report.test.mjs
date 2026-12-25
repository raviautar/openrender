// The hosted site: opening a dashboard is no edit. Its page sends what it found (POST dash/report); that isn't in the
// render's row, whose date, agent's name and number stay, and an agent answered by another instance reads the latest one.
import test from "node:test";
import assert from "node:assert/strict";
import { hosted } from "./fake-supabase.mjs";

const good = (r, what) => { assert.ok(r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const AGENT = { "x-openrender-agent": "Claude" };
const found = (html, at, state = "passed") => ({ check: { state, page: [], at }, runs: null, page: { at, width: 1440, filters: {}, html }, showing: "published" });
async function figures(w, a) {
  const id = await a.make("data", "Figures"), at = `/api/artifacts/${id}/dash`;
  const { seq } = good(await a.call("POST", `${at}/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>Rye sold</h1>" } }] }, w.host(), AGENT), "written by an agent");
  const open = async (html, when, host, state) => {
    good(await a.call("POST", `${at}/report`, { check: { state: "checking", page: [], at: when }, seq, showing: "published" }, host), "it is checking");
    return good(await a.call("POST", `${at}/report`, { ...found(html, when, state), seq }, host), "what it found");
  };
  return { id, at, open };
}

test("a dashboard only opened stays where it is in Your renders, with its agent's name, and other pages have nothing to read again", async (t) => {
  const w = hosted(t), a = w.person("ann"), { id, open } = await figures(w, a), top = await a.make("doc", "Notes");
  const was = structuredClone(w.row(id)), list = async () => good(await a.call("GET", "/api/artifacts"), "the list"), names = (l) => (l.artifacts || l).map((x) => x.id);
  assert.deepEqual(names(await list()), [top, id]);
  await open("<h1>Rye sold: 12</h1>", "2026-12-25T10:00:00.000Z");
  await open("<h1>Rye sold: 13</h1>", "2026-12-25T11:00:00.000Z", w.newHost());
  const now = w.row(id);
  for (const k of ["rev", "updated_at", "content", "card"]) assert.deepEqual(now[k], was[k], k);
  assert.deepEqual(names(await list()), [top, id]);
});

test("an agent answered by another instance reads what the page found last, wherever it was sent; a person's page doesn't wait for it", async (t) => {
  const w = hosted(t), a = w.person("ann"), { id, at, open } = await figures(w, a), two = w.newHost();
  const report = async (host) => good(await a.call("GET", `${at}/report?wait=0`, null, host, AGENT), "the report");
  assert.equal((await report(two)).check, undefined, "nobody opened it yet");
  await open("<h1>Rye sold: 12</h1>", "2026-12-25T10:00:00.000Z");
  const r = await report(two);
  assert.equal(r.check.state, "passed"); assert.equal(r.fresh, true); assert.match(r.page.html, /12/);
  await open("<h1>Rye sold: 13</h1>", "2026-12-25T11:00:00.000Z", two, "failed");
  assert.match((await report()).page.html, /13/); assert.equal((await report()).check.state, "failed");
  assert.match(good(await a.call("GET", at, null, w.newHost(), AGENT), "read whole").report.page.html, /13/);
  // it is read for whom it is for only
  const gets = [], three = w.newHost();
  w.db.H.before = (i) => { if (i.op === "download") gets.push(i.p); return null; };
  good(await a.call("GET", at, null, three), "a person's page");
  assert.deepEqual(gets.filter((p) => /report/.test(p)), []);
  w.db.H.before = null;
  assert.equal((await w.person("bob").call("GET", `${at}/report?wait=0`, null, two, AGENT)).status, 404);
  assert.ok([...w.db.files.keys()].some((p) => p.startsWith(`ann/${id}/`)), "among its own files, which go with it");
});

test("a report that can't be kept for the others is no fault of the page's, and one in a row from before is read until a newer one comes", async (t) => {
  const w = hosted(t), a = w.person("ann"), { id, at, open } = await figures(w, a), report = async (host) => good(await a.call("GET", `${at}/report?wait=0`, null, host, AGENT), "the report");
  const old = found("<h1>Rye sold: 9</h1>", "2026-12-24T10:00:00.000Z");
  for (const k of ["check", "page"]) w.row(id).content.files[`project/report/${k}.json`] = JSON.stringify({ ...old[k], showing: "published", seq: 1 });
  w.row(id).rev++;
  assert.match((await report(w.newHost())).page.html, /: 9/);
  w.db.H.before = (i) => (i.op === "upload" ? "fetch failed" : null);
  await open("<h1>Rye sold: 12</h1>", "2026-12-25T10:00:00.000Z");
  assert.match((await report()).page.html, /12/, "here it is");
  w.db.H.before = null;
  await open("<h1>Rye sold: 13</h1>", "2026-12-25T11:00:00.000Z");
  const two = w.newHost();
  assert.match((await report(two)).page.html, /13/);
  // a real edit: the row no longer has the old one, and both still say the last
  good(await a.call("POST", `${at}/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>Spelt sold</h1>" } }] }, two, AGENT), "written again");
  assert.deepEqual(Object.keys(w.row(id).content.files).filter((f) => f.startsWith("project/report/")), []);
  for (const h of [w.host(), two, w.newHost()]) assert.match((await report(h)).page.html, /13/);
});

test("a site of before that worked on it meanwhile put its report in the row: the later of the two is read, either way round", async (t) => {
  const w = hosted(t), a = w.person("ann"), { id, at, open } = await figures(w, a), report = async (host) => good(await a.call("GET", `${at}/report?wait=0`, null, host, AGENT), "the report").page.html;
  const before = (html, when) => { const x = found(html, when), row = w.row(id); for (const k of ["check", "page"]) row.content.files[`project/report/${k}.json`] = JSON.stringify({ ...x[k], showing: "published", seq: 1 }); row.rev++; };
  await open("<h1>Rye sold: 12</h1>", "2026-12-25T10:00:00.000Z");
  before("<h1>Rye sold: 13</h1>", "2026-12-25T11:00:00.000Z");
  assert.match(await report(), /13/, "in the instance that has the older one"); assert.match(await report(w.newHost()), /13/, "and in a new one");
  await open("<h1>Rye sold: 14</h1>", "2026-12-25T12:00:00.000Z");
  w.row(id).rev++;      // (the row, its report from before still in it, is read again)
  assert.match(await report(), /14/); assert.match(await report(w.newHost()), /14/);
});
