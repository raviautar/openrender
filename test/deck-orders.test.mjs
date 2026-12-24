// A person on the deck's page and an agent (or a second tab) on one deck at once, in every order of their two writes
// (not by chance). The person changes a slide's words or moves an element on it (the page's own way: the slide read as
// it is, the edit made there, written with the hash of what was read, again when refused), writes its notes, adds,
// moves, deletes or hides a slide, makes a section or sets the background, and may Undo it. The agent does one of
// these with its tools, fresh (it read the deck just before) or stale (from what it read before the person's change);
// a second tab does it from what it showed. The page hears of the agent's write at once or only after its own.
// Whatever the order: nothing anybody wrote goes without a word (a refusal, a toast, a tool's error), nothing is there
// twice, an Undo takes back only its own, and the deck is whole (every slide once, every file there). Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools } from "../mcp/tools.mjs";
import * as B from "../viewer/board-source.js";
import { undoOf } from "../viewer/deck-ops.js";
import { notesOp, notesAgain, unseenChange } from "../viewer/deck-notes.js";

let S, T;
before(async () => {
  process.env.OPENRENDER_FSYNC = "0";      // thousands of writes: on the disk's own time
  S = await startServer({ watch: false, browser: null });
  const client = {
    async call(method, p, body, { raw = false, type } = {}) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); const e = new Error(j?.error || String(res.status)); e.status = res.status; e.data = j; throw e; }
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
  T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
});
after(() => S.stop());

const enc = encodeURIComponent;
async function api(method, p, body) {
  const r = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  return { status: r.status, ok: r.ok, body: j };
}
const fileText = async (id, f) => { const r = await fetch(`${S.url}/api/artifacts/${id}/files/project/${enc(f)}`); return r.ok ? r.text() : null; };
// The deck as the server has it: {deck, texts: {file: text}}.
async function server(id) {
  const d = (await api("GET", `/api/artifacts/${id}/deck`)).body.deck;
  const texts = {};
  for (const s of d.slides) texts[s.file] = await fileText(id, s.file);
  return { deck: d, texts };
}
const slideOf = (k, sid) => k.deck.slides.find((s) => s.id === sid);
const SLIDES = [["s1", "Apple", "hulp", "zib"], ["s2", "Pear", "gorm", "wex"], ["s3", "Plum", "tisk", "dov"]];
const html = (t, w) => `<h1 class="t-h1">${t}</h1><p class="t-body" style="position: absolute; left: 100px; top: 400px">${w}</p>`;

// A deck for each lane, back to the same three slides before each run: made once, reset in one write.
async function newDeck() { return (await api("POST", "/api/artifacts", { type: "slides", title: "Orders" })).body.id; }
async function reset(id) {
  const d = (await api("GET", `/api/artifacts/${id}/deck`)).body.deck;
  const ops = [...d.slides.map((s) => ({ op: "slide.remove", slide: s.id })), { op: "sections.set", sections: [], assign: {} }, { op: "deck.update", background: "#ffffff" },
    ...SLIDES.map(([sid, t, w, n]) => ({ op: "slide.add", id: sid, html: html(t, w), notes: n }))];
  const r = await api("POST", `/api/artifacts/${id}/deck/ops`, { ops });
  assert.ok(r.ok, JSON.stringify(r.body));
  return id;
}

// ---------- the page

