// Where the person is on a deck's page, for the agent: the page says which slide is in view and what they did last
// there (/viewing), and get_deck says it first, so "too much text" or "more like this" lands on that slide and not on
// all of them. An agent's request never counts as where the person is. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

let S, T;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  const client = {
    async call(method, p, body, { raw = false, type } = {}) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
  T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
});
after(async () => { await S.stop(); });

const post = (p, b, h = {}) => fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(b) });
const deck = async () => JSON.parse(await T.call("get_deck", { id: D }));
let D;

test("the slide in view and the last step there: said by the page, read first in get_deck", async () => {
  D = (await (await post("/api/artifacts", { type: "slides", title: "Shed" })).json()).id;
  await post(`/api/artifacts/${D}/deck/ops`, { ops: [
    { op: "slide.add", id: "one", html: `<h2 class="t-h2">A shed for six bikes</h2>` },
    { op: "slide.add", id: "two", html: `<h2 class="t-h2">What it costs</h2>` },
    { op: "slide.add", id: "three", html: `<h2 class="t-h2">The ask</h2>` },
  ] });
  // nobody on the page yet: nothing said
  assert.deepEqual(await (await fetch(`${S.url}/api/artifacts/${D}/viewing`)).json(), {});
  assert.equal(Object.keys(await deck())[0], "deck");
  // he goes to slide two and drops a picture there
  assert.equal((await post(`/api/artifacts/${D}/viewing`, { slide: "two" })).status, 200);
  assert.equal((await post(`/api/artifacts/${D}/viewing`, { slide: "two", did: "Add picture" })).status, 200);
  const v = await (await fetch(`${S.url}/api/artifacts/${D}/viewing`)).json();
  assert.equal(v.slide, "two");
  assert.equal(v.did.label, "Add picture");
  const d = await deck();
  assert.equal(Object.keys(d)[0], "the_user", "said before anything else");
  assert.match(d.the_user, new RegExp(`^The user has slide 2 \\(two\\) of ${D} in view now; their last step there: Add picture on slide 2, \\d+ s ago\\. .*change only it`));
  // and where it looks for what he said: his comments
  const c = (await T.run("list_comments", { id: D })).map((x) => x.text).join("\n");
  assert.match(c, /The user has slide 2 \(two\)/);
  // he moves on: the step stays with the slide it was on
  await post(`/api/artifacts/${D}/viewing`, { slide: "three" });
  assert.match((await deck()).the_user, /has slide 3 \(three\) .* in view now; their last step there: Add picture on slide 2/);
  // his move of a slide: the numbers are today's
  await post(`/api/artifacts/${D}/deck/ops`, { ops: [{ op: "slide.move", slide: "three", index: 0 }] });
  assert.match((await deck()).the_user, /has slide 1 \(three\)/);
});

test("an agent's request is never where the person is; a wrong slide or a deck that isn't one is refused", async () => {
  const r = await post(`/api/artifacts/${D}/viewing`, { slide: "one" }, { "x-openrender-session": "s-mcp-v" });
  assert.equal(r.status, 403);
  assert.equal((await (await fetch(`${S.url}/api/artifacts/${D}/viewing`)).json()).slide, "three");
  assert.equal((await post(`/api/artifacts/${D}/viewing`, { slide: "../x" })).status, 400);
  const doc = (await (await post("/api/artifacts", { type: "doc", title: "Notes" })).json()).id;
  assert.equal((await post(`/api/artifacts/${doc}/viewing`, { slide: "one" })).status, 404);
  // a slide since taken out: not said
  await post(`/api/artifacts/${D}/viewing`, { slide: "gone" });
  assert.equal((await deck()).the_user, undefined);
});
