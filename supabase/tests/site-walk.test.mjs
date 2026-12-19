// The running site, walked as a signed-in person's browser would: home, every kind of render opened with its files,
// pictures, uploads and thumbnails as a page and as a sandboxed frame ask for them, an edit saved, a comment, exports,
// an agent over MCP, the Trash and back, signing out. The headers are the ones a browser sends, cookies by their own
// rules, so what a board could not load in a browser fails here too.
//
// Needs the local Supabase and the site: SITE_URL=http://localhost:3000 node --test supabase/tests/*.test.mjs (skipped
// without SITE_URL; the exports and pictures also need the site started with OPENRENDER_BROWSER).

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const SITE = (process.env.SITE_URL || "").replace(/\/$/, "");
const skip = !SITE && "set SITE_URL to the running site";
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const run = crypto.randomBytes(4).toString("hex");
const made = [];
let admin, me;

const SANDBOXED = /^sandbox allow-scripts(?![^;]*allow-same-origin)/;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

// A request with exactly these headers (fetch adds its own sec-fetch ones).
function raw(url, { method = "GET", headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request(new URL(url, SITE), { method, headers: { ...headers, ...(body ? { "content-length": Buffer.byteLength(body) } : {}) } }, (res) => {
      const out = [];
      res.on("data", (c) => out.push(c));
      res.on("end", () => {
        const buf = Buffer.concat(out);
        resolve({ status: res.statusCode, headers: res.headers, buf, text: buf.toString("utf8"), get json() { return JSON.parse(buf.toString("utf8")); } });
      });
    });
    r.on("error", reject);
    r.end(body);
  });
}

