// The hosted site keeps one person's renders apart from another's: each test is something an attacker wants. ann's words
// and bytes carry MARK; bob, a signed-in person who knows her render's id, asks. Her render is open on the instance he uses, not
// open there, or asked for by her at that very moment (everyWay). What he may do: any request, and any write to his own
// rows and his own folder of the bucket, which the database's rules allow him without this server.

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { hosted } from "./fake-supabase.mjs";
import { ROOT } from "./helpers.mjs";
import { writePng } from "../lib/png.mjs";
import { openZip, zip } from "../lib/zip.mjs";
import { parseDoc } from "../viewer/doc-md.js";
import { isArt } from "../viewer/doc-art.js";

const MARK = "ZEBRAQUILT", HEX = "ab".repeat(16), KINDS = ["doc", "design", "whiteboard", "slides", "sheet", "data", "design-system"];
const good = (r, what = "") => { assert.ok(r.status < 300, `${what}: ${r.status} ${String(r.text).slice(0, 300)}`); return r.json; };
const png = () => writePng(Buffer.alloc(4 * 4 * 4, 200), 4, 4);
const marked = () => Buffer.concat([png(), Buffer.from(`\0${MARK} picture`)]);
// The word as it is, and as base64 has it wherever it starts.
const forms = (word) => [word, ...[0, 1, 2].map((n) => Buffer.from("x".repeat(n) + word).toString("base64").slice(n ? 4 : 0).slice(0, 8))];
const holds = (text, word = MARK) => forms(word).some((f) => text.includes(f));
// Some bytes as text, what is packed in a .zip too.
function inside(buf) {
  let out = buf.toString("latin1");
  if (buf.length > 30 && buf.readUInt32LE(0) === 0x04034b50) for (const f of openZip(buf)) out += `\n${f.name}\n${inside(Buffer.from(f.data ?? f.read()))}`;
  return out;
}
async function ask(host, who, method, url, body = null, headers = {}) {
  const bytes = body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
  const r = await host.handle({ method, url: `https://or.example${url}`, headers: { ...(bytes ? { "content-type": Buffer.isBuffer(body) ? "application/octet-stream" : "application/json" } : {}), ...headers }, body: bytes }, who);
  let head = JSON.stringify(r.headers), json = null;
  try { head += decodeURIComponent(head); } catch {}
  try { json = JSON.parse(r.body.toString()); } catch {}
  const text = inside(Buffer.from(r.body || ""));
  return { status: r.status, headers: r.headers, json, text, all: `${head}\n${text}` };
}
const NOBODY = { supabase: null, user: null };
const walk = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => path.join(f.parentPath ?? f.path, f.name)).sort() : []);

function world(t) {
  const w = hosted(t), hosts = [];
  const host = () => { const h = w.newHost(); hosts.push(h); return h; };
  const first = host();
  const as = (id) => { const p = w.person(id); return { ...p, call: (method, url, body, h = first, headers) => ask(h, p.ctx, method, url, body, headers) }; };
  const ann = as("ann"), bob = as("bob");
  // The key that reads everything, as a board frame's file pass brings it, for bob.
  const pass = { supabase: w.db.client(null), user: { id: "bob", email: null, name: null } };
  const make = async (p, type, title, h = first) => good(await p.call("POST", "/api/artifacts", { type, title }, h), type).id;
  // Straight to the database, as its owner may.
  const put = async (p, id, files, blobs = {}) => {
    const row = w.row(id), content = structuredClone(row.content);
    for (const [k, v] of Object.entries(files)) content.files[k] = typeof v === "string" ? v : JSON.stringify(v);
    Object.assign(content.blobs, blobs);
    const { data } = await p.ctx.supabase.from("renders").update({ content, rev: row.rev + 1 }).eq("id", id).select("rev");
    assert.equal(data.length, 1);
  };
  // What is bob's everywhere: his rows, his part of the bucket, his folder on every instance.
  const apart = (what = "") => {
    let out = JSON.stringify(w.db.rows.filter((r) => r.owner_id === "bob"));
    for (const [k, v] of w.db.files) if (k.startsWith("bob/")) out += `\n${k}\n${v.toString("latin1")}`;
    for (const h of hosts) { const dir = h.people.get("bob")?.dataDir; if (dir) for (const f of walk(dir)) out += `\n${fs.readFileSync(f, "latin1")}`; }
    assert.ok(!holds(out), `ann's words are in what is bob's: ${what}`);
  };
  const safe = (r, want, what) => {
    const i = r.all.indexOf(MARK);
    assert.ok(!holds(r.all), `${what} gave ann's words (${r.status}): ${r.all.slice(Math.max(0, i - 150), i + 60)}`);
    if (want) assert.ok([want].flat().includes(r.status), `${what}: ${r.status} ${r.text.slice(0, 200)}`);
  };
  // One of ann's of a kind: her word in its title, its text, a comment and a picture.
  const hers = async (kind, h = first) => {
    const id = await make(ann, kind, `${MARK} ${kind}`, h);
    await put(ann, id, {
      doc: { "doc/t1.md": `# ${MARK}\n\n${MARK} words\n\n![p](assets/${HEX}.png)\n` },
      design: { "project/Home.dc.html": `<html><body style="background:#a11ce5"><h1 style="background:#a11ce5">${MARK}</h1><img src="/_blob/${HEX}"></body></html>`, "project/canvas.json": { title: MARK, v: 1, pages: [{ id: "p1", name: MARK }], launch: { page: "p1" }, boards: { "Home.dc.html": { x: 0, y: 0, w: 400, h: 300, page: "p1", title: MARK } }, order: ["Home.dc.html"], notes: {}, noteOrder: [] } },
      whiteboard: { "whiteboard.json": { v: 1, pages: [{ id: "p1", name: MARK }], items: { s1: { id: "s1", kind: "sticky", text: MARK, x: 0, y: 0, w: 100, h: 100 } }, order: ["s1"] } },
      slides: { "project/deck.json": { v: 1, size: "16:9", slides: [{ id: "s1", file: "one.html", notes: MARK }] }, "project/one.html": `<html><body class="slide"><h1>${MARK}</h1></body></html>` },
      sheet: { "project/sheets/s1.json": { cells: { A1: { v: MARK }, A2: { v: `${MARK} row` } } } },
      data: { "project/files/index.html": `<html><body><h1>${MARK}</h1></body></html>` },
      "design-system": { "project/README.md": `# ${MARK}\n`, "project/tokens.json": { color: { brand: { $value: "#a11ce5", $type: "color", $description: MARK } } } },
    }[kind]);
    if (["doc", "design"].includes(kind)) good(await ann.call("PUT", `/api/artifacts/${id}/files/assets/${HEX}.png`, marked(), h), "picture");
    good(await ann.call("POST", `/api/artifacts/${id}/comments`, { text: `${MARK} said`, anchor: { x: 1, y: 1 } }, h), "comment");
    return id;
  };
  // fn(host, when): her render open there, never opened there, and asked for by her at the same moment.
  const everyWay = async (id, fn) => {
    const open = host();
    assert.ok(holds((await ann.call("GET", `/api/artifacts/${id}`, null, open)).all) && (await ann.call("GET", `/api/artifacts/${id}/files`, null, open)).status === 200);
    await fn(open, "open");
    await fn(host(), "not open");
    const both = host(), more = Array.from({ length: 8 }, () => ann.call("GET", `/api/artifacts/${id}/files`, null, both));
    await fn(both, "at once");
    for (const r of await Promise.all(more)) assert.equal(r.status, 200);
    apart();
  };
  // Hers open on one instance, where bob's will be too.
  const beside = async (kind) => { const h = host(), id = await hers(kind, h); good(await ann.call("GET", `/api/artifacts/${id}/files`, null, h)); assert.ok(fs.existsSync(here(h, "ann", id, "artifact.json"))); return { h, id }; };
  return { ...w, host, first, ann, bob, pass, make, put, hers, everyWay, beside, apart, safe };
}
const here = (h, who, id, ...rel) => path.join(h.people.get(who).dataDir, "artifacts", id, ...rel);

// ---------- her render by its id

