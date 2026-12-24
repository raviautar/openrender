// A doc table with a total row; an agent adds a row at the table's end with edit_doc; what the page makes of it.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { people } from "./over-cases.mjs";
import { parseDoc, serializeDoc } from "../viewer/doc-md.js";

let S;
before(async () => { S = await startServer({ watch: false }); });
after(async () => { await S?.stop(); });

test("an agent's row added after a Total row keeps its amount", async () => {
  const P = people(S), { me } = P, a = P.agent(), id = await me.make("doc");
  await me.doc(id, "| Item | Cost |\n| --- | --- |\n| Seeds | £40 |\n| Tools | £120 |\n| Total | **£160** |\n{total=on}\n");
  const got = await a.run("get_doc", { id });
  console.log("get_doc:\n" + got);
  const r = await a.run("edit_doc", { id, edits: [{ find: "| Total | **£160** |", replace: "| Total | **£160** |\n| Pots | £30 |" }] });
  console.log("edit_doc:", r.slice(0, 300));
  const t = await me.call("GET", `${me.at(id)}/doc/tabs/t1`); const md = t.markdown ?? t;
  console.log("stored:\n" + md);
  const page = serializeDoc(parseDoc(md));
  console.log("as the page saves it:\n" + page);
  assert.match(page, /Pots \| £30/);
});
