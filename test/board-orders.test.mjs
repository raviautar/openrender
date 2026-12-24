// A person on a whiteboard's page and an agent (or a second tab) on it at once, in every order of their two writes (not
// by chance). The page is the page's own code (viewer/wb-sync.js: shown at once, saved through its queue, read again
// when someone else wrote, undone by board-undo.js); the agent uses its tools. The person changes a sticky's words,
// moves it, deletes it, groups it, puts it on another page or in a section, connects it with an arrow, turns it into
// another kind or adds one, and may Undo it; the agent does one of these, fresh (it read the board just before) or
// stale (from what it read before), or a second tab does. The page hears of the other write at once or only later.
// Whatever the order: nothing anybody wrote goes without a word (a refusal, a toast, a tool's error), nothing is there
// twice, an arrow holds on to what is there, an Undo takes back only its own, and the page ends up showing what the
// server has. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools } from "../mcp/tools.mjs";
import { createBoardSync } from "../viewer/wb-sync.js";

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 5000) { const t = Date.now(); while (!(await fn())) { if (Date.now() - t > ms) throw new Error(`waited too long for ${fn}`); await sleep(2); } }
const api = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }); return { status: r.status, ok: r.ok, body: await r.json().catch(() => null) }; };
const board = async (id) => (await api("GET", `/api/artifacts/${id}/board`)).body.board;
const memory = () => { const m = new Map(); return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

const sticky = (text, x) => ({ kind: "sticky", page: "p1", x, y: 0, w: 180, h: 180, text });
const START = [
  { op: "item.add", id: "sec", item: { kind: "section", page: "p1", x: -400, y: 400, w: 1200, h: 600, title: "bram" } },
  { op: "item.add", id: "s1", item: sticky("kiwi lomp", 0) },
  { op: "item.add", id: "s2", item: sticky("fig narb", 300) },
  { op: "item.add", id: "c1", item: { kind: "connector", page: "p1", from: { item: "s1" }, to: { item: "s2" }, label: "zork" } },
];
async function newBoard() {
  const id = (await api("POST", "/api/artifacts", { type: "whiteboard", title: "Orders" })).body.id;
  const b = await board(id);
  const r = await api("POST", `/api/artifacts/${id}/board/ops`, { ops: [{ op: "page.update", id: b.pages[0].id, set: { name: "One" } }, ...(b.pages[0].id === "p1" ? [] : [])] });
  assert.ok(r.ok, JSON.stringify(r.body));
  if (!(await board(id)).pages.some((p) => p.id === "p2")) assert.ok((await api("POST", `/api/artifacts/${id}/board/ops`, { ops: [{ op: "page.add", page: { id: "p2", name: "Two" } }] })).ok);
  return id;
}
async function reset(id) {
  const b = await board(id);
  // (arrows first: an item's go with it)
  const ids = Object.keys(b.items).sort((x, y) => (b.items[y].kind === "connector") - (b.items[x].kind === "connector"));
  const ops = [...ids.map((k) => ({ op: "item.remove", id: k })), ...START];
  const r = await api("POST", `/api/artifacts/${id}/board/ops`, { ops });
  assert.ok(r.ok, JSON.stringify(r.body));
}

// A page on the board: what whiteboard.js makes of it, without the drawing.
let tabs = 0;
async function open(id, told) {
  const St = { readOnly: false, pageId: "p1" };
  const fetchTo = (u, o) => fetch(S.url + u, o);
  const page = { S: St };
  page.sync = createBoardSync({
    S: St, id, client: `tab-${++tabs}`, session: memory(), toast: (m) => { told.push(m); return { remove() {} }; },
    retry: () => 20,
    read: async () => { const r = await fetchTo(`/api/artifacts/${id}/board`); if (!r.ok) throw new Error(String(r.status)); return r.json(); },
    queue: { url: `/api/artifacts/${id}/board/ops`, fetch: fetchTo, storage: memory(), wait: () => 5, timeout: () => 3000 },
  });
  await page.sync.start();
  page.saved = () => until(() => !page.sync.Q.size && !page.sync.stale);
  page.hear = async () => { page.sync.reread(); await page.saved(); };
  return page;
}

// What the person does on the page, from what it shows. put: words it writes.
const it = (pg, k) => pg.S.data.items[k];
const typed = (pg, k, w) => (it(pg, k) ? [{ op: "item.update", id: k, set: { text: `${it(pg, k).text} ${w}` }, was: { text: it(pg, k).text } }] : []);
const shown = (pg, k) => ({ text: it(pg, k)?.text ?? "", arrows: Object.entries(pg.S.data.items).filter(([, c]) => c.kind === "connector" && (c.from?.item === k || c.to?.item === k)).map(([id]) => id) });
const PERSON = {
  // (as wb-edit.js wordsOps and del make them: with the words the typing began on, and what the page showed)
  "changes s2's words": { put: ["pword"], ops: (pg) => typed(pg, "s2", "pword") },
  "moves s2": { put: [], moves: true, ops: () => [{ op: "item.update", id: "s2", set: { x: 360, y: 40 } }] },
  "deletes s2": { put: [], deletes: "s2", ops: (pg) => [{ op: "item.remove", id: "s2", was: shown(pg, "s2") }] },
  "groups s1 and s2": { put: [], ops: () => [{ op: "group", ids: ["s1", "s2"], group: "g1" }] },
  "puts s2 on page two": { put: [], ops: () => [{ op: "item.update", id: "s2", set: { page: "p2" } }] },
  "puts s2 in the section": { put: [], ops: () => [{ op: "item.update", id: "s2", set: { parent: "sec", x: 0, y: 500 } }] },
  "connects s2 to s1": { put: ["plab"], ops: () => [{ op: "item.add", id: "c2", item: { kind: "connector", page: "p1", from: { item: "s2" }, to: { item: "s1" }, label: "plab" } }] },
  "turns s2 into a shape": { put: [], ops: () => [{ op: "item.update", id: "s2", set: { kind: "shape", shape: "rect" } }] },
  "adds a sticky": { put: ["padd"], ops: () => [{ op: "item.add", id: "p9", item: sticky("padd", 900) }] },
};

// r: the board as the agent (or the second tab) read it.
const AGENT = {
  "update_items s2's words": { put: ["aword"], go: (id, r) => T.call("update_items", { id, items: [{ id: "s2", text: `${r.items.s2.text} aword` }] }) },
  "update_items moves s2": { put: [], fresh: true, go: (id) => T.call("update_items", { id, items: [{ id: "s2", x: 700, y: 200 }] }) },
  "remove_items s1": { put: [], fresh: true, deletes: "s1", go: (id) => T.call("remove_items", { id, ids: ["s1"] }) },
  "update_items s2 to page two": { put: [], fresh: true, go: (id) => T.call("update_items", { id, items: [{ id: "s2", page: "p2" }] }) },
  "update_items s2 into the section": { put: [], fresh: true, go: (id) => T.call("update_items", { id, items: [{ id: "s2", section: "sec", x: 100, y: 550 }] }) },
  "connect s2 to s1": { put: ["alab"], fresh: true, go: (id) => T.call("connect", { id, from: "s2", to: "s1", label: "alab" }) },
  "add_items a sticky": { put: ["aadd"], fresh: true, go: (id) => T.call("add_items", { id, page: "p1", items: [{ kind: "sticky", text: "aadd", x: 1200, y: 0 }] }) },
  "update_items s2 into a text": { put: [], fresh: true, go: (id) => T.call("update_items", { id, items: [{ id: "s2", kind: "text" }] }) },
  "a second tab changes s2's words": { put: ["tword"], tab: true, ops: (pg) => typed(pg, "s2", "tword") },
  "a second tab moves s2": { put: [], tab: true, ops: () => [{ op: "item.update", id: "s2", set: { x: 500, y: 300 } }] },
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
  const p = PERSON[pn], a = AGENT[an], told = { person: [], agent: [] };
  await reset(id);
  const page = await open(id, told.person);
  let tab = null, r0 = null;
  if (a.tab) tab = await open(id, told.agent);
  else { await T.call("get_whiteboard", { id }); r0 = await board(id); }
  let did = { u: false };
  try {
    for (const e of ev) {
      if (e === "P") { page.sync.commit(p.ops(page), { label: pn }); await page.saved(); }
      else if (e === "U") { did.u = true; page.sync.undo(); await page.saved(); }
      else if (e === "recv") await page.hear();
      else if (a.tab) {
        if (e === "A") await tab.hear();
        const ops = a.ops(tab);
        if (!ops.length) did.nothing = true;       // (the tab shows it gone: nobody can type in it there)
        else { tab.sync.commit(ops, { label: an }); await tab.saved(); }
      } else {
        const r = e === "A" ? (await T.call("get_whiteboard", { id }), await board(id)) : r0;
        try { const said = await a.go(id, r); if (typeof said === "string" && /notWritten|\bnotes\b/.test(said)) told.agent.push(said.slice(0, 300)); } catch (err) { told.agent.push(err.message); }
      }
    }
    await page.hear();
    if (tab) await tab.hear();
    const fin = await board(id);
    return { told, did, fin, page: page.S.data, tabData: tab?.S.data ?? null };
  } finally { page.sync.stop(); tab?.sync.stop(); }
}

const wordsIn = (b) => {
  const m = new Map();
  const add = (t) => { for (const w of String(t || "").toLowerCase().match(/[a-z]+/g) || []) m.set(w, (m.get(w) || 0) + 1); };
  for (const x of Object.values(b.items)) { add(x.text); add(x.title); add(x.label); }
  return m;
};
const BASE = { kiwi: 1, lomp: 1, fig: 1, narb: 1, bram: 1, zork: 1 };
const ORIGINAL = { s1: ["kiwi", "lomp"], s2: ["fig", "narb"], sec: ["bram"], c1: ["zork"] };
const same = (a, b) => JSON.stringify({ items: a.items, order: a.order, pages: a.pages }) === JSON.stringify({ items: b.items, order: b.order, pages: b.pages });

function judge(pn, an, ev, res) {
  const p = PERSON[pn], a = AGENT[an], { fin, told, did } = res, m = wordsIn(fin), bad = [];
  const has = (w) => (m.get(w) || 0) > 0;
  const pTold = told.person.length > 0, aTold = told.agent.length > 0;
  const undone = did.u && !told.person.some((t) => /undo|changed since/i.test(t));
  // everybody sees what the server has
  if (!same(res.page, fin)) bad.push("the page shows something else than the server has");
  if (res.tabData && !same(res.tabData, fin)) bad.push("the second tab shows something else than the server has");
  // arrows hold on to what is there
  for (const [k, x] of Object.entries(fin.items)) if (x.kind === "connector") for (const end of [x.from, x.to]) if (end?.item && !fin.items[end.item]) bad.push(`arrow ${k} holds on to ${end.item}, which is gone`);
  // a parent that is there
  for (const [k, x] of Object.entries(fin.items)) if (x.parent && !fin.items[x.parent]) bad.push(`${k} sits in ${x.parent}, which is gone`);
  // words
  // (an arrow that goes because its ends are on two pages now, or with what it held: said)
  const arrowSaid = [...told.person, ...told.agent].some((t) => /connector \w+ is removed|arrows? drawn to it since/.test(t));
  const ARROW = new Set(["zork", "plab", "alab"]);
  const seenFirst = (w) => ev.indexOf("recv") >= 0 && ev.indexOf("recv") < ev.indexOf("P");
  for (const w of did.nothing ? [] : a.put) {
    if (has(w) || aTold || (ARROW.has(w) && arrowSaid)) continue;
    if (p.deletes && seenFirst(w) && !undone) continue;
    if (p.deletes && pTold) continue;
    bad.push(`the agent's "${w}" is gone and it wasn't told`);
  }
  for (const w of p.put) {
    if (undone) { if (has(w) && !pTold) bad.push(`"${w}" still there after Undo, nothing said`); continue; }
    if (has(w) || pTold || (ARROW.has(w) && arrowSaid)) continue;
    if (a.deletes && w === "plab") continue;      // (an arrow to what the agent deleted goes with it)
    bad.push(`the person's "${w}" is gone`);
  }
  for (const [k, ws] of Object.entries(ORIGINAL)) {
    const gone = (p.deletes && (k === p.deletes || (k === "c1")) && !undone) || (a.deletes && (k === a.deletes || k === "c1") && !aTold);
    if (gone) continue;
    for (const w of ws) if (!has(w) && !(ARROW.has(w) && arrowSaid)) bad.push(`"${w}" of ${k} is gone`);
  }
  const most = { ...BASE };
  for (const w of [...p.put, ...a.put]) most[w] = (most[w] || 0) + 1;
  for (const [w, n] of m) if (most[w] && n > most[w]) bad.push(`"${w}" ${n} times`);
  if (p.moves && !undone && !pTold && fin.items.s2 && !(fin.items.s2.x === 360 || a.go || a.tab)) bad.push("s2 isn't where the person put it");
  return bad;
}

async function sweep(undo) {
  const jobs = [];
  for (const pn of Object.keys(PERSON)) for (const an of Object.keys(AGENT)) for (const ev of orders(undo)) if (!(AGENT[an].fresh && ev.includes("As"))) jobs.push([pn, an, ev]);
  const bad = [];
  let i = 0;
  await Promise.all(Array.from({ length: 12 }, async () => {
    const id = await newBoard();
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
  test(`a whiteboard: a person's change ${undo ? "then Undo " : ""}and an agent's or a second tab's, in every order: nothing lost unsaid, nothing twice, the page as the server`, { timeout: 120000 }, async () => {
    const { runs, bad } = await sweep(undo);
    if (process.env.ORDERS_OUT) (await import("node:fs")).appendFileSync(process.env.ORDERS_OUT, bad.join("\n") + "\n");
    assert.ok(runs > 100);
    assert.deepEqual(bad.slice(0, 40), [], `${bad.length} of ${runs} runs went wrong`);
  });
}