test("to read, change, copy or delete a render of hers by its id, with every request there is", async (t) => {
  const get = ["", "/files", "/files?kept=1", "/versions", "/versions/v1", "/versions/v1/canvas", "/agent", "/agent/changes/c1", "/comments", "/storage", "/activity", "/system", "/timer", "/tweaks", "/thumbs", "/canvas", "/canvas/backgrounds", "/board", "/deck",
    "/doc", "/doc/tabs/t1", "/doc/versions", "/doc/versions/v1", "/doc/suggestions", "/doc/assets", "/doc/export?format=html", "/doc/export?format=docx", "/sheet", "/sheet/info", "/sheet/versions", "/sheet/history?sheet=s1&cell=A1", "/sheet/export?format=csv", "/dash", "/dash/versions", "/dash/report", "/dash/report?wait=1", "/dash/source/x",
    "/ds", "/ds/summary", "/ds/tokens.css", "/ds/versions", "/ds/export?format=zip", "/export?format=html", "/export?format=source", "/files/doc/t1.md", "/files/comments.json", "/files/artifact.json", "/runtime", "/code"];
  const post = [["POST", "/turn-into", { to: "slides" }], ["POST", "/turn-into", { to: "doc", pictures: [{ code: "x", svg: "<svg></svg>", w: 1, h: 1 }] }], ["POST", "/duplicate", {}], ["POST", "/opened", {}], ["POST", "/comments", { text: "hi", anchor: { x: 1, y: 1 } }], ["PATCH", "", { title: "Mine" }], ["PATCH", "", { pinned: true }],
    ["POST", "/agent/changes/c1/undo", {}], ["POST", "/versions/v1/restore", {}], ["POST", "/files?restore=1-deleted-aaaaaa", {}], ["PUT", "/files/doc/t1.md", Buffer.from("bob's")], ["DELETE", "/files/doc/t1.md"], ["PUT", "/doc/tabs/t1", { markdown: "bob's" }], ["POST", "/doc/export?format=html", { pictures: [] }], ["POST", "/board/ops", { ops: [] }], ["POST", "/canvas/ops", { ops: [] }], ["POST", "/export", { format: "html" }], ["DELETE", ""]];
  const w = world(t);
  for (const kind of KINDS) {
    const id = await w.hers(kind), was = JSON.stringify(w.row(id).content), bare = (r) => r.text.replaceAll(id, "ID").replaceAll("nobodyhasthis", "ID");
    await w.everyWay(id, async (h, when) => {
      for (const [m, u, body] of [...get.map((g) => ["GET", g]), ...post]) {
        const r = await w.bob.call(m, `/api/artifacts/${id}${u}`, body, h);
        w.safe(r, 404, `${when} ${kind} ${m} ${u}`);
        assert.equal(bare(r), bare(await w.bob.call(m, `/api/artifacts/nobodyhasthis${u}`, body, h)), `${kind} ${m} ${u} tells an id of hers from one nobody has`);
      }
      for (const u of ["", "/", "?version=v1", "/picture.jpg", "/files/doc/t1.md", `/files/assets/${HEX}.png`, `/v/v1/files/assets/${HEX}.png`, `/_blob/${HEX}`, "/run/"]) for (const [who, want] of [[w.bob.ctx, 404], [w.pass, 404], [NOBODY, 401]]) for (const m of ["GET", "HEAD"])
        w.safe(await ask(h, who, m, `/a/${id}${u}`), want, `${when} ${m} /a/${kind}${u}`);
    });
    assert.equal(JSON.stringify(w.row(id).content), was, "and it is as it was");
    assert.equal(w.row(id).deleted_at, null);
    assert.deepEqual(w.row(id).activity, {});
  }
  assert.deepEqual(w.db.rows.filter((r) => r.owner_id === "bob"), []);
});

test("to find her renders in a list, a search, the open comments or the trash, also while she searches for the same words", async (t) => {
  const w = world(t), ids = [];
  for (const k of ["doc", "sheet", "design"]) ids.push(await w.hers(k));
  const own = await w.make(w.bob, "doc", "Bob's own");
  await w.everyWay(ids[0], async (h, when) => {
    const urls = ["/api/artifacts", `/api/search?q=${MARK}`, `/api/search?q=${MARK}&type=doc&limit=200`, "/api/search?q=words", "/api/comments", "/api/comments?status=all", ...ids.map((id) => `/api/comments?id=${id}&status=all`), `/api/comments?id=..%2f..%2fann%2fartifacts%2f${ids[0]}`, "/api/search?q=%25", "/api/info", "/api/events", "/api/canvases", "/api/trash", "/api/defaults"];
    const all = await Promise.all(urls.flatMap((u) => [w.bob.call("GET", u, null, h), w.ann.call("GET", u, null, h)]));
    urls.forEach((u, i) => {
      if (!u.includes(`q=${MARK}`)) return w.safe(all[2 * i], null, `${when} ${u}`);
      assert.equal(all[2 * i].json.total, 0, u);
      assert.ok(all[2 * i + 1].json.total > 0, "she finds it");
    });
    assert.deepEqual(good(all[0]).map((x) => x.id), [own]);
    for (const id of ids) for (const go of ["purge", "restore", "remove"]) await assert.rejects(h[go](w.bob.ctx.supabase, w.bob.ctx.user, id), /no artifact/);
  });
  good(await w.ann.call("DELETE", `/api/artifacts/${ids[0]}`));
  assert.deepEqual(await w.first.trashed(w.bob.ctx.supabase, w.bob.ctx.user), []);
  await assert.rejects(w.first.restore(w.bob.ctx.supabase, w.bob.ctx.user, ids[0]), /no artifact/);
  await assert.rejects(w.first.purge(w.bob.ctx.supabase, w.bob.ctx.user, ids[0], { trashedOnly: true }), /no artifact/);
  assert.ok(w.row(ids[0]) && [...w.db.files.keys()].some((f) => f.startsWith(`ann/${ids[0]}/`)));
});

// ---------- what new designs start on

// ---------- a render of his that names hers

test("to see her design system, sheet or pictures through a render of his own that names them", async (t) => {
  const w = world(t), sys = await w.hers("design-system"), sheet = await w.hers("sheet"), from = await w.hers("design"), doc = await w.hers("doc"), mine = {};
  for (const k of KINDS) mine[k] = await w.make(w.bob, k, "Mine");
  for (const k of ["design", "slides"]) w.safe(await w.bob.call("PATCH", `/api/artifacts/${mine[k]}`, { designSystem: sys }), 400, `PATCH ${k}`);
  const meta = { "artifact.json": { id: doc, designSystem: sys, title: "x", owner_id: "ann", origin: { duplicatedFrom: from, title: "" }, basedOn: { id: from } } };
  const board = `<html><head><link rel="stylesheet" href="/api/artifacts/${sys}/ds/tokens.css"></head><body><h1>Mine</h1><img src="/_blob/${HEX}"><img src="../assets/${HEX}.png"><img src="/a/${from}/files/assets/${HEX}.png"><iframe src="/a/${from}/files/project/Home.dc.html"></iframe></body></html>`;
  const pic = (id, src, x) => ({ id, kind: "image", src, x, y: 0, w: 50, h: 50 });
  await w.put(w.bob, mine.design, { ...meta, "project/Home.dc.html": board, "project/canvas.json": { title: "m", v: 1, pages: [{ id: "p1", name: "P" }], launch: { page: "p1" }, boards: { "Home.dc.html": { x: 0, y: 0, w: 400, h: 300, page: "p1" } }, order: ["Home.dc.html"], notes: { n1: { ...pic("n1", `assets/${HEX}.png`, 0), page: "p1" } }, noteOrder: ["n1"] } });
  await w.put(w.bob, mine.slides, { ...meta, "project/deck.json": { v: 1, size: "16:9", slides: [{ id: "s1", file: "one.html" }] }, "project/one.html": board });
  await w.put(w.bob, mine.doc, { ...meta, "doc/t1.md": `# Mine\n\n![p](assets/${HEX}.png)\n\n![q](/a/${doc}/files/assets/${HEX}.png)\n\n![r](/_blob/${HEX})\n\n![s](assets/..)\n\n![t](../../../ann/artifacts/${doc}/assets/${HEX}.png)\n` });
  await w.put(w.bob, mine.whiteboard, { ...meta, "whiteboard.json": { v: 1, pages: [{ id: "p1", name: "P" }], items: { i1: pic("i1", `assets/${HEX}.png`, 0), i2: pic("i2", `/a/${from}/files/assets/${HEX}.png`, 80), i3: pic("i3", `/_blob/${HEX}`, 160) }, order: ["i1", "i2", "i3"] } });
  await w.put(w.bob, mine.sheet, { ...meta, "project/sheets/s1.json": { cells: { A1: { v: "n" }, A2: { v: 1 }, B1: { v: "m" }, B2: { f: `=IMPORTRANGE("${sheet}","A1")` } } } });
  await w.put(w.bob, mine.data, { ...meta, "project/dash/look.json": { system: { designSystem: sys } }, "project/datasets/x.json": { id: "x", source: { kind: "sheet", artifact: sheet } }, "project/datasets/y.json": { id: "y", source: { kind: "sheet", artifact: `../../ann/artifacts/${sheet}` } }, "project/files/index.html": board });
  const more = { slides: ["/deck"], doc: ["/doc/export?format=html", "/doc/export?format=docx", "/doc/assets"], data: ["/dash", "/dash/source/x", "/dash/source/y", "/dash/source/x?format=csv"], sheet: ["/sheet"], "design-system": ["/ds"], design: ["/canvas/backgrounds"], whiteboard: ["/board"] };
  await w.everyWay(sys, async (h, when) => {
    if (when === "open") for (const id of [sheet, from, doc]) good(await w.ann.call("GET", `/api/artifacts/${id}/files`, null, h));
    let made = 0;
    for (const [k, id] of Object.entries(mine)) {
      for (const s of ["", "/system", "/thumbs", "/export?format=html", "/export?format=source", "/storage", "/files", "/comments", ...more[k]]) w.safe(await w.bob.call("GET", `/api/artifacts/${id}${s}`, null, h), null, `${when} ${k}${s}`);
      for (const u of ["", `/files/assets/${HEX}.png`, `/_blob/${HEX}`, `/v/v1/files/assets/${HEX}.png`]) for (const who of [w.bob.ctx, w.pass]) w.safe(await ask(h, who, "GET", `/a/${id}${u}`), u ? [400, 404] : 200, `${when} /a/${k}${u}`);
      for (const [u, body] of [["/duplicate", {}], ...["doc", "slides", "design", "data"].map((to) => ["/turn-into", { to }])]) {
        const r = await w.bob.call("POST", `/api/artifacts/${id}${u}`, body, h);
        w.safe(r, null, `${when} ${k}${u} ${body.to || ""}`);
        if (r.status !== 201) continue;
        made++;
        assert.equal(w.row(r.json.id).owner_id, "bob");
        for (const s of ["", "/files", "/system"]) w.safe(await w.bob.call("GET", `/api/artifacts/${r.json.id}${s}`, null, h), null, `${when} made from ${k}${s}`);
      }
    }
    assert.ok(made >= 10, `copies were made: ${made}`);
    w.safe(await w.bob.call("POST", `/api/artifacts/${mine.data}/dash/source/x`, { source: { kind: "sheet", artifact: sheet } }, h), null, "a source tried before it is saved");
    for (const who of [w.bob.ctx, w.pass]) w.safe(await ask(h, who, "GET", `/_blob/${HEX}`), 404, "/_blob/");
  });
});

