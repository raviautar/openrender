// What an agent hears of a screenshot it puts in a design system (lib/picture-read.mjs): the colours, boxes, corners and
// lines as they are in the pixels, not as an eye guesses them. The pictures are drawn here, soft edges and all.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { writePng } from "../lib/png.mjs";
import { readScreen } from "../lib/picture-read.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

// Boxes {x, y, w, h, r, fill, line: {px, hex}} on a ground, each pixel by how much of it a box covers (4 × 4 points).
function draw(W, H, ground, boxes) {
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), px = Buffer.alloc(W * H * 4, 255), g = rgb(ground);
  for (let i = 0; i < W * H; i++) for (let k = 0; k < 3; k++) px[i * 4 + k] = g[k];
  const inside = (b, x, y) => { const dx = Math.max(b.x + b.r - x, x - (b.x + b.w - b.r), 0), dy = Math.max(b.y + b.r - y, y - (b.y + b.h - b.r), 0); return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h && dx * dx + dy * dy <= b.r * b.r; };
  const paint = (b, hex) => { const c = rgb(hex); for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) { let n = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) n += inside(b, x + (i + 0.5) / 4, y + (j + 0.5) / 4); if (n) for (let k = 0, at = (y * W + x) * 4; k < 3; k++) px[at + k] = Math.round(px[at + k] + ((c[k] - px[at + k]) * n) / 16); } };
  for (const b of boxes) { if (b.line) paint(b, b.line.hex); const l = b.line?.px || 0; paint({ x: b.x + l, y: b.y + l, w: b.w - 2 * l, h: b.h - 2 * l, r: Math.max(0, b.r - l) }, b.fill); }
  return writePng(px, W, H);
}
const SCREEN = draw(900, 600, "#fbf7ee", [
  { x: 40, y: 40, w: 820, h: 220, r: 28, fill: "#23443a" }, { x: 70, y: 180, w: 124, h: 49, r: 14, fill: "#c0673a" },
  { x: 40, y: 300, w: 260, h: 120, r: 20, fill: "#ffffff", line: { px: 1, hex: "#e4e2d6" } }, { x: 320, y: 300, w: 260, h: 120, r: 20, fill: "#ffffff", line: { px: 1, hex: "#e4e2d6" } },
  { x: 40, y: 460, w: 400, h: 48, r: 12, fill: "#ffffff", line: { px: 2, hex: "#b3352b" } }, { x: 480, y: 460, w: 128, h: 27, r: 13.5, fill: "#7c9a5e" }, { x: 640, y: 460, w: 126, h: 48, r: 0, fill: "#d9582b" },
  { x: 640, y: 530, w: 126, h: 42, r: 10, fill: "#fbf7ee", line: { px: 1, hex: "#23443a" } }]);

test("colours exactly, boxes with their corners and lines, the same ones counted together", () => {
  const r = readScreen(SCREEN);
  assert.deepEqual(r.colours.map((c) => c.hex).sort(), ["#23443a", "#7c9a5e", "#b3352b", "#c0673a", "#d9582b", "#e4e2d6", "#fbf7ee", "#ffffff"].sort(), "and none that is only a soft edge");
  const box = (hex, w) => r.boxes.find((b) => b.hex === hex && b.w === w);
  for (const [hex, w, h, corner, n, line] of [["#23443a", 820, 220, 28, 1], ["#c0673a", 124, 49, 14, 1], ["#ffffff", 260, 120, 20, 2, { px: 1, hex: "#e4e2d6" }], ["#ffffff", 400, 48, 12, 1, { px: 2, hex: "#b3352b" }], ["#d9582b", 126, 48, 0, 1], ["#fbf7ee", 126, 42, 10, 1, { px: 1, hex: "#23443a" }]]) {
    const b = box(hex, w);
    assert.ok(b, `${hex} ${w}: ${JSON.stringify(r.boxes)}`);
    assert.ok(Math.abs(b.corner - corner) <= 1, `${hex}: ${b.corner}, drawn ${corner}`);
    assert.deepEqual([b.h, b.n, b.line], [h, n, line]);
  }
  assert.equal(box("#7c9a5e", 128).corner, 13, "a pill: half its height");
});

test("a photo, an icon and what isn't a PNG say nothing", () => {
  const noise = Buffer.alloc(300 * 200 * 4, 255);
  for (let i = 0, s = 7; i < noise.length; i++) if (i % 4 !== 3) noise[i] = (s = (s * 1103515245 + 12345) & 0x7fffffff) >> 16 & 255;
  assert.equal(readScreen(writePng(noise, 300, 200)), null);
  assert.equal(readScreen(draw(64, 64, "#ffffff", [])), null);
  assert.equal(readScreen(Buffer.from("not a picture")), null);
});

let S, T, dir;
before(async () => {
  S = await startServer({ watch: false }); dir = fs.mkdtempSync(path.join(os.tmpdir(), "screens-"));
  const client = { async call(method, p, body, { raw = false, type } = {}) {
    const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
    if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
  } };
  T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
});
after(async () => { await S.stop(); fs.rmSync(dir, { recursive: true, force: true }); });

test("an agent hears them when it puts screenshots in a design system, in one call or one by one; not for a logo", async () => {
  const id = JSON.parse(await T.call("create_artifact", { type: "design-system", title: "Fjellro" })).id, file = path.join(dir, "Screenshot 1.png");
  fs.writeFileSync(file, SCREEN);
  const one = await T.call("upload_design_system_asset", { id, path: "assets/Screens/home.png", from: file });
  assert.match(one, /exact; take these over what you see[^\n]*\n- home\.png: 900 × 600 px\. Colours: #fbf7ee 5\d%, #23443a 3\d%, #ffffff 1\d%[^\n]*Boxes: 820 × 220 #23443a corners 28;/);
  const many = await T.call("write_design_system", { id, files: { "assets/Screens/2.png": { from: file }, "assets/Logos/mark.png": { from: file } } });
  assert.match(many, /- 2\.png: 900 × 600 px/);
  assert.doesNotMatch(many, /- mark\.png/);
});
