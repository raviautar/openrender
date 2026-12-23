// A picture brought in is a design with it on a board of its shape; the next ones go on it, a board each. A .txt is a
// doc of its words as they are (a table saved as text, a sheet). A PDF is refused with what to do. Made-up content.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { writePng } from "../lib/png.mjs";
import { startServer } from "./helpers.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });
const send = async (name, body, q = "") => { const res = await fetch(`${S.url}/api/artifacts/import?file=${encodeURIComponent(name)}${q}`, { method: "POST", headers: { "content-type": "application/zip" }, body }); return { status: res.status, r: await res.json() }; };
const get = async (p) => (await fetch(S.url + p)).json();
const png = (w, h) => writePng(Buffer.alloc(w * h * 4, 120), w, h);

test("a picture is a design named after it, the picture on a board of its own shape; the next one is a board beside it", async () => {
  const { status, r } = await send("Ride 1.png", png(400, 300));
  assert.equal(status, 201);
  assert.deepEqual([r.type, r.title, r.boards], ["design", "Ride 1", 1]);
  let c = (await get(`/api/artifacts/${r.id}/canvas`)).canvas;
  const [first] = Object.entries(c.boards);
  assert.equal(first[0], "Ride-1.dc.html");
  assert.deepEqual([first[1].w, first[1].h, first[1].title], [400, 300, "Ride 1"]);
  const html = await (await fetch(`${S.url}/a/${r.id}/files/project/Ride-1.dc.html`)).text();
  assert.match(html, /<img src="\.\.\/assets\/Ride-1\.png" alt="Ride 1">/);
  assert.equal((await fetch(`${S.url}/a/${r.id}/files/assets/Ride-1.png`)).status, 200);
  // A big one is made smaller to 1600 on its long side; it goes beside the first.
  const add = await fetch(`${S.url}/api/artifacts/${r.id}/canvas/picture?file=${encodeURIComponent("Ride 2.png")}`, { method: "POST", body: png(3200, 1600) });
  assert.equal(add.status, 201);
  assert.equal((await add.json()).board, "Ride-2.dc.html");
  c = (await get(`/api/artifacts/${r.id}/canvas`)).canvas;
  assert.deepEqual([c.boards["Ride-2.dc.html"].x, c.boards["Ride-2.dc.html"].w, c.boards["Ride-2.dc.html"].h], [480, 1600, 800]);
  // The same name again: a name of its own.
  const again = await fetch(`${S.url}/api/artifacts/${r.id}/canvas/picture?file=Ride%201.png`, { method: "POST", body: png(10, 10) });
  assert.equal((await again.json()).board, "Ride-1-2.dc.html");
  // Not a picture: said, and nothing made.
  const before = (await get("/api/artifacts")).length;
  const bad = await send("Logo.png", Buffer.from("not a picture"));
  assert.equal(bad.status, 400);
  assert.match(bad.r.error, /The file isn't a picture OpenRender can read: a PNG, JPEG, GIF, WebP or SVG/);
  assert.equal((await get("/api/artifacts")).length, before);
  // An SVG with a script is only ever an <img>.
  const svg = await send("Mark.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><script>alert(1)</script></svg>');
  assert.equal(svg.status, 201);
  const sh = await (await fetch(`${S.url}/a/${svg.r.id}/files/project/Mark.dc.html`)).text();
  assert.match(sh, /<img src="\.\.\/assets\/Mark\.svg"/);
  assert.doesNotMatch(sh, /<script>alert/);
});

test("a .txt is a doc of its words as they are, nothing read as Markdown; with a tab in every line it's a sheet", async () => {
  const { status, r } = await send("Notes.txt", "Meet at the *cafe* at 9.\n# not a heading\n\nBring a spare tube.\n");
  assert.equal(status, 201);
  assert.deepEqual([r.type, r.title], ["doc", "Notes"]);
  const md = (await get(`/api/artifacts/${r.id}/doc/tabs/t1`)).markdown;
  assert.equal(md.trim(), "Meet at the \\*cafe\\* at 9.\\\n\\# not a heading\n\nBring a spare tube.");      // (a line's end kept, as a break)
  const t = await send("Scores.txt", "Name\tScore\nAda\t12\nBo\t9\n");
  assert.equal(t.status, 201);
  assert.equal(t.r.type, "sheet");
});
