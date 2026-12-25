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
  assert.match(bad.r.error, /The file isn't a picture OpenRender can read: a PNG, JPEG, GIF, WebP, AVIF, BMP or SVG/);
  assert.equal((await get("/api/artifacts")).length, before);
  // An SVG with a script is only ever an <img>.
  const svg = await send("Mark.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><script>alert(1)</script></svg>');
  assert.equal(svg.status, 201);
  const sh = await (await fetch(`${S.url}/a/${svg.r.id}/files/project/Mark.dc.html`)).text();
  assert.match(sh, /<img src="\.\.\/assets\/Mark\.svg"/);
  assert.doesNotMatch(sh, /<script>alert/);
});

test("a picture is what its bytes say: a PNG named .svg and an SVG named .png are drawn, an AVIF and a BMP come in, a HEIC says what to do", async () => {
  const boardOf = async (r) => { const [[file, b]] = Object.entries((await get(`/api/artifacts/${r.id}/canvas`)).canvas.boards), html = await (await fetch(`${S.url}/a/${r.id}/files/project/${encodeURIComponent(file)}`)).text(), src = /<img src="\.\.\/([^"]+)"/.exec(html)[1]; return [b.w, b.h, src, (await fetch(`${S.url}/a/${r.id}/files/${src}`)).headers.get("content-type")]; };
  const svg = (more, inner = "") => `<svg xmlns="http://www.w3.org/2000/svg" ${more}>${inner}</svg>`;
  const avif = Buffer.concat([Buffer.from("\0\0\0\x1cftypavif\0\0\0\0avifmif1miaf", "latin1"), Buffer.from("\0\0\0\x14ispe\0\0\0\0\0\0\0\x40\0\0\0\x30", "latin1"), Buffer.from("\0\0\0\x14ispe\0\0\0\0\0\0\x01\x90\0\0\x01\x2c", "latin1"), Buffer.from("\0\0\0\x09irot\x01", "latin1"), Buffer.alloc(60)]);
  const bmp = Buffer.alloc(66); bmp.write("BM"); bmp.writeUInt32LE(54, 10); bmp.writeUInt32LE(40, 14); bmp.writeInt32LE(12, 18); bmp.writeInt32LE(-8, 22);
  for (const [name, body, want] of [
    ["Tree.svg", png(40, 30), [40, 30, "assets/Tree.png", "image/png"]],
    ["Logo.png", svg('width="20" height="10"'), [20, 10, "assets/Logo.svg", "image/svg+xml"]],
    ["Field.avif", avif, [300, 400, "assets/Field.avif", "image/avif"]],
    ["Old.bmp", bmp, [12, 8, "assets/Old.bmp", "image/bmp"]],
    ["Sheet.svg", svg('width="100mm" height="50mm"'), [378, 189, "assets/Sheet.svg", "image/svg+xml"]],
    ["Any.svg", svg('width="100%" height="100%"'), [300, 150, "assets/Any.svg", "image/svg+xml"]],
    ["Wide.svg", Buffer.from(`\ufeff${svg('width="20" height="10"')}`, "utf16le"), [20, 10, "assets/Wide.svg", "image/svg+xml"]],
  ]) {
    const { status, r } = await send(name, body);
    assert.equal(status, 201, `${name}: ${r.error}`);
    assert.deepEqual([await boardOf(r), r.notes], [want, []], name);
  }
  const heic = await send("IMG_1.jpg", Buffer.concat([Buffer.from("\0\0\0\x18ftypheic\0\0\0\0mif1heic", "latin1"), Buffer.alloc(40)]));
  assert.deepEqual([heic.status, /a HEIC picture, whatever its name says.*save it as a JPEG or PNG/.test(heic.r.error)], [400, true]);
});

test("a picture whose file stops halfway comes in as far as it goes, and says so; a whole one with a thumbnail in it doesn't", async () => {
  const part = (m, b) => Buffer.concat([Buffer.from([0xff, m, (b.length + 2) >> 8, (b.length + 2) & 255]), b]);
  const photo = Buffer.concat([Buffer.from([0xff, 0xd8]), part(0xe1, Buffer.from([...Buffer.from("thumb"), 0xff, 0xd8, 0xff, 0xd9])), part(0xc0, Buffer.from([8, 0, 30, 0, 40, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1])), part(0xda, Buffer.alloc(10)), Buffer.alloc(300, 1), Buffer.from([0xff, 0xd9])]);
  const whole = png(60, 40);
  for (const [name, b] of [["Dusk.jpg", photo], ["Dawn.png", whole]]) {
    const a = (await send(name, b)).r, cut = (await send(name, b.subarray(0, b.length - 20))).r;
    assert.deepEqual([a.notes, cut.notes], [[], ["The picture stops halfway: the end of its file is missing. Download or copy it again, then bring it in."]], name);
    const more = await fetch(`${S.url}/api/artifacts/${a.id}/canvas/picture?file=${name}`, { method: "POST", body: b.subarray(0, b.length - 20) });
    assert.match((await more.json()).notes[0], /stops halfway/);
  }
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
