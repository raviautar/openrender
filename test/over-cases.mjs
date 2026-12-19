// Every way an agent can write over a person, as cases to run (test/agent-over.test.mjs; `node test/over-cases.mjs` prints
// them as a table). In each one the agent reads, a person changes something, and the agent writes what it made of its read.
//
//   same     the person changed the very thing the agent writes
//   beside   the person changed something next to it
//   gone     the person deleted what the agent's write would put back
//   unread   the person had written there and this agent never read it
//
// What may come of it: refused (nothing written, the person's work is there), kept (both are there), told (the answer
// holds what went). Anything else is a person's work gone without a word: LOST.

import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { makeTools, ToolError } from "../mcp/tools.mjs";

export const W = "Handtyped", G = "Takenout";      // what the person typed, and what they took out

export function people(S) {
  const call = async (method, p, body, { raw = false, type, session = null } = {}) => {
    const res = await fetch(S.url + p, { method, headers: { ...(session ? { "x-openrender-session": session } : {}), ...(body == null ? {} : { "content-type": type || "application/json" }) }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
    if (!res.ok) { const data = await res.json().catch(() => null); throw Object.assign(new ToolError(data?.error || String(res.status)), { status: res.status, data }); }
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
  };
  let n = 0;
  // One agent at work, as mcp/server.mjs runs it: a session of its own. none: a client that says nothing of itself.
  const agent = ({ none = false, name = "Tester" } = {}) => {
    const session = none ? null : `test-${process.pid}-${++n}`;
    const t = makeTools({ client: { call: (m, p, b, o) => call(m, p, b, { ...o, session }) }, link: (p) => p, agent: () => name });
    return { session, run: async (tool, args) => (await t.run(tool, args)).map((x) => x.text).join("\n"), http: (m, p, b, o) => call(m, p, b, { ...o, session }) };
  };
  const at = (id) => `/api/artifacts/${id}`;
  const me = {
    call, at,
    make: async (type, title = "Case") => (await call("POST", "/api/artifacts", { type, title })).id,
    board: (id, ...ops) => call("POST", `${at(id)}/board/ops`, { ops, client: "page" }),
    canvas: (id, ...ops) => call("POST", `${at(id)}/canvas/ops`, { ops, client: "page" }),
    deck: (id, ...ops) => call("POST", `${at(id)}/deck/ops`, { ops, client: "page" }),
    sheet: (id, ...ops) => call("POST", `${at(id)}/sheet/ops`, { ops, client: "page" }),
    dash: (id, ...writes) => call("POST", `${at(id)}/dash/write`, { writes, client: "page" }),
    motion: (id, ...ops) => call("POST", `${at(id)}/motion/ops`, { ops, client: "page" }),
    ds: (id, files) => call("POST", `${at(id)}/ds/files`, { files, client: "page" }),
    doc: (id, markdown) => call("PUT", `${at(id)}/doc/tabs/t1`, { markdown }),
    file: (id, rel, text) => call("PUT", `${at(id)}/files/${rel}`, text, { type: "text/plain" }),
    read: async (id, rel) => (await call("GET", `${at(id)}/files/${rel}`, null, { raw: true })).toString("utf8"),
  };
  // Everything the artifact holds now, its history and what OpenRender keeps aside left out.
  const holds = (id) => {
    const out = [], walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { if (f.name.startsWith(".")) continue; const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (!/report/.test(p)) out.push(`${f.name}\n${fs.readFileSync(p, "utf8")}`); } };
    walk(path.join(S.dataDir, "artifacts", id));
    return out.join("\n");
  };
  return { me, agent, holds };
}

const html = (t) => `<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc><p>${t}</p></x-dc></body></html>`;
const page = (t) => `<meta name="dash-form" content="dashboard"><h1 id="title">${t}</h1><p>Words</p>`;

// {kind, tool, what, start(me) -> id, read: [[tool, args]], same, beside, gone (me, id), write: (id, agent) => [tool, args] | a promise}
// id in args is filled in. cut: a read that doesn't show the place the person changed.
export const CASES = [];
const add = (kind, tool, what, c) => CASES.push({ kind, tool, what, ...c });

// ---------- whiteboard
{
  const start = async (me) => {
    const id = await me.make("whiteboard");
    await me.board(id, { op: "page.add", page: { id: "p2", name: "Two" } },
      { op: "item.add", id: "s1", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "First" } }, { op: "item.add", id: "s2", item: { kind: "sticky", x: 300, y: 0, w: 180, h: 180, text: G } },
      { op: "item.add", id: "t1", item: { kind: "table", x: 0, y: 400, w: 300, h: 120, rows: [["Name", "Score"], ["Ada", "1"], ["Bo", "Rowgone"]] } },
      { op: "item.add", id: "c1", item: { kind: "connector", from: { item: "s1" }, to: { item: "s2" }, label: "leads to" } },
      { op: "item.add", id: "x1", item: { kind: "section", x: 900, y: 0, w: 400, h: 300, title: "Box" } },
      { op: "item.add", id: "q1", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "On two", page: "p2" } });
    return id;
  };
  const read = [["get_whiteboard", {}]], set = (id, s) => ({ op: "item.update", id, set: s });
  const base = { start, read };
  add("whiteboard", "update_items", "a sticky's words", { ...base, same: (me, id) => me.board(id, set("s1", { text: W })), beside: (me, id) => me.board(id, set("s2", { text: W })), gone: (me, id) => me.board(id, set("s2", { text: "" })), write: ["update_items", { items: [{ id: "s1", text: "Agent" }] }], writeGone: ["update_items", { items: [{ id: "s2", text: `${G}, longer` }] }] });
  add("whiteboard", "update_items", "a sticky's colour and place", { ...base, same: (me, id) => me.board(id, set("s1", { fill: "#1a2b3c", x: 4321 })), seek: "4321", beside: (me, id) => me.board(id, set("s1", { text: W })), write: ["update_items", { items: [{ id: "s1", fill: "blue", x: 10 }] }] });
  add("whiteboard", "update_items", "a table's rows", { ...base, same: (me, id) => me.board(id, { op: "table.cells", id: "t1", cells: { "1,1": W } }), beside: (me, id) => me.board(id, { op: "row.add", id: "t1", cells: [W, "9"] }), gone: (me, id) => me.board(id, { op: "row.remove", id: "t1", at: 2 }), seekGone: "Rowgone", write: ["update_items", { items: [{ id: "t1", rows: [["Name", "Score"], ["Ada", "2"], ["Bo", "Rowgone"]] }] }] });
  add("whiteboard", "update_items", "a connector's label", { ...base, same: (me, id) => me.board(id, set("c1", { label: W })), beside: (me, id) => me.board(id, set("c1", { color: "#1a2b3c" })), seekBeside: "#1a2b3c", write: ["update_items", { items: [{ id: "c1", label: "Agent" }] }] });
  add("whiteboard", "remove_items", "a sticky", { ...base, same: (me, id) => me.board(id, set("s1", { text: W })), beside: (me, id) => me.board(id, set("c1", { label: W })), write: ["remove_items", { ids: ["s1"] }] });
  add("whiteboard", "whiteboard_ops", "table.cells", { ...base, same: (me, id) => me.board(id, { op: "table.cells", id: "t1", cells: { "1,1": W } }), beside: (me, id) => me.board(id, { op: "table.cells", id: "t1", cells: { "1,0": W } }), gone: (me, id) => me.board(id, { op: "table.cells", id: "t1", cells: { "2,1": "" } }), seekGone: "Rowgone", write: ["whiteboard_ops", { ops: [{ op: "table.cells", id: "t1", cells: { "1,1": "2" } }] }], writeGone: ["whiteboard_ops", { ops: [{ op: "table.cells", id: "t1", cells: { "2,1": "Rowgone!" } }] }] });
  add("whiteboard", "whiteboard_ops", "row.remove", { ...base, same: (me, id) => me.board(id, { op: "table.cells", id: "t1", cells: { "1,1": W } }), beside: (me, id) => me.board(id, { op: "row.add", id: "t1", at: 1, cells: [W, "9"] }), write: ["whiteboard_ops", { ops: [{ op: "row.remove", id: "t1", at: 1 }] }] });
  add("whiteboard", "whiteboard_ops", "item.update", { ...base, same: (me, id) => me.board(id, set("s1", { text: W })), beside: (me, id) => me.board(id, set("s2", { text: W })), write: ["whiteboard_ops", { ops: [{ op: "item.update", id: "s1", set: { text: "Agent" } }] }] });
  add("whiteboard", "rename_page", "a page's name", { ...base, same: (me, id) => me.board(id, { op: "page.update", id: "p2", set: { name: W } }), beside: (me, id) => me.board(id, { op: "page.add", page: { name: W } }), write: ["rename_page", { page: "p2", name: "Agent" }] });
  add("whiteboard", "remove_page", "a page, force", { ...base, same: (me, id) => me.board(id, { op: "item.add", item: { kind: "sticky", x: 5, y: 5, w: 180, h: 180, text: W, page: "p2" } }), beside: (me, id) => me.board(id, set("s1", { text: W })), cut: read, write: ["remove_page", { page: "p2", force: true }] });
  add("whiteboard", "write_file", "whiteboard.json whole", { ...base, read: [["read_file", { path: "whiteboard.json" }]], same: (me, id) => me.board(id, set("s1", { text: W })), beside: (me, id) => me.board(id, set("s2", { text: W })), write: async (id, a) => a.run("write_file", { id, path: "whiteboard.json", content: JSON.stringify({ v: 2, pages: [{ id: "p1", name: "One" }], items: {}, order: [] }) }) });
}

