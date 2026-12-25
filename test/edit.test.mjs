// Editing inside boards (0.6.0): per-element changes to a board's file, the hash check on board.html, tweaks
// (the file, the API, support.js), element comments, and export with and without a browser.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import * as B from "../viewer/board-source.js";
import { normalizeTweaks, cssOf, readTweaksFile, TweakError } from "../viewer/tweaks.js";
import { startServer } from "./helpers.mjs";

const FILE = `<!doctype html>
<html><head><meta charset="utf-8"><script src="./support.js"></script></head>
<body>
<x-dc>
<helmet><style>body{margin:0}</style></helmet>
<!-- a comment that stays -->
<div style="display: flex; flex-direction: column; gap: 12px; padding: 24px">
  <h1 style="margin: 0; font-size: 32px">Home &amp; away</h1>
  <p>A line<br>and another</p>
  <a href="Detail.dc.html" class="btn">Open</a>
</div>
</x-dc>
<script>document.title = "x < y";</script>
</body></html>
`;

test("board-source: an element's words, style and attributes change, and nothing else in the file does", () => {
  const h1 = { path: [0, 0, 0], tag: "h1" };
  const a = B.applyChange(FILE, { ...h1, style: { "font-size": "40px", color: "#c2410c" } });
  assert.match(a, /<h1 style="margin: 0; font-size: 40px; color: #c2410c">Home &amp; away<\/h1>/);
  assert.equal(a.replace(/<h1[^>]*>/, ""), FILE.replace(/<h1[^>]*>/, ""));

  const b = B.applyChange(a, { ...h1, text: "Welcome <home>\nfriend" });
  assert.match(b, /<h1[^>]*>Welcome &lt;home&gt;<br>friend<\/h1>/);
  assert.ok(b.includes("<!-- a comment that stays -->") && b.includes('document.title = "x < y"'));

  const c = B.applyChange(b, { path: [0, 0, 2], tag: "a", attrs: { href: "Third.dc.html", "data-oa-locked": "" } });
  assert.match(c, /<a href="Third.dc.html" class="btn" data-oa-locked(="")?>Open<\/a>/);
  assert.match(B.applyChange(c, { path: [0, 0, 2], tag: "a", css: "color: red" }), /<a href="Third.dc.html" class="btn" data-oa-locked(="")? style="color: red">/);

  // The undo of a change, put back on the changed file, gives the file it started from.
  for (const ch of [{ ...h1, style: { color: "blue" } }, { ...h1, text: "Hi" }, { ...h1, css: "" }, { path: [0, 0, 2], tag: "a", attrs: { href: "x.html" } }]) {
    const inv = B.inverseChange(FILE, ch);
    assert.equal(B.applyChange(B.applyChange(FILE, ch), inv), FILE, JSON.stringify(ch));
  }

  // Refused: a path that is not there, the wrong tag, words in an element that holds others, event handlers.
  assert.throws(() => B.applyChange(FILE, { path: [0, 9], tag: "div", text: "x" }), B.ChangeError);
  assert.throws(() => B.applyChange(FILE, { path: [0, 0, 0], tag: "p", text: "x" }), B.ChangeError);
  assert.throws(() => B.applyChange(FILE, { path: [0, 0], tag: "div", text: "x" }), B.ChangeError);
  assert.throws(() => B.applyChange(FILE, { ...h1, attrs: { onclick: "x()" } }), B.ChangeError);
});

test("board-source: a file without <body> works the same; paths, roles, names and the hash", () => {
  const frag = `<x-dc><div style="padding: 8px"><button type="button">Go</button><img src="a.png"></div></x-dc>`;
  assert.equal(B.applyChange(frag, { path: [0, 0, 0], tag: "button", text: "Start" }), frag.replace(">Go<", ">Start<"));
  const root = B.parse(FILE);
  const node = B.nodeAt(root, [0, 0, 1]);
  assert.equal(node.tag, "p");
  assert.deepEqual(B.pathOf(node), [0, 0, 1]);
  assert.equal(B.textOf(node, FILE), "A line\nand another");
  assert.equal(B.roleOf({ tag: "h2", kids: 0, text: true }), "Heading");
  assert.equal(B.roleOf({ tag: "button", kids: 0, text: true }), "Button");
  assert.equal(B.roleOf({ tag: "div", display: "flex", dir: "row", kids: 2 }), "Row");
  assert.equal(B.roleOf({ tag: "div", display: "flex", dir: "column", kids: 2 }), "Column");
  assert.equal(B.roleOf({ tag: "img", kids: 0 }), "Image");
  assert.equal(B.layerName("Heading", "Welcome  home"), "Heading “Welcome home”");
  assert.equal(B.textHash(FILE), B.textHash("﻿" + FILE));
  assert.notEqual(B.textHash(FILE), B.textHash(FILE + " "));
  assert.match(B.textHash(FILE), /^[0-9a-f]{16}$/);
});

