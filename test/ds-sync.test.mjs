// A design system kept in step with a code folder (lib/ds-sync.mjs, mcp/ds-sync.mjs): made by one command, updated by the
// same one, marked with where it came from, and no edit made here lost without being asked about.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";
import { syncFolder, syncLines, keyOf } from "../mcp/ds-sync.mjs";
import { mergeTokens } from "../lib/ds-sync.mjs";

let S, dir;
const call = async (method, p, body) => {
  const r = await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch {}
  if (!r.ok) throw Object.assign(new Error(j?.error || text), { status: r.status, data: j });
  return j;
};
const sync = (more = {}) => syncFolder({ call, folder: dir, who: { as: "agent", name: "Codex" }, ...more });
const read = async (id, p) => (await fetch(`${S.url}/api/artifacts/${id}/ds/file?path=${encodeURIComponent(p)}`)).text();
const tokens = async (id) => JSON.parse(await read(id, "tokens.json"));
const edit = (id, files) => call("POST", `/api/artifacts/${id}/ds/files`, { files });
const css = (accent, more = "") => `:root { --accent: ${accent}; --ink: #111827; --space-2: 8px; ${more} }\n`;
const put = (rel, text) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const colour = (t, name) => JSON.stringify(t.color.tokens.find((x) => x.name === name));

