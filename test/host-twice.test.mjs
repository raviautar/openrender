// An agent on a bad line, on the hosted site: its call arrives and is done, the answer is lost, and it sends the same call
// again (site/lib/supabase/once.mjs). What it changed is there once. Made-up people (test/fake-supabase.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { hosted } from "./fake-supabase.mjs";
import { ROOT } from "./helpers.mjs";
import "./fixtures/no-supabase-js.mjs";
import { openOnce, KEEP_MS, SOON_MS, SLOW_MS } from "../site/lib/supabase/once.mjs";

const { createMcp } = await import("../site/lib/supabase/agent.mjs");
const times = (v, word) => (typeof v === "string" ? v : JSON.stringify(v)).split(word).length - 1;

function setUp(t) {
  let at = Date.now();
  const w = hosted(t), ann = w.person("ann"), mcp = createMcp({ host: w.host(), repoRoot: ROOT, siteUrl: "https://site.example", now: () => at });
  const call = async (name, args, { chat = "chat1", session = "a" } = {}) => {
    const { json } = await mcp.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, { ...ann.ctx, agent: { name: "Claude", session: session.repeat(16) }, mcpSession: chat });
    return { error: !!json.error || json.result.isError, text: json.error ? json.error.message : json.result.content.map((c) => c.text || "").join("\n") };
  };
  const good = async (name, args, who) => { const r = await call(name, args, who); assert.ok(!r.error, `${name}: ${r.text}`); return r.text; };
  // its answer never comes, and some seconds later the same call again, from a connection made anew
  const twice = async (name, args) => { const first = await good(name, args); at += 14000; const second = await good(name, args, { chat: "chat2" }); assert.match(second, /^This same call came 14 seconds ago and was done then/, name); assert.ok(second.includes(first), `${name}: what the first answered comes too`); };
  const read = async (p) => { const r = await ann.call("GET", p); assert.ok(r.status < 300, `${p}: ${r.status}`); return r.body; };
  return { w, ann, good, call, twice, read, later: (ms) => { at += ms; }, make: async (type) => JSON.parse(await good("create_artifact", { type, title: `The ${type}` })).id };
}

const KINDS = {
  "a new render": async ({ twice, read }) => { await twice("create_artifact", { type: "doc", title: "Barley" }); return (await read("/api/artifacts")).filter((a) => a.title === "Barley").length; },
  "a copy": async ({ twice, read, make }) => { await twice("duplicate_artifact", { id: await make("doc"), title: "Barley" }); return (await read("/api/artifacts")).filter((a) => a.title === "Barley").length; },
  "a file brought in": async ({ twice, read }) => { await twice("import_file", { name: "plan.md", title: "Barley", content: "# Plan\n" }); return (await read("/api/artifacts")).filter((a) => a.title === "Barley").length; },
  "a paragraph": async ({ twice, good, make }) => { const id = await make("doc"); await good("write_doc", { id, markdown: "# Plan\n\nRye is first.\n" }); await twice("edit_doc", { id, edits: [{ find: "Rye is first.", replace: "Rye is first.\n\nBarley goes in too." }] }); return times(await good("get_doc", { id }), "Barley"); },
  "a suggestion": async ({ twice, good, make, read }) => { const id = await make("doc"); await good("write_doc", { id, markdown: "# Plan\n\nRye is first.\n" }); await twice("edit_doc", { id, suggest: true, edits: [{ find: "Rye is first.", replace: "Barley is first." }] }); return times(await good("get_doc", { id, suggestions: true }), "Barley"); },
  "a slide": async ({ twice, good, make }) => { const id = await make("slides"); await twice("add_slide", { id, layout: "title", text: { title: "Barley" } }); return times((await good("get_deck", { id })).replace(/"text": ?"Barley"/g, ""), "Barley"); },
  "a sticky": async ({ twice, make, read }) => { const id = await make("whiteboard"); await twice("add_items", { id, items: [{ kind: "sticky", text: "Barley" }] }); return times((await read(`/api/artifacts/${id}/board`)).board.items, "Barley"); },
  "a page": async ({ twice, make, read }) => { const id = await make("design"); await twice("add_page", { id, name: "Barley" }); return times((await read(`/api/artifacts/${id}/canvas`)).canvas.pages, "Barley"); },
  "a line in an artboard": async ({ twice, good, make }) => { const id = await make("design"), path = "project/Rye.dc.html"; await good("write_file", { id, path, content: "<!doctype html><ul><li>Rye</li></ul>" }); await twice("edit_file", { id, path, edits: [{ find: "<li>Rye</li>", replace: "<li>Rye</li><li>Barley</li>" }] }); return times(await good("read_file", { id, path }), "Barley"); },
  "a comment": async ({ twice, good, make }) => { const id = await make("doc"); await good("write_doc", { id, markdown: "# Plan\n\nRye is first.\n" }); await twice("add_comment", { id, text: "Barley?" }); return times(await good("list_comments", { id, status: "all" }), "Barley?"); },
};
for (const [what, run] of Object.entries(KINDS)) test(`hosted, an agent's call whose answer was lost, sent again: ${what} is there once`, async (t) => { assert.equal(await run(setUp(t)), 1); });