// ---------- design
{
  const start = async (me) => {
    const id = await me.make("design");
    const { canvas } = await me.call("GET", `${me.at(id)}/canvas`), p = canvas.pages[0].id;
    await me.canvas(id, { op: "page.add", page: { id: "p2", name: "Two" } },
      { op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Home", page: p }, html: html("Hello") },
      { op: "board.add", file: "Other.dc.html", entry: { x: 500, y: 0, w: 390, h: 844, title: "Other", page: "p2" }, html: html("Other") },
      { op: "note.add", id: "n1", note: { x: 0, y: 900, w: 240, text: "First", page: p } }, { op: "note.add", id: "n2", note: { x: 300, y: 900, w: 240, text: G, page: p } },
      { op: "note.add", id: "d1", note: { kind: "pen", x: 0, y: 1200, d: "M0 0 L5 5", page: p } });
    await me.call("PUT", `${me.at(id)}/tweaks`, { tweaks: [{ id: "accent", type: "color", value: "#111111" }, { id: "pad", type: "number", value: 4, min: 0, max: 99 }], as: "agent", name: "Other" });
    return id;
  };
  const read = [["get_canvas", {}]], base = { start, read };
  const note = (id, s) => ({ op: "note.update", id, set: s });
  add("design", "update_note", "a note's words", { ...base, same: (me, id) => me.canvas(id, note("n1", { text: W })), beside: (me, id) => me.canvas(id, note("n2", { text: W })), gone: (me, id) => me.canvas(id, note("n2", { text: "" })), write: ["update_note", { note: "n1", text: "Agent" }], writeGone: ["update_note", { note: "n2", text: `${G}, longer` }] });
  add("design", "update_note", "a note's place", { ...base, same: (me, id) => me.canvas(id, note("n1", { x: 4321 })), seek: "4321", beside: (me, id) => me.canvas(id, note("n1", { text: W })), write: ["update_note", { note: "n1", x: 10 }] });
  add("design", "update_note", "a drawing", { ...base, same: (me, id) => me.canvas(id, note("d1", { d: "M0 0 L4321 5" })), seek: "4321", beside: (me, id) => me.canvas(id, note("d1", { color: "#1a2b3c" })), seekBeside: "#1a2b3c", write: ["update_note", { note: "d1", d: "M0 0 L9 9" }] });
  add("design", "remove_note", "a note", { ...base, same: (me, id) => me.canvas(id, note("n1", { text: W })), beside: (me, id) => me.canvas(id, note("n2", { text: W })), write: ["remove_note", { note: "n1" }] });
  add("design", "design_ops", "note.update", { ...base, same: (me, id) => me.canvas(id, note("n1", { text: W })), beside: (me, id) => me.canvas(id, note("n2", { text: W })), write: ["design_ops", { ops: [{ op: "note.update", id: "n1", set: { text: "Agent" } }] }] });
  add("design", "design_ops", "note.remove", { ...base, same: (me, id) => me.canvas(id, note("n1", { text: W })), beside: (me, id) => me.canvas(id, note("n2", { text: W })), write: ["design_ops", { ops: [{ op: "note.remove", id: "n1" }] }] });
  add("design", "update_board", "a board's title", { ...base, same: (me, id) => me.canvas(id, { op: "board.update", file: "Home.dc.html", set: { title: W } }), beside: (me, id) => me.canvas(id, { op: "board.update", file: "Other.dc.html", set: { title: W } }), write: ["update_board", { name: "Home", title: "Agent" }] });
  add("design", "update_board", "a board's html", { ...base, read: [["read_file", { path: "project/Home.dc.html" }]], same: (me, id) => me.canvas(id, { op: "board.html", file: "Home.dc.html", html: html(W) }), beside: (me, id) => me.canvas(id, { op: "board.html", file: "Other.dc.html", html: html(W) }), write: ["update_board", { name: "Home", html: "<p>Agent</p>" }] });
  add("design", "edit_file", "a board's words", { ...base, read: [["read_file", { path: "project/Home.dc.html" }]], same: (me, id) => me.canvas(id, { op: "board.html", file: "Home.dc.html", html: html(W) }), beside: (me, id) => me.canvas(id, { op: "board.html", file: "Home.dc.html", html: html(`Hello</p><p>${W}`) }), write: ["edit_file", { path: "project/Home.dc.html", edits: [{ find: "Hello", replace: "Agent" }] }] });
  add("design", "remove_board", "a board", { ...base, read: [["read_file", { path: "project/Home.dc.html" }]], same: (me, id) => me.canvas(id, { op: "board.html", file: "Home.dc.html", html: html(W) }), beside: (me, id) => me.canvas(id, { op: "board.html", file: "Other.dc.html", html: html(W) }), write: ["remove_board", { name: "Home" }] });
  add("design", "remove_board", "a board, after get_canvas alone", { ...base, same: (me, id) => me.canvas(id, { op: "board.html", file: "Home.dc.html", html: html(W) }), beside: (me, id) => me.canvas(id, { op: "board.html", file: "Other.dc.html", html: html(W) }), write: ["remove_board", { name: "Home" }] });
  add("design", "rename_page", "a page's name", { ...base, same: (me, id) => me.canvas(id, { op: "page.update", id: "p2", set: { name: W } }), beside: (me, id) => me.canvas(id, { op: "page.add", page: { name: W } }), write: ["rename_page", { page: "p2", name: "Agent" }] });
  const withBoard = { start: async (me) => { const id = await base.start(me); await me.canvas(id, { op: "board.add", file: "Second.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Second", page: "p2" }, html: html("Old words") }); return id; }, beside: (me, id) => me.canvas(id, note("n1", { text: W })), write: ["remove_page", { page: "p2", force: true }] };
  const typedIn = (me, id) => me.canvas(id, { op: "board.html", file: "Second.dc.html", html: html(W) });
  add("design", "remove_page", "a page, force, with a board somebody changed", { ...withBoard, read: [["get_canvas", {}], ["read_file", { path: "project/Second.dc.html" }]], same: typedIn });
  add("design", "remove_page", "the same, after get_canvas alone", { ...withBoard, read: [["get_canvas", {}]], same: typedIn });
  add("design", "remove_page", "a page, force, with a board somebody renamed", { ...withBoard, read: [["get_canvas", {}]], same: (me, id) => me.canvas(id, { op: "board.update", file: "Second.dc.html", set: { title: W } }) });
  add("design", "remove_page", "a page, force", { ...base, same: (me, id) => me.canvas(id, { op: "note.add", note: { x: 1, y: 1, w: 240, text: W, page: "p2" } }), beside: (me, id) => me.canvas(id, note("n1", { text: W })), write: ["remove_page", { page: "p2", force: true }] });
  const turn = (me, id) => me.call("PATCH", `${me.at(id)}/tweaks`, { values: { accent: "#4321ab" } });
  add("design", "set_tweaks", "what the person turned", { ...base, read: [["get_tweaks", {}]], same: turn, seek: "#4321ab", beside: turn, seekBeside: "#4321ab", write: ["set_tweaks", { tweaks: [{ id: "accent", type: "color", value: "#222222" }, { id: "pad", type: "number", value: 4, min: 0, max: 99 }] }], writeBeside: ["set_tweaks", { tweaks: [{ id: "accent", type: "color", value: "#111111" }, { id: "pad", type: "number", value: 8, min: 0, max: 99 }] }] });
  const other = (me, id) => me.call("PUT", `${me.at(id)}/tweaks`, { as: "agent", name: "Other", tweaks: [{ id: "accent", type: "color", value: "#111111" }, { id: "pad", type: "number", value: 4, min: 0, max: 99 }, { id: "added", label: W, type: "toggle", value: true }] });
  add("design", "set_tweaks", "another agent's tweak", { ...base, read: [["get_tweaks", {}]], same: other, beside: other, write: ["set_tweaks", { tweaks: [{ id: "accent", type: "color", value: "#222222" }] }] });
  add("design", "write_file", "canvas.json whole", { ...base, read: [["read_file", { path: "project/canvas.json" }]], same: (me, id) => me.canvas(id, note("n1", { text: W })), beside: (me, id) => me.canvas(id, note("n2", { text: W })), write: async (id, a) => a.run("write_file", { id, path: "project/canvas.json", content: JSON.stringify({ pages: [{ id: "p1", name: "One" }], boards: {}, order: [], notes: {}, noteOrder: [] }) }) });
}