// The page's way with a slide's element (viewer/inspect.js writeOnce): the slide read as it is now, the edit made on it
// at the element the person picked, written with the hash of what was read; refused because it changed: again.
async function pageEdit(id, file, build, told) {
  for (let i = 0; i < 6; i++) {
    const text = await fileText(id, file);
    if (text == null) { told.push("the slide is gone"); return null; }
    let out;
    try { out = B.applyEdits(text, build(text)); } catch (e) { told.push(`not saved: ${e.message}`); return null; }
    if (out.text === text) return { inverse: out.inverse, same: true };
    const r = await api("POST", `/api/artifacts/${id}/deck/ops`, { ops: [{ op: "slide.html", slide: file, html: out.text, base: B.textHash(text) }] });
    if (r.ok) return { inverse: out.inverse };
    if (r.status !== 409) { told.push(r.body?.error || String(r.status)); return null; }
  }
  told.push("it kept changing");
  return null;
}
// An element the person picked on the slide they see (k: what the page shows), found where it is now.
const pick = (k, sid, tag) => { const t = k.texts[slideOf(k, sid).file], n = B.kids(B.bodyOf(B.parse(t))).find((x) => x.tag === tag); return { path: B.pathOf(n), tag }; };
const wordsOf = (text, path) => B.textOf(B.nodeAt(B.parse(text), path), text);
// Typing in an element (viewer/inspect.js editedNow): its words when the typing began go along (was), it is found again
// by them when the file changed, and refused when they changed.
const typing = (k, sid, word) => {
  const p = pick(k, sid, "p"), seen = wordsOf(k.texts[slideOf(k, sid).file], p.path);
  return (text) => {
    let path = p.path, now = null;
    try { now = wordsOf(text, path); } catch {}
    if (now !== seen) path = B.findByWords(text, "p", seen) || path;
    return [{ path, tag: "p", text: `${seen} ${word}`, was: { text: seen } }];
  };
};
// Notes (viewer/slides.js saveNotes): with the notes the typing began on; refused: merged with theirs and sent again.
async function writeNotes(id, k, sid, word, told) {
  const base = slideOf(k, sid)?.notes ?? "";
  let r = await api("POST", `/api/artifacts/${id}/deck/ops`, { ops: [{ ...notesOp(sid, base, `${base} ${word}`), undo: true }] });
  if (r.status === 409) {
    const theirs = slideOf(await server(id), sid)?.notes;
    if (theirs == null) { told.push("the slide is gone"); return null; }
    const m = notesAgain(base, `${base} ${word}`, theirs);
    if (m.clash) told.push(`yours in place of ${m.clash}`);
    r = await api("POST", `/api/artifacts/${id}/deck/ops`, { ops: [{ ...notesOp(sid, theirs, m.notes), undo: true }] });
  }
  if (!r.ok) { told.push(r.body?.error || String(r.status)); return null; }
  return { ops: undoOf(r.body.results) };
}

// What the person does, from what the page shows (k). Each: {go(id, k, told) -> undo or null, put: [words]}.
const PERSON = {
  "changes slide 2's words": {
    put: ["pword"],
    async go(id, k, told) {
      const e = await pageEdit(id, slideOf(k, "s2").file, typing(k, "s2", "pword"), told);
      return e && !e.same ? { edit: e.inverse, file: slideOf(k, "s2").file } : null;
    },
  },
  "moves an element on slide 2": {
    put: [], left: "300px",
    async go(id, k, told) {
      const p = pick(k, "s2", "p");
      const e = await pageEdit(id, slideOf(k, "s2").file, () => [{ path: p.path, tag: "p", style: { left: "300px" } }], told);
      return e && !e.same ? { edit: e.inverse, file: slideOf(k, "s2").file } : null;
    },
  },
  "writes slide 2's notes": { put: ["pnote"], go: (id, k, told) => writeNotes(id, k, "s2", "pnote", told) },
  "moves slide 3 first": { put: [], ops: () => [{ op: "slide.move", slide: "s3", index: 0 }] },
  "adds a slide": { put: ["padd"], ops: () => [{ op: "slide.add", id: "p1", html: html("Pnew", "padd"), after: "s1" }] },
  "deletes slide 2": {
    put: [], deletes: "s2",
    // (viewer/slides.js deleteSlide: what the page showed of it against what went, said when they differ)
    async go(id, k, told) {
      const shown = { text: k.texts[slideOf(k, "s2").file], notes: slideOf(k, "s2").notes }, now = await fileText(id, slideOf(k, "s2").file);
      const r = await api("POST", `/api/artifacts/${id}/deck/ops`, { ops: [{ op: "slide.remove", slide: "s2", undo: true }] });
      if (!r.ok) { told.push(r.body?.error || String(r.status)); return null; }
      const what = unseenChange(shown, { text: now, notes: r.body.results[0].undo[0]?.slide.notes ?? null });
      if (what) told.push(`deleted with ${what} changed since`);
      return { ops: undoOf(r.body.results) };
    },
  },
  "hides slide 2": { put: [], ops: () => [{ op: "slide.update", slide: "s2", skip: true }] },
  "makes a section of slide 2": { put: ["psec"], ops: () => [{ op: "section.add", id: "ps", name: "psec", slides: ["s2"] }] },
  "sets the background": { put: [], ops: () => [{ op: "deck.update", background: "#123456" }] },
};
async function personDoes(id, p, k, told) {
  if (p.go) return p.go(id, k, told);
  const r = await api("POST", `/api/artifacts/${id}/deck/ops`, { ops: p.ops(k).map((o) => ({ ...o, undo: true })) });
  if (!r.ok) { told.push(r.body?.error || String(r.status)); return null; }
  return { ops: undoOf(r.body.results) };
}
// Undo (viewer/slides.js push and run; an element's through inspect.js replay): refused is said.
async function personUndoes(id, undo, told) {
  if (!undo) return;
  if (undo.edit) { await pageEdit(id, undo.file, () => undo.edit, told); return; }
  if (!undo.ops.length) return;
  const r = await api("POST", `/api/artifacts/${id}/deck/ops`, { ops: undo.ops.map((o) => ({ ...o, undo: true })) });
  if (!r.ok) told.push(`undo: ${r.body?.error || r.status}`);
}

