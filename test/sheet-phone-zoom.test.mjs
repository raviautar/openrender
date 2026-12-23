// A sheet on a phone: it opens with its first block whole when that only just misses the width, and a tapped chart
// comes whole into view.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openingZoom, chartZoom, MIN_ZOOM, HH, HW } from "../viewer/sheet-grid.js";

test("a block a little wider than a phone opens zoomed out just enough to show its last column", () => {
  const z = openingZoom(390, 412);
  assert.ok(z < 1 && z >= 0.94, String(z));
  assert.ok(412 * z <= 390);
});

test("a block that fits, a much wider sheet and a computer's screen all open at 100%", () => {
  assert.equal(openingZoom(390, 380), 1);
  assert.equal(openingZoom(390, 900), 1);
  assert.equal(openingZoom(1280, 1400), 1);
  assert.equal(openingZoom(0, 500), 1);
});

test("a chart wider than a phone gets the zoom at which it fits beside the row numbers", () => {
  const z = chartZoom({ w: 390, h: 700 }, HW, HH, 400, 260);
  assert.ok(z < 1, String(z));
  assert.ok((HW + 400 + 8) * z <= 390);
});

test("a tall chart fits by its height, and one that fits already stays at 100%", () => {
  const z = chartZoom({ w: 390, h: 400 }, HW, HH + 23, 300, 500);
  assert.ok((HH + 23 + 500 + 8) * z <= 400, String(z));
  assert.equal(chartZoom({ w: 1200, h: 800 }, HW, HH, 480, 300), 1);
});

test("a huge chart never takes the sheet below its smallest zoom", () => {
  assert.equal(chartZoom({ w: 390, h: 700 }, HW, HH, 3000, 300), MIN_ZOOM);
});