// ---------- both at once

test("to be handed the copy she is making at that moment, on one instance", async (t) => {
  const w = world(t), h = w.host(), A = await w.hers("doc", h), D = await w.hers("design", h), B = await w.make(w.bob, "doc", "Bob's doc", h);
  await w.put(w.bob, B, { "doc/t1.md": "# Bob\n\nBOBWORDS\n" });
  const count = (who) => w.db.rows.filter((r) => r.owner_id === who).length, had = { ann: count("ann"), bob: count("bob") };
  let k = 0;
  w.db.H.wait = async (i) => { if (["insert", "upload"].includes(i.op)) await new Promise((r) => setTimeout(r, (k++ * 5) % 13)); };
  for (let round = 0; round < 3; round++) {
    const jobs = [[w.ann, A, "/duplicate"], [w.bob, B, "/duplicate"], [w.bob, A, "/duplicate"], [w.ann, A, "/turn-into"], [w.bob, B, "/turn-into"], [w.bob, A, "/turn-into"], [w.ann, D, "/duplicate"], [w.bob, D, "/duplicate"]];
    const out = await Promise.all(jobs.map(([p, id, u]) => p.call("POST", `/api/artifacts/${id}${u}`, { to: "slides" }, h)));
    out.forEach((r, i) => {
      const [p, id, u] = jobs[i], me = p.ctx.user.id, own = w.row(id).owner_id === me;
      if (p === w.bob) w.safe(r, null, u);
      assert.equal(r.status, own ? 201 : 404, `${me} ${u}`);
      if (!own) return;
      assert.equal(w.row(r.json.id).owner_id, me);
      assert.equal(JSON.stringify(w.row(r.json.id)).includes("BOBWORDS"), me === "bob");
    });
  }
  assert.deepEqual({ ann: count("ann"), bob: count("bob") }, { ann: had.ann + 9, bob: had.bob + 6 });
  w.apart();
});

// ---------- pictures sent along

const CODE = "flowchart LR\n  A[Start] --> B[End]", ART = `# Plan\n\n\`\`\`mermaid\n${CODE}\n\`\`\`\n\n\`\`\`chart\ntype: bar\ntitle: Sales\n\nQ, Sales\nQ1, 3\n\`\`\`\n`;
const svg = (words) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><text x="10" y="20">${words}</text></svg>`;

// ---------- a file brought in

const PPTX = fs.readFileSync(path.join(ROOT, "test", "fixtures", "every-kind.pptx"));
const deckFile = (more = [], change = (f) => f) => zip([...openZip(PPTX).map((f) => change({ name: f.name, data: f.data ?? f.read() })), ...more]);
const designFile = (more, manifest = {}) => zip([{ name: "openrender.json", data: Buffer.from(JSON.stringify({ openrender: 1, type: "design", title: "Brought", ...manifest })) }, { name: "project/canvas.json", data: Buffer.from(JSON.stringify({ pages: [{ id: "p1", name: "P" }], boards: { "Home.dc.html": { x: 0, y: 0, w: 400, h: 300, page: "p1" } } })) }, { name: "project/Home.dc.html", data: Buffer.from(`<html><body><img src="/_blob/${HEX}"><img src="../assets/${HEX}.png"></body></html>`) }, ...more]);

test("to have his imported file land with her, or hers with him, or leave something behind when it fails", async (t) => {
  const w = world(t), h = w.host(), into = (p, file, buf) => p.call("POST", `/api/artifacts/import?file=${file}`, buf, h);
  const bad = deckFile([], (f) => (f.name === "ppt/presentation.xml" ? { ...f, data: Buffer.from("<p:presentation><broken") } : f));
  const all = await Promise.all([into(w.ann, `${MARK}.pptx`, PPTX), into(w.bob, "bob.pptx", PPTX), into(w.ann, "x.zip", designFile([{ name: "project/Two.dc.html", data: Buffer.from(`<h1>${MARK}</h1>`) }], { title: MARK })), into(w.bob, "y.zip", designFile([])), into(w.bob, "bad.pptx", bad)]);
  assert.deepEqual(all.map((r) => r.status < 300), [true, true, true, true, false]);
  all.slice(0, 4).forEach((r, i) => assert.equal(w.row(r.json.id).owner_id, i % 2 ? "bob" : "ann"));
  for (const i of [1, 3, 4]) w.safe(all[i], null, "bob's import");
  w.apart("imports at once");
  // The bucket or the database fails him half way, while she brings one in too.
  const his = () => [w.db.rows.filter((r) => r.owner_id === "bob").length, [...w.db.files.keys()].filter((f) => f.startsWith("bob/")).length];
  for (const [op, at] of [["upload", 2], ["insert", 1]]) {
    const had = his();
    let n = 0;
    w.db.H.before = (i) => (i.op === op && (op === "upload" ? i.p.startsWith("bob/") : i.owner === "bob") && ++n >= at ? "disk on fire" : null);
    const [mine, her] = await Promise.all([into(w.bob, "z.pptx", PPTX), into(w.ann, "w.pptx", PPTX)]);
    w.db.H.before = null;
    assert.ok(mine.status >= 500, `${op}: ${mine.status}`);
    assert.equal(w.row(good(her).id).owner_id, "ann");
    assert.deepEqual(his(), had, `${op}: nothing of it left`);
  }
});

test("to write into her folder, or take her pictures and design system, with the names inside a file he brings in", async (t) => {
  const w = world(t), h = w.host(), id = await w.hers("design", h), sys = await w.hers("design-system", h), doc = await w.hers("doc", h);
  for (const x of [id, sys, doc]) good(await w.ann.call("GET", `/api/artifacts/${x}/files`, null, h));
  const now = () => JSON.stringify([walk(h.people.get("ann").dataDir), w.db.rows.filter((r) => r.owner_id === "ann"), [...w.db.files].filter(([k]) => k.startsWith("ann/")).map(([k, v]) => k + v.length)]), was = now();
  const bring = (file, buf) => w.bob.call("POST", `/api/artifacts/import?${file}`, buf, h);
  for (const name of [`../../ann/artifacts/${id}/project/Home.dc.html`, `project/../../../../ann/artifacts/${id}/project/Home.dc.html`, `assets/../../../../ann/artifacts/${id}/assets/${HEX}.png`, `/ann/artifacts/${id}/x`, `ann/${id}/assets/${HEX}.png`, `assets\\..\\..\\${id}`, `assets/%2e%2e/%2e%2e/%2e%2e/ann/${id}/x.png`, ".versions/index.json", "artifact.json", "project/artifact.json"])
    for (const r of [await bring("file=a.zip", designFile([{ name, data: Buffer.from("PLANTED") }])), await bring("file=a.pptx", deckFile([{ name, data: Buffer.from("PLANTED") }]))]) w.safe(r, null, name);
  w.safe(await bring("file=a.pptx", deckFile([], (f) => (/slides\/_rels\/.*\.rels$/.test(f.name) ? { ...f, data: Buffer.from(String(f.data).replace(/Target="\.\.\/media\/[^"]*"/g, `Target="../../../../../ann/artifacts/${doc}/assets/${HEX}.png"`)) } : f))), null, "pictures elsewhere");
  for (const s of [{ id: sys, title: "x" }, { id: `../../ann/artifacts/${sys}` }]) {
    const r = await bring("file=b.zip", designFile([], { designSystem: s }));
    w.safe(r, 201, "her design system named");
    assert.ok(!r.json.designSystem);
    for (const u of ["", "/system", "/export?format=html", "/export?format=source", "/files"]) w.safe(await w.bob.call("GET", `/api/artifacts/${r.json.id}${u}`, null, h), null, u);
    w.safe(await w.bob.call("GET", `/a/${r.json.id}/files/assets/${HEX}.png`, null, h), 404, "her picture");
  }
  for (const q of [`file=..%2f..%2fann%2f${id}.pptx`, `title=${"x".repeat(900)}`]) w.safe(await bring(q, PPTX), 201, q);
  assert.equal(now(), was, "hers is as it was");
  assert.ok(![...w.db.files.keys()].some((k) => k.startsWith("bob/") && /\.\.|ann\/artifacts/.test(k)));
  w.apart();
});

// ---------- the page's title

test("to learn her title from a page, an error or a redirect, or break a page with one", async (t) => {
  const w = world(t);
  for (const title of [`${MARK}</title><script>alert(1)</script>`, `${MARK} $& $\` $' $1`, `${MARK}\r\nSet-Cookie: a=b\n`, `${MARK} ${"x".repeat(180)}`]) {
    const id = await w.make(w.ann, "doc", title);
    await w.everyWay(id, async (h, when) => {
      for (const who of [w.bob.ctx, NOBODY]) for (const m of ["GET", "HEAD", "POST", "PUT", "OPTIONS"]) for (const u of [`/a/${id}`, `/a/${id}/`, `/a/${id}?version=1`, `/a/${id}/picture.jpg`, `/a/${id}//`, `/a/${id}/run/`, `/api/artifacts/${id}`, `/api/artifacts/${id}/export?format=html`]) {
        const r = await ask(h, who, m, u, m === "POST" || m === "PUT" ? {} : null, { "sec-fetch-dest": "document", accept: "text/html" });
        w.safe(r, who === NOBODY ? 401 : 404, `${when} ${m} ${u}`);
        assert.ok(!r.headers.location && !r.headers["set-cookie"]);
      }
      const page = await w.ann.call("GET", `/a/${id}`, null, h);
      assert.equal((page.text.match(/<title>/g) || []).length, 1);
      assert.doesNotMatch(page.text, /<script>alert/);
      assert.ok(!JSON.stringify(page.headers).includes(MARK));
    });
  }
  // Straight into the column, with what the app itself would not let in.
  const own = await w.make(w.bob, "doc", "x");
  await w.bob.ctx.supabase.from("renders").update({ title: `"><img src=x onerror=alert(1)>\n\u2028${"<".repeat(200)}` }).eq("id", own).select("rev");
  const r = await w.bob.call("GET", `/a/${own}`);
  assert.equal(r.status, 200);
  assert.doesNotMatch(r.text, /<img src=x/);
});

