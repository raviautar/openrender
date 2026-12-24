// A person on a design's page and an agent (or a second tab) on it at once, in every order of their two writes (not by
// chance). The page does what design.js and design-save.js do: the edit shown at once (canvas-undo.js applyEdits), its
// inverse kept, sent with the words it showed (canvas-ops.js withWas), what the server says it did besides said, read
// again when the server put words together; Undo is an undo.step that leaves what others changed. The person changes a
// note's words, moves it, deletes it, groups it, puts it on another page, turns it into another kind, connects it with
// an arrow, moves an artboard or adds a note, and may Undo it; the agent does one of these with design_ops, fresh or
// stale, or a second tab does. Whatever the order: nothing anybody wrote goes without a word, nothing is there twice,
// an arrow may keep the name of a note that went (so Undo can bring it back), an Undo takes back only its own, and the page shows what the server has.
// Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools } from "../mcp/tools.mjs";
import { applyEdits, undoOp } from "../viewer/canvas-undo.js";
import { invertOps, withWas } from "../viewer/canvas-ops.js";

let S, T;
before(async () => {
  process.env.OPENRENDER_FSYNC = "0";      // thousands of writes: on the disk's own time
  S = await startServer({ watch: false, browser: null });
  const client = {
    async call(method, p, body, { raw = false } = {}) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); const e = new Error(j?.error || String(res.status)); e.status = res.status; e.data = j; throw e; }
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
  T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
});
after(() => S.stop());

const api = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }); return { status: r.status, ok: r.ok, body: await r.json().catch(() => null) }; };
const canvas = async (id) => (await api("GET", `/api/artifacts/${id}/canvas`)).body.canvas;
const ops = (id, list) => api("POST", `/api/artifacts/${id}/canvas/ops`, { ops: list });

const sticky = (text, x) => ({ page: "p1", x, y: 0, w: 180, h: 180, text });
const START = [
  { op: "note.add", id: "n1", note: sticky("kiwi lomp", 0) },
  { op: "note.add", id: "n2", note: sticky("fig narb", 300) },
  { op: "note.add", id: "a1", note: { kind: "arrow", page: "p1", x: 90, y: 90, x2: 390, y2: 90, from: "n:n1", to: "n:n2" } },
];
async function newDesign() {
  const id = (await api("POST", "/api/artifacts", { type: "design", title: "Orders" })).body.id;
  const c = await canvas(id);
  const want = [];
  if (!c.pages.some((p) => p.id === "p1")) want.push({ op: "page.add", page: { id: "p1", name: "One" } });
  if (!c.pages.some((p) => p.id === "p2")) want.push({ op: "page.add", page: { id: "p2", name: "Two" } });
  if (!c.boards["one.dc.html"]) want.push({ op: "board.add", file: "one.dc.html", entry: { page: "p1", x: 0, y: 400, w: 390, h: 300, title: "One" } });
  if (want.length) assert.ok((await ops(id, want)).ok);
  return id;
}
async function reset(id) {
  const c = await canvas(id);
  const lines = Object.keys(c.notes).sort((x, y) => (["arrow", "line"].includes(c.notes[y].kind)) - (["arrow", "line"].includes(c.notes[x].kind)));
  const list = [...lines.map((k) => ({ op: "note.remove", id: k })), { op: "board.update", file: "one.dc.html", set: { x: 0, y: 400, page: "p1", group: null } }, ...START];
  const r = await ops(id, list);
  assert.ok(r.ok, JSON.stringify(r.body));
}

// The page: S.data as the server had it when last read, with its own edits on top.
async function open(id, told) {
  const pg = { data: await canvas(id), undo: null };
  pg.hear = async () => { pg.data = await canvas(id); };
  pg.commit = async (list) => {
    if (!list.length) return null;
    let out, inverse;
    try {
      const sent = list.map((o) => withWas(pg.data, o));
      out = applyEdits(pg.data, sent, { defaultPage: "p1" });
      inverse = invertOps(pg.data, out.ops);
    } catch (e) { told.push(e.message); return null; }
    pg.data = out.canvas;
    const r = await ops(id, out.ops);
    if (!r.ok) { told.push(`not saved: ${r.body?.error}`); await pg.hear(); return null; }
    const said = (r.body.results || []).map((x) => x?.note).filter(Boolean);
    if (said.length) told.push(said.join("; "));
    if ((r.body.results || []).some((x) => x?.merged)) await pg.hear();
    pg.undo = { ops: out.ops, inverse };
    return r.body;
  };
  pg.undoLast = async () => {
    const e = pg.undo;
    if (!e) return;
    pg.undo = null;
    const r = await ops(id, [undoOp(e.inverse, e.ops, "p1")]);
    if (!r.ok) { told.push(`couldn't undo: ${r.body?.error}`); await pg.hear(); return; }
    if ((r.body.kept || []).length) told.push("What was changed since stays as it is");
    await pg.hear();
  };
  return pg;
}

