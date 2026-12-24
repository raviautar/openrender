// A dashboard's comment card: words typed while the comment, or a reply, is on its way to the server are not lost or
// sent twice. The box is never emptied by the answer; what was typed meanwhile waits in the reply box, and a second
// Return while one is on its way does nothing (viewer/dash.js, leftOver in viewer/comment-drafts.js). Made-up words.
import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { useServer, openPage, closePages, sleep, api } from "./dash-page-dom.mjs";
import { leftOver } from "../viewer/comment-drafts.js";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); useServer(S); });
afterEach(closePages);
after(() => S.stop());

test("leftOver: what a box holds beyond the words just sent from it", () => {
  assert.equal(leftOver("First words here", "First words here"), "");
  assert.equal(leftOver("First words here Second", "First words here"), "Second");
  assert.equal(leftOver("  First words here\nSecond ", "First words here"), "Second ");
  assert.equal(leftOver("Something else", "First words here"), "Something else", "changed meanwhile: all of it stays");
  assert.equal(leftOver(null, "x"), "");
});

test("a comment and a reply on their way: words typed meanwhile stay in the reply box, nothing is sent twice", async () => {
  const a = await api("POST", "/api/artifacts", { type: "data", title: "Page" });
  await api("POST", `/api/artifacts/${a.id}/dash/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: '<h1 id="t">Runs</h1>\n<div id="chart1"><p>April 1,320</p></div>\n' } }], as: "agent", name: "Writer" });
  const p = await openPage({ a });
  const fw = p.st.frame.el.contentWindow;
  p.q("#dx-comments-more").click(); await sleep(10);
  [...p.doc.querySelectorAll(".menu [role=menuitem], .menu button")].find((b) => /Comment on an area/.test(b.textContent)).click(); await sleep(10);
  p.fire("message", { source: fw, data: { oa: "dash", t: "area", info: { elId: "chart1", area: { x: 0.1, y: 0, w: 0.5, h: 1 }, shown: "April 1,320", rect: { x: 10, y: 40, w: 200, h: 80 } } } });
  await sleep(10);

  // the server answers when the test says so
  const made = [], replies = [];
  let answer;
  const t1 = () => ({ id: "t1", anchor: made[0].anchor, messages: [{ text: made[0].text, author: { name: "You" } }, ...replies.map((text) => ({ text, author: { name: "You" } }))] });
  p.threads.create = (b) => { made.push(b); return new Promise((ok) => { answer = () => ok(t1()); }); };
  p.threads.reply = (id, text) => { replies.push(text); return new Promise((ok) => { answer = () => ok(t1()); }); };
  p.threads.thread = (id) => (id === "t1" ? t1() : null);

  const box = p.q(".sx-card textarea");
  p.input(box, "Why this climb?");
  p.q('.sx-card [data-k="post"]').click(); await sleep(5);
  p.input(box, "Why this climb? And May");          // typed on, in the same box, while it is on its way
  p.q('.sx-card [data-k="post"]').click(); await sleep(5);    // a second Return meanwhile
  answer(); await sleep(20);
  assert.equal(made.length, 1, "one comment, not two");
  assert.equal(made[0].text, "Why this climb?");
  let reply = p.q(".sx-card .mc-reply textarea");
  assert.ok(reply, "the card shows the comment with its reply box");
  assert.equal(reply.value, "And May", "what was typed meanwhile waits in the reply box");

  // the reply: the same
  p.input(reply, "And May");
  p.q('.sx-card [data-k="reply"]').click(); await sleep(5);
  p.input(reply, "And May too");
  p.q('.sx-card [data-k="reply"]').click(); await sleep(5);
  answer(); await sleep(20);
  assert.deepEqual(replies, ["And May"], "one reply, not two");
  reply = p.q(".sx-card .mc-reply textarea");
  assert.equal(reply.value, "too", "the words after it stay, the sent ones go");
});

test("a comment or reply on its way while the card closes or opens on another part: what was typed after it waits as its reply, and Return in another comment still sends", async () => {
  const a = await api("POST", "/api/artifacts", { type: "data", title: "Page" });
  await api("POST", `/api/artifacts/${a.id}/dash/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: '<h1 id="p">Runs</h1>\n<p id="q">April 1,320</p>\n' } }], as: "agent", name: "Writer" });
  const p = await openPage({ a });
  const on = (elId) => p.fire("message", { source: p.st.frame.el.contentWindow, data: { oa: "dash", t: "bar", action: "comment", info: { elId, kind: "element" } } });
  const box = () => p.q(".sx-card textarea"), esc = () => box().dispatchEvent({ type: "keydown", key: "Escape", bubbles: true, stopPropagation() {}, preventDefault() {} });
  const list = {}, made = [], replies = [], held = [];
  const later = (v) => new Promise((ok) => held.push(() => ok(v())));
  p.threads.thread = (id) => list[id] || null;
  p.threads.create = (b) => { made.push(b.text); return later(() => (list["t" + made.length] = { id: "t" + made.length, anchor: b.anchor, messages: [{ text: b.text, author: { name: "You" } }] })); };
  p.threads.reply = (id, text) => { replies.push(text); return later(() => { list[id].messages.push({ text, author: { name: "You" } }); return list[id]; }); };
  const answer = async () => { held.shift()(); await sleep(20); };

  on("p"); p.input(box(), "Why runs?"); p.q('.sx-card [data-k="post"]').click(); await sleep(5);
  p.input(box(), "Why runs? And walks"); esc();
  on("q"); p.input(box(), "About April");
  await answer();
  assert.equal(p.q(".sx-card .mc-reply textarea"), null, "the card stays on the new comment being written");
  assert.equal(box().value, "About April");
  esc();
  p.fire("message", { source: p.st.frame.el.contentWindow, data: { oa: "dash", t: "openthread", id: "t1" } });
  assert.equal(box().value, "And walks", "what was typed after it waits as its reply");

  p.input(box(), "First reply"); p.q('.sx-card [data-k="reply"]').click(); await sleep(5);
  esc();
  on("q"); p.q('.sx-card [data-k="post"]').click(); await sleep(5);
  while (held.length) await answer();
  assert.deepEqual(made, ["Why runs?", "About April"], "Return in another comment sends while a reply is on its way");
  assert.deepEqual(replies, ["First reply"]);
});
