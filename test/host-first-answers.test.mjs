// The hosted site: a render's page brings the answers to the first things it asks, at its end (site/lib/supabase/host.mjs
// firstAnswers, viewer/first-answers.js): the same as the server's own, on one look at the render's row.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { hosted } from "./fake-supabase.mjs";
import { firstAnswers } from "../viewer/first-answers.js";

// The page as it arrives: what it says at once, and all of it, with what its last script leaves for the viewer.
const open = async (w, p, id, host = w.host()) => {
  const r = await host.handle({ method: "GET", url: `/a/${id}`, headers: {}, body: null }, p.ctx);
  assert.equal(r.status, 200);
  const at = r.body.toString(), end = (await r.more).toString(), box = { window: {} };
  vm.runInNewContext(/<script>(window\.__orFirst=[\s\S]*?)<\/script>/.exec(end)[1], box);
  return { at, end, first: box.window.__orFirst };
};

const KINDS = {
  design: { make: (a, id) => a.call("POST", `/api/artifacts/${id}/canvas/ops`, { client: "c", ops: [{ op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 390, h: 600, title: "Home" }, html: "<h1>Rye</h1>" }] }), has: ["/canvas", "/agent?opening=1", "/canvas/backgrounds", "/files?times=1", "/tweaks"] },
  whiteboard: { make: (a, id) => a.call("POST", `/api/artifacts/${id}/board/ops`, { client: "c", ops: [{ op: "item.add", item: { id: "s1", kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "Tables </script><b>" } }] }), has: ["/board"] },
  doc: { make: () => null, has: ["/doc", "/doc/tabs/t1", "/doc/suggestions"] },
  slides: { make: () => null, has: ["/deck", "/pptx-back"] },
  sheet: { make: (a, id) => a.call("POST", `/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Item", "Cost"], ["Hall", 640]] }] }), has: ["/sheet", "/sheet/back"] },
  data: { make: () => null, has: ["/dash"] },
  "design-system": { make: () => null, has: ["/ds"] },
};
for (const [kind, k] of Object.entries(KINDS)) test(`a ${kind}'s page brings what it asks first, as the server answers it`, async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make(kind, "Harvest");
  const made = await k.make(a, id);
  if (made) assert.equal(made.status, 200, JSON.stringify(made.body));
  const host = w.newHost(), p = await open(w, a, id, host);
  assert.match(p.at, /rel="modulepreload"/);
  assert.doesNotMatch(p.at, /__orFirst/);
  assert.match(p.end, /<\/body>\s*<\/html>\s*$/);
  const base = `/api/artifacts/${id}`, got = p.first.answers;
  for (const x of ["", "/comments", "/storage", "/related", ...k.has]) {
    assert.ok(got[base + x], `${kind} ${x || "itself"} is not in the page: ${Object.keys(got)}`);
    const same = (await a.call("GET", base + x, null, host)).body, there = /json/.test(got[base + x].type) ? JSON.parse(got[base + x].body) : got[base + x].body;
    if (x.startsWith("/agent")) there.now = same.now;      // (when it was read)
    assert.deepEqual(there, same, x);
  }
  for (const x of ["/timer", "/agent"]) assert.equal(got[base + x], undefined, `${x} says how it is now`);
  assert.equal(p.first.rev, w.db.rows.find((r) => r.id === id).rev);
});