// ---------- slides
{
  const start = async (me) => {
    const id = await me.make("slides");
    await me.deck(id, { op: "slide.add", id: "a", html: "<h1>One</h1>", notes: "First" }, { op: "slide.add", id: "b", html: "<h1>Two</h1>", notes: G }, { op: "section.add", id: "sec", name: "Part", slides: ["a"] });
    return id;
  };
  const read = [["get_deck", { html: true }]], base = { start, read }, up = (slide, s) => ({ op: "slide.update", slide, ...s });
  add("slides", "update_slide", "a slide's notes", { ...base, same: (me, id) => me.deck(id, up("a", { notes: W })), beside: (me, id) => me.deck(id, up("b", { notes: W })), gone: (me, id) => me.deck(id, up("b", { notes: "" })), write: ["update_slide", { slide: "a", notes: "Agent" }], writeGone: ["update_slide", { slide: "b", notes: `${G}, longer` }] });
  add("slides", "update_slide", "a slide's transition", { ...base, same: (me, id) => me.deck(id, up("a", { transition: "magic" })), seek: "magic", beside: (me, id) => me.deck(id, up("a", { notes: W })), write: ["update_slide", { slide: "a", transition: "fade" }] });
  add("slides", "write_slide", "a slide's html", { ...base, same: (me, id) => me.deck(id, { op: "slide.html", slide: "a", html: `<h1>${W}</h1>` }), beside: (me, id) => me.deck(id, up("a", { notes: W })), write: ["write_slide", { slide: "a", html: "<h1>Agent</h1>" }] });
  add("slides", "deck_ops", "slide.html and notes", { ...base, same: (me, id) => me.deck(id, { op: "slide.html", slide: "a", html: `<h1>${W}</h1>` }), beside: (me, id) => me.deck(id, up("b", { notes: W })), write: ["deck_ops", { ops: [{ op: "slide.html", slide: "a", html: "<h1>Agent</h1>" }, { op: "slide.update", slide: "a", notes: "Agent" }] }] });
  add("slides", "remove_slide", "a slide, its words", { ...base, same: (me, id) => me.deck(id, { op: "slide.html", slide: "a", html: `<h1>${W}</h1>` }), beside: (me, id) => me.deck(id, up("b", { notes: W })), write: ["remove_slide", { slide: "a" }] });
  add("slides", "remove_slide", "a slide, its notes", { ...base, same: (me, id) => me.deck(id, up("a", { notes: W })), beside: (me, id) => me.deck(id, up("b", { notes: W })), write: ["remove_slide", { slide: "a" }] });
  add("slides", "remove_slide", "a slide, read without its html", { ...base, read: [["get_deck", {}]], same: (me, id) => me.deck(id, { op: "slide.html", slide: "a", html: `<h1>${W}</h1>` }), beside: (me, id) => me.deck(id, up("b", { notes: W })), write: ["remove_slide", { slide: "a" }] });
  add("slides", "deck_ops", "a section's name", { ...base, same: (me, id) => me.deck(id, { op: "section.update", id: "sec", name: W }), beside: (me, id) => me.deck(id, { op: "section.add", name: W }), write: ["deck_ops", { ops: [{ op: "section.update", id: "sec", name: "Agent" }] }] });
  add("slides", "deck_ops", "section.remove", { ...base, same: (me, id) => me.deck(id, { op: "section.update", id: "sec", name: W }), beside: (me, id) => me.deck(id, { op: "section.add", name: W }), write: ["deck_ops", { ops: [{ op: "section.remove", id: "sec" }] }] });
  add("slides", "set_deck", "the background", { ...base, same: (me, id) => me.deck(id, { op: "deck.update", background: "#4321ab" }), seek: "#4321ab", beside: (me, id) => me.deck(id, up("a", { notes: W })), write: ["set_deck", { background: "#ffffff" }] });
  add("slides", "set_deck", "theme.css", { ...base, read: [["read_file", { path: "project/theme.css" }]], same: async (me, id) => me.file(id, "project/theme.css", `${await me.read(id, "project/theme.css")}\n/* ${W} */`), beside: (me, id) => me.deck(id, up("a", { notes: W })), write: ["set_deck", { theme_css: ":root{--ink:#000}" }] });
}