test("tweaks: normalized, turned into CSS variables and data attributes", () => {
  const t = normalizeTweaks([
    { id: "accent", label: "Accent", type: "color", value: "#2f6bff" },
    { id: "radius", type: "number", value: 8, min: 0, max: 24, unit: "px" },
    { id: "density", type: "select", value: "cosy", options: ["compact", { label: "Cosy", value: "cosy" }] },
    { id: "dark", type: "toggle", value: false, var: "dark-mode" },
  ]);
  assert.equal(t[1].label, "radius");
  assert.deepEqual(t[2].options, [{ label: "compact", value: "compact" }, { label: "Cosy", value: "cosy" }]);
  const css = cssOf(t, { radius: 40, dark: true });
  assert.equal(css.vars.accent, "#2f6bff");
  assert.equal(css.vars.radius, "24px");                   // held to max
  assert.equal(css.vars["dark-mode"], "1");
  assert.equal(css.attrs["dark-mode"], "true");
  assert.equal(css.attrs.density, "cosy");
  assert.throws(() => normalizeTweaks([{ id: "1x", type: "color", value: "#000" }]), TweakError);
  assert.throws(() => normalizeTweaks([{ id: "a", type: "select", value: "x" }]), TweakError);
  assert.throws(() => normalizeTweaks([{ id: "a", type: "wobble", value: 1 }]), TweakError);
  assert.deepEqual(readTweaksFile([{ id: "a", type: "text", value: "hi" }]).tweaks.map((x) => x.id), ["a"]);
});

let S;
before(async () => { S = await startServer({ browser: null }); });
after(async () => { await S.stop(); });

