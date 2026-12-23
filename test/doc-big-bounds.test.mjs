// A big doc whose lines were all rewritten holds the server for well under a second wherever it is compared: the version
// list (what each version changed), lcs past its bound, What changed per paragraph, and the comments that follow a
// rewrite. Before, each of these grew with the square of the lines (home's review, round 9: 25 s for 4,000 lines).

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { lcs } from "../viewer/doc-merge.js";
import { pairBlocks, counted } from "../viewer/doc-compare.js";
import { parseDoc, readText, TEXT_TYPES } from "../viewer/doc-md.js";
import { diffBlocks } from "../viewer/doc-edits.js";
import { docChanges } from "../lib/docs.mjs";
import { placesOf } from "../lib/undo-files.mjs";

const word = (p, i) => p + ((i * 2654435761) % 1e12).toString(36);
const lines = (p, n, from = 0) => Array.from({ length: n }, (_, i) => `${word(p, from + i)} ${word(p, from + i + 7)}`).join("\n\n") + "\n";
const timed = (f) => { const t0 = performance.now(); const r = f(); return [r, (performance.now() - t0) / 1000]; };
const v = (md) => ({ tabs: [{ id: "t1", title: "T" }], md: { t1: md } });

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
const j = async (method, p, body) => {
  const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json();
  assert.ok(r.ok, `${method} ${p}: ${JSON.stringify(d).slice(0, 300)}`);
  return d;
};

test("lcs past its bound: two lists whose keys all differ take n + m steps, and the pairs are the ones in order as before", () => {
  const a = Array.from({ length: 30000 }, (_, i) => `a${i}`), b = Array.from({ length: 30000 }, (_, i) => `b${i}`);
  const [pairs, s] = timed(() => lcs(a, b));
  assert.deepEqual(pairs, []);
  assert.ok(s < 0.5, `${s.toFixed(2)} s`);
  // The same answer as looking each key up in order from the last match (what it did before), on keys that repeat.
  const x = Array.from({ length: 3000 }, (_, i) => `k${(i * 7919) % 50}`), y = Array.from({ length: 3000 }, (_, i) => `k${(i * 104729) % 60}`);
  let s0 = 0, e = 0;
  while (x[s0] === y[s0]) s0++;
  while (x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  const was = Array.from({ length: s0 }, (_, i) => [i, i]);
  for (let i = s0, k = s0; i < x.length - e && k < y.length - e; i++) { const at = y.slice(0, y.length - e).indexOf(x[i], k); if (at >= 0) { was.push([i, at]); k = at + 1; } }
  for (let k = 0; k < e; k++) was.push([x.length - e + k, y.length - e + k]);
  assert.ok(was.length > 100);
  assert.deepEqual(lcs(x, y), was);
});

test("the version list: a doc of 100,000 one-word lines rewritten is counted line by line, in well under a second", () => {
  const a = Array.from({ length: 100000 }, (_, i) => word("a", i)).join("\n") + "\n";
  const b = a.split("\n").map((l, i) => (i % 3 ? l : l && word("b", i))).join("\n");
  const [said, s] = timed(() => docChanges(v(a), v(b)));
  assert.equal(said, "33334 lines added · 33334 lines removed");
  assert.ok(s < 0.5, `${s.toFixed(2)} s`);
});

test("the version list: a doc of 2,000 lines all rewritten says what changed in well under a second; a small change still pairs", () => {
  const a = lines("a", 2000), b = lines("b", 2000);
  const [said, s] = timed(() => docChanges(v(a), v(b)));
  assert.equal(said, "2000 lines added · 2000 lines removed");
  assert.ok(s < 1, `${s.toFixed(2)} s`);
  assert.equal(docChanges(v(a), v(a.replace(/^(\S+) /, "$1 more "))), "1 line changed");
  // The compare bar's pairing does at most the work it is given: none, and nothing is paired.
  const textOf = (x) => (TEXT_TYPES.includes(x.type) ? readText(x.inl) : null);
  const small = "One two three four.\n", more = "One two three four five.\n";
  assert.deepEqual(counted(pairBlocks(diffBlocks(parseDoc(small), parseDoc(more)), textOf)), { changed: 1, added: 0, removed: 0 });
  assert.deepEqual(counted(pairBlocks(diffBlocks(parseDoc(small), parseDoc(more)), textOf, { work: 0 })), { changed: 0, added: 1, removed: 1 });
});

test("the version list of a doc rewritten many times answers in about a second, newest first; the rest say theirs on a later look", async () => {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Rewritten" });
  await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "Hello.\n" });
  const tabs = (await j("GET", `/api/artifacts/${id}/doc`)).tabs.map(({ id: tid, title }) => ({ id: tid, title }));
  const hist = path.join(S.dataDir, "artifacts", id, "doc", ".history"), index = [];
  for (let k = 0; k < 14; k++) {      // 14 versions of 12,000 lines, each with all its words new
    const vid = `vbig${k}`, at = new Date(Date.UTC(2026, 0, 1, 0, k)).toISOString();
    fs.writeFileSync(path.join(hist, `${vid}.json`), JSON.stringify({ tabs, md: { [tabs[0].id]: lines(`w${k}x`, 12000) } }));
    index.push({ id: vid, at, startedAt: at, author: { name: "Writer", kind: "agent" } });
  }
  fs.writeFileSync(path.join(hist, "index.json"), JSON.stringify(index));
  const t0 = performance.now(), list = await j("GET", `/api/artifacts/${id}/doc/versions`), s = (performance.now() - t0) / 1000;
  assert.ok(s < 1.5, `${s.toFixed(2)} s`);
  assert.equal(list[0].changes, "12000 lines added · 12000 lines removed", "the newest says what it changed");
  const said = list.filter((x) => x.changes).length;
  assert.ok(said < 14, `${said} said theirs in one look`);
  const again = await j("GET", `/api/artifacts/${id}/doc/versions`);
  assert.ok(again.filter((x) => x.changes).length > said, "a later look says more");
});

test("What changed per paragraph: 4,000 lines all rewritten pair in order, in well under a second", () => {
  const [places, s] = timed(() => placesOf("doc", { "doc/t1.md": { was: lines("a", 4000), now: lines("b", 4000) } }));
  assert.equal(places.length, 4000);
  assert.ok(places.every((p) => p.what === "changed"));
  assert.ok(s < 1, `${s.toFixed(2)} s`);
});

test("comments on a big doc an agent rewrites follow it for a short time at most; the write isn't held longer", async () => {
  const doc = lines("a", 12000), redo = lines("b", 12000);
  const make = async (n) => {
    const { id } = await j("POST", "/api/artifacts", { type: "doc", title: `Big ${n}` });
    await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: doc });
    for (let k = 0; k < n; k++) {
      const i = 12000 - 1 - k, quote = word("a", i);
      await j("POST", `/api/artifacts/${id}/comments`, { text: `Check ${k}`, anchor: { tab: "t1", quote, before: "", after: ` ${word("a", i + 7)}`, hint: i, blockText: `${quote} ${word("a", i + 7)}` } });
    }
    const base = (await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).hash;
    const t0 = performance.now();
    await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: redo, base, as: "agent", name: "Writer" });
    return (performance.now() - t0) / 1000;
  };
  const none = await make(0), many = await make(150);
  assert.ok(many - none < 1, `with 150 comments ${many.toFixed(2)} s, without ${none.toFixed(2)} s`);
});