// ---------- docs
{
  const text = `# Plan\n\nFirst words.\n\nSecond words.\n\n${G} words.\n`, start = async (me) => { const id = await me.make("doc"); await me.doc(id, text); return id; };
  const base = { start, read: [["get_doc", {}]] }, typed = (a, b) => (me, id) => me.doc(id, text.replace(a, b));
  add("doc", "write_doc", "a tab", { ...base, same: typed("First words", W), beside: typed("Second words", W), gone: typed(`${G} words.\n`, ""), write: ["write_doc", { markdown: text.replace("First words", "Agent") }] });
  add("doc", "edit_doc", "a paragraph, by find", { ...base, same: typed("First words.", `First words. ${W}`), beside: typed("Second words", W), gone: typed(`${G} words.\n`, ""), write: ["edit_doc", { edits: [{ find: "First words", replace: "Agent" }] }], writeGone: ["edit_doc", { edits: [{ find: `${G} words.`, replace: `${G} words, longer.` }] }] });
  add("doc", "rename_page", "a tab's name", { ...base, same: (me, id) => me.call("PATCH", `${me.at(id)}/doc/tabs/t1`, { title: W }), beside: typed("First words", W), write: ["rename_page", { page: "t1", name: "Agent" }] });
  add("doc", "remove_page", "a tab", { ...base, start: async (me) => { const id = await start(me); await me.call("POST", `${me.at(id)}/doc/tabs`, { title: "Two" }); return id; }, same: typed("First words", W), beside: (me, id) => me.call("PUT", `${me.at(id)}/doc/tabs/t2`, { markdown: W }), write: ["remove_page", { page: "t1", force: true }] });
  add("doc", "set_doc_page", "the fonts", { ...base, same: (me, id) => me.call("PATCH", `${me.at(id)}/doc`, { fonts: { body: "Lora" } }), seek: "Lora", beside: typed("First words", W), write: ["set_doc_page", { fonts: { body: "Inter" } }] });
  add("doc", "write_file", "a tab by its path", { ...base, read: [["read_file", { path: "doc/t1.md" }]], same: typed("First words", W), beside: typed("Second words", W), write: ["write_file", { path: "doc/t1.md", content: "Agent\n" }] });
}

