// A big design's small pictures on the hosted site (site/lib/supabase/host.mjs, lib/thumbs.mjs): the page asks for those
// of the boards in view and just around it, and the instance fetches only the pictures those boards show to take them
// (a big design has hundreds, 73 MB). The others come when somebody gets there, or a few at a time while the page is
// left alone (&more=), each with only its own pictures.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { hosted } from "./fake-supabase.mjs";
import { writePng } from "../lib/png.mjs";

const picture = (n) => {
  const px = Buffer.alloc(8 * 8 * 4, n * 40);
  for (let i = 3; i < px.length; i += 4) px[i] = 255;
  const png = writePng(px, 8, 8);
  return { rel: `assets/${crypto.createHash("sha256").update(png).digest("hex").slice(0, 32)}.png`, png };
};

// A stand-in for Chrome that writes a picture of whatever it is asked for, and notes which.
function standIn(dir) {
  const f = path.join(dir, "browser.mjs"), log = path.join(dir, "browser.log");
  fs.writeFileSync(f, `#!${process.execPath}
import fs from "node:fs";
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, a.at(-1) + "\\n");
const shot = a.find((x) => x.startsWith("--screenshot=")).slice(13);
fs.writeFileSync(shot, "PICTURE"); process.stderr.write("7 bytes written to file " + shot + "\\n");
`);
  fs.chmodSync(f, 0o755);
  return { path: f, runs: () => { try { return fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean); } catch { return []; } } };
}

test("hosted: a page's small pictures are taken for the boards it names, with only the pictures those boards show", async (t) => {
  const H = hosted(t), a = H.person("00000000-0000-4000-8000-0000000000b7");
  const id = await a.make("design", "Many pictures");
  const pics = [1, 2, 3, 4].map(picture);
  for (const p of pics) assert.equal((await a.call("PUT", `/api/artifacts/${id}/files/${p.rel}`, p.png)).status, 200);
  // four boards, each showing its own picture (the fourth through a style sheet of the design's own)
  const ops = [1, 2, 3].map((n) => ({ op: "board.add", file: `b${n}.dc.html`, entry: { x: n * 500, y: 0, w: 390, h: 844, title: `Screen ${n}` }, html: `<!doctype html><img src="../${pics[n - 1].rel}">` }));
  ops.push({ op: "board.add", file: "b4.dc.html", entry: { x: 2000, y: 0, w: 390, h: 844, title: "Screen 4" }, html: `<!doctype html><link rel="stylesheet" href="four.css"><div class="hero"></div>` });
  assert.equal((await a.call("POST", `/api/artifacts/${id}/canvas/ops`, { ops })).status, 200);
  assert.equal((await a.call("PUT", `/api/artifacts/${id}/files/project/four.css`, Buffer.from(`.hero { background: url(../${pics[3].rel}); }`))).status, 200);

  // A new instance, as a cold function is, with a browser.
  const dir = fs.mkdtempSync(path.join(H.tmpRoot, "browser-"));
  const B = standIn(dir);
  const cold = H.newHost({ browser: { path: B.path, ready: async () => B.path } }), asked = [];
  H.db.H.wait = async (i) => { if (i.op === "download") asked.push(i.p); };
  const pictures = () => asked.filter((p) => /\.png$|\.blobs\//.test(p) && !/\.dc\.html$|\.css$/.test(p)).length;
  const thumbs = async (q) => (await a.call("GET", `/api/artifacts/${id}/thumbs?${q}`, null, cold)).body;

  // The page names the board in view: only it is taken, with only its picture.
  const first = await thumbs("boards=b1.dc.html");
  assert.deepEqual([first.pending, first.left], [1, 4], "one to take now, four missing in all");
  await cold.settle(a.ctx.supabase, a.ctx.user, 20000);
  assert.equal(B.runs().length, 1, "one picture taken");
  assert.match(B.runs()[0], /b1\.dc\.html/);
  assert.equal(pictures(), 1, "only the picture board 1 shows came down");

  // Left alone, a few more: the next one missing, with its own picture only.
  const more = await thumbs("boards=&more=1");
  assert.deepEqual([Object.keys(more.thumbs), more.pending], [["b1.dc.html"], 1]);
  await cold.settle(a.ctx.supabase, a.ctx.user, 20000);
  assert.equal(B.runs().length, 2);
  assert.equal(pictures(), 2, "and now the one board 2 shows");

  // A board that shows its picture through the design's style sheet gets that picture too.
  await thumbs("boards=b4.dc.html");
  await cold.settle(a.ctx.supabase, a.ctx.user, 20000);
  assert.match(B.runs().at(-1), /b4\.dc\.html/);
  assert.equal(pictures(), 3, "the one its style sheet shows");
  assert.ok(!asked.some((p) => p.includes(pics[2].rel.split("/")[1])), "board 3's picture is still in the bucket");
  const left = await thumbs("peek=1");
  assert.deepEqual([Object.keys(left.thumbs).sort(), left.left], [["b1.dc.html", "b2.dc.html", "b4.dc.html"], 1]);
});

