// Two agents and a person in one artifact, by seeded chance, for every kind. Every word anyone writes is one of its own, so
// after each write it is known which words went. Whoever does the write must have been shown those words, or be told of
// them in its answer; words somebody took out don't come back behind their back; and an undo takes back only what its
// agent did. What an agent was shown is counted here from the texts it got, not asked of the server.
//   SEEDS=200 FROM=1 KIND=sheet node --test test/agent-race.test.mjs       more of them

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { people } from "./over-cases.mjs";
import { ToolError } from "../mcp/tools.mjs";

const SEEDS = Number(process.env.SEEDS) || 6, FROM = Number(process.env.FROM) || 1, STEPS = Number(process.env.STEPS) || 16;
let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });

function chance(seed) { let a = seed * 2654435761 >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const wordsOf = (text) => new Set(String(text).match(/\b[PABS]\d+x\b/g) || []);
const timesOf = (text) => { const out = new Map(); for (const [x] of String(text).matchAll(/\b[PABS]\d+x\b/g)) out.set(x, (out.get(x) || 0) + 1); return out; };
const html = (t) => `<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc>${t.map((x) => `<p>${x}</p>`).join("\n")}</x-dc></body></html>`;
const inHtml = (s) => [...String(s).matchAll(/<p>([^<]*)<\/p>/g)].map((m) => m[1]);

// {start(me, w) -> id; state(me, id) -> what an agent remembers of a read; read: [tool, args]; person: [fn({me, id, now, w, pick, n})];
// agent: [fn({mem, w, pick, n}) -> [tool, args] | null]}. w(): a new word.
const board = {
  type: "whiteboard", read: () => ["get_whiteboard", {}], state: async (me, id) => (await me.call("GET", `${me.at(id)}/board`)).board,
  start: async (me, w) => { const id = await me.make("whiteboard"); await me.board(id, ...["s1", "s2", "s3"].map((k, i) => ({ op: "item.add", id: k, item: { kind: "sticky", x: i * 200, y: 0, w: 180, h: 180, text: w() } })), { op: "item.add", id: "t1", item: { kind: "table", x: 0, y: 400, w: 300, h: 120, rows: [[w(), w()], [w(), w()], [w(), w()]] } }, { op: "item.add", id: "c1", item: { kind: "connector", from: { item: "s1" }, to: { item: "s2" }, label: w() } }); return id; },
  person: [
    ({ me, id, now, w, pick }) => { const k = pick(Object.keys(now.items).filter((x) => now.items[x].kind === "sticky")); return k && me.board(id, { op: "item.update", id: k, set: { text: pick([w(), w(), ""]) } }); },
    ({ me, id, now, w, pick }) => { const t = now.items.t1; return t && me.board(id, { op: "table.cells", id: "t1", cells: { [`${pick(t.rows.keys())},${pick([0, 1])}`]: w() } }); },
    ({ me, id, now, w, pick }) => now.items.t1 && me.board(id, { op: "row.add", id: "t1", at: pick([0, 1, now.items.t1.rows.length]), cells: [w(), w()] }),
    ({ me, id, now, pick }) => now.items.t1?.rows.length > 1 && me.board(id, { op: "row.remove", id: "t1", at: pick(now.items.t1.rows.keys()) }),
    ({ me, id, w }) => me.board(id, { op: "item.add", item: { kind: "sticky", x: 5, y: 5, w: 180, h: 180, text: w() } }),
    ({ me, id, now, w }) => now.items.c1 && me.board(id, { op: "item.update", id: "c1", set: { label: w() } }),
    ({ me, id, now, pick }) => { const k = pick(Object.keys(now.items)); return k && k !== "t1" && me.board(id, { op: "item.remove", id: k }); },
  ],
  agent: [
    ({ mem, w, pick }) => { const k = pick(Object.keys(mem.items).filter((x) => mem.items[x].kind === "sticky")); return k && ["update_items", { items: [{ id: k, text: w() }] }]; },
    ({ mem, w, pick }) => { const t = mem.items.t1; if (!t) return null; const rows = structuredClone(t.rows); pick(rows)[pick([0, 1])] = w(); if (pick([0, 1])) rows.push([w(), w()]); return ["update_items", { items: [{ id: "t1", rows }] }]; },
    ({ mem, w, pick }) => mem.items.t1 && ["whiteboard_ops", { ops: [{ op: "table.cells", id: "t1", cells: { [`${pick(mem.items.t1.rows.keys())},0`]: w() } }] }],
    ({ mem, w, pick }) => mem.items.t1 && ["whiteboard_ops", { ops: [{ op: "row.add", id: "t1", at: pick([0, 1]), cells: [w(), w()] }, ...(pick([0, 1]) ? [{ op: "row.remove", id: "t1", at: 2 }] : [])] }],
    ({ mem, pick }) => mem.items.t1 && ["whiteboard_ops", { ops: [{ op: "row.remove", id: "t1", at: pick(mem.items.t1.rows.keys()) }] }],
    ({ mem, pick }) => ["remove_items", { ids: [pick(Object.keys(mem.items).filter((k) => k !== "t1"))].filter(Boolean) }],
    ({ w }) => ["add_items", { items: [{ kind: "sticky", text: w() }] }],
    ({ mem, w, pick }) => { const [a, b] = [pick(Object.keys(mem.items)), pick(Object.keys(mem.items))]; return ["whiteboard_ops", { ops: [{ op: "item.add", item: { kind: "sticky", x: 0, y: 0, w: 90, h: 90, text: w() } }, ...(a !== "t1" && a ? [{ op: "item.remove", id: a }] : []), ...(b && b !== a && mem.items[b].kind === "sticky" ? [{ op: "item.update", id: b, set: { text: w() } }] : [])] }]; },
  ],
};
const design = {
  type: "design", read: (pick, mem) => pick([["get_canvas", {}], ["get_canvas", {}], ["read_file", { path: "project/Home.dc.html" }], ["get_tweaks", {}]]),
  state: async (me, id) => { const { canvas } = await me.call("GET", `${me.at(id)}/canvas`); return { c: canvas, home: canvas.boards["Home.dc.html"] ? inHtml(await me.read(id, "project/Home.dc.html")) : null, tweaks: await me.call("GET", `${me.at(id)}/tweaks`) }; },
  start: async (me, w) => { const id = await me.make("design"); await me.canvas(id, { op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: w() }, html: html([w(), w()]) }, ...["n1", "n2", "n3"].map((k, i) => ({ op: "note.add", id: k, note: { x: i * 300, y: 900, w: 240, text: w() } }))); await me.call("PUT", `${me.at(id)}/tweaks`, { tweaks: [{ id: "word", type: "text", value: w() }, { id: "other", type: "text", value: w() }] }); return id; },
  person: [
    ({ me, id, now, w, pick }) => { const k = pick(Object.keys(now.c.notes)); return k && me.canvas(id, { op: "note.update", id: k, set: { text: pick([w(), w(), ""]) } }); },
    ({ me, id, w }) => me.canvas(id, { op: "note.add", note: { x: 1, y: 1, w: 240, text: w() } }),
    ({ me, id, now, w }) => now.home && me.canvas(id, { op: "board.html", file: "Home.dc.html", html: html([...now.home, w()]) }),
    ({ me, id, now, w }) => now.home && me.canvas(id, { op: "board.update", file: "Home.dc.html", set: { title: w() } }),
    ({ me, id, now, w, pick }) => { const t = pick(now.tweaks.tweaks); return t && me.call("PATCH", `${me.at(id)}/tweaks`, { values: { [t.id]: w() } }); },
    ({ me, id, now, pick }) => { const k = pick(Object.keys(now.c.notes)); return k && me.canvas(id, { op: "note.remove", id: k }); },
  ],
  agent: [
    ({ mem, w, pick }) => { const k = pick(Object.keys(mem.c.notes)); return k && ["update_note", { note: k, text: w() }]; },
    ({ mem, pick }) => { const k = pick(Object.keys(mem.c.notes)); return k && ["remove_note", { note: k }]; },
    ({ mem, w }) => mem.home && ["update_board", { name: "Home", html: html([...mem.home.slice(0, 2), w()]) }],
    ({ mem, w, pick }) => mem.home?.length && ["edit_file", { path: "project/Home.dc.html", edits: [{ find: pick(mem.home), replace: w() }] }],
    ({ mem, w }) => mem.home && ["update_board", { name: "Home", title: w() }],
    ({ mem, w, pick }) => ["set_tweaks", { tweaks: [...mem.tweaks.tweaks.slice(pick([0, 0, 1])).map(({ id, type, value }) => ({ id, type, value: pick([value, w()]) })), ...(pick([0, 1]) ? [{ id: `t${pick([1, 2, 3])}`, type: "text", value: w() }] : [])] }],
    ({ w }) => ["add_note", { kind: "sticky", x: 0, y: 0, text: w() }],
    ({ pick }) => pick([0, 1, 2, 3]) ? null : ["remove_board", { name: "Home" }],
  ],
};
const slides = {
  type: "slides", read: (pick) => pick([["get_deck", { html: true }], ["get_deck", {}], ["get_deck", { html: true, slide: "a" }]]),
  state: async (me, id) => { const { deck } = await me.call("GET", `${me.at(id)}/deck`), out = { deck, text: {} }; for (const s of deck.slides) out.text[s.id] = inHtml(await me.read(id, `project/${s.file}`)); return out; },
  start: async (me, w) => { const id = await me.make("slides"); await me.deck(id, ...["a", "b", "c"].map((k) => ({ op: "slide.add", id: k, html: html([w()]), notes: w() })), { op: "section.add", id: "sec", name: w(), slides: ["a"] }); return id; },
  person: [
    ({ me, id, now, w, pick }) => { const s = pick(now.deck.slides); return s && me.deck(id, { op: "slide.update", slide: s.id, notes: pick([w(), w(), ""]) }); },
    ({ me, id, now, w, pick }) => { const s = pick(now.deck.slides); return s && me.deck(id, { op: "slide.html", slide: s.id, html: html([...now.text[s.id], w()]) }); },
    ({ me, id, w }) => me.deck(id, { op: "slide.add", html: html([w()]), notes: w() }),
    ({ me, id, now, w }) => now.deck.sections.some((s) => s.id === "sec") && me.deck(id, { op: "section.update", id: "sec", name: w() }),
    ({ me, id, now, pick }) => now.deck.slides.length > 1 && me.deck(id, { op: "slide.remove", slide: pick(now.deck.slides).id }),
  ],
  agent: [
    ({ mem, w, pick }) => { const s = pick(mem.deck.slides); return s && ["update_slide", { slide: s.id, notes: w() }]; },
    ({ mem, w, pick }) => { const s = pick(mem.deck.slides); return s && ["write_slide", { slide: s.id, html: html([...mem.text[s.id].slice(0, 1), w()]) }]; },
    ({ mem, w, pick }) => { const s = pick(mem.deck.slides), t = s && pick(mem.text[s.id]); return t && ["edit_file", { path: `project/${s.file}`, edits: [{ find: t, replace: w() }] }]; },
    ({ mem, pick }) => { const s = pick(mem.deck.slides); return s && ["remove_slide", { slide: s.id }]; },
    ({ w }) => ["add_slide", { html: html([w()]), notes: w() }],
    ({ w }) => ["deck_ops", { ops: [{ op: "section.update", id: "sec", name: w() }] }],
    () => ["deck_ops", { ops: [{ op: "section.remove", id: "sec" }] }],
    ({ pick }) => ["set_deck", { size: pick(["4:3", "16:9"]) }],
  ],
};
const doc = {
  type: "doc", read: () => ["get_doc", {}], state: async (me, id) => (await me.call("GET", `${me.at(id)}/doc/tabs/t1`)).markdown.split(/\n\n+/).map((x) => x.trim()).filter(Boolean),
  start: async (me, w) => { const id = await me.make("doc"); await me.doc(id, [w(), w(), w(), w()].join("\n\n") + "\n"); return id; },
  person: [
    ({ me, id, now, w, pick, n }) => { const l = [...now]; l.splice(n(l.length + 1), 0, w()); return me.doc(id, l.join("\n\n") + "\n"); },
    ({ me, id, now, w, n }) => { const l = [...now], i = n(l.length); if (!l.length) return null; l[i] = `${l[i]} ${w()}`; return me.doc(id, l.join("\n\n") + "\n"); },
    ({ me, id, now, n }) => { const l = [...now]; if (l.length < 2) return null; l.splice(n(l.length), 1); return me.doc(id, l.join("\n\n") + "\n"); },
    ({ me, id, w }) => me.call("PATCH", `${me.at(id)}/doc/tabs/t1`, { title: w() }),
  ],
  agent: [
    ({ mem, w, n }) => { const l = [...mem], i = n(l.length); l[i] = w(); return ["write_doc", { markdown: l.join("\n\n") + "\n" }]; },
    ({ mem, w, pick }) => { const t = pick(mem); return t && ["edit_doc", { edits: [{ find: t, replace: w() }] }]; },
    ({ mem, w, pick }) => { const t = pick(mem); return t && ["edit_doc", { edits: [{ find: t, replace: `${t} ${w()}` }] }]; },
    ({ w }) => ["edit_doc", { edits: [{ append: w() }] }],
    ({ w }) => ["rename_page", { page: "t1", name: w() }],
  ],
};
const A1 = (r, c) => `${"ABCDEFGH"[c]}${r + 1}`;
const sheet = {
  type: "sheet", read: (pick) => pick([["get_sheet", {}], ["get_sheet", {}], ["get_sheet", { range: "A1:B3" }]]), state: async () => ({}),
  start: async (me, w) => { const id = await me.make("sheet"); await me.sheet(id, { op: "cells.set", at: "A1", values: Array.from({ length: 5 }, () => [w(), w(), w()]) }, { op: "sheet.add", name: "Two" }, { op: "cells.set", sheet: "Two", at: "A1", values: [[w()]] }); return id; },
  person: [
    ({ me, id, w, n }) => me.sheet(id, { op: "cells.set", at: A1(n(7), n(4)), values: [[w()]] }), ({ me, id, w, n }) => me.sheet(id, { op: "cells.set", at: A1(n(7), n(4)), values: [[w()]] }),
    ({ me, id, n }) => me.sheet(id, { op: "cells.clear", range: A1(n(6), n(4)) }),
    ({ me, id, n }) => me.sheet(id, { op: "rows.insert", at: n(6) + 1 }),
    ({ me, id, n }) => me.sheet(id, { op: "rows.delete", at: n(6) + 1 }),
    ({ me, id, n }) => me.sheet(id, { op: "cols.insert", at: n(3) + 1 }),
    ({ me, id, n, pick }) => me.sheet(id, { op: "sort", range: "A1:D6", by: [{ col: pick(["A", "B"]), desc: !!n(2) }], header: false }),
    ({ me, id, w }) => me.sheet(id, { op: "cells.set", sheet: "Two", at: "A1", values: [[w()]] }),
  ],
  agent: [
    ({ w, n }) => ["set_cells", { at: A1(n(7), n(4)), values: [[w()]] }], ({ w, n }) => ["set_cells", { at: A1(n(5), n(3)), values: [[w(), w()], [w(), w()]] }],
    ({ n }) => ["edit_sheet", { ops: [{ op: "cells.clear", range: A1(n(6), n(4)) }] }],
    ({ n }) => ["edit_sheet", { ops: [{ op: "rows.delete", at: n(6) + 1 }] }],
    ({ n, w }) => ["edit_sheet", { ops: [{ op: "rows.insert", at: n(6) + 1 }, { op: "cells.set", at: A1(n(6), 0), values: [[w()]] }] }],
    ({ n }) => ["edit_sheet", { ops: [{ op: "cells.copy", from: `${A1(n(4), 0)}`, to: A1(n(7), n(4)), cut: !!n(2) }] }],
    ({ n }) => ["edit_sheet", { ops: [{ op: "cells.fill", from: "A1", to: `A1:A${n(4) + 2}` }] }],
    ({ n, pick }) => ["edit_sheet", { ops: [{ op: "sort", range: "A1:D6", by: [{ col: pick(["A", "C"]), desc: !!n(2) }], header: false }] }],
    ({ n }) => (n(4) ? null : ["edit_sheet", { ops: [{ op: "sheet.delete", sheet: "Two" }] }]),
    ({ w }) => ["set_cells", { sheet: "Two", at: "A1", values: [[w()]] }],
    ({ n, w }) => ["edit_sheet", { ops: [{ op: "cols.delete", at: "ABC"[n(3)] }, { op: "cells.set", at: "E1", values: [[w()]] }] }],
  ],
};
const pageOf = (t) => `<meta name="dash-form" content="dashboard"><h1>Page</h1>${t.map((x) => `<p>${x}</p>`).join("")}`;
const dash = {
  type: "data", read: (pick) => pick([["get_dashboard", {}], ["get_dashboard", {}], ["query_source", { dataset: "notes" }], ["get_dashboard", { files: false }]]),
  state: async (me, id) => { const d = await me.call("GET", `${me.at(id)}/dash`); return { params: d.params, page: inHtml(d.files["index.html"]) }; },
  start: async (me, w) => { const id = await me.make("data"); await me.dash(id, { op: "set", path: "files/index.html", data: { text: pageOf([w(), w()]) } }, { op: "set", path: "dash/params", data: { one: w(), two: w(), three: w() } }, { op: "set", path: "datasets/notes", data: { title: w(), source: { kind: "store", path: "notes" } } }, ...["n1", "n2"].map((k) => ({ op: "set", path: `data/notes/${k}`, data: { text: w(), more: w() } }))); return id; },
  person: [
    ({ me, id, w, pick }) => me.dash(id, { op: "update", path: "dash/params", data: { [pick(["one", "two", "three", "four"])]: pick([w(), w(), null]) } }),
    ({ me, id, w, pick }) => me.dash(id, { op: "update", path: `data/notes/${pick(["n1", "n2", "n3"])}`, data: { [pick(["text", "more"])]: w() } }),
    ({ me, id, pick }) => me.dash(id, { op: "delete", path: `data/notes/${pick(["n1", "n2"])}` }).catch(() => null),
    ({ me, id, now, w }) => me.dash(id, { op: "set", path: "files/index.html", data: { text: pageOf([...now.page, w()]) } }),
    ({ me, id, w }) => me.dash(id, { op: "update", path: "datasets/notes", data: { title: w() } }),
  ],
  agent: [
    ({ w, pick }) => ["edit_dashboard", { writes: [{ op: "update", path: "dash/params", data: { [pick(["one", "two", "four"])]: w() } }] }],
    ({ mem, w }) => ["edit_dashboard", { writes: [{ op: "set", path: "dash/params", data: { ...mem.params, two: w() } }] }],
    ({ w, pick }) => ["edit_dashboard", { writes: [{ op: pick(["update", "set"]), path: `data/notes/${pick(["n1", "n2", "n3"])}`, data: { text: w() } }] }],
    ({ pick }) => ["edit_dashboard", { writes: [{ op: "delete", path: `data/notes/${pick(["n1", "n2"])}` }] }],
    ({ mem, w }) => ["edit_dashboard", { writes: [{ op: "set", path: "files/index.html", data: { text: pageOf([...mem.page.slice(0, 1), w()]) } }, { op: "update", path: "dash/params", data: { one: w() } }] }],
    ({ mem, w, pick }) => { const t = pick(mem.page); return t && ["edit_file", { path: "project/files/index.html", edits: [{ find: t, replace: w() }] }]; },
    ({ w }) => ["edit_dashboard", { writes: [{ op: "update", path: "datasets/notes", data: { title: w() } }] }],
  ],
};
const els = (m) => m.scenes.flatMap((s) => s.elements.map((e) => ({ ...e, scene: s.id }))), texts = (m) => els(m).filter((e) => e.type === "text");
const text = (id, t) => ({ id, type: "text", text: t, x: 200, y: 200, from: 0.2 });
const motion = {
  type: "motion", read: (pick) => pick([["get_motion", {}], ["get_motion", {}], ["get_motion", { whole: true }], ["get_motion", { scenes: ["one"] }]]),
  state: async (me, id) => (await me.call("GET", `${me.at(id)}/motion`)).motion,
  start: async (me, w) => {
    const id = await me.make("motion"), first = (await me.call("GET", `${me.at(id)}/motion`)).motion.scenes[0].id;
    await me.motion(id, { op: "scene.add", scene: { id: "one", name: w(), length: 4, elements: [text("e1", w()), text("e2", w()), text("e3", w())] } }, { op: "scene.add", scene: { id: "two", length: 3, elements: [text("e4", w())] } }, { op: "scene.remove", scene: first },
      { op: "caption.add", caption: { id: "c1", from: 0, to: 2, text: w() } });
    return id;
  },
  person: [
    ({ me, id, now, w, pick }) => { const e = pick(texts(now)); return e && me.motion(id, { op: "el.set", el: e.id, set: { text: w() } }); }, ({ me, id, now, w, pick }) => { const e = pick(texts(now)); return e && me.motion(id, { op: "el.set", el: e.id, set: { name: w(), x: 300 } }); },
    ({ me, id, now, w, pick }) => me.motion(id, { op: "el.add", scene: pick(now.scenes).id, el: text(`p${w()}`, w()) }),
    ({ me, id, now, pick }) => { const e = pick(els(now)); return e && me.motion(id, { op: "el.remove", el: e.id }); },
    ({ me, id, now, w }) => me.motion(id, now.captions.length ? { op: "caption.set", caption: now.captions[0].id, set: { text: w() } } : { op: "caption.add", caption: { id: "c1", from: 0, to: 2, text: w() } }),
    ({ me, id, now, w, pick }) => me.motion(id, { op: "scene.set", scene: pick(now.scenes).id, set: { name: w() } }),
  ],
  agent: [
    ({ mem, w, pick }) => { const e = pick(texts(mem)); return e && ["edit_motion", { ops: [{ op: "el.set", el: e.id, set: { text: w() } }] }]; }, ({ mem, w, pick }) => { const e = pick(texts(mem)); return e && ["edit_motion", { ops: [{ op: "el.set", el: e.id, set: { text: w(), x: 90 } }] }]; },
    ({ mem, pick }) => { const e = pick(els(mem)); return e && ["edit_motion", { ops: [{ op: "el.remove", el: e.id }] }]; },
    ({ mem, w, pick }) => ["edit_motion", { ops: [{ op: "el.add", scene: pick(mem.scenes).id, el: text(`a${w()}`, w()) }, { op: "key.set", el: pick(els(mem))?.id, prop: "x", t: 1, value: 400 }] }],
    ({ mem, w, pick }) => { const s = pick(mem.scenes); return ["edit_motion", { ops: [{ op: "scene.put", scene: { ...s, elements: [...s.elements.slice(0, 1), text(`a${w()}`, w())] } }] }]; },
    ({ mem, pick }) => (mem.scenes.length > 1 ? ["edit_motion", { ops: [{ op: "scene.remove", scene: pick(mem.scenes).id }] }] : null),
    ({ w }) => ["edit_motion", { captions: `1\n00:00:00,000 --> 00:00:01,000\n${w()}\n` }],
    ({ mem, w }) => ["write_motion", { motion: { ...mem, scenes: mem.scenes.map((s, i) => (i ? s : { ...s, elements: [...s.elements, text(`a${w()}`, w())] })) } }],
  ],
};
const README = (t) => `# Brand\n\n${t.join("\n\n")}\n`;
const system = {
  type: "design-system", read: (pick) => pick([["read_design_system_file", { path: "README.md" }], ["read_design_system_file", { path: "guide.md" }], ["get_design_system", {}]]),
  state: async (me, id) => ({ readme: (await me.read(id, "project/README.md")).split(/\n\n+/).filter((x) => /\b[PABS]\d+x\b/.test(x)), guide: await me.read(id, "project/guide.md").catch(() => "") }),
  start: async (me, w) => { const id = await me.make("design-system"); await me.ds(id, { "README.md": README([w(), w()]), "guide.md": `${w()}\n` }); return id; },
  person: [
    ({ me, id, now, w }) => me.ds(id, { "README.md": README([...now.readme, w()]) }), ({ me, id, w }) => me.ds(id, { "guide.md": `${w()}\n` }),
    async ({ me, id, w }) => me.ds(id, { "README.md": (await me.read(id, "project/README.md")).replace("never paste their values.", `never paste their values. ${w()}`) }),
  ],
  agent: [
    ({ mem, w }) => ["write_design_system", { files: { "README.md": README([...mem.readme.slice(0, 1), w()]) } }], ({ w }) => ["write_design_system", { files: { "guide.md": `${w()}\n` } }],
    ({ mem, w, pick }) => { const t = pick(mem.readme); return t && ["edit_file", { path: "README.md", edits: [{ find: t, replace: w() }] }]; },
    () => ["write_design_system", { files: { "guide.md": null } }],
  ],
};

