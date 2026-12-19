// One version a minute, however steadily a dashboard, a design system, a doc or a sheet is written: a write joins the
// last version only while that one began under a minute ago, so what is written over later is still in the history.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { thin } from "../lib/version-mark.mjs";

let S;
const call = async (method, p, body) => {
  const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body && JSON.stringify(body) });
  const d = await r.json();
  assert.ok(r.ok, `${method} ${p}: ${JSON.stringify(d)}`);
  return d;
};
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());

const AGENT = { as: "agent", name: "Writer" };
// write(base, words, who): words put in the place of the ones before; other: somebody else's work in another place
const KINDS = {
  data: {
    history: ".dash-history", sub: "dash",
    write: (b, text, who) => call("POST", `${b}/write`, { writes: [{ op: "set", path: "files/index.html", data: { text } }], ...who }),
    other: (b) => call("POST", `${b}/write`, { writes: [{ op: "update", path: "dash/params", data: { region: "EMEA" } }], ...AGENT }),
    words: (v) => v.docs.files["index.html"],
  },
  "design-system": {
    history: ".ds-history", sub: "ds",
    write: (b, text, who) => call("POST", `${b}/files`, { files: { "guides/voice.md": text }, ...who }),
    words: (v) => v.files["guides/voice.md"],
  },
  doc: {
    history: "doc/.history", sub: "doc",
    write: async (b, markdown, who) => {   // as the page saves, on what it read
      const t = `${b}/tabs/${(await call("GET", b)).tabs[0].id}`;
      return call("PUT", t, { markdown, base: (await call("GET", t)).hash, ...who });
    },
    words: (v) => Object.values(v.md)[0].trim(),
  },
  sheet: {
    history: ".sheet-history", sub: "sheet",
    write: (b, v, who) => call("POST", `${b}/ops`, { ops: [{ op: "cells.set", at: "A1", values: [[v]] }], ...who }),
    other: (b) => call("POST", `${b}/ops`, { ops: [{ op: "cells.set", at: "D9", values: [[9]] }], ...AGENT }),
    words: (v) => JSON.stringify(v).includes('"the first words"') ? "the first words" : null,
  },
};

for (const [type, k] of Object.entries(KINDS)) test(`${type}: a version ends a minute after it began, though the writes never pause`, async () => {
  const { id } = await call("POST", "/api/artifacts", { type, title: "T" });
  const b = `/api/artifacts/${id}/${k.sub}`;
  const versions = async () => { const v = await call("GET", `${b}/versions`); return Array.isArray(v) ? v : v.versions || v.list; };
  // the last version began and was last written to that many seconds ago
  const last = (began, wrote) => {
    const f = path.join(S.dataDir, "artifacts", id, k.history, "index.json"), list = JSON.parse(fs.readFileSync(f, "utf8"));
    const ago = (s) => new Date(Date.now() - s * 1000).toISOString();
    Object.assign(list.at(-1), { startedAt: ago(began), at: ago(wrote) });
    fs.writeFileSync(f, JSON.stringify(list));
  };
  await k.write(b, "the first words");
  const n = (await versions()).length;
  last(40, 35);
  if (k.other) {
    await k.other(b);
    const vs = await versions();
    assert.equal(vs.length, n, "two at work in different places within a minute are one version");
    assert.deepEqual(vs[0].authors.map((a) => a.kind).sort(), ["agent", "person"]);
  }
  last(90, 20);
  await k.write(b, "other words");
  const vs = await versions();
  assert.equal(vs.length, n + 1);
  assert.equal(k.words(await call("GET", `${b}/versions/${vs[1].id}`)), "the first words");
});