// ---------- sheets
{
  const start = async (me) => { const id = await me.make("sheet"); await me.sheet(id, { op: "cells.set", at: "A1", values: [["Item", "Price", "Note"], ["Tea", 3, "a"], ["Milk", 2, "b"], ["Jam", 5, G]] }, { op: "table.add", range: "A1:C4", name: "T" }, { op: "sheet.add", name: "Other" }, { op: "chart.add", type: "bar", range: "A1:B4", at: "F2", title: "Costs" }); return id; };
  const ids = async (me, id) => { const r = await me.call("GET", `${me.at(id)}/sheet`), S = r.sheets[r.book.sheets[0].id]; return { table: S.tables[0].id, chart: S.charts[0].id, other: r.book.sheets[1].id }; };
  const ops = (fn) => async (me, id) => me.sheet(id, ...[].concat(fn(await ids(me, id)))), agentOps = (fn) => async (id, a, me) => a.run("edit_sheet", { id, ops: [].concat(fn(await ids(me, id))) });
  const base = { start, read: [["get_sheet", {}]] }, cell = (at, v) => (me, id) => me.sheet(id, { op: "cells.set", at, values: [[v]] });
  const row = (me, id) => me.sheet(id, { op: "rows.insert", at: 2 }, { op: "cells.set", at: "A2", values: [[W, 1, "new"]] });
  add("sheet", "set_cells", "a filled cell", { ...base, same: cell("B2", W), beside: cell("C2", W), gone: cell("C4", ""), write: ["set_cells", { at: "B2", values: [[4]] }], writeGone: ["set_cells", { at: "C4", values: [[`${G}!`]] }] });
  add("sheet", "set_cells", "an empty cell", { ...base, same: cell("D2", W), beside: cell("D3", W), write: ["set_cells", { at: "D2", values: [["Agent"]] }] });
  add("sheet", "set_cells", "after a row was put in above", { ...base, same: row, beside: row, write: ["set_cells", { at: "A2", values: [["Agent"]] }], writeBeside: ["set_cells", { at: "C3", values: [["Agent"]] }], right: (holds) => /"Agent"/.test(holds) });
  add("sheet", "edit_sheet", "cells.set", { ...base, same: cell("B2", W), beside: cell("C2", W), write: ["edit_sheet", { ops: [{ op: "cells.set", at: "B2", values: [[4]] }] }] });
  add("sheet", "edit_sheet", "cells.clear", { ...base, same: cell("B2", W), beside: cell("D2", W), write: ["edit_sheet", { ops: [{ op: "cells.clear", range: "A2:C2" }] }] });
  add("sheet", "edit_sheet", "cells.copy over it", { ...base, same: cell("B2", W), beside: cell("D2", W), write: ["edit_sheet", { ops: [{ op: "cells.copy", from: "A3:C3", to: "A2" }] }] });
  add("sheet", "edit_sheet", "cells.fill over it", { ...base, same: cell("B3", W), beside: cell("D2", W), write: ["edit_sheet", { ops: [{ op: "cells.fill", from: "B2", to: "B2:B4" }] }] });
  add("sheet", "edit_sheet", "rows.delete", { ...base, same: cell("C2", W), beside: row, write: ["edit_sheet", { ops: [{ op: "rows.delete", at: 2 }] }] });
  add("sheet", "edit_sheet", "sheet.delete", { ...base, read: [["get_sheet", { sheet: "Other" }]], same: (me, id) => me.sheet(id, { op: "cells.set", sheet: "Other", at: "A1", values: [[W]] }), beside: cell("B2", W), write: ["edit_sheet", { ops: [{ op: "sheet.delete", sheet: "Other" }] }] });
  add("sheet", "edit_sheet", "a tab's name", { ...base, same: (me, id) => me.sheet(id, { op: "sheet.rename", sheet: "Other", name: W }), beside: cell("B2", W), write: agentOps((x) => ({ op: "sheet.rename", sheet: x.other, name: "Agent" })) });
  add("sheet", "edit_sheet", "a table's filter", { ...base, same: ops((x) => ({ op: "filter.set", table: x.table, col: "A", test: "contains", value: W })), beside: ops((x) => ({ op: "filter.set", table: x.table, col: "B", test: "gt", value: 4321 })), seekBeside: "4321", write: agentOps((x) => ({ op: "filter.set", table: x.table, col: "A", values: ["Tea"] })) });
  add("sheet", "edit_sheet", "a chart's title", { ...base, same: ops((x) => ({ op: "chart.update", chart: x.chart, title: W })), beside: cell("B2", W), write: agentOps((x) => ({ op: "chart.update", chart: x.chart, title: "Agent" })) });
  add("sheet", "edit_sheet", "sort", { ...base, same: cell("C3", W), beside: cell("D3", W), write: ["edit_sheet", { ops: [{ op: "sort", range: "A1:C4", by: [{ col: "B" }], header: true }] }] });
  add("sheet", "format_cells", "a format", { ...base, same: (me, id) => me.sheet(id, { op: "cells.format", range: "B2", fmt: "0.000" }), seek: "0.000", beside: cell("B2", W), write: ["format_cells", { range: "B2", fmt: "0%" }] });
}

