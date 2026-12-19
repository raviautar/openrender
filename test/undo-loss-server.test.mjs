// Taking back an agent's change, and everything around it: what is caught, what a broken disk or a stopped server
// leaves, and that nothing a person did is lost or undone in its place.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, ROOT } from "./helpers.mjs";
import { createApp } from "../lib/http.mjs";

let S, clock = Date.now();
before(async () => { S = await startServer({ watch: false, browser: null, versionClock: () => clock }); });
after(async () => { await S.app.close(); S.cleanup(); });

const AG = { as: "agent", name: "Claude" };
async function j(method, p, body, headers = {}) {
  const raw = Buffer.isBuffer(body);
  const r = await fetch(S.url + p, { method, headers: { ...(body && !raw ? { "content-type": "application/json" } : {}), ...headers }, body: body && !raw ? JSON.stringify(body) : body });
  const t = await r.text();
  let v; try { v = JSON.parse(t); } catch { v = t; }
  return { status: r.status, v };
}
async function ok(...a) { const r = await j(...a); assert.ok(r.status < 300, `${a[0]} ${a[1]}: ${r.status} ${JSON.stringify(r.v).slice(0, 300)}`); return r.v; }
const make = async (type) => { const a = await ok("POST", "/api/artifacts", { type, title: "T" }); clock += 600000; return { id: a.id, at: `/api/artifacts/${a.id}`, dir: path.join(S.dataDir, "artifacts", a.id) }; };
const undo = (A, c = "latest", body = {}, headers) => j("POST", `${A.at}/agent/changes/${c}/undo`, body, headers);
const changes = async (A) => (await ok("GET", `${A.at}/agent`)).changes;
const tab = async (A) => (await ok("GET", `${A.at}/doc/tabs/t1`)).markdown;
const put = (A, markdown) => ok("PUT", `${A.at}/doc/tabs/t1`, { markdown });
const append = (A, text, who = AG, headers) => ok("POST", `${A.at}/doc/tabs/t1/edits`, { edits: [{ append: text }], ...who }, headers);
const sops = (A, ops, who = {}) => ok("POST", `${A.at}/sheet/ops`, { ops, ...who });
const cells = async (A) => (await ok("GET", `${A.at}/sheet`)).sheets.s1.cells;
const quietly = async (fn) => { const e = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = e; } };
async function restart() {
  await S.app.close();
  S.app = createApp({ root: ROOT, dataDir: S.dataDir, canvasesDir: S.canvasesDir, watch: false, browser: null, versionClock: () => clock });
  await new Promise((r) => S.app.server.listen(0, "127.0.0.1", r));
  S.url = `http://127.0.0.1:${S.app.server.address().port}`;
}
// While fn runs, fs[name] goes through stop(args), which may throw.
async function failing(names, stop, fn) {
  const real = Object.fromEntries(names.map((n) => [n, fs[n]]));
  for (const n of names) fs[n] = function (...a) { stop(a, n); return real[n].apply(this, a); };
  try { return await quietly(fn); } finally { Object.assign(fs, real); }
}
const broken = (code) => Object.assign(new Error(code), { code });

test("latest, asked by an agent, is of its name and its session; without a session its name is enough", async () => {
  const A = await make("doc");
  await put(A, "Mine.\n");
  const one = { "x-openrender-session": "sess-one" }, two = { "x-openrender-session": "sess-two" };
  await append(A, "From one.", AG, one);
  await append(A, "From two.", AG, two);
  assert.equal((await undo(A, "latest", AG, { "x-openrender-session": "sess-three" })).status, 404);
  assert.equal((await undo(A, "latest", AG, one)).status, 200);
  assert.equal(await tab(A), "Mine.\n\nFrom two.\n");
  assert.equal((await undo(A, "latest", AG, one)).status, 404);
  assert.equal((await undo(A, "latest", AG)).status, 200);
  assert.equal(await tab(A), "Mine.\n");
});

test("overlaps come back with the change they are about", async () => {
  const A = await make("doc");
  await put(A, "Mine.\n");
  await append(A, "The agent wrote this line.");
  await put(A, (await tab(A)).replace("this line", "this fine line"));
  const r = await undo(A);
  assert.equal(r.status, 409);
  assert.equal(r.v.change, (await changes(A))[0].id);
});