test("a history that is full keeps how it began, the last hour whole, and thins what is in between", () => {
  const MIN = 60000, t0 = Date.parse("2026-12-01T08:00:00Z"), me = { name: "You", kind: "person" }, bot = { name: "Writer", kind: "agent" };
  const index = [], add = (m, more = {}) => { index.push({ id: `v${m}`, at: new Date(t0 + m * MIN).toISOString(), author: me, authors: [me], ...more }); return thin(index, 300, t0 + m * MIN); };
  const age = (v, m) => m - Number(v.id.slice(1));
  // eight hours of steady work a day, for five days; a restore on the second, an agent on the third
  let m = 0;
  for (let day = 0; day < 5; day++) for (let k = 0; k < 480; k++) {
    m = day * 1440 + k;
    add(m, m === 1440 + 100 ? { restoredFrom: "v9" } : m >= 2880 + 60 && m < 2880 + 70 ? { author: bot, authors: [bot], agentSeq: m } : {});
    assert.ok(index.length <= 300);
  }
  const has = (n) => index.some((v) => v.id === `v${n}`);
  assert.ok(has(0), "how it began");
  for (let k = 0; k < 60; k++) assert.ok(has(m - k), `${k} minutes ago`);
  for (const n of [1440 + 99, 1440 + 100, 2880 + 59]) assert.ok(has(n), `before and after a restore, before an agent: ${n}`);
  // within a day's work the next one kept is never further than a tenth of how long ago it is
  for (let i = 1; i < index.length; i++) { const gap = age(index[i - 1], m) - age(index[i], m); if (gap < 900) assert.ok(gap <= Math.max(1, age(index[i - 1], m) / 10), `${index[i - 1].id} to ${index[i].id}`); }
  // what an agent wrote in one taken out is named in the next, and the number of its last write is kept
  assert.equal(Math.max(...index.map((v) => v.agentSeq || 0)), 2880 + 69);
  const two = [{ id: "a", at: new Date(t0).toISOString(), author: me }, { id: "b", at: new Date(t0 + MIN).toISOString(), author: bot, saved: { t1: ["x", "y"] } }, { id: "c", at: new Date(t0 + 2 * MIN).toISOString(), author: me, saved: { t1: ["y", "z"] } }];
  const weeks = structuredClone(two);
  thin(weeks, 2, t0 + 9e9);
  assert.deepEqual(weeks[1].saved.t1, ["y", "z"], "not for weeks: the list of versions stays small");
  assert.deepEqual(thin(two, 2, t0 + 2 * 3600000).map((v) => v.id), ["b"]);
  assert.deepEqual(two[1].authors, [bot, me]);
  assert.deepEqual(two[1].saved.t1, ["x", "y", "y", "z"]);
});

for (const [type, k] of Object.entries(KINDS)) test(`${type}: one write more than fits takes out one in between, with its file, and not the oldest`, async () => {
  const { id } = await call("POST", "/api/artifacts", { type, title: "T" });
  const b = `/api/artifacts/${id}/${k.sub}`, max = type === "doc" ? 500 : 300;
  await k.write(b, "one");
  const dir = path.join(S.dataDir, "artifacts", id, k.history), f = path.join(dir, "index.json"), real = JSON.parse(fs.readFileSync(f, "utf8"));
  // the first version's text, again and again, a version every two minutes
  const older = Array.from({ length: max - 1 }, (_, i) => { const at = new Date(Date.now() - (max - i) * 120000).toISOString(); return { ...real.at(-1), id: `old${i}`, at, startedAt: at, authors: [real.at(-1).author] }; });
  const now = new Date(Date.now() - 61000).toISOString(), files = fs.readdirSync(dir).filter((x) => /^v.*\.json$/.test(x));
  const text = files.length ? fs.readFileSync(path.join(dir, files[0]), "utf8") : "{}";
  for (const v of older) fs.writeFileSync(path.join(dir, `${v.id}.json`), text);
  fs.writeFileSync(f, JSON.stringify([...older, { ...real.at(-1), at: now, startedAt: now }]));
  await k.write(b, "two");
  const left = JSON.parse(fs.readFileSync(f, "utf8"));
  assert.equal(left.length, max);
  assert.equal(left[0].id, "old0");
  assert.ok(fs.existsSync(path.join(dir, "old0.json")));
  const gone = older.filter((v) => !left.some((x) => x.id === v.id));
  assert.equal(gone.length, 1);
  assert.ok(!fs.existsSync(path.join(dir, `${gone[0].id}.json`)));
});

test("a full history whose clock was set back once isn't thinned there first", () => {
  const t0 = Date.parse("2026-03-01T09:00:00Z"), me = { name: "You", kind: "person" };
  const list = [0, 300, 10, 11, 12].map((m) => ({ id: `v${m}`, at: new Date(t0 + m * 60000).toISOString(), author: me }));
  assert.deepEqual(thin(list, 4, t0 + 9e7).map((v) => v.id), ["v11"]);
});
