// A doc's open comments go into its Word file as Word's own comments, on their words, with their replies, and come back
// in from it; one whose words are gone is named in what was left out. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { readDocx } from "../lib/docx-in.mjs";
import { unzipStored } from "../lib/docx.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });
const call = async (method, p, body) => {
  const r = await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.json();
};

test("Word out: comments and their replies are Word's own comments on the same words, and come back in", async () => {
  const { id } = await call("POST", "/api/artifacts", { type: "doc", title: "Service terms" });
  const md = "# Uptime\n\nThe service is available 99.5% of each month.\n\nSupport answers within one day.\n";
  await call("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: md });
  const t = await call("POST", `/api/artifacts/${id}/comments`, { text: "Should this be 99.9%?", anchor: { tab: "t1", quote: "99.5%", before: "available ", after: " of each" } });
  await call("POST", `/api/artifacts/${id}/comments/${t.id}/messages`, { text: "Legal says 99.5% stays." });
  await call("POST", `/api/artifacts/${id}/comments`, { text: "Which hours?\nWeekdays only?", anchor: { tab: "t1", quote: "one day", before: "within ", after: "." } });
  await call("POST", `/api/artifacts/${id}/comments`, { text: "Gone words", anchor: { tab: "t1", quote: "a sentence that isn't there", before: "", after: "" } });
  const done = await call("POST", `/api/artifacts/${id}/comments`, { text: "Resolved one", anchor: { tab: "t1", quote: "Support", before: "", after: " answers" } });
  await call("PATCH", `/api/artifacts/${id}/comments/${done.id}`, { resolved: true });

  const res = await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=docx`);
  assert.equal(res.status, 200);
  assert.match(decodeURIComponent(res.headers.get("x-openrender-left-out") || ""), /A comment whose words are no longer in the doc/);
  const buf = Buffer.from(await res.arrayBuffer());
  const files = unzipStored(buf), get = (n) => files[n]?.toString("utf8") || "";
  assert.match(get("word/document.xml"), /<w:commentRangeStart w:id="0"\/><w:commentRangeStart w:id="1"\/>.*99\.5%.*<w:commentRangeEnd w:id="0"\/>/s);
  assert.doesNotMatch(get("word/comments.xml"), /Gone words/);
  // A resolved one goes too, marked done as Word marks it, so its talk isn't lost on the way.
  assert.match(get("word/comments.xml"), /Resolved one/);

  const d = readDocx(buf);
  const said = d.comments.map((c) => ({ quote: c.quote, text: c.text, replies: c.replies.map((r) => r.text), done: c.resolved }));
  assert.deepEqual(said, [
    { quote: "99.5%", text: "Should this be 99.9%?", replies: ["Legal says 99.5% stays."], done: false },
    { quote: "Support", text: "Resolved one", replies: [], done: true },
    { quote: "one day", text: "Which hours?\nWeekdays only?", replies: [], done: false },
  ]);
});