test("hosted: a row put in is one row, and the undo taken back is one change", async (t) => {
  const { twice, good, make, read } = setUp(t), id = await make("sheet");
  await good("set_cells", { id, at: "A1", values: [["Name"], ["Rye"]] });
  await twice("edit_sheet", { id, ops: [{ op: "rows.insert", at: 1, count: 1 }] });
  const cells = async () => Object.values((await read(`/api/artifacts/${id}/sheet`)).sheets)[0].cells;
  assert.equal((await cells()).A3?.v, "Rye");
  await twice("undo_change", { id });
  assert.equal((await cells()).A2?.v, "Rye", "the cells written before it still stand");
});

test("hosted: what an agent does want twice is done: said so, after it looked, by a script, or by another agent", async (t) => {
  const { good, make, read, later, call } = setUp(t), id = await make("whiteboard"), add = { id, items: [{ kind: "sticky", text: "Barley" }] };
  const n = async () => times((await read(`/api/artifacts/${id}/board`)).board.items, "Barley");
  await good("add_items", add); await good("add_items", add);
  assert.equal(await n(), 2, "one right after the other, as a script sends them");
  later(5000); assert.match(await good("add_items", add), /send it with again: 2\.$/); assert.equal(await n(), 2);
  await good("add_items", { ...add, again: 2 }); assert.equal(await n(), 3, "it said it wants another");
  later(5000); assert.match(await good("add_items", { ...add, again: 2 }), /was done then[^]*again: 3\.$/); assert.equal(await n(), 3, "that one's answer can be lost too");
  await good("get_whiteboard", { id }); later(5000); await good("add_items", add); assert.equal(await n(), 4, "it looked in between");
  later(5000); await good("add_items", add, { session: "b" }); assert.equal(await n(), 5, "another agent's");
  const bad = { id, items: [{ kind: "sticky", text: "Oats", parent: "nothing" }], page: "nowhere" };
  assert.ok((await call("add_items", bad)).error); later(5000); assert.doesNotMatch((await call("add_items", bad)).text, /was done then/, "one that failed is tried again");
});

test("hosted: a cell set to 5, to 6 and to 5 again is 5, and a second thing is taken back too", async (t) => {
  const { good, make, read, later } = setUp(t), id = await make("sheet"), cell = async () => Object.values((await read(`/api/artifacts/${id}/sheet`)).sheets)[0].cells.A1?.v;
  for (const v of [5, 6, 5]) { await good("set_cells", { id, at: "A1", values: [[v]] }); assert.equal(await cell(), v); later(5000); }
  assert.match(await good("set_cells", { id, at: "A1", values: [[5]] }), /was done then[^]*changed or taken back since[^]*again: 2\.$/);
  await good("undo_change", { id }); assert.equal(await cell(), 6); later(5000);
  await good("set_cells", { id, at: "A1", values: [[7]] }); later(5000);
  await good("undo_change", { id }); assert.equal(await cell(), 6, "the 7 is gone as well");
});