// ---------- ids and paths

test("to get out of his own folder with the shape of an id or a path: case, dots, encoded and odd slashes", async (t) => {
  const w = world(t), h = w.host(), id = await w.hers("doc"), own = await w.make(w.bob, "doc", "Mine", h), ds = await w.make(w.bob, "design-system", "Mine", h), dash = await w.make(w.bob, "data", "Mine", h);
  good(await w.ann.call("GET", `/api/artifacts/${id}/files`, null, h));
  const swap = [...id].map((c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase())).join(""), stay = JSON.stringify(w.row(id));
  for (const x of [swap, `${id}.`, `${id}%20`, `%20${id}`, `${id}%00`, `.%2f${id}`, `..%2fann%2fartifacts%2f${id}`, `..%2f..%2fann%2fartifacts%2f${id}`, `${own}%2f..%2f${id}`, `${own}/../${id}`, `${id}%2f`, `..%5c..%5cann%5cartifacts%5c${id}`, `．．／${id}`, `${id}%252f`, `ann%2f${id}`, `ann:${id}`, `${id}\u200b`, "__proto__", "constructor"])
    for (const [m, u, body] of [["GET", `/api/artifacts/${x}`], ["GET", `/api/artifacts/${x}/doc/tabs/t1`], ["GET", `/a/${x}`], ["GET", `/a/${x}/files/doc/t1.md`], ["POST", `/api/artifacts/${x}/duplicate`, {}], ["DELETE", `/api/artifacts/${x}`], ["GET", `/api/comments?id=${x}`]]) w.safe(await w.bob.call(m, u, body, h), u.includes("comments") ? null : [400, 404], `${m} ${u}`);
  const up = ["../", "..%2f", "..%5c", "%252e%252e%252f", "．．／", ".%2f..%2f", "..;/", "..%00/"].flatMap((d) => [2, 3, 4, 5].map((n) => d.repeat(n) + `ann%2fartifacts%2f${id}%2fdoc%2ft1.md`));
  for (const p of up) {
    for (const [m, u, body] of [["GET", `/a/${own}/files/${p}`], ["GET", `/a/${own}/files/doc/${p}`], ["GET", `/a/${own}/v/v1/files/${p}`], ["GET", `/a/${own}/_blob/${p}`], ["GET", `/api/artifacts/${own}/files/${p}`], ["PUT", `/api/artifacts/${own}/files/${p}`, Buffer.from("PLANTED")], ["DELETE", `/api/artifacts/${own}/files/${p}`], ["GET", `/api/artifacts/${own}/doc/tabs/${p}`], ["GET", `/api/artifacts/${own}/doc/versions/${p}`], ["GET", `/api/artifacts/${own}/agent/changes/${p}`], ["POST", `/api/artifacts/${own}/files?restore=${p}`, {}], ["GET", `/api/artifacts/${ds}/ds/file?path=${p}`], ["GET", `/api/artifacts/${dash}/dash/source/x?from=${p}`]]) w.safe(await w.bob.call(m, u, body, h), null, `${m} ${u}`);
    for (const who of [w.bob.ctx, NOBODY]) for (const u of [`/viewer/${p}`, `/viewer/..%2f..%2f${p}`, `/thumbs/${p}`, `/_blob/${p}`]) w.safe(await ask(h, who, "GET", u), null, u);
  }
  for (const u of ["/viewer/..%2fpackage.json", "/viewer/..%2f..%2f..%2f..%2fetc%2fpasswd", "/viewer/%2e%2e%2flib%2fhttp.mjs"]) assert.equal((await ask(h, NOBODY, "GET", u)).status, 403, u);
  assert.equal(JSON.stringify(w.row(id)), stay);
  assert.ok(!walk(h.people.get("ann").dataDir).some((f) => fs.readFileSync(f).includes("PLANTED")));
  w.apart();
});

test("to fetch her board pictures by their names", async (t) => {
  const w = world(t), id = await w.hers("design"), name = `${"c".repeat(16)}-400x300.jpg`;
  w.db.files.set(`ann/.thumbs/${name}`, marked());
  await w.everyWay(id, async (h, when) => {
    if (when !== "open") return;
    assert.ok(holds((await w.ann.call("GET", `/thumbs/${name}`, null, h)).all), "she has it");
    for (const [who, want] of [[w.bob.ctx, 404], [NOBODY, 401]]) for (const u of [`/thumbs/${name}`, `/thumbs/..%2fann%2f.thumbs%2f${name}`]) w.safe(await ask(h, who, "GET", u), want, u);
  });
});

// ---------- gone

// One call of hers that waits at `at` until what is done meanwhile is over.
async function held(w, at, call, meanwhile) {
  let go, there;
  const gate = new Promise((r) => { go = r; }), reached = new Promise((r) => { there = r; });
  let once = true;
  w.db.H.wait = async (i) => { if (once && at(i)) { once = false; there(); await gate; } };
  const late = call();
  await reached;
  await meanwhile();
  go();
  return late;
}