const n = (pg, k) => pg.data.notes[k];
const PERSON = {
  "changes n2's words": { put: ["pword"], ops: (pg) => (n(pg, "n2") ? [{ op: "note.update", id: "n2", set: { text: `${n(pg, "n2").text} pword` } }] : []) },
  "moves n2": { put: [], ops: () => [{ op: "note.update", id: "n2", set: { x: 360, y: 40 } }] },
  "deletes n2": { put: [], deletes: "n2", ops: () => [{ op: "note.remove", id: "n2" }] },
  "groups n1 and n2": { put: [], ops: () => [{ op: "note.update", id: "n1", set: { group: "g1" } }, { op: "note.update", id: "n2", set: { group: "g1" } }] },
  "puts n2 on page two": { put: [], ops: () => [{ op: "note.update", id: "n2", set: { page: "p2" } }] },
  "turns n2 into a rect": { put: [], ops: () => [{ op: "note.update", id: "n2", set: { kind: "rect" } }] },
  "connects n2 to n1": { put: [], ops: () => [{ op: "note.add", id: "a2", note: { kind: "arrow", page: "p1", x: 390, y: 90, x2: 90, y2: 90, from: "n:n2", to: "n:n1" } }] },
  "moves the artboard": { put: [], ops: () => [{ op: "board.update", file: "one.dc.html", set: { x: 500, y: 500 } }] },
  "adds a note": { put: ["padd"], ops: () => [{ op: "note.add", id: "p9", note: sticky("padd", 900) }] },
};
const dops = (id, list) => T.call("design_ops", { id, ops: list });
const AGENT = {
  "design_ops n2's words": { put: ["aword"], go: (id, r) => dops(id, [{ op: "note.update", id: "n2", set: { text: `${r.notes.n2?.text ?? ""} aword` } }]) },
  "design_ops moves n2": { put: [], fresh: true, go: (id) => dops(id, [{ op: "note.update", id: "n2", set: { x: 700, y: 200 } }]) },
  "design_ops removes n1": { put: [], fresh: true, deletes: "n1", go: (id) => dops(id, [{ op: "note.remove", id: "n1" }]) },
  "design_ops n2 to page two": { put: [], fresh: true, go: (id) => dops(id, [{ op: "note.update", id: "n2", set: { page: "p2" } }]) },
  "design_ops an arrow n2 to n1": { put: [], fresh: true, go: (id) => dops(id, [{ op: "note.add", note: { kind: "arrow", page: "p1", x: 390, y: 90, x2: 90, y2: 90, from: "n:n2", to: "n:n1" } }]) },
  "design_ops adds a note": { put: ["aadd"], fresh: true, go: (id) => dops(id, [{ op: "note.add", note: { ...sticky("aadd", 1200) } }]) },
  "design_ops moves the artboard": { put: [], fresh: true, go: (id) => dops(id, [{ op: "board.update", file: "one.dc.html", set: { x: 800, y: 0 } }]) },
  "a second tab changes n2's words": { put: ["tword"], tab: true, ops: (pg) => (n(pg, "n2") ? [{ op: "note.update", id: "n2", set: { text: `${n(pg, "n2").text} tword` } }] : []) },
  "a second tab moves n2": { put: [], tab: true, ops: () => [{ op: "note.update", id: "n2", set: { x: 500, y: 300 } }] },
};

function orders(undo) {
  const person = undo ? ["P", "U"] : ["P"];
  const out = [];
  for (let i = 0; i <= person.length; i++) for (const kind of ["A", "As"]) for (const late of [false, true]) {
    const ev = [...person];
    ev.splice(i, 0, ...(late ? [kind] : [kind, "recv"]));
    out.push(ev);
  }
  return out;
}

async function run(id, pn, an, ev) {
  const p = PERSON[pn], a = AGENT[an], told = { person: [], agent: [] }, did = { u: false, nothing: false };
  await reset(id);
  const page = await open(id, told.person);
  let tab = null, r0 = null;
  if (a.tab) tab = await open(id, told.agent);
  else { await T.call("get_canvas", { id }).catch(() => {}); r0 = await canvas(id); }
  for (const e of ev) {
    if (e === "P") await page.commit(p.ops(page));
    else if (e === "U") { did.u = true; await page.undoLast(); }
    else if (e === "recv") await page.hear();
    else if (a.tab) {
      if (e === "A") await tab.hear();
      const list = a.ops(tab);
      if (!list.length) did.nothing = true; else await tab.commit(list);
    } else {
      const r = e === "A" ? (await T.call("get_canvas", { id }).catch(() => {}), await canvas(id)) : r0;
      try { const said = await a.go(id, r); if (typeof said === "string" && /\bnotes?\b|went with/.test(said)) told.agent.push(said.slice(0, 300)); } catch (err) { told.agent.push(err.message); }
    }
  }
  await page.hear();
  if (tab) await tab.hear();
  return { told, did, fin: await canvas(id), page: page.data, tabData: tab?.data ?? null };
}

