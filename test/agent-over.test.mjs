// An agent never takes a person's work away without a word: every way to write over, empty or delete something, run while
// the person changed that very thing, something beside it, or took out what the agent's write would put back
// (test/over-cases.mjs), by an agent that read it before, never, or only another part, and beside a second agent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { CASES, runCase, people, W } from "./over-cases.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });

// Every case with the agent that read it, as its table row; the other states of its read by turns, so a run stays short.
// ALL=1 runs each with each.
const OTHER = ["unread", "other", "cut"];
for (const kind of new Set(CASES.map((c) => c.kind))) {
  test(`${kind}: what a person changed is kept, or the agent is told`, async () => {
    const lost = [];
    for (const [i, c] of CASES.filter((x) => x.kind === kind).entries()) {
      const runs = [["same", "stale"], ["beside", "stale"], ...(c.gone ? [["gone", "stale"]] : []), ...OTHER.filter((_, k) => process.env.ALL || k === i % OTHER.length).map((m) => ["same", m])];
      for (const [change, mode] of runs) { const r = await runCase(S, c, change, mode); if (r.out === "LOST") lost.push(`${c.tool}, ${c.what}: ${change}, ${mode}: ${r.said.slice(0, 160)}`); }
    }
    assert.deepEqual(lost, []);
  });
}

test("remove_page with force: refused when somebody changed a board on that page, with a code to go ahead", async () => {
  const cases = CASES.filter((c) => c.tool === "remove_page" && /with a board|after get_canvas alone/.test(c.what));
  assert.equal(cases.length, 3);
  for (const c of cases) for (const mode of ["stale", "unread", "other"]) {
    const r = await runCase(S, c, "same", mode);
    assert.equal(r.out, "refused", `${c.what}, ${mode}: ${r.said}`);
    assert.match(r.said, /call remove_page again as before, with confirm: "\w+"/);
  }
  assert.equal((await runCase(S, cases[0], "beside")).error, null, "a change on another page stops nothing");
});

// What an agent just made it knows, whichever way it was made: the next write isn't asked about. After a person's
// change to it, it is.
test("a render made from another, from a file or as a copy is the agent's own until somebody changes it", async () => {
  const P = people(S), { me } = P, a = P.agent(), dir = fs.mkdtempSync(path.join(os.tmpdir(), "made-"));
  fs.writeFileSync(path.join(dir, "notes.md"), "# Notes\n\nFrom a file.\n");
  const sheet = await me.make("sheet"), doc = await me.make("doc", "Plan");
  await me.sheet(sheet, { op: "cells.set", at: "A1", values: [["Item", "Price"], ["Tea", 3], ["Milk", 2]] });
  await me.doc(doc, "# Plan\n\nFirst part.\n\n## Then\n\nSecond part.\n");
  const idOf = (said) => /\/a\/([\w-]{12})/.exec(said)[1];
  const ways = [
    ["turn_into", { id: doc, to: "slides" }], ["duplicate_artifact", { id: doc }], ["import_doc", { path: path.join(dir, "notes.md") }],
  ];
  for (const [tool, args] of ways) {
    const id = idOf(await a.run(tool, args)), type = (await me.call("GET", me.at(id))).type;
    const http = (m, p, b) => a.http(m, `${me.at(id)}${p}`, { ...b, as: "agent", name: "Tester" });
    const write = type === "slides"
      ? async () => http("POST", "/deck/ops", { ops: [{ op: "slide.remove", id: (await me.call("GET", `${me.at(id)}/deck`)).deck.slides[0].id }] })
      : async (title = "Mine") => http("PATCH", "/doc/tabs/t1", { title });
    const person = type === "slides"
      ? async () => me.deck(id, { op: "slide.html", id: (await me.call("GET", `${me.at(id)}/deck`)).deck.slides[0].id, html: `<h1>${W}</h1>` })
      : async () => me.call("PATCH", `${me.at(id)}/doc/tabs/t1`, { title: W });
    await write();
    await person();
    await assert.rejects(write("Again"), (e) => { assert.equal(e.status, 409, `${tool}: ${e.message}`); assert.match(e.message, type === "slides" ? /what is on the slide/ : new RegExp(W)); return true; });
  }
});