// ---------- the agent (its tools) and a second tab

// r: what the agent read (get_deck with html, and deck.json) when it read.
const AGENT = {
  "write_slide on slide 2": { put: ["aword"], go: (id, r) => T.call("write_slide", { id, slide: "s2", html: r.texts[slideOf(r, "s2").file].replace("Pear", "Pear aword") }) },
  "edit_file on slide 2": { put: ["aword"], go: (id, r) => T.call("edit_file", { id, path: `project/${slideOf(r, "s2").file}`, edits: [{ find: "Pear", replace: "Pear aword" }] }) },
  "deck_ops slide.html on slide 2": { put: ["aword"], go: (id, r) => T.call("deck_ops", { id, ops: [{ op: "slide.html", slide: "s2", html: r.texts[slideOf(r, "s2").file].replace("Pear", "Pear aword") }] }) },
  "update_slide notes on slide 2": { put: ["anote"], go: (id, r) => T.call("update_slide", { id, slide: "s2", notes: `${slideOf(r, "s2").notes} anote` }) },
  "move_slide 2 last": { put: [], fresh: true, go: (id) => T.call("move_slide", { id, slide: "s2", to: 3 }) },
  "remove_slide 3": { put: [], fresh: true, deletes: "s3", go: (id) => T.call("remove_slide", { id, slide: "s3" }) },
  "add_slide": { put: ["aadd"], fresh: true, go: (id) => T.call("add_slide", { id, html: html("Anew", "aadd") }) },
  "set_deck background": { put: [], fresh: true, go: (id) => T.call("set_deck", { id, background: "#abcdef" }) },
  "update_slide section on slide 2": { put: ["asec"], fresh: true, go: (id) => T.call("update_slide", { id, slide: "s2", section: "asec" }) },
  "write_file deck.json with slide 1's notes": {
    put: ["anote"], json: true,
    go: (id, r) => { const d = JSON.parse(r.deckJson); d.slides.find((s) => s.id === "s1").notes += " anote"; return T.call("write_file", { id, path: "project/deck.json", content: JSON.stringify(d, null, 2) }); },
  },
  "a second tab changes slide 2's words": {
    put: ["tword"], tab: true,
    go: (id, r, told) => pageEdit(id, slideOf(r, "s2").file, typing(r, "s2", "tword"), told),
  },
  "a second tab writes slide 2's notes": {
    put: ["tnote"], tab: true,
    go: (id, r, told) => writeNotes(id, r, "s2", "tnote", told),
  },
};
async function agentReads(id, json, k = null) {
  k = k ? { ...k } : await server(id);
  await T.call("get_deck", { id, html: true });
  if (json) { await T.call("read_file", { id, path: "project/deck.json" }); k.deckJson = await fileText(id, "deck.json"); }
  return k;
}

// ---------- every order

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

const bag = (k) => {
  const m = new Map();
  const add = (t) => { for (const w of String(t || "").toLowerCase().match(/[a-z]+/g) || []) m.set(w, (m.get(w) || 0) + 1); };
  for (const s of k.deck.slides) { add((k.texts[s.file] || "").replace(/<[^>]+>/g, " ")); add(s.notes); }
  for (const s of k.deck.sections) add(s.name);
  return m;
};
const BASE = ["apple", "hulp", "zib", "pear", "gorm", "wex", "plum", "tisk", "dov"];
const ORIGINAL = { s1: ["apple", "hulp", "zib"], s2: ["pear", "gorm", "wex"], s3: ["plum", "tisk", "dov"] };

async function run(id, pn, an, ev) {
  const p = PERSON[pn], a = AGENT[an];
  await reset(id);
  const told = { person: [], agent: [] };
  let k = await server(id), r0 = await agentReads(id, !!a.json, k), undo = null, did = { p: false, u: false, a: false, sawA: false };
  for (const e of ev) {
    if (e === "P") { undo = await personDoes(id, p, k, told.person); did.p = !!undo || told.person.length === 0; }
    else if (e === "U") { if (undo) { did.u = true; await personUndoes(id, undo, told.person); } }
    else if (e === "recv") { k = await server(id); did.sawA = true; }
    else {
      const r = e === "A" ? (a.tab ? await server(id) : await agentReads(id, !!a.json)) : r0;
      try { const said = await a.go(id, r, told.agent); if (typeof said === "string" && /_gone/.test(said)) told.agent.push(said); } catch (err) { told.agent.push(err.message); }
      did.a = true;
    }
  }
  return { id, told, did, fin: await server(id), deckPath: id };
}

