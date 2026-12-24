// What an agent does in a doc beside its words: answers a suggestion, changes, withdraws and brings back its own, and
// never accepts or rejects one; renames and deletes a tab; reads an older version; and hears of a picture that isn't there
// and a font nobody has.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

let S, T, other;
let clock = Date.parse("2026-12-19T09:00:00Z");
const tools = (name) => makeTools({ link: (p) => p, agent: () => name, client: { async call(method, p, body, { raw = false, type } = {}) {
  const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
  if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
  return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
} } });
before(async () => { S = await startServer({ watch: false, browser: null, versionClock: () => clock }); T = tools("Tester"); other = tools("Someone"); });
after(async () => { await S.stop(); });

const ok = async (name, args, t = T) => { const s = await t.call(name, args); try { return JSON.parse(s); } catch { return s; } };
const refused = (name, args, ...res) => assert.rejects(T.call(name, args), (e) => { assert.ok(e instanceof ToolError, e.stack); for (const re of res) assert.match(e.message, re); return true; });
const http = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, v: await r.json() }; };
const text = async (id, tab = "t1") => (await http("GET", `/api/artifacts/${id}/doc/tabs/${tab}`)).v.markdown;
const type = async (id, f, tab = "t1") => http("PUT", `/api/artifacts/${id}/doc/tabs/${tab}`, { markdown: f(await text(id, tab)) });
const open = async (id) => (await http("GET", `/api/artifacts/${id}/doc/suggestions?describe=1`)).v;
async function doc(markdown = "# Plan\n\nWe start in March.\n\nAll hands on deck.\n") {
  const { id } = await ok("create_artifact", { type: "doc", title: "Plan" });
  await http("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown });
  return id;
}

test("a suggestion is answered, changed in place, withdrawn and brought back by whoever made it", async () => {
  const id = await doc();
  const { suggestions: [s] } = await ok("suggest_doc", { id, edits: [{ find: "March", replace: "April" }] });
  await http("POST", `/api/artifacts/${id}/doc/suggestions/${s.id}/replies`, { text: "Why not May?" });
  assert.match(await T.call("get_doc", { id, suggestions: true }), /Why not May\?/);
  const r = await ok("answer_suggestion", { id, suggestion: s.id, edit: { find: "March", replace: "May" }, reply: "May it is." });
  assert.equal(r.now.text, "May");
  assert.match(r.was, /April/);
  let [o] = await open(id);
  assert.equal(o.id, s.id);
  assert.match(o.what, /May/);
  assert.deepEqual(o.replies.map((x) => x.text), ["Why not May?", "May it is."]);
  // another agent may answer it, not change or withdraw it
  await assert.rejects(other.call("answer_suggestion", { id, suggestion: s.id, withdrawn: true }), /the user accepts or rejects a suggestion, on its card/);
  await assert.rejects(other.call("answer_suggestion", { id, suggestion: s.id, edit: { find: "March", replace: "June" } }), /only its author/);
  await ok("answer_suggestion", { id, suggestion: s.id, reply: "Fine by me." }, other);
  await ok("answer_suggestion", { id, suggestion: s.id, withdrawn: true });
  assert.deepEqual(await open(id), []);
  await refused("answer_suggestion", { id, suggestion: s.id, reply: "x" }, /it was withdrawn/);
  await assert.rejects(other.call("answer_suggestion", { id, suggestion: s.id, withdrawn: false }), /that you withdrew/);
  await ok("answer_suggestion", { id, suggestion: s.id, withdrawn: false });
  [o] = await open(id);
  assert.equal(o.replies.length, 3);
  assert.equal(await text(id), "# Plan\n\nWe start in March.\n\nAll hands on deck.\n");
  // the person accepts it as it is now
  assert.equal((await http("POST", `/api/artifacts/${id}/doc/suggestions/${s.id}/accept`, {})).status, 200);
  assert.match(await text(id), /start in May/);
  await refused("answer_suggestion", { id, suggestion: s.id, withdrawn: true }, /accepted, rejected or never there/);
});

test("an edit that fails leaves the suggestion as it was, and nothing is written of a call that makes no sense", async () => {
  const id = await doc();
  const { suggestions: [s] } = await ok("suggest_doc", { id, edits: [{ find: "March", replace: "April" }] });
  await refused("answer_suggestion", { id, suggestion: s.id, edit: { find: "Nowhere", replace: "x" }, reply: "done" }, /not found/);
  await refused("answer_suggestion", { id, suggestion: s.id }, /reply, edit or withdrawn/);
  await refused("answer_suggestion", { id, suggestion: s.id, withdrawn: true, reply: "x" }, /goes alone/);
  await refused("answer_suggestion", { id, suggestion: s.id, reply: "  " }, /reply is the words/);
  const [o] = await open(id);
  assert.match(o.what, /April/);
  assert.equal(o.replies.length, 0);
});

test("the server lets no agent accept a suggestion, nor reject one that isn't its own", async () => {
  const id = await doc(), as = { as: "agent", name: "Tester" };
  const mine = (await ok("suggest_doc", { id, edits: [{ find: "March", replace: "April" }] })).suggestions[0].id;
  const theirs = (await http("POST", `/api/artifacts/${id}/doc/suggestions`, { tab: "t1", quote: "deck", text: "board", before: "hands on " })).v.id;
  for (const s of [mine, theirs]) {
    const r = await http("POST", `/api/artifacts/${id}/doc/suggestions/${s}/accept`, as);
    assert.equal(r.status, 403);
    assert.match(r.v.error, /the user accepts or rejects a suggestion, on its card/);
  }
  assert.equal((await http("POST", `/api/artifacts/${id}/doc/suggestions/${theirs}/reject`, as)).status, 403);
  assert.equal((await open(id)).length, 2);
  assert.match(await text(id), /March[\s\S]*deck/);
});

test("undo right after a suggestion doesn't take back the edit before it, and says how the suggestion goes", async () => {
  const id = await doc();
  await ok("edit_doc", { id, edits: [{ find: "All hands", replace: "Everyone" }] });
  clock += 1000;
  const { suggestions: [s] } = await ok("suggest_doc", { id, edits: [{ find: "March", replace: "April" }] });
  await refused("undo_change", { id }, /your last write was a suggestion/, new RegExp(s.id), /answer_suggestion/);
  assert.match(await text(id), /Everyone/);
  clock += 1000;
  await ok("answer_suggestion", { id, suggestion: s.id, withdrawn: true });
  await refused("undo_change", { id }, /a suggestion withdrawn/, /withdrawn: false/);
  clock += 1000;
  await ok("edit_doc", { id, edits: [{ find: "deck", replace: "board" }] });
  await ok("undo_change", { id, writes: 1 });
  assert.match(await text(id), /Everyone on deck/);
});

test("a doc's tab is renamed and deleted; undo brings it back with its words and the suggestions in it", async () => {
  const id = await doc();
  const { tab } = await ok("write_doc", { id, tab: "new", title: "Notes", markdown: "Some notes here.\n" });
  clock += 10 * 60000;
  await ok("rename_page", { id, page: tab, name: "Meeting notes" });
  assert.match(await T.call("get_doc", { id, tab }), /Tab t2 “Meeting notes”/);
  assert.equal((await ok("list_changes", { id }))[0].what, "1 tab renamed");
  await ok("undo_change", { id });
  assert.match(await T.call("get_doc", { id, tab }), /Tab t2 “Notes”/);
  clock += 10 * 60000;
  await http("POST", `/api/artifacts/${id}/doc/suggestions`, { tab, quote: "here", text: "there", before: "notes " });
  const said = await T.call("remove_page", { id, page: "Notes" });
  assert.match(said, /Deleted tab t2 “Notes” with the suggestion in it\. undo_change/);
  assert.deepEqual(await open(id), []);
  await ok("undo_change", { id });
  assert.equal(await text(id, tab), "Some notes here.\n");
  assert.equal((await open(id)).length, 1);
  await ok("remove_page", { id, page: tab });
  await refused("remove_page", { id, page: "t1" }, /keeps at least one tab/);
});

test("a tab that changed since the agent read it, or that it never read, isn't deleted", async () => {
  const id = await doc();
  const { v: { tab } } = await http("POST", `/api/artifacts/${id}/doc/tabs`, { title: "Ideas" });
  await type(id, () => "Boats.\n", tab);
  await refused("remove_page", { id, page: tab }, /isn't clear that you read it as it is now/, /get_doc \(tab: "t2"\)/);
  await T.call("get_doc", { id, tab });
  await type(id, (m) => `${m}\nAnd kites.\n`, tab);
  await refused("remove_page", { id, page: tab }, /Nothing was deleted: tab t2 changed since you read it/);
  assert.match(await text(id, tab), /kites/);
  const base = /^base: (\S+)/m.exec(await T.call("get_doc", { id, tab }))[1];
  await type(id, (m) => `${m}\nAnd more.\n`, tab);
  await refused("remove_page", { id, page: tab, base }, /changed since/);
  // the version before it was deleted has its words, also when the person had only just typed them
  await ok("remove_page", { id, page: tab, base: /^base: (\S+)/m.exec(await T.call("get_doc", { id, tab }))[1] });
  const vs = await ok("list_versions", { id });
  assert.match(await T.call("get_doc", { id, tab, version: vs[1].version }), /And more/);
});

test("an older version is read without bringing it back, with what it changed; get_doc says the page's settings", async () => {
  const id = await doc("One.\n\nTwo.\n");
  await S.app.docs.versions(id);
  await ok("edit_doc", { id, edits: [{ find: "Two.", replace: "Two and a half." }] });
  const vs = await ok("list_versions", { id });
  // when, also as how long ago: "this morning" is found without knowing the time zone (mcp/doc-tools.mjs agoOf)
  assert.equal(vs[0].ago, "just now");
  const { agoOf } = await import("../mcp/doc-tools.mjs");
  assert.deepEqual([agoOf(40 * 60000), agoOf((8 * 60 + 5) * 60000), agoOf(8 * 3600000), agoOf(3 * 86400000 + 5000)], ["40 min ago", "8 h 5 min ago", "8 h ago", "3 days ago"]);
  const old = await T.call("get_doc", { id, version: vs.at(-1).version });
  assert.match(old, /as it was in version/);
  assert.match(old, /---\nOne\.\n\nTwo\.\n$/);
  assert.doesNotMatch(old, /^base:/m);
  const now = await T.call("get_doc", { id, version: vs[0].version });
  assert.match(now, /What it changed in this tab:\n- .*and a half/);
  await refused("get_doc", { id, version: "vNope" }, /no version vNope/);
  assert.match(await text(id), /half/);
  assert.match(await T.call("get_doc", { id }), /^Page: the usual width, headings serif, body sans$/m);
  await ok("set_doc_page", { id, wide: true, fonts: { body: "georgia" } });
  assert.match(await T.call("get_doc", { id }), /^Page: wide, headings serif, body Georgia$/m);
});

test("a picture that isn't there is a problem, one that is isn't; a font the page doesn't have is said", async () => {
  const id = await doc();
  let r = await ok("edit_doc", { id, edits: [{ append: "![A boat](assets/boat.png)\n\n![Photo](assets/img.heic)\n\nWords with ![x](assets/in.png) inside.\n" }] });
  assert.deepEqual(r.problems.map((p) => p.name), ["A boat", "Photo", "x"]);
  assert.match(r.problems[0].problem, /no file assets\/boat\.png: write_file/);
  assert.match(r.problems[1].problem, /HEIC/);
  await ok("write_file", { id, path: "assets/boat.png", text: "x" });
  r = await ok("edit_doc", { id, edits: [{ find: "![Photo](assets/img.heic)\n\n", replace: "" }, { find: "![x](assets/in.png) ", replace: "" }] });
  assert.equal(r.problems, undefined);
  assert.equal((await ok("set_doc_page", { id, fonts: { body: "Georgia" } })).note, undefined);
  const f = await ok("set_doc_page", { id, fonts: { headings: "Nonsense Font" } });
  assert.match(f.note, /Nonsense Font isn't a font the page has/);
  await refused("set_doc_page", { id, fonts: { title: "serif" } }, /headings and body, not title/);
});

test("a chart suggested with numbers that don't come out as meant is told of, as a written one is", async () => {
  const { id } = await ok("create_artifact", { type: "doc", title: "Numbers" });
  await ok("write_doc", { id, markdown: "# Sales\n\nWords.\n" });
  const chart = (cell) => `\`\`\`chart\ntype: bar\ntitle: Sales\n\nQuarter,Sales\nQ1,${cell}\nQ2,900\n\`\`\``;
  const bad = await ok("suggest_doc", { id, edits: [{ append: chart("$1,200") }] });
  assert.match(bad.problems[0].problem, /Put quotes around a number with a comma in it/);
  assert.equal((await ok("suggest_doc", { id, edits: [{ append: chart('"$1,200"') }] })).problems, undefined);
  const mine = bad.suggestions[0].id ?? bad.suggestions[0];
  assert.equal((await ok("answer_suggestion", { id, suggestion: mine, edit: { append: chart("1200") } })).problems, undefined);
  assert.match((await ok("answer_suggestion", { id, suggestion: mine, edit: { append: chart("1,200") } })).problems[0].problem, /numbers may stand under the wrong name/);
});
