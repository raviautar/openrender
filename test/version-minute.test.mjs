// One version a minute, however steadily a dashboard, a design system, a doc or a sheet is written: a write joins the
// last version only while that one began under a minute ago, so what is written over later is still in the history.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";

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