function judge(pn, an, ev, res) {
  const p = PERSON[pn], a = AGENT[an], { fin, told, did } = res, m = bag(fin), bad = [];
  const has = (w) => (m.get(w) || 0) > 0;
  const aTold = told.agent.length > 0, pTold = told.person.length > 0;
  const undone = did.u && !told.person.some((t) => /^undo|undo|changed since|kept changing|not saved/i.test(t));
  // the deck whole: every slide once, its file there
  const ids = fin.deck.slides.map((s) => s.id);
  if (new Set(ids).size !== ids.length) bad.push(`a slide twice: ${ids.join(",")}`);
  for (const s of fin.deck.slides) if (fin.texts[s.file] == null) bad.push(`slide ${s.id} without its file`);
  // the agent's words: there, or the agent was told, or the person took them out having seen them
  const personDeletedSeen = p.deletes === "s2" && ((did.sawA && ev.indexOf("recv") < ev.indexOf("P")) || told.person.some((t) => /changed since/.test(t)));
  for (const w of a.put) {
    if (has(w) || aTold) continue;
    if (personDeletedSeen && !(undone)) continue;
    bad.push(`the agent's "${w}" is gone and it wasn't told`);
  }
  // the person's words: there unless undone; gone after an Undo that wasn't refused
  for (const w of p.put) {
    // (a section goes with its last slide, said to whoever moved that out)
    if (w === "psec" && told.agent.some((t) => /section_gone|sections_gone/.test(t))) continue;
    if (undone) { if (has(w) && !pTold) bad.push(`"${w}" is still there after Undo, and nothing was said`); continue; }
    if (has(w) || pTold) continue;
    if (a.deletes && an.includes("3")) { /* the agent removed slide 3 only */ }
    bad.push(`the person's "${w}" is gone`);
  }
  // the first words: there unless a slide was deleted on purpose
  for (const [sid, ws] of Object.entries(ORIGINAL)) {
    const gone = (p.deletes === sid && !undone) || (a.deletes === sid && !aTold);
    if (gone) continue;
    for (const w of ws) if (!has(w)) bad.push(`"${w}" of ${sid} is gone`);
  }
  // nothing twice
  const most = new Map(BASE.map((w) => [w, 1]));
  for (const w of [...p.put, ...a.put]) most.set(w, (most.get(w) || 0) + 1);
  for (const [w, n] of m) if (most.has(w) && n > most.get(w)) bad.push(`"${w}" ${n} times`);
  // a hidden slide stays hidden, a moved element stays moved, unless undone
  if (pn === "hides slide 2" && !undone && !pTold && slideOf(fin, "s2") && !slideOf(fin, "s2").skip) bad.push("slide 2 isn't hidden any more");
  if (pn === "moves an element on slide 2" && !undone && !pTold && slideOf(fin, "s2") && !/left: 300px/.test(fin.texts[slideOf(fin, "s2").file])) bad.push("the element went back");
  if (pn === "moves an element on slide 2" && undone && slideOf(fin, "s2") && /left: 300px/.test(fin.texts[slideOf(fin, "s2").file])) bad.push("the element is still moved after Undo");
  return bad;
}

async function sweep(undo) {
  const jobs = [];
  for (const pn of Object.keys(PERSON)) for (const an of Object.keys(AGENT)) for (const ev of orders(undo)) if (!(AGENT[an].fresh && ev.includes("As"))) jobs.push([pn, an, ev]);
  const bad = [];
  let i = 0;
  await Promise.all(Array.from({ length: 12 }, async () => {
    const id = await newDeck();
    while (i < jobs.length) {
      const [pn, an, ev] = jobs[i++];
      const res = await run(id, pn, an, ev);
      const b = judge(pn, an, ev, res);
      if (b.length) bad.push(`person ${pn}${undo ? " (then Undo)" : ""}, agent ${an}, ${ev.join(" ")}: ${b.join("; ")} [told: ${[...res.told.person, ...res.told.agent].join(" | ").slice(0, 200)}]`);
    }
  }));
  return { runs: jobs.length, bad };
}

for (const undo of [false, true]) {
  test(`a deck: a person's change ${undo ? "then Undo " : ""}and an agent's or a second tab's, in every order: nothing lost unsaid, nothing twice`, { timeout: 120000 }, async () => {
    const { runs, bad } = await sweep(undo);
    if (process.env.ORDERS_OUT) (await import("node:fs")).appendFileSync(process.env.ORDERS_OUT, bad.join("\n") + "\n");
    assert.ok(runs > 100);
    assert.deepEqual(bad.slice(0, 40), [], `${bad.length} of ${runs} runs went wrong`);
  });
}
