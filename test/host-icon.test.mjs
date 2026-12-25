// A render's own icon on the hosted site: set on its page or by an agent, it is in the list's card, in search and Related,
// on the page's tab and in its app's manifest, whichever server answers, and for its owner only. A database without cards
// still opens everything.
import test from "node:test";
import assert from "node:assert/strict";
import { hosted } from "./fake-supabase.mjs";

const good = (r, what = "") => { assert.ok(r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const tab = (r) => decodeURIComponent(/<link rel="icon" href="([^"]+)"/.exec(String(good(r)))[1]);

test("an icon picked on the hosted site shows in the list, search, the tab and the app, on another server too", async (t) => {
  const w = hosted(t), a = w.person("ann"), b = w.person("bob"), id = await a.doc("Bakery plan", "# Plan\n\nBread.\n");
  assert.doesNotMatch(tab(await a.call("GET", `/a/${id}`)), /<text/);
  assert.equal(good(await a.call("PATCH", `/api/artifacts/${id}`, { icon: "bread" })).icon, "🍞");
  for (const h of [undefined, w.newHost()]) {
    const host = h || w.newHost();
    assert.equal((await host.list(a.ctx.supabase, a.ctx.user)).find((x) => x.id === id).card.icon, "🍞");
    assert.match(tab(await a.call("GET", `/a/${id}`, null, h)), />🍞</);
    assert.equal(good(await a.call("GET", `/api/artifacts/${id}`, null, h)).icon, "🍞");
    assert.equal(good(await a.call("GET", `/a/${id}/app.webmanifest`, null, h)).icons[0].src, `/a/${id}/app-icon.svg`);
    assert.match(String((await a.call("GET", `/a/${id}/app-icon.svg`, null, h)).body), />🍞</);
    assert.equal(good(await a.call("GET", "/api/search?q=bakery", null, h)).results[0].icon, "🍞");
    assert.ok([401, 404].includes((await b.call("GET", `/a/${id}/app-icon.svg`, null, h)).status));
  }
  good(await a.call("PATCH", `/api/artifacts/${id}`, { icon: null }));
  assert.doesNotMatch(tab(await a.call("GET", `/a/${id}`, null, w.newHost())), /<text/);
  assert.equal((await a.call("GET", `/a/${id}/app-icon.svg`, null, w.newHost())).status, 404);
});
