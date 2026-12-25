// A version of any kind gets a name ("Sent to Anna") from its Version history: it stays as it was, the next edit makes a
// version of its own even within the minute, and it isn't thinned away. The same on the hosted site, by another server too.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { hosted } from "./fake-supabase.mjs";
import { thinVersions } from "../lib/versions.mjs";

// One edit of each kind, as its page makes it: [method, path, body]
const EDIT = {
  design: (t) => ["POST", "canvas/ops", { ops: [{ op: "note.add", note: { x: 0, y: 900, text: t } }] }],
  whiteboard: (t) => ["POST", "board/ops", { ops: [{ op: "item.add", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: t } }] }],
  slides: (t) => ["POST", "deck/ops", { ops: [{ op: "slide.add", layout: "title", text: { title: t } }] }],
  doc: (t) => ["PUT", "doc/tabs/t1", { markdown: `# ${t}\n\nBeans and peas.\n` }],
  sheet: (t) => ["POST", "sheet/ops", { ops: [{ op: "cells.set", at: "A1", values: [[t]] }] }],
  data: (t) => ["POST", "dash/write", { writes: [{ op: "set", path: "dash/params", data: { region: t } }] }],
  "design-system": (t) => ["POST", "ds/files", { files: { "README.md": `# ${t}\n` } }],
  code: (t) => ["PUT", "code", { text: `# ${t}\n` }],
  motion: (t) => ["POST", "motion/ops", { ops: [{ op: "doc.set", set: { background: t === "First" ? "#112233" : "#445566" } }] }],
};
const good = (r, what) => { assert.ok(r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };

// call(method, path, body) -> {status, body}; other: the same through another server, where there is one
async function named(type, id, call, other = call) {
  const at = `/api/artifacts/${id}`, edit = async (t) => { const [m, p, b] = EDIT[type](t); if (type === "code") b.base = good(await call("GET", `${at}/code`), "code").hash; good(await call(m, `${at}/${p}`, b), `${type} ${t}`); }, list = async (c = call) => good(await c("GET", `${at}/versions`), `${type} versions`);
  await edit("First");
  const v = (await list())[0], n = (await list()).length;
  assert.deepEqual(good(await call("PATCH", `${at}/versions/${v.id}`, { name: "  Sent to   Anna " }), type), { id: v.id, name: "Sent to Anna" }, type);
  const held = JSON.stringify(good(await call("GET", `${at}/versions/${v.id}`), type).files ?? null);
  await edit("Second");
  const now = await list(other);
  assert.equal(now.length, n + 1, `${type}: the edit after it is a version of its own`);
  assert.deepEqual([now[0].name, now[1].id, now[1].name], [undefined, v.id, "Sent to Anna"], type);
  assert.equal(JSON.stringify(good(await other("GET", `${at}/versions/${v.id}`), type).files ?? null), held, `${type}: it is as it was`);
  // off again; too long and unknown are refused in words
  assert.deepEqual(good(await other("PATCH", `${at}/versions/${v.id}`, { name: "" }), type), { id: v.id });
  assert.equal((await list(other))[1].name, undefined, type);
  const long = await call("PATCH", `${at}/versions/${v.id}`, { name: "x".repeat(81) }), none = await call("PATCH", `${at}/versions/vnope`, { name: "x" });
  assert.deepEqual([long.status, none.status], [400, 404], type);
  assert.match(String(long.body.error), /at most 80 characters/);
}

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
const local = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };

for (const type of Object.keys(EDIT)) test(`${type}: a version keeps its name and itself`, async () => {
  await named(type, good(await local("POST", "/api/artifacts", { type, title: `A ${type}`, ...(type === "code" ? { kind: "code", language: "markdown" } : {}) }), type).id, local);
});

test("hosted: the seven kinds there too, seen by another server", async (t) => {
  const w = hosted(t), a = w.person("ann"), two = w.newHost();
  for (const type of ["design", "whiteboard", "slides", "doc", "sheet", "data", "design-system"]) await named(type, await a.make(type), (m, p, b) => a.call(m, p, b), (m, p, b) => a.call(m, p, b, two));
});

test("a named version of a design, a board, a deck, code or an animation stays when the old ones are thinned", () => {
  const t0 = Date.parse("2026-12-01T09:00:00Z"), index = Array.from({ length: 30 }, (_, i) => ({ id: `v${i}`, at: new Date(t0 + i * 60000).toISOString() }));
  index[4].name = "Sent to Anna";
  const left = thinVersions(index, t0 + 20 * 86400000).map((v) => v.id);
  assert.ok(left.includes("v4") && left.includes("v29") && left.length < 5, left.join(" "));
});