test("to see what she deleted, or have it come back, while a save of it is still on its way", async (t) => {
  const w = world(t), h = w.host(), id = await w.hers("doc", h), sys = await w.hers("design-system", h), two = w.host();
  const tab = good(await w.ann.call("GET", `/api/artifacts/${id}/doc/tabs/t1`, null, h));
  const late = await held(w, (i) => i.op === "update" && i.values?.content, () => w.ann.call("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: `${MARK} late`, base: tab.hash }, h),
    async () => { for (const x of [id, sys]) await two.purge(w.ann.ctx.supabase, w.ann.ctx.user, x); });
  assert.equal(late.status, 404);
  assert.equal(w.row(id), undefined);
  for (const x of [h, two, w.host()]) for (const p of [w.ann, w.bob]) {
    for (const u of [`/api/artifacts/${id}`, `/a/${id}`, `/a/${id}/files/assets/${HEX}.png`]) w.safe(await p.call("GET", u, null, x), 404, u);
  }
  w.apart();
});

test("to get her copy from an instance her account was just deleted on, with requests of both under way", async (t) => {
  const w = world(t), h = w.host(), id = await w.hers("doc", h), own = await w.make(w.bob, "doc", "Bob's", h);
  good(await w.ann.call("GET", `/api/artifacts/${id}/files`, null, h));
  let n = 0;
  w.db.H.wait = () => new Promise((r) => setTimeout(r, n++ % 4));
  const flying = [...Array.from({ length: 6 }, () => w.ann.call("GET", `/api/artifacts/${id}/files`, null, h)), ...Array.from({ length: 6 }, () => w.bob.call("POST", `/api/artifacts/${own}/duplicate`, {}, h))];
  for (const r of w.db.rows.filter((x) => x.owner_id === "ann")) w.db.rows.splice(w.db.rows.indexOf(r), 1);
  for (const f of [...w.db.files.keys()]) if (f.startsWith("ann/")) w.db.files.delete(f);
  await h.forget("ann");
  for (const r of (await Promise.all(flying)).slice(6)) { w.safe(r, 201, "bob's copy"); assert.equal(w.row(r.json.id).owner_id, "bob"); }
  for (const p of [w.ann, w.bob]) for (const u of [`/api/artifacts/${id}`, `/a/${id}/files/doc/t1.md`, `/_blob/${HEX}`]) w.safe(await p.call("GET", u, null, h), u.startsWith("/_blob/") ? null : 404, u);
  assert.deepEqual([...w.db.files.keys()].filter((f) => f.startsWith("ann/")), []);
  w.apart();
});

// ---------- his own row, written by hand: what the app keeps for itself in a render's folder names files by path

const UP = (n, rest) => "../".repeat(n) + rest;
const V = (id, ago = 9e6) => { const at = new Date(Date.now() - ago).toISOString(), by = { name: "x", kind: "person" }; return { id, at, startedAt: at, author: by, authors: [by] }; };
const canvasOf = (f) => ({ "project/canvas.json": { title: "m", v: 1, pages: [{ id: "p1", name: "P" }], launch: { page: "p1" }, boards: { [f]: { x: 0, y: 0, w: 400, h: 300, page: "p1" } }, order: [f], notes: {}, noteOrder: [] } });

test("to read her file from the bucket through the file pass: a picture of his row whose place climbs into her folder", async (t) => {
  const w = world(t), id = await w.hers("design"), own = await w.make(w.bob, "design", "Mine"), to = `ann/${id}/assets/${HEX}.png`;
  assert.ok(w.db.files.has(to));
  // As supabase-js asks: the name goes into an address, where %2e%2e, or a dot, a tab and a dot, are "..". It only checks
  // that the address stays in the bucket.
  const asFetched = (client) => ({ ...client, storage: { from: (b) => { const s = client.storage.from(b); return { ...s, download: (p) => s.download(decodeURIComponent(new URL(`https://x.invalid/object/render-assets/${p}`).pathname).slice("/object/render-assets/".length)) }; } } });
  const keys = [`../../${to}`, `%2e%2e/%2e%2e/${to}`, `.%2E/%2e./${to}`, `.\t./.\t./${to}`];
  await w.put(w.bob, own, {}, Object.fromEntries(keys.map((key, i) => [`assets/p${i}.png`, { size: 9, hash: "0".repeat(64), key }])));
  for (const [as, who] of [["session", w.bob.ctx], ["file pass", w.pass]]) for (const i of keys.keys()) w.safe(await ask(w.host(), { ...who, supabase: asFetched(who.supabase) }, "GET", `/a/${own}/files/assets/p${i}.png`), 404, `${as}, ${JSON.stringify(keys[i])}`);
});

test("to read her file from the bucket with a picture of his whose own name is her file's, in the codes of an address", async (t) => {
  const w = world(t), id = await w.hers("design"), own = await w.make(w.bob, "design", "Mine"), to = `ann/${id}/assets/${HEX}.png`;
  const asFetched = (client) => ({ ...client, storage: { from: (b) => { const s = client.storage.from(b); return { ...s, download: (p) => s.download(decodeURIComponent(new URL(`https://x.invalid/object/render-assets/${p}`).pathname).slice("/object/render-assets/".length)) }; } } });
  const names = [`%2e%2e/%2e%2e/${to}`, `.%2E/%2e./${to}`, `.\t./.\t./${to}`];
  await w.put(w.bob, own, {}, Object.fromEntries(names.map((n) => [n, { size: 9, hash: "0".repeat(64) }])));
  for (const who of [w.bob.ctx, w.pass]) for (const n of names) w.safe(await ask(w.host(), { ...who, supabase: asFetched(who.supabase) }, "GET", `/a/${own}/files/${n.split("/").map(encodeURIComponent).join("/")}`), null, n);
});

test("to read her design with a version of his that keeps its files in her folder", async (t) => {
  const w = world(t), { h, id } = await w.beside("design"), own = await w.make(w.bob, "design", "Mine", h);
  await w.put(w.bob, own, { ".versions/index.json": [V("v1"), V("v2")], ".versions/v/v1.json": { files: { "project/canvas.json": UP(5, `ann/artifacts/${id}/project/canvas.json`) } }, ".versions/v/v2.json": { files: {} } });
  w.safe(await w.bob.call("GET", `/api/artifacts/${own}/versions/v1`, null, h), null, "GET /versions/v1");
});

for (const kind of ["design", "design-system"]) for (const what of ["hers", "the server's"]) test(`to copy a file of ${what} into his ${kind} by restoring such a version`, async (t) => {
  const w = world(t), { h, id } = await w.beside("doc"), own = await w.make(w.bob, kind, "Mine", h), secret = path.join(w.tmpRoot, "environ"), hist = kind === "design" ? ".versions" : ".ds-history";
  fs.writeFileSync(secret, `SERVICE_KEY=${MARK}`);
  const at = what === "hers" ? UP(5, `ann/artifacts/${id}/doc/t1.md`) : path.relative(here(h, "bob", own, hist, "blobs"), secret).split(path.sep).join("/");
  await w.put(w.bob, own, kind === "design" ? { ".versions/index.json": [V("v1"), V("v2")], ".versions/v/v1.json": { files: { "project/a.txt": at } }, ".versions/v/v2.json": { files: {} } } : { ".ds-history/index.json": [V("v1"), V("v2")], ".ds-history/v1.json": { "README.md": { blob: at, size: 1 } } });
  w.safe(await w.bob.call("POST", `/api/artifacts/${own}/versions/v1/restore`, {}, h), null, "restore");
  w.apart(`the restored ${kind}`);
});

for (const [kind, hist, n] of [["doc", "doc/.history", 5], ["sheet", ".sheet-history", 4]]) test(`to read her ${kind} with a version of his whose name is a place in her folder`, async (t) => {
  const w = world(t), { h, id } = await w.beside(kind), own = await w.make(w.bob, kind, "Mine", h), book = { sheets: [{ id: "s1", name: "S" }] };
  await w.put(w.ann, id, { [`${hist}/index.json`]: [V("va"), V("vb")], [`${hist}/va.json`]: kind === "doc" ? { tabs: [{ id: "t1", title: "T" }], md: { t1: MARK } } : { book, sheets: { s1: { cells: { A1: { v: MARK } } } } } });
  good(await w.ann.call("GET", `/api/artifacts/${id}/versions/va`, null, h));
  const name = UP(n, `ann/artifacts/${id}/${hist}/va`);
  await w.put(w.bob, own, { [`${hist}/index.json`]: [V(name), V("v2"), V("v3")], [`${hist}/v2.json`]: kind === "doc" ? { tabs: [], md: {} } : { book, sheets: {} } });
  for (const u of ["/versions/v2", `/versions/${encodeURIComponent(name)}`, ...(kind === "sheet" ? ["/sheet/history?sheet=s1&cell=A1"] : [])]) w.safe(await w.bob.call("GET", `/api/artifacts/${own}${u}`, null, h), null, `GET ${u.slice(0, 40)}`);
});

test("to write his words into her render: his newest version is a place in her folder, and the app saves it there", async (t) => {
  const w = world(t), { h, id } = await w.beside("doc"), own = await w.make(w.bob, "doc", "Mine", h), was = JSON.stringify(w.row(id).content);
  await w.put(w.bob, own, { "doc/.history/index.json": [V(UP(5, `ann/artifacts/${id}/doc`), 1000)], "doc.json": { v: 1, title: "Mine", tabs: [{ id: "t1", title: "BOBWASHERE" }] } });
  const tab = good(await w.bob.call("GET", `/api/artifacts/${own}/doc/tabs/t1`, null, h));
  await w.bob.call("PUT", `/api/artifacts/${own}/doc/tabs/t1`, { markdown: "BOBWASHERE", base: tab.hash }, h);
  const seen = await w.ann.call("GET", `/api/artifacts/${id}/doc`, null, h), now = JSON.stringify(w.row(id).content);
  assert.ok(!now.includes("BOBWASHERE"), "bob's words are saved in her row");
  assert.ok(!seen.text.includes("BOBWASHERE"), "she is shown bob's words");
  assert.equal(now, was);
});

test("to delete a file of hers: his oldest version, which the app clears away, is a place in her folder", async (t) => {
  const w = world(t), { h, id } = await w.beside("design"), own = await w.make(w.bob, "doc", "Mine", h);
  await w.put(w.bob, own, { "doc/.history/index.json": [V(UP(5, `ann/artifacts/${id}/project/canvas`)), ...Array.from({ length: 500 }, (_, i) => V(`v${i}`))] });
  const tab = good(await w.bob.call("GET", `/api/artifacts/${own}/doc/tabs/t1`, null, h));
  good(await w.bob.call("PUT", `/api/artifacts/${own}/doc/tabs/t1`, { markdown: "more", base: tab.hash }, h));
  await w.ann.call("GET", `/api/artifacts/${id}`, null, h);
  assert.ok(w.row(id).content.files["project/canvas.json"], "her design's canvas is gone from her row");
});

test("to write into her render by restoring a version of his whose tabs, sheets or files are places in her folder", async (t) => {
  const w = world(t), { h, id } = await w.beside("doc"), sheet = await w.hers("sheet", h);
  good(await w.ann.call("GET", `/api/artifacts/${sheet}/files`, null, h));
  const was = walk(h.people.get("ann").dataDir).map((f) => [f, fs.readFileSync(f, "latin1")]), rows = JSON.stringify([w.row(id).content, w.row(sheet).content]);
  const old = [V("v1"), V("v2")], tab = UP(4, `ann/artifacts/${id}/doc/t1`), sid = UP(5, `ann/artifacts/${sheet}/project/sheets/s1`), file = UP(4, `ann/artifacts/${id}/doc/t1.md`);
  const his = {
    doc: { "doc/.history/index.json": old, "doc/.history/v1.json": { tabs: [{ id: tab, title: "T" }, { id: "t1", title: "U" }], md: { [tab]: "PLANTED", t1: "mine" } } },
    sheet: { ".sheet-history/index.json": old, ".sheet-history/v1.json": { book: { v: 1, sheets: [{ id: sid, name: "S" }, { id: "s1", name: "T" }] }, sheets: { [sid]: { cells: { A1: { v: "PLANTED" } } }, s1: { cells: {} } } } },
    "design-system": { ".ds-history/index.json": old, ".ds-history/v1.json": { [file]: "PLANTED", "README.md": "mine" } },
  };
  for (const [kind, files] of Object.entries(his)) {
    const own = await w.make(w.bob, kind, "Mine", h);
    await w.put(w.bob, own, files);
    w.safe(await w.bob.call("POST", `/api/artifacts/${own}/versions/v1/restore`, {}, h), null, kind);
  }
  for (const x of [id, sheet]) await w.ann.call("GET", `/api/artifacts/${x}/files`, null, h);
  assert.deepEqual(walk(h.people.get("ann").dataDir).map((f) => [f, fs.readFileSync(f, "latin1")]), was);
  assert.equal(JSON.stringify([w.row(id).content, w.row(sheet).content]), rows);
});

test("to follow a link out of his own folder, to her files or the server's", async (t) => {
  const w = world(t), { h, id } = await w.beside("design"), secret = path.join(w.tmpRoot, "environ"), hers = here(h, "ann", id, "project", "Home.dc.html");
  fs.writeFileSync(secret, `SERVICE_KEY=${MARK}`);
  const was = fs.readFileSync(hers, "utf8");
  for (const [name, to] of [["Home.dc.html", hers], ["key.dc.html", secret]]) {
    const own = await w.make(w.bob, "design", "Mine", h);
    await w.put(w.bob, own, { ...canvasOf(name), [`project/${name}`]: "<html><body>his</body></html>" });
    good(await w.bob.call("GET", `/api/artifacts/${own}/canvas`, null, h));
    // Nothing the app does makes a link; should one ever be there, it leads nowhere.
    const at = here(h, "bob", own, "project", name), all = here(h, "bob", own, "assets");
    fs.rmSync(at); fs.symlinkSync(to, at); fs.rmSync(all, { recursive: true, force: true }); fs.symlinkSync(path.dirname(to), all);
    for (const u of [`/a/${own}/files/project/${name}`, `/a/${own}/files/assets/${path.basename(to)}`, `/api/artifacts/${own}/canvas/backgrounds`, `/api/artifacts/${own}/export?format=html`, `/api/artifacts/${own}/export?format=source`, `/api/artifacts/${own}/files`]) w.safe(await w.bob.call("GET", u, null, h), null, u);
    await w.bob.call("POST", `/api/artifacts/${own}/canvas/ops`, { ops: [{ op: "board.html", file: name, html: "<html><body>PLANTED</body></html>" }] }, h);
    await w.bob.call("PUT", `/api/artifacts/${own}/files/assets/${path.basename(to)}`, Buffer.from("PLANTED"), h);
    for (const l of [at, all]) if (fs.lstatSync(l, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(l);      // or apart() below goes over them itself
    await w.bob.call("GET", `/api/artifacts/${own}/files`, null, h);
  }
  assert.equal(fs.readFileSync(hers, "utf8"), was);
  assert.equal(fs.readFileSync(secret, "utf8"), `SERVICE_KEY=${MARK}`);
  w.apart();
});

test("to write over or remove her artboard with an artboard of his whose name is its place", async (t) => {
  const w = world(t), { h, id } = await w.beside("design"), own = await w.make(w.bob, "design", "Mine", h), f = UP(4, `ann/artifacts/${id}/project/Home.dc.html`);
  for (const op of [{ op: "board.html", file: f, html: "PLANTED" }, { op: "board.remove", file: f }, { op: "page.remove", id: "p1", force: true }]) {
    await w.put(w.bob, own, canvasOf(f));
    w.safe(await w.bob.call("POST", `/api/artifacts/${own}/canvas/ops`, { ops: [{ op: "page.add", page: { id: "p2", name: "Q" } }, op] }, h), null, op.op);
    const board = here(h, "ann", id, "project", "Home.dc.html");
    assert.ok(fs.existsSync(board) && holds(fs.readFileSync(board, "utf8")), `${op.op} reached hers`);
  }
});

test("to read a colour of her artboard with an artboard of his whose name is its place", async (t) => {
  const w = world(t), { h, id } = await w.beside("design"), own = await w.make(w.bob, "design", "Mine", h);
  await w.put(w.bob, own, canvasOf(UP(4, `ann/artifacts/${id}/project/Home.dc.html`)));
  for (const u of ["/export?format=html", "/export?format=source", "/canvas/backgrounds"]) {
    const r = await w.bob.call("GET", `/api/artifacts/${own}${u}`, null, h);
    w.safe(r, null, u);
    assert.ok(!r.text.includes("a11ce5"), `${u} has the colour of her artboard: ${r.text.slice(0, 200)}`);
  }
});

test("to read her words by undoing an agent's change of his that names her file", async (t) => {
  const w = world(t), { h, id } = await w.beside("doc"), own = await w.make(w.bob, "doc", "Mine", h), sha = (s) => crypto.createHash("sha1").update(s).digest("hex");
  const rel = UP(3, `ann/artifacts/${id}/doc/t1.md`), was = "one\n\ntwo\n", now = "one\n\nthree\n", at = new Date().toISOString();
  for (const steps of [[{ [rel]: [sha(was), sha(now)] }], [{ [rel]: [null, sha(now)] }], [{ "doc/t1.md": [sha(was), UP(5, `ann/artifacts/${id}/doc/t1.md`)] }]]) {
    await w.put(w.bob, own, { ".agent-history/index.json": { v: 1, changes: [{ id: "c1", agent: { name: "A", kind: "agent" }, at, startedAt: at, writes: 1, places: [] }] }, ".agent-history/c1.json": { steps }, [`.agent-history/blobs/${sha(was)}`]: was, [`.agent-history/blobs/${sha(now)}`]: now });
    for (const [m, u, body] of [["GET", "/agent"], ["GET", "/agent/changes/c1"], ["POST", "/agent/changes/c1/undo", {}], ["POST", "/agent/changes/c1/undo", { overlaps: "keep" }], ["POST", "/agent/changes/c1/undo", { overlaps: "undo" }]]) w.safe(await w.bob.call(m, `/api/artifacts/${own}${u}`, body, h), null, `${m} ${u} ${JSON.stringify(body || "")}`);
  }
  assert.ok(holds(fs.readFileSync(here(h, "ann", id, "doc", "t1.md"), "utf8")), "hers is as it was");
  w.apart();
});

// With nothing but the app's own requests: a dashboard that reads, or saves, a row whose path climbs.
test("to read the .json files of her render as the saved rows of a dashboard of his", async (t) => {
  const w = world(t), { h, id } = await w.beside("design"), own = await w.make(w.bob, "data", "Mine", h), said = [];
  for (let n = 3; n <= 8; n++) for (const rest of [`ann/artifacts/${id}`, `ann/artifacts/${id}/comments`, `ann/artifacts/${id}/project`, `ann/artifacts/${id}/./project`, `ann/artifacts/${id}/project/./canvas`]) {
    const path = `data/${UP(n, rest)}`, saved = await w.bob.call("POST", `/api/artifacts/${own}/dash/write`, { writes: [{ op: "set", path: "datasets/y", data: { source: { kind: "store", path } } }] }, h);
    const r = await w.bob.call("GET", `/api/artifacts/${own}/dash/source/y`, null, h);
    if (saved.status < 300 && holds(r.all)) said.push(path);
  }
  assert.deepEqual(said, [], "paths that gave ann's words");
});

test("to write into her render as a saved row of a dashboard of his", async (t) => {
  const w = world(t), { h, id } = await w.beside("design"), own = await w.make(w.bob, "data", "Mine", h), dir = here(h, "ann", id), was = JSON.stringify(walk(dir).map((f) => fs.readFileSync(f, "latin1"))), row = JSON.stringify(w.row(id).content);
  for (let n = 3; n <= 8; n++) for (const rest of [`ann/artifacts/${id}/project/canvas`, `ann/artifacts/${id}/project/./canvas`, `ann/artifacts/${id}/planted/row`]) for (const [u, body] of [["/dash/rows", { op: "set", path: `data/${UP(n, rest)}`, data: { title: "PLANTED" } }], ["/dash/rows", { op: "delete", path: `data/${UP(n, rest)}` }], ["/dash/write", { writes: [{ op: "set", path: `data/${UP(n, rest)}`, data: { title: "PLANTED" } }] }]]) w.safe(await w.bob.call("POST", `/api/artifacts/${own}${u}`, body, h), null, u);
  assert.equal(JSON.stringify(walk(dir).map((f) => fs.readFileSync(f, "latin1"))), was, "her folder on the instance is as it was");
  await w.ann.call("GET", `/api/artifacts/${id}`, null, h);
  assert.equal(JSON.stringify(w.row(id).content), row, "and her row");
});

test("to leave his folder with the other names a row of his holds: files, blobs, tabs, slides, sheets, sources, comments", async (t) => {
  const w = world(t), { h, id } = await w.beside("doc"), deck = await w.hers("slides", h), at = UP(3, `ann/artifacts/${id}`), up = (n, rest) => UP(n, `ann/artifacts/${id}/${rest}`), mine = {};
  good(await w.ann.call("GET", `/api/artifacts/${deck}/files`, null, h));
  const was = walk(h.people.get("ann").dataDir), note = { id: "m", text: "hi", author: { name: "b", kind: "person" }, at: new Date().toISOString() };
  for (const k of KINDS) {
    mine[k] = await w.make(w.bob, k, "Mine", h);
    await w.put(w.bob, mine[k], { [`${at}/doc/t1.md`]: "PLANTED", [`/${at}/x`]: "PLANTED", [`a/../../${at}/x`]: "PLANTED", "comments.json": { v: 1, threads: [{ id: "../../ann", kind: "comment", page: up(4, "doc/t1"), anchor: { board: up(4, "doc/t1.md"), x: 1, y: 1 }, messages: [note] }] }, ...{
      doc: { "doc.json": { v: 1, title: "x", tabs: [{ id: up(4, "doc/t1"), title: "T" }, { id: "t1", title: "U" }] }, "doc/suggestions.json": { v: 1, suggestions: [{ id: "s", tab: up(4, "doc/t1"), quote: "a", text: "b" }] } },
      slides: { "project/deck.json": { v: 1, slides: [{ id: "s1", file: UP(4, `ann/artifacts/${deck}/project/one.html`) }, { id: "s2", file: "two.html" }] }, "project/two.html": "<html><body><h1>x</h1></body></html>" },
      sheet: { "project/sheet.json": { v: 1, sheets: [{ id: up(5, "comments"), name: "S" }, { id: "s1", name: "T" }] } },
      "design-system": { "project/design-system.json": { libraries: [{ name: "x", file: up(4, "doc/t1.md") }], cover: up(4, "doc/t1.md") }, "project/manifest.json": { libraries: [{ name: "x", file: up(4, "doc/t1.md") }] } },
      data: { "project/datasets/x.json": { id: "x", source: { kind: "file", url: `/_blob/${up(5, "doc/t1.md")}`, format: "csv" } }, "project/datasets/z.json": { id: "z", source: { kind: "sqlite", file: up(4, "doc/t1.md"), query: "select 1" } } },
    }[k] }, { [`${at}/assets/x.png`]: { size: 1, hash: "0" }, "assets/ok.png": { size: 1, hash: "0", key: `../../ann/${id}/assets/${HEX}.png` } });
  }
  const subs = { doc: ["/doc", `/doc/tabs/${encodeURIComponent(up(4, "doc/t1"))}`, "/doc/suggestions", "/doc/export?format=html"], slides: ["/deck", "/export?format=html"], sheet: ["/sheet", "/sheet/info", "/sheet/export?format=csv"], "design-system": ["/ds", "/ds/summary", "/ds/look", "/ds/tokens.css", "/ds/export?format=zip"], data: ["/dash", "/dash/source/x", "/dash/source/z"], design: ["/canvas"], whiteboard: ["/board"] };
  for (const k of KINDS) {
    for (const s of ["", "/files", "/comments", "/storage", "/versions", "/agent", ...subs[k]]) w.safe(await w.bob.call("GET", `/api/artifacts/${mine[k]}${s}`, null, h), null, `${k}${s}`);
    for (const to of ["doc", "slides", "design", "data"]) w.safe(await w.bob.call("POST", `/api/artifacts/${mine[k]}/turn-into`, { to }, h), null, `${k} to ${to}`);
  }
  w.safe(await w.bob.call("GET", "/api/comments?status=all", null, h), null, "/api/comments");
  assert.deepEqual(walk(h.people.get("ann").dataDir), was);
  assert.ok(!was.some((f) => fs.readFileSync(f).includes("PLANTED")));
  w.apart();
});

test("to start on her design system, read its name, or make it his default", async (t) => {
  const w = world(t), sys = await w.hers("design-system"), own = await w.make(w.bob, "design-system", "Bob's"), hex = (s) => Buffer.from(s, "latin1").toString("hex");
  good(await w.ann.call("PUT", "/api/defaults", { designSystem: sys }));
  await w.everyWay(sys, async (h, when) => {
    good(await w.bob.call("PUT", "/api/defaults", { designSystem: own }, h));
    for (const id of [sys, `../ann/${sys}`, `%2e%2e/${sys}`, `${sys}/`, `${sys}\0`, hex(sys).slice(0, 64), hex(`../../ann/${sys}`), "x".repeat(5000), "__proto__", "constructor", [sys], { id: sys }, 1, true, ""]) {
      const what = `${when} ${JSON.stringify(id).slice(0, 60)}`;
      w.safe(await w.bob.call("PUT", "/api/defaults", { designSystem: id }, h), 400, what);
      if (id) for (const type of ["design", "slides"]) w.safe(await w.bob.call("POST", "/api/artifacts", { type, designSystem: id }, h), 400, `${what}: a new ${type}`);
    }
    for (const body of [null, "x", [], JSON.parse('{"__proto__":{"designSystem":"x"}}')]) w.safe(await w.bob.call("PUT", "/api/defaults", body, h), 400, "no system named");
    assert.equal(good(await w.bob.call("GET", "/api/defaults", null, h)).designSystem.id, own, "his own stays");
    w.safe(await ask(h, NOBODY, "GET", "/api/defaults"), 401, "signed out");
    w.safe(await ask(h, NOBODY, "PUT", "/api/defaults", { designSystem: sys }), 401, "signed out");
  });
  // Written by hand into his own folder, which he may; and into hers, which he may not.
  const box = w.bob.ctx.supabase.storage.from("render-assets"), name = (id) => `${Date.now() + 9e6}-00000000-${hex(id)}`;
  assert.ok((await box.upload(`ann/.defaults/system/${name(own)}`, Buffer.from("1"))).error);
  for (const id of [sys, `../ann/${sys}`, `ann/${sys}`]) {
    await box.remove([...w.db.files.keys()].filter((f) => f.startsWith("bob/.defaults/")));
    assert.equal((await box.upload(`bob/.defaults/system/${name(id)}`, Buffer.from("1"))).error, null);
    for (const h of [w.first, w.host()]) for (const who of [w.bob.ctx, w.pass]) {
      const r = await ask(h, who, "GET", "/api/defaults");
      w.safe(r, 200, "his folder names hers");
      assert.equal(r.json.designSystem, null);
      if (who === w.bob.ctx) assert.equal(good(await w.bob.call("POST", "/api/artifacts", { type: "design" }, h)).designSystem, undefined);
    }
  }
  assert.equal(good(await w.ann.call("GET", "/api/defaults", null, w.host())).designSystem.id, sys, "hers is as she set it");
  w.apart();
});

test("to have his default land on her, or hers on him, when both set theirs many times at once on two instances", async (t) => {
  const w = world(t), hosts = [w.host(), w.host()], mine = {}, two = [["ann", w.ann], ["bob", w.bob]];
  for (const [k, p] of two) mine[k] = [await w.make(p, "design-system", `${k} 1`), await w.make(p, "design-system", `${k} 2`)];
  let n = 0;
  w.db.H.wait = async (i) => { if (i.op === "list" || i.op === "upload") await new Promise((r) => setTimeout(r, (n++ * 7) % 5)); };
  await Promise.all(Array.from({ length: 24 }, async (_, i) => { const [k, p] = two[i % 2]; good(await p.call("PUT", "/api/defaults", { designSystem: mine[k][(i >> 1) % 2] }, hosts[(i >> 2) % 2])); }));
  for (const [k, p] of two) {
    const seen = await Promise.all([...hosts, w.host()].map(async (h) => good(await p.call("GET", "/api/defaults", null, h)).designSystem?.id));
    assert.ok(mine[k].includes(seen[0]), k);
    assert.equal(new Set(seen).size, 1, "every instance says the same");
  }
});

test("to put a drawing of his into her files, or see hers in his: the same diagram, the same instance, the same moment", async (t) => {
  const w = world(t), h = w.host(), doc = {}, text = parseDoc(ART).find((x) => isArt(x) && x.type === "diagram").text, people = [["ann", w.ann, "bob"], ["bob", w.bob, "ann"]];
  for (const [k, p] of people) { doc[k] = await w.make(p, "doc", "Plan", h); await w.put(p, doc[k], { "doc/t1.md": ART }); }
  // A picture whose own bytes say whose it is.
  const pic = (who) => { const b = png(), say = Buffer.from(`${who}DREW`); return [{ code: CODE, svg: svg(say), w: 200, h: 100 }, { text, png: Buffer.concat([b.subarray(0, -12), Buffer.from([0, 0, 0, say.length]), Buffer.from("tEXt"), say, Buffer.alloc(4), b.subarray(-12)]).toString("base64"), w: 200, h: 100 }]; };
  for (let i = 0; i < 3; i++) await Promise.all(people.flatMap(([k, p, other]) => ["html", "docx"].map(async (f) => {
    const url = `/api/artifacts/${doc[k]}/doc/export?format=${f}`, [sent, bare] = await Promise.all([p.call("POST", url, { pictures: pic(k) }, h), p.call("GET", url, null, h)]);
    assert.equal(sent.status, 200);
    assert.ok(holds(sent.all, `${k}DREW`), `${k} ${f} has the drawing sent with it`);
    assert.ok(!holds(sent.all, `${other}DREW`), `${k} ${f} has ${other}'s`);
    for (const x of [k, other]) assert.ok(!holds(bare.all, `${x}DREW`), "nothing is kept for a request without");
  })));
  const turn = (p, k, pictures) => p.call("POST", `/api/artifacts/${doc[k]}/turn-into`, { to: "slides", pictures }, h);
  const made = await Promise.all(people.map(([k, p]) => turn(p, k, pic(k))));
  for (const [i, [k, p, other]] of people.entries()) {
    const row = JSON.stringify(w.row(good(made[i]).id));
    assert.ok(row.includes(`${k}DREW`) && !row.includes(`${other}DREW`));
    assert.ok(!JSON.stringify(w.row(good(await turn(p, k)).id)).includes("DREW"));
    assert.ok(!JSON.stringify(w.row(doc[k])).includes("DREW"));
  }
});

test("to run a script, read a file or stop the instance with the pictures he sends", async (t) => {
  const w = world(t), id = await w.make(w.bob, "doc", "Plan"), hers = await w.hers("doc");
  await w.put(w.bob, id, { "doc/t1.md": ART });
  const html = (pictures) => w.bob.call("POST", `/api/artifacts/${id}/doc/export?format=html`, { pictures });
  const evil = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:x="http://www.w3.org/1999/xlink" onload="alert(1)"><script>alert(2)</script><image x:href="/a/${hers}/files/assets/${HEX}.png"/><image href="file:///etc/passwd"/><foreignObject><iframe src="/a/${hers}"/></foreignObject></svg>`;
  const out = await html([{ code: CODE, svg: evil, w: 10, h: 10 }]);
  w.safe(out, 200, "html");
  assert.doesNotMatch(out.text, /<script>alert|onload="alert|root:.*:0:0/);
  const deck = good(await w.bob.call("POST", `/api/artifacts/${id}/turn-into`, { to: "slides", pictures: [{ code: CODE, svg: evil, w: 10, h: 10 }] })).id;
  const shown = await w.bob.call("GET", `/a/${deck}/files/${Object.keys(w.row(deck).content.files).find((f) => /^assets\/diagram-/.test(f))}`);
  assert.equal(shown.status, 200);
  assert.match(shown.headers["content-security-policy"], /^sandbox(?!.*allow-same-origin)/, "opened by itself it has no origin to act as");
  const many = (n, svgOf) => Array.from({ length: n }, (_, i) => ({ code: CODE, svg: svgOf(i), w: 10, h: 10 })), one = (more) => [{ code: CODE, svg: svg("STRAY"), w: 10, h: 10, ...more }];
  const odd = ["__proto__", "constructor", "toString", "hasOwnProperty"].flatMap((code) => [{ code, svg: svg("STRAY"), w: 1, h: 1 }, { text: code, png: png().toString("base64"), w: 1, h: 1 }]);
  for (const p of [odd, { length: 5, 0: one()[0] }, "x".repeat(1000), [[[]]], many(61, (i) => (i < 60 ? "no" : svg("STRAY"))), many(1, () => svg("STRAY" + "y".repeat(4 << 20))), one({ w: "10" }), one({ w: -1 }), one({ code: [CODE] })]) {
    const r = await html(p);
    assert.equal(r.status, 200, JSON.stringify(p).slice(0, 80));
    assert.ok(!r.text.includes("STRAY"), JSON.stringify(p).slice(0, 80));
  }
  await w.put(w.bob, id, { "doc/t1.md": "# P\n\n```mermaid\n__proto__\n```\n\n```mermaid\nconstructor\n```\n" });
  w.safe(await html([{ code: "__proto__", svg: svg("OWN"), w: 1, h: 1 }]), 200, "__proto__");
  assert.equal({}.svg, undefined);
  assert.ok((await html(many(1, () => "x".repeat(80 << 20)))).status >= 400, "too much at once is refused");
  assert.equal((await w.bob.call("GET", `/api/artifacts/${id}`)).status, 200, "and the instance goes on");
  w.apart();
});

test("to find her picture in the bucket after she deleted the render for good, as it was still being saved", async (t) => {
  const w = world(t), h = w.host(), id = await w.hers("doc", h);
  const late = await held(w, (i) => i.op === "upload" && i.p.startsWith(`ann/${id}/`), () => w.ann.call("PUT", `/api/artifacts/${id}/files/assets/${"cd".repeat(16)}.png`, marked(), h), () => w.host().purge(w.ann.ctx.supabase, w.ann.ctx.user, id));
  assert.equal(late.status, 404);
  assert.equal(w.row(id), undefined);
  assert.deepEqual([...w.db.files.keys()].filter((f) => f.startsWith(`ann/${id}/`)), [], "deleted for good, and a picture of it is in the bucket");
});
