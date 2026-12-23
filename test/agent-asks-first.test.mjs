// Two rules the tool list lost when it was trimmed, kept where they bite: another agent's change is taken back only when
// the user asks (undo_change naming one is refused with that rule unless the call says asked: true), and a board the
// user changed since the agent read it goes only after asking (design_ops board.remove says so).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { people } from "./over-cases.mjs";

let S, P;
before(async () => { S = await startServer({ watch: false, browser: null }); P = people(S); });
after(async () => { await S.stop(); });
const refused = (p) => p.then((x) => assert.fail(`went through: ${x}`), (e) => e.message);

test("undo_change: another agent's change only when the user asks", async () => {
  const { me } = P, alpha = P.agent({ name: "Alpha" }), beta = P.agent({ name: "Beta" });
  const id = await me.make("doc");
  await me.doc(id, "# Plan\n\nPerson words.\n");
  await alpha.run("get_doc", { id });
  await alpha.run("edit_doc", { id, edits: [{ append: "\nAlpha's paragraph.\n" }] });
  const change = (await me.call("GET", `${me.at(id)}/agent`)).changes[0].id;
  const text = async () => (await me.call("GET", `${me.at(id)}/doc/tabs/t1`)).markdown;
  const said = await refused(beta.run("undo_change", { id, change }));
  assert.match(said, /Nothing was undone: that change is Alpha's\. Take back another agent's change only when the user asks you to/);
  assert.match(await text(), /Alpha's paragraph/);
  // Said in the call, not remembered: the same call again (or from new tools, as the hosted connector makes for each
  // call) is refused again; with asked: true it goes.
  assert.match(await refused(beta.run("undo_change", { id, change })), /call undo_change again with asked: true/);
  assert.match(await refused(P.agent({ name: "Beta" }).run("undo_change", { id, change })), /Take back another agent's change only when the user asks/);
  assert.match(await text(), /Alpha's paragraph/);
  assert.match(await P.agent({ name: "Beta" }).run("undo_change", { id, change, asked: true }), /undone/);
  assert.doesNotMatch(await text(), /Alpha's paragraph/);
  // Its own, named by id: no question.
  await alpha.run("edit_doc", { id, edits: [{ append: "\nAgain.\n" }] });
  const own = (await me.call("GET", `${me.at(id)}/agent`)).changes[0].id;
  assert.match(await alpha.run("undo_change", { id, change: own }), /undone/);
});

test("design_ops board.remove: a board the user changed since the read goes only after asking", async () => {
  const { me } = P, a = P.agent({ name: "Alpha" });
  const id = await me.make("design");
  const page = (await me.call("GET", `${me.at(id)}/canvas`)).canvas.pages[0].id;
  const html = (t) => `<!doctype html><html><body><h1>${t}</h1></body></html>`;
  await me.canvas(id, { op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Home", page }, html: html("Hello") });
  const index = (await me.call("GET", me.at(id))).index || "project/canvas.json", dir = index.includes("/") ? index.slice(0, index.lastIndexOf("/") + 1) : "";
  await a.run("read_file", { id, path: dir + "Home.dc.html" });
  await me.canvas(id, { op: "board.html", file: "Home.dc.html", html: html("Hello, changed by hand") });
  const said = await refused(a.run("design_ops", { id, ops: [{ op: "board.remove", file: "Home" }] }));
  assert.match(said, /Nothing was removed: the user changed board Home\.dc\.html since you read it\. Read it with read_file .*, ask the user whether it can still go/);
  assert.ok((await me.call("GET", `${me.at(id)}/canvas`)).canvas.boards["Home.dc.html"], "the board is still there");
});