test("a sheet's file changed outside, then a write here: the change can't be undone blindly", async () => {
  const A = await make("sheet");
  await sops(A, [{ op: "cells.set", at: "A1", values: [["one"], ["two"]] }]);
  await sops(A, [{ op: "cells.set", at: "A2", values: [["agent"]] }], AG);
  const f = path.join(A.dir, "project/sheets/s1.json"), s = JSON.parse(fs.readFileSync(f, "utf8"));
  s.cells = { A1: { v: "put in outside" }, A2: s.cells.A1, A3: s.cells.A2 };
  fs.writeFileSync(f, JSON.stringify(s));
  await sops(A, [{ op: "cells.set", at: "C1", values: [["mine"]] }]);
  const r = await undo(A, "latest", { overlaps: "undo" });
  assert.equal(r.status, 409);
  assert.match(r.v.error, /outside OpenRender/);
  assert.equal((await cells(A)).A2.v, "one");
});

test("what was kept of a change is checked before it is used: a damaged copy refuses the undo", async () => {
  const A = await make("doc");
  await put(A, "Mine.\n");
  await append(A, "Agent.");
  const blobs = path.join(A.dir, ".agent-history/blobs");
  for (const f of fs.readdirSync(blobs)) fs.writeFileSync(path.join(blobs, f), "");
  assert.equal((await undo(A)).status, 410);
  assert.equal(await tab(A), "Mine.\n\nAgent.\n");
});

test("a list or steps that make no sense: the artifact still opens and is written, the undo says why not", async () => {
  for (const bad of ["{oops", "{}", "[]", "{\"changes\":[null,{\"id\":\"x\"}]}"]) {
    const A = await make("doc");
    await append(A, "Agent one.");
    const c = (await changes(A))[0];
    fs.writeFileSync(path.join(A.dir, `.agent-history/${c.id}.json`), bad);
    assert.equal((await quietly(() => undo(A))).status, 410, bad);
    fs.writeFileSync(path.join(A.dir, ".agent-history/index.json"), bad);
    assert.equal((await undo(A)).status, 404, bad);
    await append(A, "Agent two.");
    assert.equal((await undo(A)).status, 200, bad);
    assert.equal(await tab(A), "Agent one.\n");
  }
});

test("what was there can't be read while an agent writes: the write goes through", async () => {
  const A = await make("doc");
  await put(A, "Mine.\n");
  await failing(["readFileSync"], ([f]) => { if (String(f).endsWith("t1.md") && /onNote/.test(new Error().stack)) throw broken("EMFILE"); }, () => append(A, "Agent."));
  assert.equal(await tab(A), "Mine.\n\nAgent.\n");
});

test("a full disk: an undo is done, or refused with nothing changed, wherever the disk fills", async () => {
  for (const type of ["doc", "whiteboard", "sheet"]) for (let n = 0, hit = true; hit; n++) {
    const A = await make(type);
    const write = { doc: (w, who) => append(A, w, who), whiteboard: (w, who) => ok("POST", `${A.at}/board/ops`, { ops: [{ op: "item.add", id: w, item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: w } }], ...who }), sheet: (w, who) => sops(A, [{ op: "cells.set", at: w === "mine" ? "A1" : "B1", values: [[w]] }], who) }[type];
    const text = async () => JSON.stringify(type === "doc" ? await tab(A) : type === "sheet" ? await cells(A) : (await ok("GET", `${A.at}/board`)).board.items);
    await write("mine", {});
    await write("agent", AG);
    hit = false;
    let left = n;
    const r = await failing(["openSync"], ([f, flags]) => { if (/w/.test(String(flags)) && String(f).includes(A.id) && left-- <= 0) { hit = true; throw broken("ENOSPC"); } }, () => undo(A));
    const now = await text();
    assert.match(now, /mine/);
    assert.equal(/agent/.test(now), r.status !== 200, `${type} ${n}: ${r.status} ${r.v.error || ""}`);
    if (r.status !== 200) assert.equal((await undo(A)).status, 200, `${type} ${n}: again, with room`);
  }
});

test("the server stops anywhere in an undo: it opens again, nothing of the person's is gone, and undoing again ends it", async () => {
  for (let n = 0, hit = true; hit; n++) {
    const A = await make("sheet");
    await sops(A, [{ op: "cells.set", at: "A1", values: [["one"], ["two"], ["three"]] }]);
    await sops(A, [{ op: "rows.delete", at: 2, count: 1 }], AG);
    await sops(A, [{ op: "cells.set", at: "C1", values: [["mine"]] }]);
    const c = (await changes(A))[0].id;
    hit = false;
    let left = n;
    await failing(["openSync", "renameSync", "unlinkSync"], ([f, flags], name) => { if ((name !== "openSync" || /w/.test(String(flags))) && String(f).includes(A.id) && left-- <= 0) { hit = true; throw broken("ESTOPPED"); } }, () => undo(A, c));
    await restart();
    const r = await undo(A, c);
    assert.ok([200, 409].includes(r.status), `${n}: ${r.status} ${r.v.error}`);
    const at = Object.fromEntries(Object.entries(await cells(A)).map(([k, x]) => [k, x.v]));
    assert.deepEqual(at, { A1: "one", A2: "two", A3: "three", C1: "mine" }, `stopped at ${n}`);
  }
});