test("a dashboard's page asks for the scripts of its frame with its own, by the addresses dash.js reads them from", async (t) => {
  const w = hosted(t), a = w.person("ann"), p = await open(w, a, await a.make("data", "Sales"));
  const texts = [...p.at.matchAll(/<link rel="preload" as="fetch" crossorigin href="(\/of\/[^"]+\/viewer\/)([\w-]+)\.js">/g)], at = /rel="modulepreload" href="([^"]+)dash\.js"/.exec(p.at)[1];
  assert.deepEqual(texts.map((m) => m[2]), ["dash-d3", "dash-runtime", "dash-formats", "render-bridge", "chart-say", "dash-read", "dash-trace"]);
  assert.ok(texts.every((m) => m[1] === at), at);
});

test("a sheet that asks for a rarer function has all of them on their way with its answers; one that doesn't hasn't", async (t) => {
  const w = hosted(t), a = w.person("ann"), asked = async (f) => {
    const id = await a.make("sheet", "Orders"), r = await a.call("POST", `/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [[640, f]] }] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const p = await open(w, a, id), files = (html) => [...html.matchAll(/<link rel="modulepreload" href="\/of\/[^"]+\/viewer\/([\w-]+\.js)">/g)].map((m) => m[1]), at = files(p.at), end = files(p.end);
    assert.ok(at.includes("sheet-funcs.js") && !at.includes("sheet-fns.js")); assert.deepEqual(end.filter((x) => at.includes(x)), []);
    return end;
  };
  assert.deepEqual(await asked("=SUM(A1:A1)"), []);
  const more = await asked("=SUBTOTAL(9,A1:A1)"); for (const x of ["sheet-fns.js", "sheet-fn-math.js", "sheet-fn-query.js"]) assert.ok(more.includes(x), more.join(" "));
});

test("somebody else's render, or none, has no page to bring anything", async (t) => {
  const w = hosted(t), a = w.person("ann"), b = w.person("ben"), id = await a.make("doc", "Mine");
  for (const x of [id, "nothere12345"]) { const r = await w.host().handle({ method: "GET", url: `/a/${x}`, headers: {}, body: null }, b.ctx); assert.equal(r.status, 404); assert.equal(r.more, undefined); }
});

test("a sheet of megabytes is left for the page to ask for", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("sheet", "Orders");
  const r = await a.call("POST", `/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: Array.from({ length: 9000 }, (_, i) => [`Order ${i}`, `Bread for the market ${i}`, i, i * 2, `=C${i + 1}*D${i + 1}`]) }] });
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 200));
  const p = await open(w, a, id);
  assert.ok(p.end.length < 1e5, `${p.end.length} characters`);
  assert.equal(p.first.answers[`/api/artifacts/${id}/sheet`], undefined);
  assert.ok(p.first.answers[`/api/artifacts/${id}/comments`]);
});

test("a database that hangs holds the page's end for a second or so at most", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("doc", "Slow"), host = w.newHost();
  const r = await host.handle({ method: "GET", url: `/a/${id}`, headers: {}, body: null }, a.ctx);
  w.db.H.wait = () => new Promise((next) => setTimeout(next, 4000).unref());
  const t0 = Date.now(), end = (await r.more).toString();
  assert.ok(Date.now() - t0 < 2500, `${Date.now() - t0} ms`);
  assert.match(end, /<\/html>/);
});

test("the page's first questions are answered here until something is written, or a while has passed", async () => {
  let at = 0;
  const page = () => firstAnswers({ __orFirst: { rev: 7, answers: { "/api/info": { type: "application/json", body: '{"hosted":true}' }, "/api/artifacts/x/comments": { type: "application/json", body: "{}" } } } }, () => at);
  let f = page();
  assert.equal(f.rev, 7);
  assert.equal(f.take("/api/artifacts/x/other"), null);
  for (let i = 0; i < 3; i++) assert.equal(await f.take("/api/artifacts/x/comments").text(), "{}");      // three parts of the page ask
  assert.equal((await f.take("/api/info").json()).hosted, true);
  assert.equal(f.take("/api/info", { cache: "no-store" }), null);                                         // who is signed in now
  f.take("/api/artifacts/x/opened", { method: "POST" });
  assert.ok(f.take("/api/artifacts/x/comments"));
  f.take("/api/artifacts/x/deck/ops", { method: "POST" });                                                // its own save
  assert.equal(f.take("/api/artifacts/x/comments"), null);
  f = page(); f.over(); assert.equal(f.take("/api/artifacts/x/comments"), null);                          // somebody else's
  f = page(); at = 10001; assert.equal(f.take("/api/artifacts/x/comments"), null);
  assert.equal(firstAnswers({}, () => 0).take("/api/info"), null);                                        // on one's own computer
  assert.equal(firstAnswers({}, () => 0).rev, null);
});
