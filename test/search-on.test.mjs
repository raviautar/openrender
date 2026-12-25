// Search past the newest renders on the hosted site: the server reads the newest that may match and says how many it
// didn't get to; the palette (viewer/hits.js) and Your renders (site/app/(app)/renders/search-on.mjs) ask again while
// that goes down. And the palette on a page that isn't the app's brings its own look, kept to itself.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { hosted as setup } from "./fake-supabase.mjs";
import { searchOn, MORE_ROUNDS, INSIDE_AFTER, lettersToGo, looksInside, keysAway } from "../site/app/(app)/renders/search-on.mjs";
import { createAsker } from "../viewer/hits.js";

// 131 renders hold the word, one more than a search reads at a time.
async function many(t) {
  const { db, person } = setup(t), ann = person("ann");
  await ann.doc("Seed", "# Seed\n\nzebra");
  const seed = db.rows[0];
  for (let i = 0; i < 230; i++) db.rows.push({ ...structuredClone(seed), id: `copy${i}`, title: `Copy ${i}`, updated_at: new Date(Date.parse("2026-11-01T00:00:00Z") + i * 1000).toISOString() });
  return ann;
}

test("Your renders: asked again while it gets further, until every render that may hold the words is read", async (t) => {
  const ann = await many(t);
  const shown = [];
  await searchOn(() => ann.find("zebra", "&limit=200"), (a) => shown.push({ total: a.total, unread: a.unread, stuck: !!a.stuck }));
  assert.deepEqual(shown, [{ total: 100, unread: 131, stuck: false }, { total: 200, unread: 31, stuck: false }, { total: 231, unread: undefined, stuck: false }]);
});

test("Your renders: a round that gets no further ends it, said as stuck; a failed one too; other words typed stop it", async () => {
  const shown = [];
  let n = 0;
  await searchOn(async () => ({ total: 1, unread: 50, n: n++ }), (a) => shown.push(a));
  assert.deepEqual(shown, [{ total: 1, unread: 50, n: 0 }, { total: 1, unread: 50, n: 0, stuck: true }]);

  shown.length = 0;
  let k = 0;
  await searchOn(async () => { if (k++) throw new Error("502"); return { total: 1, unread: 9 }; }, (a) => shown.push(a));
  assert.deepEqual(shown.map((a) => !!a.stuck), [false, true]);

  shown.length = 0;
  let gone = false, asked = 0;
  await searchOn(async () => { asked++; gone = asked > 1; return { total: 1, unread: 100 - asked }; }, (a) => shown.push(a), () => gone);
  assert.equal(shown.length, 1, "nothing for the old words once new ones were typed");

  asked = 0;
  await searchOn(async () => ({ total: 1, unread: 1000 - asked++ }), () => {});
  assert.equal(asked, MORE_ROUNDS + 1, "never for ever");
});

test("palette: the asker gives the first answer, then each fuller one, against the hosted server", async (t) => {
  const ann = await many(t);
  const real = globalThis.fetch;
  globalThis.fetch = async (u) => { const q = new URL(u, "http://x").searchParams; return { ok: true, json: async () => ann.find(q.get("q"), `&limit=${q.get("limit")}`) }; };
  t.after(() => { globalThis.fetch = real; });
  const fuller = [];
  const asker = createAsker(0);
  let done;
  const finished = new Promise((r) => { done = r; });
  const first = await asker.ask("zebra", 20, {}, (a) => { fuller.push([a.total, a.unread ?? 0]); if (!a.unread) done(); });
  assert.deepEqual([first.total, first.unread], [100, 131]);
  await finished;
  assert.deepEqual(fuller, [[200, 31], [231, 0]]);
  // Other words stop the old ones' rounds.
  const later = [];
  const ann2 = createAsker(0);
  await ann2.ask("zebra", 20, {}, (a) => later.push(a));
  ann2.stop();
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(later.length <= 1);
});

test("palette on a page that isn't the app's: theme.css kept to the palette and its boxes, light", async () => {
  const { aloneCss, ALONE_SCOPE } = await import("../viewer/palette.js");
  const theme = fs.readFileSync(new URL("../viewer/theme.css", import.meta.url), "utf8");
  const css = aloneCss(theme);
  assert.equal(ALONE_SCOPE, "dialog.palette, .toasts, .say");
  assert.ok(css.startsWith(`@scope (${ALONE_SCOPE}) {`) && css.trim().endsWith("}"));
  assert.ok(!/:root/.test(css), "nothing on the page's own root");
  assert.match(css, /:scope:not\(\[data-theme="light"\]\)/, "dark only without data-theme light, which the palette gets there");
  assert.match(fs.readFileSync(new URL("../viewer/palette.js", import.meta.url), "utf8"), /if \(alone\) d\.dataset\.theme = "light"/);
});

test("palette on the hosted site: words for what it doesn't have get a sentence, not \"Nothing matches\"", async () => {
  const { notHereSay } = await import("../viewer/palette.js");
  const site = { hosted: true, not: ["code", "motion"] };
  assert.equal(notHereSay("folder", site), "Folders and the archive aren't on the hosted site yet.");
  assert.equal(notHereSay("Archive", site), "Folders and the archive aren't on the hosted site yet.");
  assert.equal(notHereSay("new code", site), "Code renders work in OpenRender on your own computer. The hosted site doesn't keep them yet.");
  assert.equal(notHereSay("animations", site), "Animations work in OpenRender on your own computer. The hosted site doesn't keep them yet.");
  for (const q of ["plan", "arc", "co", ""]) assert.equal(notHereSay(q, site), "", q);
  assert.equal(notHereSay("folder", { hosted: false }), "", "on a computer they are there");
  assert.equal(notHereSay("code", { hosted: true, not: [] }), "", "only what /api/info says isn't kept");
});

test("Your renders looks inside from 3 letters, 2 in Chinese, Japanese or Korean, half a second after typing stops", () => {
  assert.deepEqual(["", "r", "ry", "rye", "nov", "rye bread"].map(looksInside), [false, false, false, true, true, true]);
  assert.deepEqual(["", "r", "ry"].map(lettersToGo), [3, 2, 1]);
  assert.deepEqual(["회", "회의", "が", "がん", "会議"].map(looksInside), [false, true, false, true, true]);
  assert.equal(lettersToGo("é"), 2, "a letter with an accent is one letter");
  assert.equal(INSIDE_AFTER, 500);
});

test("Search on a phone's keyboard puts the keyboard away; a real keyboard's Return, another key or a word being composed leaves the field", () => {
  const left = (key, touch, o = {}) => { let n = 0; keysAway({ key, nativeEvent: {}, preventDefault() {}, currentTarget: { blur: () => n++ }, ...o }, touch); return n; };
  assert.deepEqual([left("Enter", true), left("Enter", false), left("a", true), left("Enter", true, { nativeEvent: { isComposing: true } }), left("Enter", true, { keyCode: 229 })], [1, 0, 0, 0, 0]);
  for (const f of ["renders/renders-list.tsx", "trash/trash-list.tsx"]) {
    const field = /<input type="search"[^\n]*/.exec(fs.readFileSync(new URL(`../site/app/(app)/${f}`, import.meta.url), "utf8"))[0];
    assert.match(field, /onKeyDown=\{keysAway\}/, f);
  }
});
