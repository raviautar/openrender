// Side by side's list of docs: one related in two ways (made from this one, and made in the same agent session) is
// listed once, under Related, and not again under Other docs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { document } from "./doc-dom.mjs";
import { initBeside } from "../viewer/doc-beside.js";

test("a doc related in two ways is listed once", async () => {
  const short = { id: "s1", type: "doc", title: "Plan, shorter", url: "/a/s1" }, other = { id: "o1", type: "doc", title: "Budget", url: "/a/o1" };
  const req = async (m, p) => (p.endsWith("/related") ? { from: null, made: [short], together: [short, { ...short }] } : [short, other, { id: "me", type: "doc", title: "Plan" }]);
  const stage = document.createElement("main");
  document.body.append(stage);
  const B = initBeside({ A: { id: "me" }, E: { blocks: [], root: stage }, stage, req, toast() {} });
  const items = await B.items();
  assert.deepEqual(items.map((x) => x.head || x.label), ["Related", "Plan, shorter", "Other docs", "Budget"]);
});