const wordsIn = (c) => {
  const m = new Map();
  for (const x of Object.values(c.notes)) for (const w of String(x.text || "").toLowerCase().match(/[a-z]+/g) || []) m.set(w, (m.get(w) || 0) + 1);
  return m;
};
const BASE = { kiwi: 1, lomp: 1, fig: 1, narb: 1 };
const ORIGINAL = { n1: ["kiwi", "lomp"], n2: ["fig", "narb"] };
const same = (a, b) => JSON.stringify({ notes: a.notes, boards: a.boards, pages: a.pages }) === JSON.stringify({ notes: b.notes, boards: b.boards, pages: b.pages });

function judge(pn, an, ev, res) {
  const p = PERSON[pn], a = AGENT[an], { fin, told, did } = res, m = wordsIn(fin), bad = [];
  const has = (w) => (m.get(w) || 0) > 0;
  const pTold = told.person.length > 0, aTold = told.agent.length > 0;
  const undone = did.u && !told.person.some((t) => /undo|changed since/i.test(t));
  if (!same(res.page, fin)) bad.push("the page shows something else than the server has");
  if (res.tabData && !same(res.tabData, fin)) bad.push("the second tab shows something else than the server has");
  const seenFirst = ev.indexOf("recv") >= 0 && ev.indexOf("recv") < ev.indexOf("P");
  for (const w of did.nothing ? [] : a.put) {
    if (has(w) || aTold) continue;
    if (p.deletes && (seenFirst || pTold) && !undone) continue;
    bad.push(`the agent's "${w}" is gone and it wasn't told`);
  }
  for (const w of p.put) {
    if (undone) { if (has(w) && !pTold) bad.push(`"${w}" still there after Undo, nothing said`); continue; }
    if (has(w) || pTold) continue;
    bad.push(`the person's "${w}" is gone`);
  }
  for (const [k, ws] of Object.entries(ORIGINAL)) {
    if ((p.deletes === k && !undone) || (a.deletes === k && !aTold)) continue;
    for (const w of ws) if (!has(w)) bad.push(`"${w}" of ${k} is gone`);
  }
  const most = { ...BASE };
  for (const w of [...p.put, ...a.put]) most[w] = (most[w] || 0) + 1;
  for (const [w, k] of m) if (most[w] && k > most[w]) bad.push(`"${w}" ${k} times`);
  return bad;
}

async function sweep(undo) {
  const jobs = [];
  for (const pn of Object.keys(PERSON)) for (const an of Object.keys(AGENT)) for (const ev of orders(undo)) if (!(AGENT[an].fresh && ev.includes("As"))) jobs.push([pn, an, ev]);
  const bad = [];
  let i = 0;
  await Promise.all(Array.from({ length: 12 }, async () => {
    const id = await newDesign();
    while (i < jobs.length) {
      const [pn, an, ev] = jobs[i++];
      let res;
      try { res = await run(id, pn, an, ev); } catch (e) { bad.push(`person ${pn}, agent ${an}, ${ev.join(" ")}: the run broke: ${e.message}`); continue; }
      const b = judge(pn, an, ev, res);
      if (b.length) bad.push(`person ${pn}${undo ? " (then Undo)" : ""}, agent ${an}, ${ev.join(" ")}: ${b.join("; ")} [told: ${[...res.told.person, ...res.told.agent].join(" | ").slice(0, 200)}]`);
    }
  }));
  return { runs: jobs.length, bad };
}

for (const undo of [false, true]) {
  test(`a design: a person's change ${undo ? "then Undo " : ""}and an agent's or a second tab's, in every order: nothing lost unsaid, nothing twice, the page as the server`, { timeout: 120000 }, async () => {
    const { runs, bad } = await sweep(undo);
    if (process.env.ORDERS_OUT) (await import("node:fs")).appendFileSync(process.env.ORDERS_OUT, bad.join("\n") + "\n");
    assert.ok(runs > 100);
    assert.deepEqual(bad.slice(0, 40), [], `${bad.length} of ${runs} runs went wrong`);
  });
}