// One browser: its cookies, and what each kind of request carries.
function browser() {
  const jar = new Map();   // name -> {value, path, none}
  const cookies = (url, { cross }) => [...jar].filter(([, c]) => new URL(url, SITE).pathname.startsWith(c.path) && (!cross || c.none)).map(([k, c]) => `${k}=${c.value}`).join("; ");
  const keep = (r) => {
    for (const c of r.headers["set-cookie"] || []) {
      const [, k, v] = /^([^=]+)=([^;]*)/.exec(c);
      if (!v || /max-age=0/i.test(c)) jar.delete(k);
      else jar.set(k, { value: v, path: /path=([^;]+)/i.exec(c)?.[1] || "/", none: /samesite=none/i.test(c) });
    }
    return r;
  };
  const ask = async (url, o, cross, h) => {
    const cookie = h.credentials === "omit" ? "" : cookies(url, { cross });
    delete h.credentials;
    return keep(await raw(url, { ...o, headers: { ...h, ...(cookie ? { cookie } : {}), ...(o.headers || {}) } }));
  };
  return {
    jar,
    // Typed in, or followed from our own page.
    open: (url, o = {}) => ask(url, o, false, { "sec-fetch-site": o.typed ? "none" : "same-origin", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" }),
    // The page's own script.
    page: (url, o = {}) => ask(url, o.json !== undefined ? { ...o, method: o.method || "POST", body: JSON.stringify(o.json) } : o, false, {
      "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty",
      ...((o.method && o.method !== "GET") || o.json !== undefined ? { origin: SITE } : {}), ...(o.json !== undefined ? { "content-type": "application/json" } : {}),
    }),
    // The page's own <img>.
    img: (url) => ask(url, {}, false, { "sec-fetch-site": "same-origin", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" }),
    // A sandboxed frame in our page, loading its document; then what that document loads (its origin is "null": only
    // SameSite=None cookies go along, and none with a font or a module script).
    frame: (url) => ask(url, {}, false, { "sec-fetch-site": "same-origin", "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" }),
    inFrame: (url, dest = "image") => ask(url, {}, true, { "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": dest }),
    inFrameCors: (url, dest = "font") => ask(url, {}, true, { credentials: "omit", origin: "null", "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": dest }),
  };
}

async function signIn(b, email) {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  if (!made.includes(data.user.id)) made.push(data.user.id);
  const r = await b.open(`/api/auth/callback?token_hash=${data.properties.hashed_token}&type=email`, { typed: true });
  assert.equal(new URL(r.headers.location, SITE).pathname, "/renders");
}

const ok = (r, what) => { assert.ok(r.status >= 200 && r.status < 300, `${what}: ${r.status} ${r.text.slice(0, 300)}`); return r; };
const make = async (type, title) => ok(await me.page("/api/artifacts", { json: { type, title } }), `make a ${type}`).json;
const put = (id, rel, body) => me.page(`/api/artifacts/${id}/files/${rel}`, { method: "PUT", body, headers: { "content-type": "application/octet-stream" } });

before(async () => {
  if (skip) return;
  const { createClient } = createRequire(path.join(REPO, "site", "package.json"))("@supabase/supabase-js");
  const out = execFileSync("supabase", ["status", "-o", "json"], { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const S = JSON.parse(out.slice(out.indexOf("{")));
  admin = createClient(S.API_URL, S.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  me = browser();
  await signIn(me, `walk-${run}@test.openrender.local`);
});
after(async () => { for (const id of made) await admin.auth.admin.deleteUser(id); });

// The page itself: only our own pages may frame it, and it isn't sandboxed.
async function opens(id) {
  const r = ok(await me.open(`/a/${id}`), "its page");
  assert.match(r.headers["content-security-policy"], /frame-ancestors 'self'/);
  assert.doesNotMatch(r.headers["content-security-policy"], /sandbox/);
  assert.equal(r.headers["x-frame-options"], "SAMEORIGIN");
  assert.match(r.headers["cache-control"], /no-store/);
  for (const src of [...r.text.matchAll(/(?:src|href)="(\/viewer\/[^"]+)"/g)].map((m) => m[1])) ok(await me.page(src), src);
  ok(await me.page(`/api/artifacts/${id}`), "its details");
  ok(await me.page(`/api/artifacts/${id}/opened`, { json: {} }), "opened");
  ok(await me.page(`/api/artifacts/${id}/comments`), "its comments");
  ok(await me.page("/api/events"), "events");
  return r;
}

const BOARD = `<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script><style>@font-face{font-family:A;src:url(fonts/a.woff2)}</style></head><body><h1>Hello</h1><img src="assets/pic.png"></body></html>\n`;

test("a design: boards, pictures, a design system's look, an edit, a comment, PNG and PDF, thumbnails", { skip }, async () => {
  const d = await make("design", "Walked design"), at = `/a/${d.id}/files/project`;
  ok(await me.page(`/api/artifacts/${d.id}/canvas/ops`, { json: { ops: [{ op: "board.add", file: "Home.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 300, title: "Home" }, html: BOARD }], client: "walk" } }), "add a board");
  ok(await put(d.id, "project/assets/pic.png", PNG), "a picture");
  ok(await put(d.id, "project/assets/mark.svg", `<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><script>1</script></svg>`), "an svg");
  ok(await put(d.id, "project/fonts/a.woff2", Buffer.concat([Buffer.from("wOF2"), Buffer.alloc(40, 7)])), "a font");
  ok(await put(d.id, "project/blobs/0123456789abcdef0123456789abcdef", PNG), "an upload");
  await opens(d.id);
  for (const what of ["canvas", "canvas/backgrounds", "tweaks", "system", "versions", "activity", "storage", "files"]) ok(await me.page(`/api/artifacts/${d.id}/${what}`), what);

  const board = ok(await me.frame(`${at}/Home.dc.html`), "the board in its frame");
  assert.match(board.headers["content-security-policy"], SANDBOXED, "the sandbox is the board's policy");
  assert.equal(board.headers["x-frame-options"], undefined, "and nothing stops the frame");
  const typed = ok(await me.open(`${at}/Home.dc.html`, { typed: true }), "the board's file on its own");
  assert.match(typed.headers["content-security-policy"], SANDBOXED);
  const svg = ok(await me.open(`${at}/assets/mark.svg`, { typed: true }), "an svg on its own");
  assert.match(svg.headers["content-security-policy"], SANDBOXED);
  assert.equal(svg.headers["x-content-type-options"], "nosniff");
  assert.equal(ok(await me.page(`${at}/Home.dc.html`), "the page reads a board").text, BOARD);

  ok(await me.img(`${at}/assets/pic.png`), "a picture on the page");
  for (const [p, dest] of [["support.js", "script"], ["assets/pic.png", "image"], ["assets/mark.svg", "image"]]) ok(await me.inFrame(`${at}/${p}`, dest), `the board's ${p}`);
  const missing = [];   // what the board asked for and didn't get, all of it
  const loads = async (r, what) => { if ((await r).status !== 200) missing.push(`${what}: ${(await r).status}`); };
  await loads(me.inFrame("/_blob/0123456789abcdef0123456789abcdef"), "an upload");
  // No cookie goes with a frame's font: its address brings a key, and without one it stays closed.
  const fontIn = (r, base) => new URL(/url\("?([^")]+\.woff2[^")]*)/.exec(r.text)[1], new URL(base, SITE)).href;
  await loads(me.inFrameCors(fontIn(board, `${at}/Home.dc.html`)), "its font");
  assert.ok((await me.inFrameCors(`${at}/fonts/a.woff2`)).status >= 300, "a font without its key");
  // What a board must not get.
  for (const p of [`/api/artifacts/${d.id}/canvas`, `${at}/canvas.json`, "/api/artifacts"]) assert.ok((await me.inFrame(p, "empty")).status >= 300, `${p} in a frame`);

  // A design system's look in the board.
  const sys = await make("design-system", "Walked system");
  ok(await me.page(`/api/artifacts/${sys.id}/ds/files`, { json: { files: { "tokens.json": JSON.stringify({ color: { tokens: [{ name: "ink", light: "#112233" }] } }) } } }), "tokens");
  ok(await me.page(`/api/artifacts/${d.id}`, { method: "PATCH", json: { designSystem: sys.id } }), "link it");
  const shim = ok(await me.inFrame(`${at}/support.js`, "script"), "the shim").text;
  const href = /l\.href="([^"]+)"/.exec(shim)?.[1];
  assert.ok(href, "the shim names the system's tokens");
  ok(await me.page(`/api/artifacts/${sys.id}/ds/upload?path=fonts/Brand.woff2`, { method: "POST", body: Buffer.concat([Buffer.from("wOF2"), Buffer.alloc(40, 7)]), headers: { "content-type": "application/octet-stream" } }), "its font");
  const tokens = await me.inFrame(href, "style");
  await loads(tokens, "the design system's tokens.css");
  if (tokens.status === 200) await loads(me.inFrameCors(fontIn(tokens, href)), "the design system's font");

  // Edit its words, comment, and read it back.
  const now = ok(await me.page(`${at}/Home.dc.html`), "read").text;
  ok(await put(d.id, "project/Home.dc.html", now.replace("Hello", "Edited here")), "save an edit");
  assert.match((await me.page(`${at}/Home.dc.html`)).text, /Edited here/);
  const c = ok(await me.page(`/api/artifacts/${d.id}/comments`, { json: { text: "Make it blue", anchor: { board: "Home.dc.html", x: 40, y: 60, cx: 40, cy: 60 }, page: "p1" } }), "comment");
  assert.ok(c.json.id || c.json.thread);
  assert.match(ok(await me.page("/api/comments"), "the inbox").text, /Make it blue/);
  const row = (await admin.from("renders").select("content, rev").eq("id", d.id).single()).data;
  assert.match(row.content.files["project/Home.dc.html"], /Edited here/, "the edit is in the row");
  assert.match(row.content.files["comments.json"], /Make it blue/);

  if (!(await me.page("/api/info")).json.export) return assert.deepEqual(missing, []);
  const png = ok(await me.page(`/api/artifacts/${d.id}/export`, { json: { board: "Home.dc.html" } }), "PNG");
  assert.equal(png.headers["content-type"], "image/png");
  assert.equal(png.buf.subarray(1, 4).toString(), "PNG");
  const pdf = ok(await me.page(`/api/artifacts/${d.id}/export`, { json: { pdf: true } }), "PDF");
  assert.equal(pdf.buf.subarray(0, 4).toString(), "%PDF");
  let thumbs = {};
  for (let i = 0; i < 30 && !thumbs["Home.dc.html"]; i++) { thumbs = ok(await me.page(`/api/artifacts/${d.id}/thumbs?page=p1`), "thumbs").json.thumbs; if (!thumbs["Home.dc.html"]) await new Promise((r) => setTimeout(r, 1000)); }
  const pic = ok(await me.img(thumbs["Home.dc.html"]), "a board picture");
  assert.equal(pic.headers["content-type"], "image/jpeg");
  assert.deepEqual(missing, [], "everything the board asked for came");
});

test("slides: a slide in its frame, an edit, PDF and PNG", { skip }, async () => {
  const d = await make("slides", "Walked deck");
  ok(await me.page(`/api/artifacts/${d.id}/deck/ops`, { json: { ops: [{ op: "slide.add", id: "walked", layout: "title", text: { title: "Hi" } }], client: "walk" } }), "add a slide");
  await opens(d.id);
  const deck = ok(await me.page(`/api/artifacts/${d.id}/deck`), "deck").json.deck;
  for (const s of deck.slides) {
    const r = ok(await me.frame(`/a/${d.id}/files/project/${s.file}`), s.file);
    assert.match(r.headers["content-security-policy"], SANDBOXED);
  }
  ok(await me.inFrame(`/a/${d.id}/files/project/support.js`, "script"), "the shim");
  if (!(await me.page("/api/info")).json.export) return;
  assert.equal(ok(await me.page(`/api/artifacts/${d.id}/export?format=pdf`), "PDF").buf.subarray(0, 4).toString(), "%PDF");
  assert.equal(ok(await me.page(`/api/artifacts/${d.id}/export?format=png&slide=walked`), "PNG").buf.subarray(1, 4).toString(), "PNG");
});

test("a doc: typed, a picture, its versions and exports", { skip }, async () => {
  const d = await make("doc", "Walked doc"), tab = `/api/artifacts/${d.id}/doc/tabs/t1`;
  await opens(d.id);
  const t = ok(await me.page(tab), "the tab").json;
  ok(await me.page(tab, { method: "PUT", json: { markdown: "# Plan\n\nShip it.\n", base: t.hash, client: "walk" } }), "type");
  assert.equal((await me.page(tab, { method: "PUT", json: { markdown: "# Stale\n", base: t.hash } })).status, 409, "an old base is refused");
  ok(await put(d.id, "assets/pic.png", PNG), "a picture");
  ok(await me.img(`/a/${d.id}/files/assets/pic.png`), "the picture");
  ok(await me.page(`/api/artifacts/${d.id}/doc/versions`), "versions");
  ok(await me.page(`/api/artifacts/${d.id}/doc/export?format=docx`), "docx");
  if ((await me.page("/api/info")).json.export) assert.equal(ok(await me.page(`/api/artifacts/${d.id}/doc/export?format=pdf`), "PDF").buf.subarray(0, 4).toString(), "%PDF");
});

test("a whiteboard and a sheet: opened, edited, exported", { skip }, async () => {
  const w = await make("whiteboard", "Walked board");
  await opens(w.id);
  ok(await me.page(`/api/artifacts/${w.id}/board/ops`, { json: { ops: [{ op: "item.add", id: "s1", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "Idea" } }], client: "walk" } }), "a sticky");
  assert.match(ok(await me.page(`/api/artifacts/${w.id}/board`), "read").text, /Idea/);
  const s = await make("sheet", "Walked sheet");
  await opens(s.id);
  ok(await me.page(`/api/artifacts/${s.id}/sheet/ops`, { json: { ops: [{ op: "cells.set", at: "A1", values: [["n"], [2], ["=A2*21"]] }], client: "walk" } }), "cells");
  assert.match(ok(await me.page(`/api/artifacts/${s.id}/sheet/values?range=A1:A3`), "values").text, /42/);
  assert.match(ok(await me.page(`/api/artifacts/${s.id}/sheet/export?format=csv`), "csv").text, /42/);
  ok(await me.page(`/api/artifacts/${s.id}/sheet/import?format=csv&name=In`, { method: "POST", body: "a,b\n1,2\n", headers: { "content-type": "text/csv" } }), "import");
});

test("a dashboard: an upload, its source, its files in the frame", { skip }, async () => {
  const d = await make("data", "Walked data");
  await opens(d.id);
  const up = ok(await me.page(`/api/artifacts/${d.id}/dash/upload?name=sales.csv`, { method: "POST", body: "day,total\nMon,40\nTue,2\n", headers: { "content-type": "application/octet-stream" } }), "upload").json;
  ok(await me.page(`/api/artifacts/${d.id}/dash/write`, { json: { writes: [{ op: "set", path: "datasets/sales", data: { title: "Sales", source: { kind: "file", url: up.url, name: "sales.csv", format: "csv" } } }], client: "walk" } }), "a dataset");
  const rows = ok(await me.page(`/api/artifacts/${d.id}/dash/source/sales`), "its rows").json;
  assert.equal(rows.rows.length, 2, JSON.stringify(rows));
  ok(await me.page(`/api/artifacts/${d.id}/dash`), "the documents");
  for (const f of ["dash-runtime.js", "dash-d3.js"]) assert.equal(ok(await me.inFrameCors(`/viewer/${f}`, "script"), f).headers["access-control-allow-origin"], "*");
  ok(await me.inFrame(`/a/${d.id}${up.url}`, "empty"), "the upload in the frame");
});

test("a design system: a preview in its frame with its own scripts, its zip", { skip }, async () => {
  const d = await make("design-system", "Walked parts");
  ok(await me.page(`/api/artifacts/${d.id}/ds/files`, { json: { files: {
    "components/Button/preview.html": '<!-- @dsCard group="Actions" height=88 -->\n<button class="b">Save</button>', "components/bundle.css": ".b{color:red}", "components/bundle.js": "window.X = 1;",
  } } }), "files");
  await opens(d.id);
  const r = ok(await me.frame(`/a/${d.id}/files/project/components/Button/preview.html?frame=dark`), "the preview");
  assert.match(r.headers["content-security-policy"], SANDBOXED);
  assert.ok(r.headers["content-security-policy"].includes(`script-src 'unsafe-inline' 'unsafe-eval' ${SITE}`), "its scripts come from this site");
  ok(await me.inFrame(`/a/${d.id}/files/project/components/bundle.css`, "style"), "its css");
  ok(await me.inFrame(`/a/${d.id}/files/project/components/bundle.js`, "script"), "its script");
  assert.equal(ok(await me.page(`/api/artifacts/${d.id}/ds/export?format=zip`), "zip").buf.subarray(0, 2).toString(), "PK");
});

test("home's search, filters, card menu; folders and the archive are refused in words", { skip }, async () => {
  const word = `zebra${run}`, find = async (b, q, more = "") => ok(await b.page(`/api/search?limit=200&q=${encodeURIComponent(q)}${more}`), `search ${q}`).json;
  const titled = await make("slides", `The ${word} deck`), inside = await make("doc", "Plain name");
  const tab = `/api/artifacts/${inside.id}/doc/tabs/t1`;
  ok(await me.page(tab, { method: "PUT", json: { markdown: `# Notes\n\nWe saw a ${word} & a "caf\u00e9" <b>50%_off\n`, base: (await me.page(tab)).json.hash } }), "type");
  let r = await find(me, word);
  assert.deepEqual(r.results.map((x) => x.id).sort(), [titled.id, inside.id].sort());
  assert.equal(r.total, 2);
  const t = r.results.find((x) => x.id === titled.id), i = r.results.find((x) => x.id === inside.id);
  assert.ok(t.titleMarks.length && t.title.slice(...t.titleMarks[0]).toLowerCase() === word, JSON.stringify(t));
  assert.ok(i.hits.length && i.hits[0].text.slice(...i.hits[0].marks[0]) === word, JSON.stringify(i));
  ok(await me.open(i.hits[0].url), "a hit opens");
  assert.deepEqual((await find(me, word, "&type=doc")).results.map((x) => x.id), [inside.id]);
  assert.deepEqual((await find(me, word, "&type=doc,slides")).total, 2);
  assert.equal((await me.page(`/api/search?q=${word}&type=nonsense`)).status, 400);
  assert.equal((await find(me, `nothing${run}`)).total, 0);
  for (const q of ["", " ", "%", "_", "*", "%%%", "50%_off", "\\", "'\"`", "(", "a,b.c", ")or(id.neq.x", "\u{1F600}", "\u0000", "<b>", "&", "caf\u00e9", "\uD55C", "x".repeat(5000)]) await find(me, q);
  assert.equal((await me.page("/api/search?q=%E0%A4%A")).status < 500, true, "a broken address");
  assert.equal((await find(me, `${word} caf\u00e9`)).total, 1, "with its accent");

  const other = browser();
  await signIn(other, `other-${run}@test.openrender.local`);
  assert.equal((await find(other, word)).total, 0, "never another person's");
  for (const p of [`/api/artifacts/${inside.id}`, `/a/${inside.id}/files/doc/t1.md`, `/a/${inside.id}`]) assert.equal((await other.page(p)).status, 404, p);
  for (const [p, o] of [[`/api/artifacts/${inside.id}`, { method: "PATCH", json: { title: "Mine" } }], [`/api/artifacts/${inside.id}/duplicate`, { method: "POST" }]]) assert.equal((await other.page(p, o)).status, 404, p);
  assert.equal((await browser().page(`/api/search?q=${word}`)).status, 401);

  // What the list's filters read: type, pinned, when.
  const listed = async () => ok(await me.page("/api/renders"), "the list").json;
  const before = (await listed()).find((x) => x.id === inside.id);
  ok(await me.page(`/api/artifacts/${inside.id}`, { method: "PATCH", json: { pinned: true } }), "pin");
  const pinned = (await listed()).find((x) => x.id === inside.id);
  assert.equal(pinned.pinned, true);
  assert.equal(pinned.updatedAt, before.updatedAt, "a pin isn't an edit");
  ok(await me.page(`/api/artifacts/${inside.id}`, { method: "PATCH", json: { title: "New name" } }), "rename");
  assert.equal((await listed()).find((x) => x.id === inside.id).title, "New name");
  const copy = ok(await me.page(`/api/artifacts/${inside.id}/duplicate`, { method: "POST" }), "make a copy").json;
  assert.notEqual(copy.id, inside.id);
  const its = ok(await me.page(`/api/artifacts/${copy.id}`), "the copy").json;
  assert.equal(its.basedOn?.id, inside.id);
  assert.match((await me.page(`/api/artifacts/${copy.id}/doc/tabs/t1`)).text, new RegExp(word));
  await opens(copy.id);

  for (const [p, o] of [["/api/folders", {}], ["/api/folders", { json: { name: "x" } }], [`/api/search?q=x&folder=a`, {}], [`/api/search?q=x&archived=1`, {}]]) {
    const no = await me.page(p, o);
    assert.ok([400, 404].includes(no.status), `${p} ${no.status}`);
    assert.match(no.json.error, /aren't on the hosted site yet/);
  }
  for (const json of [{ folder: "x" }, { archived: true }]) assert.equal((await me.page(`/api/artifacts/${inside.id}`, { method: "PATCH", json })).status, 400);
});

test("home, the Trash and back, an agent over MCP, another site, signing out", { skip }, async () => {
  const d = await make("doc", "Walked away");
  assert.match(ok(await me.open("/renders"), "home").text, /Walked away/);
  assert.ok(ok(await me.page("/api/artifacts"), "list").json.some((a) => a.id === d.id));

  // An agent, with a token made on Connect.
  const t = ok(await me.page("/api/tokens", { json: { name: "walk" } }), "a token").json.token;
  const call = async (method, params, auth = { authorization: `Bearer ${t}` }) => raw("/api/mcp", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...auth } });
  ok(await call("initialize", { protocolVersion: "2025-06-18" }), "initialize");
  assert.ok(ok(await call("tools/list"), "tools").json.result.tools.length > 20);
  const got = ok(await call("tools/call", { name: "get_doc", arguments: { id: d.id } }), "get_doc").json.result;
  assert.equal(got.isError, false, got.content[0].text);
  assert.equal((await call("tools/list", {}, {})).status, 401, "no token, no tools");
  // The native app opens a render's page with its token, then goes on with its cookies.
  ok(await raw(`/a/${d.id}`, { headers: { authorization: `Bearer ${t}`, cookie: [...me.jar].map(([k, c]) => `${k}=${c.value}`).join("; "), "sec-fetch-site": "none", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" } }), "the app's web view");
  ok(await raw(`/api/artifacts/${d.id}/comments`, { headers: { authorization: `Bearer ${t}` } }), "the app's own request");
  ok(await raw(`/api/artifacts/${d.id}/comments`, { method: "POST", body: '{"text":"from the app"}', headers: { authorization: `Bearer ${t}`, "content-type": "application/json" } }), "the app's own comment");

  // Another site's page, with the person's cookies: nothing.
  const all = [...me.jar].map(([k, c]) => `${k}=${c.value}`).join("; ");
  const evil = { cookie: all, origin: "https://evil.example", "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors", "sec-fetch-dest": "empty", "content-type": "text/plain" };
  assert.equal((await raw(`/api/artifacts/${d.id}/comments`, { method: "POST", body: '{"text":"no"}', headers: evil })).status, 403);
  assert.equal((await raw(`/api/artifacts/${d.id}`, { headers: evil })).status, 403);

  // A board's frame has no session: what it loads doesn't end the pass, and signed out it gets a 401, not a sign-in page.
  const had = me.jar.get("or_files")?.value;
  assert.ok(had, "the pass for a board's files");
  await me.inFrame("/_blob/0123456789abcdef0123456789abcdef");
  await me.inFrame(`/a/${d.id}/files/assets/film.mp4`, "video");
  assert.equal(me.jar.get("or_files")?.value, had);
  assert.equal((await browser().page(`/a/${d.id}/files/doc/t1.md`)).status, 401);
  assert.equal((await browser().inFrame(`/a/${d.id}/files/assets/x.mp4`)).status, 401);

  ok(await me.page(`/api/renders/${d.id}/delete`, { method: "POST", headers: { accept: "application/json" } }), "to the Trash");
  assert.equal((await me.page(`/api/artifacts/${d.id}`)).status, 404);
  assert.match((await me.open(`/a/${d.id}`)).text, /In the <em>Trash/);
  assert.match(ok(await me.open("/trash"), "the Trash").text, /Walked away/);
  ok(await me.page(`/api/renders/${d.id}/restore`, { method: "POST", headers: { accept: "application/json" } }), "back");
  await opens(d.id);

  const out = await me.page("/api/auth/signout", { method: "POST" });
  assert.equal(new URL(out.headers.location, SITE).pathname, "/signin");
  assert.equal(me.jar.size, 0, [...me.jar.keys()].join());
  assert.equal((await me.page("/api/artifacts")).status, 401);
  assert.match((await me.open(`/a/${d.id}`)).headers.location, /\/signin\?next=/);
});