async function run(kind, seed) {
  const r = chance(seed), n = (k) => Math.floor(r() * k), pick = (l) => { l = [...l]; return l[n(l.length)]; };
  const { me, agent, holds } = people(S);
  let count = 0;
  const w = (who) => () => `${who}${++count}x`;
  const id = await kind.start(me, w("S")), log = [];
  const agents = ["A", "B"].map((name) => ({ name, at: agent({ name: pick(["Claude", name]) }), known: new Set(), put: new Set(), mem: null, readAt: -1, calls: [] }));
  const took = new Map();      // a word -> who took it out last, and when
  let t = 0;
  const words = () => timesOf(holds(id)), keys = (m) => [...m.keys()];
  const bad = (m) => assert.fail(`${kind.type} seed ${seed}: ${m}\n${log.join("\n")}`);
  for (; t < STEPS; t++) {
    const was = words(), who = pick(["P", "P", "A", "A", "B", "B", "A", "B"]);
    if (who === "P") {
      const i = n(kind.person.length);
      try { await kind.person[i]({ me, id, now: await kind.state(me, id), w: w("P"), pick, n }); } catch (e) { if (!(e instanceof ToolError)) throw e; }
      const now = words();
      for (const x of keys(was)) if (!now.has(x)) took.set(x, { who: "P", t });
      log.push(`${t} P ${i}: -${keys(was).filter((x) => !now.has(x))} +${keys(now).filter((x) => !was.has(x))}`);
      continue;
    }
    const a = agents.find((x) => x.name === who), does = !a.mem || r() < 0.25 ? "read" : r() < 0.15 ? "undo" : "write";
    const call = async (tool, args) => { try { const s = await a.at.run(tool, { id, ...args }); return { s }; } catch (e) { if (!(e instanceof ToolError)) throw e; return { s: e.message, no: e }; } };
    if (does === "read") {
      const mem = await kind.state(me, id), [tool, args] = kind.read(pick), { s } = await call(tool, args);
      a.mem = mem; a.readAt = t;
      for (const x of wordsOf(s)) a.known.add(x);
      log.push(`${t} ${who} ${tool} ${JSON.stringify(args)}`);
      continue;
    }
    let what, res, ahead = false;
    if (does === "undo") {
      what = ["undo_change", {}];
      res = await call(...what);
      const m = res.no && /again with change: "(\w+)"(?:, writes: (\d+))?/.exec(res.s);
      if (m) { what = ["undo_change", { change: m[1], ...(m[2] ? { writes: +m[2] } : {}), overlaps: "keep" }]; res = await call(...what); }
      const more = /change: "(\w+)" takes back all/.exec(res.s);
      if (!res.no && more && r() < 0.3) { what = ["undo_change", { change: more[1], overlaps: "keep" }]; res = await call(...what); }
    } else {
      what = pick(kind.agent)({ mem: a.mem, w: w(who), pick, n });
      if (!what || (what[1].ids && !what[1].ids.length)) continue;
      // Words it names to find them by, it knows.
      for (const e of what[1].edits || []) if (e.find) for (const x of wordsOf(e.find)) a.known.add(x);
      res = await call(...what);
      const code = /confirm: "(\w+)"/.exec(res.s)?.[1];
      if (code && r() < 0.4) { ahead = /what is (in|on) /.test(res.s) ? "file" : "words"; for (const x of wordsOf(res.s)) a.known.add(x); log.push(`${t} ${who} refused, goes ahead`); res = await call(what[0], { ...what[1], confirm: code }); }
    }
    const now = words(), gone = keys(was).filter((x) => !now.has(x)), back = keys(now).filter((x) => !was.has(x));
    // Words of others it copied or wrote again itself: its undo takes those away.
    if (does === "write") for (const [x, k] of now) if (k > (was.get(x) || 0)) a.put.add(x);
    log.push(`${t} ${who} ${what[0]} ${JSON.stringify(what[1])} ${res.no ? `REFUSED ${res.s.slice(0, 160).replace(/\n/g, " ")}` : ""}: -${gone} +${back}`);
    if (res.no && (gone.length || back.length)) bad("refused, and something was written all the same");
    const told = wordsOf(res.s);
    // Cells it cut and pasted: undone, the words are where they were, also when somebody took out the row they went to.
    if (!res.no && what[1].ops?.some((o) => o.cut)) a.cut = true;
    for (const x of gone) {
      const file = ahead === "file" || /what is (in|on) /.test(res.s);      // a file is named, not quoted
      if (does === "undo" ? x[0] !== who && !a.put.has(x) : x[0] !== who && !a.known.has(x) && !told.has(x) && !file) bad(`${x} went with ${who}'s ${does}, and ${who} was never shown it`);
      took.set(x, { who, t });
      if (file) a.known.add(x);
    }
    for (const x of back) {
      const last = took.get(x);
      if (!last || does === "undo" && last.who === who) continue;
      if (does === "undo" && a.cut) continue;
      if (does === "undo") bad(`${x} came back with ${who}'s undo, and ${last.who} took it out`);
      if (!ahead && last.who !== who && last.t > a.readAt && !(a.known.has(x) && told.has(x))) bad(`${x} came back with ${who}'s write, after ${last.who} took it out`);
    }
    for (const x of told) a.known.add(x);
    if (ahead && !res.no) a.readAt = t;      // it was told what changed there
  }
  fs.rmSync(path.join(S.dataDir, "artifacts", id), { recursive: true, force: true });      // thousands of them would fill a disk
}

const KINDS = { whiteboard: board, design, slides, doc, sheet, dashboard: dash, "design-system": system, motion };
for (const [name, kind] of Object.entries(KINDS)) {
  if (process.env.KIND && process.env.KIND !== name) continue;
  test(`two agents and a person in one ${name}: no word goes untold, and an undo takes back its own`, async () => {
    const failed = [];
    for (let s = FROM; s < FROM + SEEDS; s++) { try { await run(kind, s); } catch (e) { if (e.code !== "ERR_ASSERTION" || SEEDS < 20) throw e; failed.push(e.message.split("\n")[0]); if (failed.length === 1) console.error(e.message); } }
    assert.deepEqual(failed, []);
  });
}
