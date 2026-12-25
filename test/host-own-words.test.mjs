// The hosted site keeps nothing in memory between an agent's calls, and its answers name what a write wrote over. What the
// agent wrote itself isn't named (the history kept with the render says so: lib/agent-changes.mjs wrote), what somebody
// else wrote is.
import test from "node:test";
import assert from "node:assert/strict";
import "./fixtures/no-supabase-js.mjs";
import { hosted } from "./fake-supabase.mjs";
import { ROOT } from "./helpers.mjs";
const { createMcp } = await import("../site/lib/supabase/agent.mjs");

function people(t) {
  const w = hosted(t), a = w.person("ann");
  // each call on another instance than the one before, as they come on Vercel
  const hosts = [w.host(), w.newHost()].map((host) => createMcp({ host, repoRoot: ROOT, siteUrl: "https://site.example" }));
  let n = 0;
  const call = (session, name) => async (tool, args) => {
    const r = (await hosts[n++ % 2].handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }, { ...a.ctx, agent: { name, session } })).json.result;
    const text = r.content.map((c) => c.text).join("\n");
    assert.ok(!r.isError, `${tool}: ${text}`);
    return { text, over: /This wrote over: ([^]*?)\. If you/.exec(text)?.[1] ?? null };
  };
  return { w, a, claude: call("a".repeat(16), "Claude"), codex: call("b".repeat(16), "Codex") };
}
const good = (r, what) => { assert.ok(r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };

test("a whiteboard: the agent's own sticky isn't said, one the person changed since is", async (t) => {
  const { a, claude, codex } = people(t), id = await a.make("whiteboard", "Stalls");
  const items = (await claude("add_items", { id, items: [{ ref: "a", kind: "sticky", text: "Bread" }, { ref: "b", kind: "sticky", text: "Coffee" }] })).text.match(/"id":\s*"([^"]+)"/g).map((x) => /:\s*"([^"]+)"/.exec(x)[1]);
  const set = (who, i, text) => who("update_items", { id, items: [{ id: items[i], text }] });
  assert.equal((await set(claude, 1, "Coffee cart")).over, null);
  assert.equal((await set(claude, 1, "Coffee van")).over, null);
  good(await a.call("POST", `/api/artifacts/${id}/board/ops`, { ops: [{ op: "item.update", id: items[0], set: { text: "Bread and buns" } }] }), "the person");
  assert.match((await set(claude, 0, "Bread stall")).over, /Bread and buns/);
  assert.equal((await set(claude, 0, "Bread stall 2")).over, null);
  assert.match((await set(codex, 0, "Pies")).over, /Bread stall 2/);
});

test("a doc's page and a sheet's cells: the agent's own aren't said, somebody else's are", async (t) => {
  const { a, claude, codex } = people(t), doc = await a.make("doc", "Plan"), sheet = await a.make("sheet", "Costs");
  assert.equal((await claude("set_doc_page", { id: doc, wide: true })).over, null);
  assert.equal((await claude("set_doc_page", { id: doc, wide: false })).over, null);
  await claude("set_cells", { id: sheet, at: "A1", values: [["Item", "Cost"], ["Seeds", 4], ["Compost", 6]] });
  await claude("edit_sheet", { id: sheet, ops: [{ op: "freeze", rows: 1 }, { op: "cells.format", range: "A1:B1", bold: true }] });      // more than cells, none of them moved
  assert.equal((await claude("set_cells", { id: sheet, at: "B2", values: [[5]] })).over, null);
  good(await a.call("POST", `/api/artifacts/${sheet}/sheet/ops`, { ops: [{ op: "cells.set", at: "B3", values: [[7]] }] }), "the person");
  assert.match((await claude("set_cells", { id: sheet, at: "B2", values: [[8], [9]] })).over, /B3/);
  assert.equal((await claude("set_cells", { id: sheet, at: "B2", values: [[10], [11]] })).over, null);
  assert.match((await codex("set_cells", { id: sheet, at: "B2", values: [[1]] })).over, /B2/);
});

test("a doc's section replaced by its heading: the lines somebody else put in it since are said, the agent's own and those still there aren't", async (t) => {
  const { a, claude, codex } = people(t), id = await a.make("doc", "Shop"), tab = `/api/artifacts/${id}/doc/tabs/t1`;
  const section = (who, markdown) => who("edit_doc", { id, edits: [{ replace_section: "Bread", markdown }] });
  await claude("write_doc", { id, markdown: "# Shop\n\n## Bread\n\nRye and wheat.\n\n- Rye 4.00\n- Wheat 3.50\n" });
  assert.equal((await section(claude, "Rye and spelt.\n\n- Rye 4.00\n- Spelt 5.00")).over, null);
  const now = good(await a.call("GET", tab), "read");
  good(await a.call("PUT", tab, { base: now.hash, markdown: now.markdown.replace("- Spelt 5.00", "- Spelt 5.20\n- Seeds 6.00") }), "the person");
  const { over } = await section(claude, "Rye and spelt, all day.\n\n- Rye 4.00\n- Spelt 5.00");
  assert.match(over, /under “Bread” \(“- Spelt 5\.20”\).*Seeds 6\.00/);
  assert.doesNotMatch(over, /Rye/);
  assert.equal((await section(claude, "Closed.")).over, null);
  assert.match((await section(codex, "Open.")).over, /Closed/);
  assert.equal((await codex("edit_doc", { id, edits: [{ find: "Open.", replace: "Open daily." }] })).over, null, "words it named itself");
});

test("a dashboard's documents and a deck's notes: the same", async (t) => {
  const { a, claude, codex } = people(t), dash = await a.make("data", "Week");
  const meta = (who, title) => who("edit_dashboard", { id: dash, writes: [{ op: "update", path: "dash/meta", data: { note: title } }] });
  await meta(claude, "One");
  assert.equal((await meta(claude, "Two")).over, null);
  assert.match((await meta(codex, "Three")).over, /Two/);
});

test("a deck's background as it came is nobody's, and a design system's file can be written again with the base its write gave", async (t) => {
  const { a, claude } = people(t), deck = await a.make("slides", "Talk"), ds = await a.make("design-system", "Rye");
  assert.equal((await claude("deck_ops", { id: deck, ops: [{ op: "deck.update", background: "#faf5ea" }] })).over, null);
  const files = (v) => ({ "tokens.json": JSON.stringify({ color: { tokens: [{ name: "brown", value: v }] } }) });
  const r = await claude("write_design_system", { id: ds, files: files("#6b3f23") }), bases = JSON.parse(/^bases, to write them again: (.*)$/m.exec(r.text)[1]);
  assert.deepEqual(Object.keys(bases).includes("tokens.json"), true);
  assert.match((await claude("write_design_system", { id: ds, files: files("#704020"), bases })).text, /Wrote 1 file/);
});