// ---------- dashboards
{
  const start = async (me) => { const id = await me.make("data"); await me.dash(id, { op: "set", path: "files/index.html", data: { text: page("Hello") } }, { op: "set", path: "dash/params", data: { region: "EMEA", year: 2026, note: "Filtergone" } }, { op: "set", path: "datasets/sales", data: { title: "Sales", source: { kind: "store", path: "notes" } } }, { op: "set", path: "data/notes/n1", data: { text: "First", mood: G } }); return id; };
  const base = { start, read: [["get_dashboard", {}]] }, w = (...writes) => ["edit_dashboard", { writes }], up = (p, data) => (me, id) => me.dash(id, { op: "update", path: p, data }), rows = [["query_source", { dataset: "sales" }]];
  add("dashboard", "edit_dashboard", "a filter, update", { ...base, same: up("dash/params", { region: W }), beside: up("dash/params", { year: 4321 }), seekBeside: "4321", gone: (me, id) => me.dash(id, { op: "set", path: "dash/params", data: { region: "EMEA", year: 2026 } }), seekGone: "Filtergone", write: w({ op: "update", path: "dash/params", data: { region: "APAC" } }), writeGone: w({ op: "update", path: "dash/params", data: { note: "Filtergone!" } }) });
  add("dashboard", "edit_dashboard", "the filters, set", { ...base, same: up("dash/params", { region: W }), beside: up("dash/params", { year: 4321 }), seekBeside: "4321", write: w({ op: "set", path: "dash/params", data: { region: "APAC", year: 2026 } }) });
  add("dashboard", "edit_dashboard", "a saved row, update", { ...base, read: rows, same: up("data/notes/n1", { text: W }), beside: up("data/notes/n1", { extra: W }), gone: (me, id) => me.dash(id, { op: "set", path: "data/notes/n1", data: { text: "First" } }), write: w({ op: "update", path: "data/notes/n1", data: { text: "Agent" } }), writeGone: w({ op: "update", path: "data/notes/n1", data: { mood: `${G}!` } }) });
  add("dashboard", "edit_dashboard", "a saved row, set", { ...base, read: rows, same: up("data/notes/n1", { text: W }), beside: up("data/notes/n1", { extra: W }), write: w({ op: "set", path: "data/notes/n1", data: { text: "Agent" } }) });
  add("dashboard", "edit_dashboard", "a saved row, delete", { ...base, read: rows, same: up("data/notes/n1", { text: W }), beside: (me, id) => me.dash(id, { op: "set", path: "data/notes/n2", data: { text: W } }), write: w({ op: "delete", path: "data/notes/n1" }) });
  add("dashboard", "edit_dashboard", "the title", { ...base, same: up("dash/meta", { title: W }), beside: up("dash/meta", { lang: "nl" }), seekBeside: "nl", write: w({ op: "update", path: "dash/meta", data: { title: "Agent" } }) });
  add("dashboard", "edit_dashboard", "the look, update", { ...base, same: up("dash/look", { tweaks: { font: "Lora" } }), seek: "Lora", beside: up("dash/look", { tweaks: { corners: "round" } }), seekBeside: "round", write: w({ op: "update", path: "dash/look", data: { tweaks: { font: "Inter" } } }) });
  add("dashboard", "edit_dashboard", "a dataset, update", { ...base, same: up("datasets/sales", { title: W }), beside: up("datasets/sales", { description: W }), write: w({ op: "update", path: "datasets/sales", data: { title: "Agent" } }) });
  add("dashboard", "edit_dashboard", "the page", { ...base, same: (me, id) => me.dash(id, { op: "set", path: "files/index.html", data: { text: page(W) } }), beside: up("dash/meta", { title: W }), write: w({ op: "set", path: "files/index.html", data: { text: page("Agent") } }) });
  add("dashboard", "edit_dashboard", "a dataset, delete", { ...base, same: up("datasets/sales", { title: W }), beside: up("dash/meta", { title: W }), write: w({ op: "delete", path: "datasets/sales" }) });
}

// ---------- design systems
{
  const start = async (me) => { const id = await me.make("design-system"); await me.ds(id, { "README.md": `# Brand\n\nFirst words.\n\n${G}\n`, "guide.md": "Other\n" }); return id; };
  const rd = (p) => [["read_design_system_file", { path: p }]], base = { start, read: rd("README.md") };
  add("design-system", "write_design_system", "README.md", { ...base, same: (me, id) => me.ds(id, { "README.md": `# Brand\n\n${W}\n` }), beside: (me, id) => me.ds(id, { "guide.md": W }), gone: (me, id) => me.ds(id, { "README.md": "# Brand\n\nFirst words.\n" }), write: ["write_design_system", { files: { "README.md": `# Brand\n\nAgent\n\n${G}\n` } }] });
  add("design-system", "write_design_system", "tokens.json", { ...base, read: rd("tokens.json"), same: async (me, id) => { const t = JSON.parse(await me.read(id, "project/tokens.json")); t.note = W; await me.ds(id, { "tokens.json": JSON.stringify(t) }); }, beside: (me, id) => me.ds(id, { "README.md": W }), write: ["write_design_system", { files: { "tokens.json": "{\"v\":1,\"color\":{}}" } }] });
  add("design-system", "edit_file", "README.md, by find", { ...base, same: (me, id) => me.ds(id, { "README.md": `# Brand\n\nFirst words. ${W}\n` }), beside: (me, id) => me.ds(id, { "guide.md": W }), write: ["edit_file", { path: "README.md", edits: [{ find: "First words", replace: "Agent" }] }] });
  // What stands under the line OpenRender writes: the person's words there are theirs too.
  const under = async (me, id) => me.ds(id, { "README.md": (await me.read(id, "project/README.md")).replace("never paste their values.", `never paste their values.\n- ${W}`) });
  add("design-system", "(a person's save)", "words under the generated end", { ...base, same: under, beside: under, write: ["edit_file", { path: "README.md", edits: [{ find: "First words", replace: "Agent" }] }] });
}