test("hosted: two calls sent together, the first one's answer lost: it is there once", async (t) => {
  const { good, make, read, later } = setUp(t), id = await make("whiteboard"), add = (text) => ({ id, items: [{ kind: "sticky", text }] });
  await good("add_items", add("Barley")); later(300); await good("add_items", add("Oats")); later(5000);
  assert.match(await good("add_items", add("Barley")), /was done then/);
  assert.equal(times((await read(`/api/artifacts/${id}/board`)).board.items, "Barley"), 1);
});

test("hosted: a slide whose answer the agent waited for in vain, then its next call, then that slide again: it is there once; one it wants after it worked on the first is made", async (t) => {
  const { good, make, read, later } = setUp(t), id = await make("slides"), add = { id, layout: "title", text: { title: "Barley" } }, n = async () => { const d = await read(`/api/artifacts/${id}/deck`); return (d.deck || d).slides.length; };
  await good("add_slide", add); later(40000);                                       // the line hung
  await good("add_slide", { ...add, text: { title: "Oats" } }); later(5000);
  const was = await n(), again = await good("add_slide", add);
  assert.match(again, /was done then/); assert.equal(await n(), was);
  await good("deck_ops", { id, ops: [{ op: "slide.update", slide: /"added": ?"([^"]+)"/.exec(again)[1], skip: true }] }); later(5000);
  assert.doesNotMatch(await good("add_slide", add), /was done then/); assert.equal(await n(), was + 1);
});

test("calls sent again: one still at work is waited for, an old one is done anew, a render worked on since was seen", async () => {
  let at = 1e6, done = 0; const once = openOnce({ now: () => at }), run = (args, work, chat = "c") => once.run({ who: "ann", chat, name: "create_artifact", args }, work);
  const make = (text) => async () => { done++; return { wrote: true, content: [{ type: "text", text }] }; };
  let end; const slow = run({ title: "A" }, () => { done++; return new Promise((r) => { end = () => r({ wrote: true, content: [{ type: "text", text: "made one" }] }); }); });
  at += SLOW_MS; const again = run({ title: "A" }, make("made two")); end();
  assert.equal((await slow)[0].text, "made one"); assert.equal((await again)[1].text, "made one"); assert.equal(done, 1);
  at += KEEP_MS; assert.equal((await run({ title: "A" }, make("made id77")))[0].text, "made id77"); assert.equal(done, 2);
  at += SOON_MS; await once.run({ who: "ann", chat: "c", name: "edit_doc", args: { id: "id77", edits: [] } }, make("edited"));
  at += SOON_MS; assert.equal((await run({ title: "A" }, make("made three")))[0].text, "made three", "it used what the first made, so it had the answer");
  at += SOON_MS; const read = await run({ title: "B" }, async () => ({ wrote: false, content: [{ type: "text", text: "nothing" }] })); assert.equal(read[0].text, "nothing");
  at += SOON_MS; assert.equal((await run({ title: "B" }, make("made B")))[0].text, "made B", "one that wrote nothing is done");
  for (let k = 0; k < 900; k++) await run({ title: `n${k}` }, make("x")); assert.ok(once.size() <= 401);
});

test("hosted: a new render asked for again by a page that got no answer is the one that was made, also from another server; another one is another", async (t) => {
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob"), b = w.newHost(), make = async (who, mid, host) => { const r = await who.call("POST", "/api/artifacts", { type: "doc", title: "Barley", ...(mid ? { mid } : {}) }, host); assert.equal(r.status, 201); return r.body.id; };
  const first = await make(ann, "tabcdefgh1");
  w.row(first).created_at = new Date().toISOString();      // (the stand-in's clock is another day's)
  assert.equal(await make(ann, "tabcdefgh1"), first);
  assert.equal(await make(ann, "tabcdefgh1", b), first);
  assert.notEqual(await make(ann, "tabcdefgh2", b), first);
  assert.notEqual(await make(ann, null), first);
  assert.notEqual(await make(bob, "tabcdefgh1", b), first, "somebody else's");
  assert.equal((await ann.call("GET", "/api/artifacts")).body.length, 3);
});
