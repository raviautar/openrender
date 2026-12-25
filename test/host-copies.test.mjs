// What a person copied in a render waits in the browser for a paste in another render, and goes with them: when they sign
// out, and when another person's page opens on that browser (site/lib/supabase/copies.mjs). The sign-in method stays.
import test from "node:test";
import assert from "node:assert/strict";
import { hosted } from "./fake-supabase.mjs";
import { keepCopiesFor } from "../site/lib/supabase/copies.mjs";
import { whoOf } from "../site/lib/supabase/who.mjs";

const browser = () => {
  const store = () => { const m = new Map(); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  return { localStorage: store(), sessionStorage: store() };
};
const onPage = (b, script) => new Function("localStorage", "sessionStorage", script)(b.localStorage, b.sessionStorage);
const copied = (b) => ["oa-slide-clip", "oa-clip", "oa-board-clip", "oa-element-clip", "oa-element-props", "oa-motion-clip"].filter((k) => b.localStorage.m.has(k));
const copy = (b) => { for (const k of ["oa-slide-clip", "oa-clip", "oa-board-clip", "oa-element-clip", "oa-element-props", "oa-motion-clip"]) b.localStorage.setItem(k, "{}"); b.sessionStorage.setItem("oa-copied", "{}"); };

test("a render's page keeps what its person copied, and lets go of what another person copied on this browser", async (t) => {
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob");
  const head = async (p) => {
    const id = await p.make("slides", "Season");
    const r = await w.host().handle({ method: "GET", url: `/a/${id}`, headers: {}, body: null }, p.ctx);
    assert.equal(r.status, 200);
    const html = r.body.toString(), s = /<script>(\(function keepCopiesFor[\s\S]*?)<\/script>/.exec(html.slice(0, html.indexOf("</head>")));
    assert.ok(s, "in the page's head");
    return s[1];
  };
  const [a, b] = [await head(ann), await head(bob)];
  assert.notEqual(a, b);
  assert.doesNotMatch(a + b, new RegExp(`${ann.ctx.user.id}|${bob.ctx.user.id}`), "not the person's id itself");
  const tab = browser();
  tab.localStorage.setItem("or-last-method", "google");
  onPage(tab, a);
  copy(tab);
  onPage(tab, a);
  assert.equal(copied(tab).length, 6, "ann's own copies stay from one of her renders to the next");
  onPage(tab, b);
  assert.deepEqual(copied(tab), [], "bob's page: ann's copies are gone");
  assert.equal(tab.sessionStorage.getItem("oa-copied"), null);
  assert.equal(tab.localStorage.getItem("or-last-method"), "google", "the sign-in method stays");
});

test("signing out lets go of the copies; the same person signed in again starts clean, another person's id never matches", () => {
  const tab = browser();
  globalThis.localStorage = tab.localStorage; globalThis.sessionStorage = tab.sessionStorage;
  try {
    tab.localStorage.setItem("or-last-method", "email");
    keepCopiesFor(whoOf("u1"));
    copy(tab);
    keepCopiesFor(whoOf("u1"));
    assert.equal(copied(tab).length, 6);
    keepCopiesFor("");
    assert.deepEqual(copied(tab), []);
    assert.equal(tab.localStorage.getItem("or-who"), null);
    assert.equal(tab.localStorage.getItem("or-last-method"), "email");
    assert.notEqual(whoOf("u1"), whoOf("u2"));
    assert.equal(whoOf(""), "");
  } finally { delete globalThis.localStorage; delete globalThis.sessionStorage; }
});