// ---------- code, saved data, the artifact itself
{
  const start = async (me) => { const id = (await me.call("POST", "/api/artifacts", { type: "code", kind: "html", title: "Case" })).id; const c = await me.call("GET", `${me.at(id)}/code`); await me.call("PUT", `${me.at(id)}/code`, { text: "<p>Hello</p>\n<p>Two</p>\n", base: c.hash }); return id; };
  const typed = (t) => async (me, id) => { const c = await me.call("GET", `${me.at(id)}/code`); await me.call("PUT", `${me.at(id)}/code`, { text: t, base: c.hash }); };
  const keep = (key, value) => (me, id) => me.call("PUT", `${me.at(id)}/runtime/storage`, { scope: "personal", key, value });
  const base = { start, read: [["get_code", {}]] };
  add("code", "write_code", "the whole text", { ...base, same: typed(`<p>${W}</p>\n<p>Two</p>\n`), beside: typed(`<p>Hello</p>\n<p>${W}</p>\n`), write: ["write_code", { code: "<p>Agent</p>\n" }] });
  add("code", "edit_code", "by find", { ...base, same: typed(`<p>Hello ${W}</p>\n<p>Two</p>\n`), beside: typed(`<p>Hello</p>\n<p>${W}</p>\n`), write: ["edit_code", { edits: [{ find: "Hello", replace: "Agent" }] }] });
  add("code", "set_render_storage", "a saved key", { ...base, start: async (me) => { const id = await start(me); await keep("list", "First")(me, id); return id; }, read: [["get_render_storage", { key: "list" }]], same: keep("list", W), beside: keep("more", W), write: ["set_render_storage", { entries: { list: "Agent" } }], where: "storage" });
  add("any", "rename_artifact", "the title", { start: (me) => me.make("doc"), read: [["get_artifact", {}]], same: (me, id) => me.call("PATCH", me.at(id), { title: W }), beside: (me, id) => me.doc(id, W), write: ["rename_artifact", { title: "Agent" }] });
}

// ---------- animations: a person at the stage and the timeline, an agent beside them
{
  const start = async (me) => {
    const id = await me.make("motion"), first = (await me.call("GET", `${me.at(id)}/motion`)).motion.scenes[0].id;
    await me.motion(id, { op: "scene.add", scene: { id: "one", length: 4, elements: [{ id: "title", type: "text", text: "First", x: 900, y: 400 }, { id: "sub", type: "text", text: G, x: 900, y: 700 }, { id: "bar", type: "shape", x: 100, y: 100, w: 400, h: 20 }] } },
      { op: "scene.add", scene: { id: "two", length: 3, elements: [{ id: "end", type: "text", text: "Bye" }] } }, { op: "scene.remove", scene: first },
      { op: "caption.add", caption: { id: "c1", from: 0, to: 2, text: "Spoken" } });
    return id;
  };
  const set = (el, s) => ({ op: "el.set", el, set: s }), hand = (...ops) => (me, id) => me.motion(id, ...ops);
  // An edit on the base of its own last answer, which holds what the person did meanwhile and only names it.
  const after = (args) => async (id, a) => { await a.run("edit_motion", { id, ops: [set("bar", { h: 33 })] }); return a.run("edit_motion", { id, ...args }); };
  const base = { start, read: [["get_motion", { whole: true }]], cutRead: [["get_motion", { scenes: ["two"] }]] };
  const words = { same: hand(set("title", { text: W })), beside: hand(set("sub", { text: W })), gone: hand({ op: "el.remove", el: "sub" }) };
  const ops = (...l) => ({ ops: l });
  add("motion", "edit_motion", "a text's words", { ...base, ...words, gone: undefined, write: ["edit_motion", ops(set("title", { text: "Agent" }))] });
  add("motion", "edit_motion", "a text's words, after a write of its own", { ...base, ...words, gone: undefined, write: after(ops(set("title", { text: "Agent" }))) });
  add("motion", "edit_motion", "a text taken away", { ...base, ...words, gone: undefined, write: ["edit_motion", ops({ op: "el.remove", el: "title" })] });
  add("motion", "edit_motion", "a text taken away, after a write of its own", { ...base, ...words, gone: undefined, write: after(ops({ op: "el.remove", el: "title" })) });
  add("motion", "edit_motion", "where a thing is", { ...base, same: hand(set("title", { x: 4321 })), seek: "4321", beside: hand(set("title", { text: W })), write: after(ops(set("title", { x: 50 }))) });
  add("motion", "edit_motion", "a key", { ...base, same: hand({ op: "key.set", el: "bar", prop: "w", t: 1, value: 4321 }), seek: "4321", beside: hand({ op: "key.set", el: "bar", prop: "w", t: 2, value: 4321 }), seekBeside: "4321", write: after(ops({ op: "key.set", el: "bar", prop: "w", t: 1, value: 90 })) });
  add("motion", "edit_motion", "a scene taken away", { ...base, ...words, beside: hand(set("end", { text: W })), gone: undefined, write: after(ops({ op: "scene.remove", scene: "one" })) });
  add("motion", "edit_motion", "a scene written again", { ...base, ...words, beside: hand(set("end", { text: W })), write: after(ops({ op: "scene.put", scene: { id: "one", length: 4, elements: [{ id: "title", type: "text", text: "Agent" }, { id: "sub", type: "text", text: G }] } })) });
  add("motion", "edit_motion", "every caption", { ...base, same: hand({ op: "caption.set", caption: "c1", set: { text: W } }), beside: hand(set("title", { text: W })), write: after({ captions: "1\n00:00:00,000 --> 00:00:01,000\nAgent\n" }) });
  const whole = { size: [1920, 1080], scenes: [{ id: "one", length: 4, elements: [{ id: "title", type: "text", text: "Agent" }, { id: "sub", type: "text", text: G }] }] };
  add("motion", "write_motion", "the whole animation", { ...base, ...words, write: ["write_motion", { motion: whole }] });
  add("motion", "write_motion", "the whole animation, after a write of its own", { ...base, ...words, write: async (id, a) => { await a.run("edit_motion", { id, ops: [set("bar", { h: 33 })] }); return a.run("write_motion", { id, motion: whole }); } });
}

