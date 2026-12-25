// A render's own icon: one emoji, by itself or by a word, kept in its artifact.json, on its page before any script runs,
// in every list, in its app's manifest, on a copy; never markup, and gone again on null. By a person's page and an agent.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { makeTools } from "../mcp/tools.mjs";
import { iconFrom } from "../viewer/emoji.js";
import { oneEmoji, ownIcon } from "../viewer/render-icon.js";
import { inkOf, markOf } from "../viewer/ui.js";
import { land } from "../viewer/tabs.js";

let S, T;
const send = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: { "content-type": "application/json", "x-openrender-session": "sicons1", "x-openrender-agent": "Claude" }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json() }; };
before(async () => {
  S = await startServer({ watch: false, browser: null });
  T = makeTools({ client: { async call(m, p, b) { const r = await send(m, p, b); if (r.status >= 400) throw new Error(r.body.error); return r.body; } }, link: (p) => p });
});
after(() => S.stop());
const tab = async (id) => decodeURIComponent(/<link rel="icon" href="([^"]+)"/.exec(await (await fetch(`${S.url}/a/${id}`)).text())[1]);

test("one emoji, or a word for one; anything else is none", () => {
  for (const [v, want] of [["🚀", "🚀"], [" 🚀 ", "🚀"], ["rocket", "🚀"], [":rocket:", "🚀"], ["Chart", "📊"], ["map", "🗺️"], ["👩‍💻", "👩‍💻"], ["🇩🇪", "🇩🇪"], ["1️⃣", "1️⃣"]]) assert.equal(iconFrom(v), want, v);
  for (const v of ["🚀🚀", "zzzz", "1", "", null, 5, {}, "<b>", "🚀<b>", "🚀\n"]) assert.equal(iconFrom(v), v === "🚀\n" ? "🚀" : null, JSON.stringify(v));
  assert.equal(ownIcon({ icon: "rocket" }), null, "a list takes only an emoji, whoever wrote the file");
  assert.equal(oneEmoji('🚀"><img src=x>'), null);
  assert.match(inkOf({ type: "doc", icon: "🚀" }, 16), /^<span class="type-ink own-icon" data-type="doc" style="--s:16px">🚀<\/span>$/);
  assert.match(inkOf({ type: "doc", icon: "<b>" }, 16), /<svg/);
  assert.match(markOf({ type: "doc" }), /^<span class="type-mark" data-type="doc"/);
});

test("picked, it is on the page's tab, in the lists, the manifest and a copy; null puts the kind's back", async () => {
  const a = (await send("POST", "/api/artifacts", { type: "doc", title: "Trip" })).body, at = `/api/artifacts/${a.id}`;
  const plain = await tab(a.id), edited = (await send("GET", at)).body.updatedAt;
  assert.doesNotMatch(plain, /<text/);
  assert.equal((await send("PATCH", at, { icon: "map" })).body.icon, "🗺️");
  assert.match(await tab(a.id), /<text [^>]*>🗺️<\/text>/);
  assert.equal((await send("GET", at)).body.updatedAt, edited, "not an edit of it");
  assert.equal((await send("GET", "/api/artifacts")).body.find((x) => x.id === a.id).icon, "🗺️");
  assert.equal((await send("GET", "/api/search?q=trip")).body.results[0].icon, "🗺️");
  const m = (await send("GET", `/a/${a.id}/app.webmanifest`)).body;
  assert.deepEqual(m.icons[0], { src: `/a/${a.id}/app-icon.svg`, sizes: "any", type: "image/svg+xml", purpose: "any" });
  assert.equal(m.icons.length, 4, "its kind's pictures stay, for a system that takes no svg");
  const svg = await fetch(S.url + m.icons[0].src);
  assert.match(svg.headers.get("content-type"), /^image\/svg\+xml/);
  assert.match(await svg.text(), />🗺️</);
  const copy = (await send("POST", `${at}/duplicate`)).body;
  assert.equal(copy.icon, "🗺️");
  assert.equal((await send("GET", `${at}/related`)).body.made[0].icon, "🗺️");
  assert.equal((await send("GET", `/api/artifacts/${copy.id}/related`)).body.from.icon, "🗺️", "and what it was made from, beside the copy");
  for (const bad of ["🗺️🗺️", "no such thing", "<img src=x>", 5, ["🚀"], {}]) {
    const r = await send("PATCH", at, { icon: bad });
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.match(r.body.error, /one emoji, or a word for one/);
  }
  assert.equal((await send("GET", at)).body.icon, "🗺️", "a refused one changes nothing");
  assert.equal((await send("PATCH", at, { icon: null })).body.icon, undefined);
  assert.equal(await tab(a.id), plain);
  assert.equal((await fetch(`${S.url}/a/${a.id}/app-icon.svg`)).status, 404);
});

test("what an older OpenRender or a hand wrote into the file is kept, and shown only when it is one emoji", async () => {
  const a = (await send("POST", "/api/artifacts", { type: "sheet", title: "Costs" })).body, f = path.join(S.dataDir, "artifacts", a.id, "artifact.json");
  const put = (icon) => fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, "utf8")), icon }));
  put('"><script>1</script>');
  assert.equal((await send("GET", `/api/artifacts/${a.id}`)).body.icon, undefined);
  assert.doesNotMatch(await tab(a.id), /script/);
  put("💶");
  assert.equal((await send("GET", `/api/artifacts/${a.id}`)).body.icon, "💶");
  await send("PATCH", `/api/artifacts/${a.id}`, { title: "Costs 2027", pinned: true });
  assert.equal(JSON.parse(fs.readFileSync(f, "utf8")).icon, "💶");
});

test("an agent sets it, reads it back and hears what it was", async () => {
  const a = JSON.parse(await T.call("create_artifact", { type: "design", title: "Poster" }));
  const r = JSON.parse(await T.call("organize_artifact", { id: a.id, icon: "🎪" }));
  assert.deepEqual([r.icon, r.was.icon], ["🎪", null]);
  assert.equal(JSON.parse(await T.call("list_artifacts")).find((x) => x.id === a.id).icon, "🎪");
  assert.deepEqual(JSON.parse(await T.call("organize_artifact", { id: a.id, icon: null })).was, { icon: "🎪" });
  await assert.rejects(T.call("organize_artifact", { id: a.id, icon: "a nice tent" }), /one emoji, or a word for one/);
});

test("OpenRender's own tabs take the icon with the render, and lose it when it's taken off", () => {
  let s = land(null, { id: "a", type: "doc", title: "A" });
  s = land({ ...s, list: [...s.list, { id: "b", type: "doc", title: "B" }] }, { id: "a", type: "doc", title: "A", icon: "🚀" });
  assert.equal(s.list[0].icon, "🚀");
  s = land(s, { id: "a", type: "doc", title: "A" });
  assert.equal("icon" in s.list[0], false);
});