test("a dashboard: the agent's own saved row and a file put there by its path go back too", async () => {
  const A = await make("data");
  await ok("POST", `${A.at}/dash/write`, { writes: [{ op: "set", path: "data/users/me/notes/n1", data: { a: 1 } }], ...AG });
  await ok("PUT", `${A.at}/files/notes.txt?as=agent&name=Claude`, Buffer.from("agent"));
  const r = await undo(A);
  assert.equal(r.status, 200, JSON.stringify(r.v));
  assert.equal((await fetch(`${S.url}${A.at}/files/notes.txt`)).status, 404);
  assert.deepEqual(fs.readdirSync(path.join(A.dir, "project/rows"), { recursive: true }).filter((f) => String(f).endsWith(".json")), []);
});

test("a design system's file outside project/, and a sheet's file beside its cells, really go back", async () => {
  const D = await make("design-system");
  await ok("PUT", `${D.at}/files/notes.txt`, Buffer.from("mine"));
  await ok("DELETE", `${D.at}/files/notes.txt?as=agent&name=Claude`);
  assert.equal((await undo(D)).status, 200);
  assert.equal(await (await fetch(`${S.url}${D.at}/files/notes.txt`)).text(), "mine");
  assert.ok(!fs.existsSync(path.join(D.dir, "project/notes.txt")));
  const A = await make("sheet");
  await ok("PUT", `${A.at}/files/notes.txt?as=agent&name=Claude`, Buffer.from("agent"));
  await sops(A, [{ op: "cells.set", at: "A1", values: [["agent"]] }], AG);
  assert.equal((await undo(A)).status, 200);
  assert.ok(!fs.existsSync(path.join(A.dir, "notes.txt")));
  assert.deepEqual(await cells(A), {});
});

test("a sheet's file written whole by an agent is a change like any other", async () => {
  const A = await make("sheet");
  await sops(A, [{ op: "cells.set", at: "A1", values: [["mine"]] }]);
  const s = JSON.parse(fs.readFileSync(path.join(A.dir, "project/sheets/s1.json"), "utf8"));
  s.cells.A1.v = "agent";
  await ok("PUT", `${A.at}/files/project/sheets/s1.json?as=agent&name=Claude`, Buffer.from(JSON.stringify(s)));
  assert.equal((await undo(A)).status, 200);
  assert.equal((await cells(A)).A1.v, "mine");
});

test("text written straight on disk is a version before an undo writes over it", async () => {
  const A = await make("doc");
  await put(A, "One.\n");
  await append(A, "Agent wrote this line.");
  fs.writeFileSync(path.join(A.dir, "doc/t1.md"), "One.\n\nAgent wrote this precious line.\n");
  assert.equal((await undo(A, "latest", { overlaps: "undo" })).status, 200);
  const vs = await ok("GET", `${A.at}/versions`);
  assert.ok(vs[0].undoOf);
  assert.match((await ok("GET", `${A.at}/versions/${vs[1].id}`)).md.t1, /precious/);
});

test("a write that is refused leaves no change, and the person's next write is not the agent's", async () => {
  const A = await make("sheet");
  const bad = await j("POST", `${A.at}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["agent"]] }, { op: "nope" }], ...AG });
  assert.equal(bad.status, 400);
  await sops(A, [{ op: "cells.set", at: "B1", values: [["mine"]] }]);
  assert.deepEqual(await changes(A), []);
  const body = { batches: [{ id: "batch-1", ops: [{ op: "cells.set", at: "A1", values: [["agent"]] }] }, { id: "batch-2", ops: [{ op: "nope" }] }], ...AG };
  await ok("POST", `${A.at}/sheet/ops`, body);
  await ok("POST", `${A.at}/sheet/ops`, body);
  assert.deepEqual((await changes(A)).map((c) => c.writes), [1]);
});

test("the last 40 changes stay while they are undone one after the other", async () => {
  const A = await make("doc");
  await put(A, "Mine.\n");
  for (let i = 0; i < 43; i++) { await append(A, `Agent ${i}.`); clock += 61000; }
  const list = await changes(A);
  assert.equal(list.length, 40);
  for (const c of list) assert.equal((await undo(A, c.id)).status, 200);
  assert.equal(await tab(A), "Mine.\n\nAgent 0.\n\nAgent 1.\n\nAgent 2.\n");
});
