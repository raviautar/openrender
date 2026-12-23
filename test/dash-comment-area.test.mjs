// A comment on an area of a dashboard: the frame draws a rectangle and says which part it lies on, where in it, and the
// words inside (viewer/dash-runtime.js); the page makes the comment from that, and shows the area again when it is
// opened (viewer/dash.js); the server keeps the area in shares of the part's box and gives it to an agent (lib/comments.mjs).
import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { useServer, openPage, closePages, sleep, api, realFetch } from "./dash-page-dom.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); useServer(S); });
afterEach(closePages);
after(() => S.stop());
const WORDS = '<h1 id="t">Runs</h1>\n<div id="chart1"><p>April 1,320</p><p>May 1,380</p></div>\n';
async function board() {
  const a = await api("POST", "/api/artifacts", { type: "data", title: "Page" });
  await api("POST", `/api/artifacts/${a.id}/dash/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: WORDS } }], as: "agent", name: "Writer" });
  return { a };
}

test("the server keeps an area of a part in shares of its box, cut to the part, and tells the agent", async () => {
  const { a } = await board();
  const post = (anchor) => realFetch(`${S.url}/api/artifacts/${a.id}/comments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Why this climb?", anchor }) });
  const r = await post({ el: "chart1", what: "area", value: "April · May", area: { x: 0.5, y: 0.2, w: 0.8, h: 0.5 } });
  assert.equal(r.status, 201);
  const list = await api("GET", `/api/comments?id=${a.id}`);
  const one = JSON.stringify(list);
  assert.match(one, /"element":"chart1","area":\{"x":0\.5,"y":0\.2,"w":0\.5,"h":0\.5\},"what":"area","value":"April · May"/, "its width cut where the part ends");
  assert.equal((await post({ el: "chart1", area: { x: 0.1, y: 0.1, w: 0, h: 0.5 } })).status, 400);
  assert.equal((await post({ el: "chart1", area: { x: "a", y: 0, w: 1, h: 1 } })).status, 400);
  assert.equal((await post({ el: "chart1", area: { x: 1, y: 0, w: 0.5, h: 0.5 } })).status, 400, "beside the part");
});

test("on the page: Comment on an area asks the frame for one; what it drew becomes the comment, shown again when opened", async () => {
  const { a } = await board();
  const p = await openPage({ a });
  const sent = [], fw = p.st.frame.el.contentWindow, real = fw.postMessage?.bind(fw);
  fw.postMessage = (m, ...r) => { sent.push(m); return real?.(m, ...r); };
  const from = (m) => p.fire("message", { source: fw, data: { oa: "dash", ...m } });
  // the menu's item
  const more = p.q("#dx-comments-more");
  more.click(); await sleep(10);
  const item = [...p.doc.querySelectorAll(".menu [role=menuitem], .menu button")].find((b) => /Comment on an area/.test(b.textContent));
  assert.ok(item, "Comment on an area is in the comment options");
  item.click(); await sleep(10);
  assert.ok(sent.some((m) => m.t === "area-mode"), "the frame is asked to draw one");
  // the frame drew one over the chart
  from({ t: "area", info: { elId: "chart1", area: { x: 0.1, y: 0, w: 0.5, h: 1 }, shown: "April 1,320", rect: { x: 10, y: 40, w: 200, h: 80 } } });
  await sleep(10);
  assert.match(p.q(".sx-card .mc-quote").textContent, /An area of #chart1 · April 1,320/);
  let made;
  p.threads.create = async (b) => { made = b; return { id: "t1", anchor: b.anchor, messages: [{ text: b.text, author: { name: "You" } }] }; };
  p.threads.thread = (id) => (id === "t1" ? { id: "t1", anchor: made.anchor, messages: [{ text: made.text, author: { name: "You" } }] } : null);
  p.input(p.q(".sx-card textarea"), "Why this climb?");
  p.q('.sx-card [data-k="post"]').click(); await sleep(20);
  assert.deepEqual(made.anchor, { el: "chart1", area: { x: 0.1, y: 0, w: 0.5, h: 1 }, value: "April 1,320", what: "area" });
  assert.ok(sent.some((m) => m.t === "show-area" && m.id === "t1"), "its outline stays, now the comment's");
  sent.length = 0;
  p.q(".sx-card").dispatchEvent({ type: "keydown", key: "Escape", bubbles: true, stopPropagation() {}, preventDefault() {} });
  assert.ok(sent.some((m) => m.t === "show-area" && m.id == null), "closed: the outline goes");
  sent.length = 0;
  from({ t: "openthread", id: "t1" });
  assert.ok(sent.some((m) => m.t === "show-area" && m.id === "t1"), "opened again: the area shown");
  assert.ok(!sent.some((m) => m.t === "select"), "not the whole part");
});