// Bringing a version back, for every kind that keeps them: what was typed after the agent looked at the list.
for (const [kind, type, typed] of [["whiteboard", "whiteboard", (me, id) => me.board(id, { op: "item.add", id: "new1", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: W } })], ["design", "design", (me, id) => me.canvas(id, { op: "note.add", id: "new1", note: { x: 0, y: 0, w: 240, text: W } })],
  ["slides", "slides", (me, id) => me.deck(id, { op: "slide.add", id: "new1", html: `<h1>${W}</h1>` })], ["doc", "doc", (me, id) => me.doc(id, `${W}\n`)], ["sheet", "sheet", (me, id) => me.sheet(id, { op: "cells.set", at: "A1", values: [[W]] })],
  ["motion", "motion", (me, id) => me.motion(id, { op: "caption.add", caption: { id: "new1", from: 0, to: 1, text: W } })], ["dashboard", "data", (me, id) => me.dash(id, { op: "update", path: "dash/meta", data: { lang: W } })], ["design-system", "design-system", (me, id) => me.ds(id, { "guide.md": W })]]) {
  const first = { whiteboard: (me, id) => me.board(id, { op: "item.add", item: { kind: "sticky", x: 9, y: 9, w: 180, h: 180, text: "Old" } }), design: (me, id) => me.canvas(id, { op: "note.add", note: { x: 9, y: 9, w: 240, text: "Old" } }), slides: (me, id) => me.deck(id, { op: "slide.add", html: "<h1>Old</h1>" }), doc: (me, id) => me.doc(id, "Old\n"), sheet: (me, id) => me.sheet(id, { op: "cells.set", at: "A1", values: [["Old"]] }), motion: (me, id) => me.motion(id, { op: "caption.add", caption: { id: "old1", from: 1, to: 2, text: "Old" } }), data: (me, id) => me.dash(id, { op: "update", path: "dash/meta", data: { title: "Old" } }), "design-system": (me, id) => me.ds(id, { "guide.md": "Old" }) }[type];
  add(kind, "restore_version", "an earlier version", {
    start: async (me) => { const id = await me.make(type); await first(me, id); return id; }, read: [["list_versions", {}]], same: typed, beside: typed,
    write: async (id, a, me) => { const list = await me.call("GET", `${me.at(id)}/versions`); return a.run("restore_version", { id, version: list.at(-1).id }); },
  });
}

// ---------- running one

const MODES = {
  stale: "read, then the person wrote",
  unread: "never read it",
  other: "read, the person wrote, another agent read",
  cut: "read another part of it",
};
// What an agent read that looked at another part of it.
const ELSEWHERE = { whiteboard: ["get_whiteboard", { page: "p2" }], design: ["get_tweaks", {}], slides: ["get_deck", {}], sheet: ["get_sheet", { range: "J20:K21" }], data: ["get_dashboard", { files: false }], "design-system": ["get_design_system", {}] };
export async function runCase(S, c, change, mode = "stale", { none = false } = {}) {
  const { me, agent, holds } = people(S), id = await c.start(me), A = agent({ none });
  const reads = async (a, list) => { for (const [t, args] of list) await a.run(t, { id, ...args }); };
  if (mode === "stale" || mode === "other") await reads(A, c.read);
  if (mode === "cut") await reads(A, c.cutRead || [ELSEWHERE[c.kind] || ["list_versions", {}]]).catch(() => reads(A, [["list_versions", {}]]));      // not every board has a second page
  await c[change](me, id);
  if (mode === "other") await reads(agent(), c.read);
  const seek = change === "gone" ? c.seekGone || G : (change === "beside" ? c.seekBeside : c.seek) || W;
  const store = async () => { let more = ""; if (c.where === "storage") for (const k of ["list", "more"]) more += await me.call("GET", `${me.at(id)}/runtime/storage?scope=personal&key=${k}`).then((r) => r.value, () => ""); return holds(id) + more; };
  const before = await store(), has = (t) => t.includes(seek);
  if (change === "gone" ? has(before) : !has(before)) throw new Error(`${c.kind} ${c.tool} ${c.what}, ${change}: the person's own edit is not there`);
  const w = (change === "gone" && c.writeGone) || (change === "beside" && c.writeBeside) || c.write;
  let said = "", error = null;
  try { said = String(typeof w === "function" ? await w(id, A, me) : await A.run(w[0], { id, ...w[1] })); } catch (e) { if (!(e instanceof ToolError)) throw e; error = e; said = e.message; }
  const now = await store(), kept = change === "gone" ? !has(now) : has(now);
  if (c.right && !error && kept && !c.right(now)) throw new Error("the agent's own write isn't there");
  return { id, said, error, now, out: error ? (kept ? "refused" : "LOST") : kept ? "kept" : change !== "gone" && (has(said) || /replaced/.test(said)) ? "told" : "LOST" };
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const { startServer } = await import("./helpers.mjs");
  const S = await startServer({ watch: false, browser: null }), only = process.argv[2];
  const say = async (...a) => { try { return (await runCase(S, ...a)).out; } catch (e) { return `(${e.message.slice(0, 120)})`; } };
  console.log("| Kind | Tool | What | Same thing | Beside it | Deleted | Never read | Another agent read it | It read another part | A client that says nothing of itself |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const c of CASES) {
    if (only && !`${c.kind} ${c.tool}`.includes(only)) continue;
    const gone = c.gone ? await say(c, "gone") : "";
    console.log(`| ${c.kind} | ${c.tool} | ${c.what} | ${await say(c, "same")} | ${await say(c, "beside")} | ${gone} | ${await say(c, "same", "unread")} | ${await say(c, "same", "other")} | ${await say(c, "same", "cut")} | ${await say(c, "same", "stale", { none: true })} |`);
  }
  await S.stop();
}