async function call(method, p, body) {
  const res = await fetch(S.url + p, {
    method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body),
  });
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null;
  try { json = JSON.parse(buf.toString("utf8")); } catch {}
  return { status: res.status, json, buf, headers: res.headers };
}
const ok = async (method, p, body) => {
  const r = await call(method, p, body);
  assert.ok(r.status < 300, `${method} ${p}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
};

async function design() {
  const a = await ok("POST", "/api/artifacts", { type: "design", title: "Edit" });
  await ok("POST", `/api/artifacts/${a.id}/canvas/ops`, { ops: [
    { op: "board.add", file: "Home.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 844, title: "Home" }, html: FILE },
  ] });
  return a.id;
}

test("board.html with base: written when the file is as read, refused with 409 when it changed", async () => {
  const id = await design();
  const read = async () => (await call("GET", `/a/${id}/files/project/Home.dc.html`)).buf.toString("utf8");
  const text = await read();
  const next = B.applyChange(text, { path: [0, 0, 0], tag: "h1", text: "Mine" });
  await ok("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.html", file: "Home.dc.html", html: next, base: B.textHash(text) }] });
  assert.match(await read(), />Mine</);
  // Someone else's write with the old hash: refused, the file stays.
  const late = B.applyChange(text, { path: [0, 0, 0], tag: "h1", text: "Theirs" });
  const r = await call("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.html", file: "Home.dc.html", html: late, base: B.textHash(text) }] });
  assert.equal(r.status, 409);
  assert.match(await read(), />Mine</);
});

test("tweaks over the API: the agent's list, the person's values, reset, and support.js carries them", async () => {
  const id = await design();
  assert.deepEqual((await ok("GET", `/api/artifacts/${id}/tweaks`)).tweaks, []);
  await ok("PUT", `/api/artifacts/${id}/tweaks`, { tweaks: [{ id: "accent", type: "color", value: "#2f6bff" }, { id: "radius", type: "number", value: 4, unit: "px" }] });
  await ok("PATCH", `/api/artifacts/${id}/tweaks`, { values: { accent: "#e11d48" } });
  assert.equal((await call("PATCH", `/api/artifacts/${id}/tweaks`, { values: { nope: 1 } })).status, 400);
  let t = await ok("GET", `/api/artifacts/${id}/tweaks`);
  assert.deepEqual(t.values, { accent: "#e11d48" });
  const shim = (await call("GET", `/a/${id}/files/project/support.js`)).buf.toString("utf8");
  assert.match(shim, /^window\.__OPENRENDER_TWEAKS=\{"vars":\{"accent":"#e11d48","radius":"4px"\}/);

  // The agent changes radius's value: the person keeps accent; changing accent's type would drop it.
  await ok("PUT", `/api/artifacts/${id}/tweaks`, { tweaks: [{ id: "accent", type: "color", value: "#2f6bff" }, { id: "radius", type: "number", value: 6, unit: "px" }] });
  assert.deepEqual((await ok("GET", `/api/artifacts/${id}/tweaks`)).values, { accent: "#e11d48" });
  await ok("PATCH", `/api/artifacts/${id}/tweaks`, { reset: true });
  t = await ok("GET", `/api/artifacts/${id}/tweaks`);
  assert.deepEqual(t.values, {});
  assert.ok(fs.existsSync(path.join(S.dataDir, "artifacts", id, "project", "tweaks.json")));

  assert.equal((await call("PUT", `/api/artifacts/${id}/tweaks`, { tweaks: [{ id: "x", type: "wobble" }] })).status, 400);
  assert.equal((await call("PUT", "/api/artifacts/demo/tweaks", { tweaks: [] })).status, 403);
  const wb = await ok("POST", "/api/artifacts", { type: "whiteboard" });
  assert.equal((await call("GET", `/api/artifacts/${wb.id}/tweaks`)).status, 400);
});

test("a comment on an element keeps its name, and the agent gets it", async () => {
  const id = await design();
  const t = await ok("POST", `/api/artifacts/${id}/comments`, {
    text: "Bigger", page: "p1", anchor: { board: "Home.dc.html", x: 20, y: 30, element: 'Heading "Home & away"' },
  });
  assert.equal(t.anchor.element, 'Heading "Home & away"');
  const list = await ok("GET", `/api/comments?id=${id}&as=agent&status=all`);
  assert.equal(list[0].anchor.element, 'Heading "Home & away"');
  assert.equal(list[0].anchor.board, "Home.dc.html");
});

test("export: a clear 501 without a browser; /api/info says so", async () => {
  const id = await design();
  const info = await ok("GET", "/api/info");
  assert.equal(info.export, false);
  assert.equal(info.local, true);
  assert.match(info.version, /^\d+\.\d+\.\d+$/);
  const r = await call("POST", `/api/artifacts/${id}/export`, { board: "Home.dc.html" });
  assert.equal(r.status, 501);
  assert.match(r.json.error, /Chrome or Chromium/);
});

test("export with a (stand-in) browser: a board and a page come back as PNG files", async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "oa-export-test-"));
  const fake = path.join(base, "fake-browser.mjs");
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63000100000500010d0a2db40000000049454e44ae426082", "hex");
  fs.writeFileSync(fake, `#!${process.execPath}
import fs from "node:fs";
const shot = process.argv.find((a) => a.startsWith("--screenshot=")).slice(13);
fs.appendFileSync(${JSON.stringify(path.join(base, "args.log"))}, JSON.stringify(process.argv.slice(2)) + "\\n");
fs.writeFileSync(shot, Buffer.from(${JSON.stringify(png.toString("base64"))}, "base64"));
`);
  fs.chmodSync(fake, 0o755);
  const X = await startServer({ browser: fake });
  try {
    const a = await (await fetch(X.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "design", title: "Shots" }) })).json();
    await fetch(`${X.url}/api/artifacts/${a.id}/canvas/ops`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops: [
      { op: "board.add", file: "Home.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 844, title: "Home" }, html: FILE },
    ] }) });
    assert.equal((await (await fetch(X.url + "/api/info")).json()).export, true);
    const post = (body) => fetch(`${X.url}/api/artifacts/${a.id}/export`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const b = await post({ board: "Home.dc.html" });
    assert.equal(b.status, 200);
    assert.equal(b.headers.get("content-type"), "image/png");
    assert.match(b.headers.get("content-disposition"), /Home/);
    assert.deepEqual(Buffer.from(await b.arrayBuffer()).subarray(0, 4), png.subarray(0, 4));
    const p = await post({ page: "p1" });
    assert.equal(p.status, 200);
    const runs = fs.readFileSync(path.join(base, "args.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const pageRun = runs.find((r) => r.some((x) => x.includes("export=")));
    assert.ok(pageRun.includes("--disable-site-isolation-trials"), "or a web page inside an artboard is drawn at half its size");
    assert.ok(pageRun, "the page is taken from the artifact page in export mode");
    // (a browser takes only its last --disable-features, so they are joined into one: lib/thumbs.mjs launchArgs)
    assert.ok(pageRun.some((x) => x.startsWith("--disable-features=") && x.slice(19).split(",").includes("IsolateSandboxedIframes")), "with its boards in the same process, or the picture doesn't wait for them");
    assert.ok(runs.some((r) => r.includes("--force-device-scale-factor=2")), "a board that fits is taken at 2x");
    assert.equal((await post({ board: "Nope.dc.html" })).status, 404);
  } finally {
    await X.stop();
    fs.rmSync(base, { recursive: true, force: true });
  }
});
