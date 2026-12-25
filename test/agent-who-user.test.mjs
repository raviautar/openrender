// On the site the person has a name (their account's), where on a computer of one's own they are "You". What an agent
// reads of their versions and comments says it is the user's, or their own text reads as someone else's, and the agent
// rewrites it where it would have suggested. Made-up name.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

let S, T;
before(async () => {
  S = await startServer({ watch: false, browser: null, user: "Tom Aarts" });
  const client = {
    async call(method, p, body) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status }); }
      return res.json();
    },
  };
  T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
});
after(async () => { await S.stop(); });

test("the signed-in person's versions and comments read as the user's", async () => {
  const a = await (await fetch(`${S.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "doc", title: "Plan" }) })).json();
  await fetch(`${S.url}/api/artifacts/${a.id}/doc/tabs/t1`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ markdown: "His own words here.\n" }) });
  await fetch(`${S.url}/api/artifacts/${a.id}/comments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "way too long", anchor: { tab: "t1", quote: "His own words" }, page: "t1" }) });
  const versions = JSON.parse(await T.call("list_versions", { id: a.id }));
  assert.equal(versions.at(-1).by, "Tom Aarts (the user)");
  assert.match(await T.call("get_doc", { id: a.id }), /\nWritten by the user\. Words the user wrote are changed with suggest: true, unless they asked you to change them outright\.\n/);
  const comments = await T.call("list_comments", { id: a.id });
  assert.match(comments, /"from": "Tom Aarts \(the user\)"/);
});

test("a doc an agent wrote stays the agent's when the user mends a word in it", async () => {
  const { id } = JSON.parse(await T.call("create_artifact", { type: "doc", title: "Guide" })), at = `${S.url}/api/artifacts/${id}/doc/tabs/t1`, head = async () => (await T.call("get_doc", { id })).split("\n---\n")[0];
  await T.call("write_doc", { id, markdown: "Open the shop at eigth.\n" });
  assert.doesNotMatch(await head(), /Written by/, "nobody else's words are in it");
  await fetch(at, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ markdown: "Open the shop at eight.\n" }) });
  assert.match(await head(), /\nWritten by Tester \(agent\); changed since by the user: keep those changes\./);
  assert.doesNotMatch(await head(), /suggest: true/);
  // the other way round it stays the user's
  const mine = await (await fetch(`${S.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "doc", title: "Mine" }) })).json();
  await fetch(`${S.url}/api/artifacts/${mine.id}/doc/tabs/t1`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ markdown: "One line.\n" }) });
  await T.call("get_doc", { id: mine.id });
  await T.call("edit_doc", { id: mine.id, edits: [{ find: "One line", replace: "One long line" }] });
  assert.match(await T.call("get_doc", { id: mine.id }), /\nWritten by the user; changed since by Tester \(agent\)\. Words the user wrote are changed with suggest: true/);
});
