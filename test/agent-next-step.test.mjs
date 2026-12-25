// A refusal says what to do next, with the tool that does it: also where the words come from the server, which says them
// for a person ("version history still has it"). Each of these was a dead end, or sent the agent the wrong way.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { nextStep } from "../mcp/next-step.mjs";

let S, T;
const call = async (method, p, body, { raw, type } = {}) => {
  const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
  if (!res.ok) { const data = await res.json().catch(() => ({})); throw Object.assign(new ToolError(data.error || String(res.status)), { status: res.status, data }); }
  return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
};
const chat = () => makeTools({ client: { call }, link: (p) => p, agent: () => "Agent" });
const make = async (type) => JSON.parse(await T.call("create_artifact", { type, title: `A ${type}` })).id;
const no = (name, args, re) => assert.rejects(T.call(name, args), (e) => { assert.ok(e instanceof ToolError, e.stack); assert.match(e.message, re); return true; });
before(async () => { S = await startServer({ watch: false, browser: null }); T = chat(); });
after(() => S.stop());

test("an id that isn't there, one in the trash, and names that aren't ids", async () => {
  await no("get_doc", { id: "abc123def456" }, /^no artifact abc123def456; search_artifacts finds one by its words/);
  const doc = await make("doc");
  await T.call("delete_artifact", { id: doc });
  await no("get_doc", { id: doc }, /it is in the trash: restore_artifact with this id brings it back, if the user wants it/);
  await no("organize_artifact", { id: await make("doc"), folder: "Clients" }, /no folder "Clients"; list_folders lists them, edit_folder/);
  const d = await make("design");
  await no("reply_to_comment", { id: d, thread: "c12", text: "Done" }, /no comment thread c12 on \w+; list_comments shows them/);
  await no("restore_version", { id: d, version: "v99" }, /no version v99; list_versions lists them with their ids/);
  await no("use_design_system", { id: d, system: await make("doc") }, /is not a design system: list_artifacts/);
  assert.match(JSON.stringify(await T.call("use_design_system", { id: await make("dashboard"), system: await make("design-system") })), /its page takes the system's colours/); // a dashboard takes one too
  // of the code renders, those that run as a page; a drawing keeps its own, and a system it was put on once can be taken off
  const sys = await make("design-system"), code = async (kind, text) => /"id": ?"([^"]+)"/.exec(JSON.stringify(await T.call("create_code", { kind, title: "Mark", code: text })).replace(/\\"/g, '"'))[1];
  const svg = await code("svg", '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><rect width="9" height="9" fill="#2456c7"/></svg>');
  await no("use_design_system", { id: svg, system: sys }, /an SVG takes no design system; among code renders a web page and a React component do\. Write the system's colours in it as values/);
  await no("use_design_system", { id: await code("mermaid", "graph TD; A-->B"), system: sys }, /a Mermaid diagram takes no design system/);
  assert.match(JSON.stringify(await T.call("use_design_system", { id: svg, system: null })), /uses no design system now/);
  assert.match(JSON.stringify(await T.call("use_design_system", { id: await code("html", "<!doctype html><p>Hi</p>"), system: sys })), /its tokens come first in the page/);
});

test("undo in a new chat, and with an id that isn't there", async () => {
  const id = await make("doc");
  await T.call("write_doc", { id, markdown: "# Plan\n\nWe open in June." });
  await no("undo_change", { id, change: "c99" }, /no change c99 here; list_changes \{id\} lists the last \d+/);
  // the chat taken up again tomorrow, or from another window: its last change by its id, so one more call does it
  const again = (session) => makeTools({ client: { call: async (m, p, b) => { const r = await fetch(S.url + p, { method: m, headers: { "x-openrender-session": session, "x-openrender-agent": "Agent", ...(b == null ? {} : { "content-type": "application/json" }) }, body: b == null ? undefined : JSON.stringify(b) }); const d = await r.json(); if (!r.ok) throw Object.assign(new ToolError(d.error), { status: r.status, data: d }); return d; } }, link: (p) => p, agent: () => "Agent" });
  const doc = await make("doc");
  await again("s-monday").call("edit_doc", { id: doc, edits: [{ append: "We open in June." }] });
  const e = await again("s-tuesday").call("undo_change", { id: doc }).then(() => assert.fail("undone without asking which"), (x) => x);
  const m = /^You changed nothing here since you connected\. Your last from before: .+, a moment ago; undo_change with change: "([\w-]+)" takes it back/.exec(e.message);
  assert.ok(m, e.message);
  await again("s-tuesday").call("undo_change", { id: doc, change: m[1] });
  assert.doesNotMatch(await T.call("get_doc", { id: doc }), /We open in June/);
  // two chats of one name at work side by side: the other's change is said to be that
  await again("s-wednesday").call("get_doc", { id: doc });
  await again("s-thursday").call("edit_doc", { id: doc, edits: [{ append: "Or in July." }] });
  await assert.rejects(again("s-wednesday").call("undo_change", { id: doc }), /The last by your name, from another chat: .* and asked: true takes it back if the user means that one/);
});