before(async () => {
  S = await startServer({ watch: false });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "oa-code-"));
  put("package.json", JSON.stringify({ name: "harbor-ui" }));
  put("src/tokens.css", css("#3d6df2"));
  put("src/components/Button.tsx", "export interface ButtonProps { label: string }\nexport function Button({ label }: ButtonProps) { return <button>{label}</button>; }\n");
});
after(async () => { await S.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

let id;
test("one command makes it, marked with the folder's name and never its place; again with nothing new changes nothing", async () => {
  const r = await sync();
  id = r.id;
  assert.equal(r.made, true);
  assert.match(colour(await tokens(id), "accent"), /#3d6df2/i);
  const ds = await call("GET", `/api/artifacts/${id}/ds`);
  assert.match(await read(id, "api/components/Button.md"), /no bundle to load. Its source is `project\/components\/src\/Button\.tsx`/);
  assert.equal(ds.index.source.name, path.basename(fs.realpathSync(dir)));
  assert.equal(ds.index.source.key, keyOf(fs.realpathSync(dir)));
  assert.ok(!JSON.stringify(ds.index).includes(os.tmpdir()), "where the folder is stays on this computer");
  const again = await sync();
  assert.deepEqual([again.id, again.made, again.unchanged, again.kept], [id, false, true, []]);
  assert.match(syncLines(again, "http://x").join("\n"), /^Nothing changed in the design system/);
});

test("the code changed: the same command updates it, and what is gone from the code goes", async () => {
  put("src/tokens.css", css("#ff0000"));
  put("src/components/Card.tsx", "export function Card({ title }: { title: string }) { return <div>{title}</div>; }\n");
  let r = await sync();
  assert.equal(r.id, id);
  assert.match(colour(await tokens(id), "accent"), /#ff0000/i);
  assert.ok(r.wrote.some((p) => /Card/.test(p)));
  fs.unlinkSync(path.join(dir, "src/components/Card.tsx"));
  r = await sync();
  assert.ok(r.removed.some((p) => /Card/.test(p)), JSON.stringify(r.removed));
});

test("an edit made here stays while the code doesn't touch it, also next to a change in the same file", async () => {
  const t = await tokens(id), ink = t.color.tokens.find((x) => x.name === "ink");
  const was = JSON.stringify(ink);
  Object.assign(ink, JSON.parse(was.replace(/#111827/gi, "#222222")));
  await edit(id, { "tokens.json": JSON.stringify(t), "README.md": "# Harbor\n\nMy own words." });
  let r = await sync();
  assert.match(colour(await tokens(id), "ink"), /#222222/);
  assert.ok(r.unchanged && r.kept.includes("tokens.json"));
  put("src/tokens.css", css("#00aa00"));
  r = await sync();
  assert.match(colour(await tokens(id), "accent"), /#00aa00/i, "the code's change comes in");
  assert.match(colour(await tokens(id), "ink"), /#222222/, "and the person's stays");
  assert.match(await read(id, "README.md"), /My own words/);
  // and is still known as theirs the time after that
  put("src/tokens.css", css("#00bb00"));
  await sync();
  assert.match(colour(await tokens(id), "ink"), /#222222/);
});

test("the same thing changed on both sides: nothing is written and it says what; then mine or code", async () => {
  put("src/tokens.css", css("#00bb00").replace("#111827", "#333333"));
  const before = await read(id, "tokens.json");
  await assert.rejects(sync(), (e) => { assert.equal(e.status, 409); assert.match(e.message, /tokens\.json: color ink.* changed both here and in the code/); return true; });
  assert.equal(await read(id, "tokens.json"), before);
  let r = await sync({ edits: "mine" });
  assert.match(colour(await tokens(id), "ink"), /#222222/);
  r = await sync();
  assert.match(colour(await tokens(id), "ink"), /#222222/, "not asked again about the same change");
  put("src/tokens.css", css("#00bb00").replace("#111827", "#444444"));
  await assert.rejects(sync(), /changed both/);
  r = await sync({ edits: "code" });
  assert.match(colour(await tokens(id), "ink"), /#444444/);
  assert.ok(r.took.some((x) => /ink/.test(x)), JSON.stringify(r.took));
  const versions = await call("GET", `/api/artifacts/${id}/ds/versions`);
  assert.ok(versions.length > 1, "the version before has it");
});

test("an index written without the mark keeps it; one synced from another folder isn't taken over by accident", async () => {
  const idx = JSON.parse(await read(id, "design-system.json"));
  delete idx.source;
  await edit(id, { "design-system.json": JSON.stringify(idx) });
  assert.ok(JSON.parse(await read(id, "design-system.json")).source, "still marked");
  const other = fs.mkdtempSync(path.join(os.tmpdir(), "oa-code-"));
  fs.writeFileSync(path.join(other, "t.css"), css("#123456"));
  try {
    await assert.rejects(syncFolder({ call, folder: other, id }), /is synced from .*, not from/);
    const own = await call("POST", "/api/artifacts", { type: "design-system", title: "By hand" });
    await edit(own.id, { "tokens.json": JSON.stringify({ name: "By hand", color: { themes: [{ id: "light", name: "Light" }], tokens: [{ name: "accent", value: "#abcdef" }] } }) });
    await assert.rejects(syncFolder({ call, folder: other, id: own.id }), /changed both here and in the code/);
  } finally { fs.rmSync(other, { recursive: true, force: true }); }
});

test("a folder with nothing in it makes nothing; the server opens no folder itself", async () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "oa-empty-")), n = (await call("GET", "/api/artifacts")).length;
  try { await assert.rejects(syncFolder({ call, folder: empty }), /nothing of a design system was found/); } finally { fs.rmSync(empty, { recursive: true, force: true }); }
  assert.equal((await call("GET", "/api/artifacts")).length, n);
  for (const b of [{}, { folder: "/etc", source: { name: "x", key: "a".repeat(32) } }, { files: { "tokens.json": "{}" } }, { files: { "../../x": "{}" }, source: { name: "x", key: "a".repeat(32) } }, { files: { "tokens.json": "{}" }, source: { name: "x", key: "/Users/me" } }]) {
    await assert.rejects(call("POST", `/api/artifacts/${id}/ds/sync`, b), (e) => e.status === 400, JSON.stringify(b));
  }
});

test("tokens put together three ways", () => {
  const clash = [], b = { a: [{ name: "x", v: 1 }, { name: "y", v: 1 }], k: 1 };
  assert.deepEqual(mergeTokens(b, { a: [{ name: "x", v: 2 }, { name: "y", v: 1 }, { name: "mine", v: 9 }], k: 1 }, { a: [{ name: "y", v: 3 }, { name: "x", v: 1 }, { name: "new", v: 4 }], k: 1 }, true, clash),
    { a: [{ name: "y", v: 3 }, { name: "x", v: 2 }, { name: "new", v: 4 }, { name: "mine", v: 9 }], k: 1 });
  assert.deepEqual(clash, []);
  assert.deepEqual(mergeTokens({ k: 1 }, { k: 2 }, { k: 3 }, false, clash), { k: 3 });
  assert.deepEqual(clash, ["k"]);
  // taken out on one side, changed on the other: that is a clash too; taken out and left alone is gone
  const c2 = [];
  assert.deepEqual(mergeTokens({ a: 1, b: 1 }, { b: 1 }, { a: 1, b: 2 }, true, c2), { b: 2 });
  assert.deepEqual(c2, []);
});

test("from a shell: ds-sync, and again", async () => {
  const run = (...a) => new Promise((done) => { const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), "ds-sync", ...a], { env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "" } }); let out = "", err = ""; p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d)); p.on("close", (code) => done({ code, out, err })); });
  const r = await run(dir);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, new RegExp(`the design system ".*" \\(${id}\\)`));
  // both changed the same thing: the shell's own words for the way out
  const t = await tokens(id);
  Object.assign(t.color.tokens.find((x) => x.name === "ink"), JSON.parse(colour(t, "ink").replace(/#[0-9a-f]{6}/gi, "#999999")));
  await edit(id, { "tokens.json": JSON.stringify(t) });
  put("src/tokens.css", css("#00bb00").replace("#111827", "#555555"));
  const asked = await run(dir);
  assert.equal(asked.code, 1);
  assert.match(asked.err, /color ink.*--mine.*--code/);
  assert.equal((await run(dir, "--mine")).code, 0);
  const bad = await run(path.join(dir, "none"));
  assert.notEqual(bad.code, 0);
  assert.match(bad.err, /there is no folder/);
});

// ---------- nobody's work goes without a version to go back to

const versionsOf = async (id) => { const l = await call("GET", `/api/artifacts/${id}/ds/versions`); return Promise.all(l.map((v) => call("GET", `/api/artifacts/${id}/ds/versions/${v.id}`))); };
async function inFolder(fn) {
  const f = fs.mkdtempSync(path.join(os.tmpdir(), "oa-code-"));
  const code = (text) => fs.writeFileSync(path.join(f, "t.css"), text);
  try { code(css("#123456")); await fn({ folder: f, code, go: (more = {}) => syncFolder({ call, folder: f, who: { as: "agent", name: "Codex" }, ...more }) }); } finally { fs.rmSync(f, { recursive: true, force: true }); }
}
const recolour = async (id, name, hex) => { const t = await tokens(id); const c = t.color.tokens.find((x) => x.name === name); const said = JSON.stringify(c).replace(/#[0-9a-f]{6}/gi, hex); t.color.tokens = t.color.tokens.map((x) => (x === c ? JSON.parse(said) : x)); return JSON.stringify(t); };

test("an agent's edit that the code replaces a moment later is in the version before", () => inFolder(async ({ go, code }) => {
  const { id } = await go();
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "tokens.json": await recolour(id, "accent", "#0a0b0c") }, as: "agent", name: "Codex" });
  code(css("#654321"));
  const r = await go({ edits: "code" });
  assert.ok(r.took.length);
  assert.match(colour(await tokens(id), "accent"), /#654321/);
  assert.ok((await versionsOf(id)).some((v) => /#0a0b0c/.test(v.files["tokens.json"])), "the agent's colour");
}));

test("a copy of a system made by hand is no new one: the first sync asks, and what it replaces is in a version", () => inFolder(async ({ go }) => {
  const own = await call("POST", "/api/artifacts", { type: "design-system", title: "By hand" });
  await edit(own.id, { "tokens.json": JSON.stringify({ name: "By hand", color: { themes: [{ id: "light", name: "Light" }], tokens: [{ name: "accent", value: "#abcdef" }] } }) });
  const copy = await call("POST", `/api/artifacts/${own.id}/duplicate`);
  await assert.rejects(go({ id: copy.id }), (e) => e.status === 409);
  assert.match(colour(await tokens(copy.id), "accent"), /#abcdef/);
  await go({ id: copy.id, edits: "code" });
  const list = await versionsOf(copy.id);
  assert.match(list.at(-1).files["tokens.json"], /#abcdef/);
  assert.equal(list.length, 2);
  await call("POST", `/api/artifacts/${copy.id}/ds/versions/${list.at(-1).id}/restore`, {});
  assert.match(colour(await tokens(copy.id), "accent"), /#abcdef/);
}));

test("an earlier version put back stays through the next sync, and the folder still knows its system", () => inFolder(async ({ go, code, folder }) => {
  const { id } = await go();
  await edit(id, { "README.md": "Ours\n" });                       // a version of its own, before the next sync
  code(css("#654321"));
  await go();
  const old = (await versionsOf(id)).find((v) => /#123456/.test(v.files["tokens.json"]));
  await call("POST", `/api/artifacts/${id}/ds/versions/${old.id}/restore`, {});
  let r = await go();
  assert.equal(r.id, id);
  assert.match(colour(await tokens(id), "accent"), /#123456/);
  assert.deepEqual(r.kept.includes("tokens.json"), true);
  code(css("#777777"));
  await assert.rejects(go(), /changed both here and in the code/);
}));

test("an agent's sync taken back stays taken back through the next sync, until the code changes the same thing again", () => inFolder(async ({ go, code }) => {
  const { id } = await go();
  code(css("#654321"));
  await go({ who: { as: "agent", name: "Other" } });      // a change of its own
  const { changes } = await call("GET", `/api/artifacts/${id}/agent`);
  await call("POST", `/api/artifacts/${id}/agent/changes/${changes[0].id}/undo`, {});
  assert.match(colour(await tokens(id), "accent"), /#123456/);
  const r = await go();
  assert.ok(r.kept.includes("tokens.json"), JSON.stringify(r.kept));
  assert.match(colour(await tokens(id), "accent"), /#123456/);
  code(css("#777777"));
  await assert.rejects(go(), /changed both here and in the code/);
}));

test("a code file that can't be read on one run takes nothing out of the system; with a word it goes on without it", { skip: process.getuid?.() === 0 }, () => inFolder(async ({ go, folder }) => {
  const f = path.join(folder, "components"), button = path.join(f, "Button.tsx"), has = async (id) => (await call("GET", `/api/artifacts/${id}/ds`)).files.some((x) => /Button/.test(x.path));
  fs.mkdirSync(f);
  fs.writeFileSync(button, "export function Button({ label }) { return <button>{label}</button>; }\n");
  const { id } = await go();
  assert.ok(await has(id));
  try {
    for (const [what, off, on] of [[button, 0, 0o644], [f, 0, 0o755]]) {
      fs.chmodSync(what, off);
      await assert.rejects(go(), (e) => e.status === 409 && /components.*couldn't be read this time/.test(e.message), what);
      assert.ok(await has(id));
      fs.chmodSync(what, on);
    }
    assert.equal((await go()).unchanged, true);
    fs.chmodSync(button, 0);
    const r = await go({ edits: "mine" });
    assert.ok(r.notes.some((n) => /Couldn't be read, so left out: components\/Button.tsx/.test(n)));
    assert.ok(!await has(id));
    assert.equal((await go()).unchanged, true, "it couldn't be read the last time either");
  } finally { fs.chmodSync(f, 0o755); fs.chmodSync(button, 0o644); }
  await go();
  assert.ok(await has(id), "readable again, it is back");
}));

test("a sync with nothing new writes nothing; an index that can't be read stops it; a look that fails makes no second system", () => inFolder(async ({ go, folder }) => {
  const first = await go(), n = (await versionsOf(first.id)).length, at = (await call("GET", `/api/artifacts/${first.id}`)).updatedAt;
  const r = await go();
  assert.deepEqual([r.unchanged, r.title, (await versionsOf(first.id)).length, (await call("GET", `/api/artifacts/${first.id}`)).updatedAt], [true, first.title, n, at]);
  const count = async () => (await call("GET", "/api/artifacts")).length, before = await count();
  const busy = (m, p, b) => (/\/ds$/.test(p) ? Promise.reject(Object.assign(new Error("busy"), { status: 503 })) : call(m, p, b));
  await assert.rejects(syncFolder({ call: busy, folder }), /nothing was made: busy/);
  assert.equal(await count(), before);
  const file = path.join(S.app.store.rootOf(first.id), "project", "design-system.json");
  fs.writeFileSync(file, "{ not json");
  await assert.rejects(go({ id: first.id, edits: "code" }), (e) => e.status === 409 && /isn't JSON/.test(e.message));
}));

test("what a sync keeps of the edits here is named, token by token, with the code still saying otherwise", () => inFolder(async ({ go, code }) => {
  const { id } = await go();
  // the accent changed here, then in the code too: mine keeps it
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "tokens.json": await recolour(id, "accent", "#0a0b0c") } });
  code(css("#654321"));
  const mine = await go({ edits: "mine" });
  assert.match(colour(await tokens(id), "accent"), /#0a0b0c/);
  assert.ok(mine.differs.some((d) => /accent/.test(d)), JSON.stringify(mine.differs));
  // code now, with nothing new in the code: the accent still stays, and the answer says which token and why
  const r = await go({ edits: "code" });
  assert.match(colour(await tokens(id), "accent"), /#0a0b0c/);
  assert.deepEqual(r.kept, ["tokens.json"]);
  assert.ok(r.differs.length && r.differs.every((d) => /accent/.test(d)), JSON.stringify(r.differs));
  const lines = syncLines({ ...r, found: {}, notes: [], name: "t" }, "http://x").join("\n");
  assert.match(lines, /not as in the code: color accent/);
  assert.match(lines, /didn't change them since the last sync/);
}));