test("words that aren't in a doc or a code render come with the nearest that are, and other spaces are no matter in code", async () => {
  const id = await make("doc");
  await T.call("write_doc", { id, markdown: "# Plan\n\nWe open in June with Bram and Noor." });
  await no("edit_doc", { id, edits: [{ find: "We open in June with Bram.", replace: "x" }] }, /the nearest in the tab is "We open in June with Bram and Noor\."/);
  const page = JSON.parse(await T.call("create_code", { kind: "html", title: "Tips", code: "<h1>Tips and tricks</h1>\n<p>One   two</p>\n" })).id;
  await no("edit_code", { id: page, edits: [{ find: "<h1>Tips and trick</h1>", replace: "x" }] }, /^Nothing was changed\. that text isn't in the code: "<h1>Tips and trick<\/h1>"\. The nearest there is "<h1>Tips and tricks<\/h1>/);
  await T.call("edit_code", { id: page, edits: [{ find: "<p>One two</p>", replace: "<p>Three</p>" }] });
  assert.match(await T.call("get_code", { id: page }), /<p>Three<\/p>/);
  await no("edit_code", { id: page, code: "<p>all of it</p>", base: "0" }, /Nothing was written: the code changed since you read it/);
});

test("whiteboards: what is missing, which item, where ids come from, and that nothing was changed", async () => {
  const id = await make("whiteboard");
  const made = JSON.parse(await T.call("add_items", { id, items: [{ kind: "section", ref: "s", title: "Ideas" }, { kind: "sticky", ref: "n", text: "One", section: "s" }] })).added, sec = made.find((x) => x.ref === "s").id, note = made.find((x) => x.ref === "n").id;
  await no("add_items", { id, items: [{ kind: "sticky", text: "a", ref: "a" }, { kind: "connector", from: "a" }] }, /^item 2: to is missing: a connector needs from and to/);
  await no("add_items", { id, items: [{ kind: "connector", from: "n", to: note }] }, /no item or ref "n"; this call gives no refs/);
  await no("add_items", { id, items: [{ kind: "sticky", text: "b", section: "Ideas" }] }, new RegExp(`section "Ideas" is not a section's id; there is ${sec} \\(Ideas\\)`));
  await no("update_items", { id, items: [{ id: "zz", text: "x" }] }, /no item "zz"; get_whiteboard shows the ids/);
  await no("update_items", { id, items: [{ id: note, set: { text: "x" } }] }, /the fields go beside id, not in set/);
  await no("whiteboard_ops", { id, ops: [{ op: "item.update", id: note, set: { text: "x" } }, { op: "item.update", set: { text: "y" } }] }, /^Nothing was changed\. op 2 \(item\.update\): id is needed/);
  await T.call("update_items", { id, items: [{ id: note, locked: true }] });
  await no("update_items", { id, items: [{ id: note, x: 900 }] }, /is locked\. Only when the user asks, unlock it first, in a call of its own/);
  await no("whiteboard_ops", { id, timer: { minutes: 4 } }, /timer needs action: start, pause/);
  await T.call("add_items", { id, items: [{ kind: "sticky", ref: 1, text: "a" }, { kind: "sticky", ref: 2, text: "b" }, { kind: "connector", from: 1, to: 2 }] });
});

test("a slide's words given beside its layout go where they belong; without a layout it says to name one", async () => {
  const id = await make("slides");
  await T.call("add_slide", { id, layout: "title-body", title: "We reached 10,000", body: "In eleven months." });
  assert.match(await T.call("get_deck", { id }), /We reached 10,000[^]*In eleven months/);
  await no("add_slide", { id, text: { title: "Hello" } }, /it takes no text: name a layout that does \(title, section, title-body/);
  await no("deck_ops", { id, op: "slide.update", slide: 1 }, /Each op goes in ops: \[/);
});

test("a comment on a moment of an animation", async () => {
  const id = JSON.parse(await T.call("create_artifact", { type: "motion", title: "Hi", motion: { size: [1280, 720], fps: 30, scenes: [{ id: "hook", length: 2, elements: [{ id: "title", type: "text", text: "Hi", x: 640, y: 360 }] }] } })).id;
  assert.match(await T.call("add_comment", { id, text: "Slower here?", on: { scene: "hook", time: 1.5, element: "title" } }), /#comment-/);
  assert.match(await T.call("list_comments", { id }), /1\.5 s into the scene/);
  await no("add_comment", { id, text: "?", on: { scene: "end" } }, /the scenes are hook/);
  await no("edit_motion", { id, ops: [{ op: "el.set", el: "titel", set: { text: "x" } }] }, /there is no element "titel"; the elements are title/);
});

test("dashboards: the path is named, and a source is written before it can be asked", async () => {
  const id = await make("dashboard");
  await no("edit_dashboard", { id, writes: [{ op: "set", path: "files/index.html", data: { html: "<p>x</p>" } }] }, /write 1: files\/index\.html takes data: \{"text": "<the whole file>"\}/);
  await no("edit_dashboard", { id, writes: [{ op: "set", path: "dash/params", data: {} }, { op: "set", path: "index.html", data: { text: "x" } }] }, /write 2: unknown path "index\.html"/);
  await no("query_source", { id, dataset: "sales", source: { kind: "url", url: "https://example.com/sales.csv", format: "csv" } }, /^Nothing was read: .*Write it as a dataset first/);
});

test("without a browser look_at says to go on without a picture", async () => {
  await no("look_at", { id: await make("doc") }, /trying again won't change that\. Read the render back instead/);
});

test("what stands in front of a refusal stays, and words nobody has a next step for stay as they are", () => {
  assert.equal(nextStep('Nothing was changed. op 3 (item.update): no item "n9"'), 'Nothing was changed. op 3 (item.update): no item "n9"; get_whiteboard shows the ids, a page at a time');
  assert.equal(nextStep("text is needed: what the comment says"), "text is needed: what the comment says");
  assert.equal(nextStep("refused: api.example is a private or local address (10.0.0.4); add it to OPENRENDER_DATA_HOSTS to allow it").includes("OPENRENDER_DATA_HOSTS=api.example"), true);
});
