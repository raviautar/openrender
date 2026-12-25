// A workbook on a dark page: its colours are picked for white paper, so what has no colour of its own on a light fill is
// written dark, and dark blue, black and dark lines without a fill get lighter in their own hue.
import test from "node:test";
import assert from "node:assert/strict";
import { hexOf, inkOn, lineOn, contrast, rgbOf } from "../viewer/sheet-ink.js";

const BG = "#151d30", INK = "#e5ebf9", MUTED = "#a3b0cc";

test("letters without a colour of their own can be read on every fill of Excel's palette", () => {
  for (const fill of ["#d9e1f2", "#f2f2f2", "#ffc7ce", "#ffeb9c", "#c6efce", "#ffff00", "#ffffff", "#8ea9db", "#808080", "#305496", "#1f4e78", "#000000", "#ff0000", "#fff"])
    for (const own of [INK, MUTED]) assert.ok(contrast(inkOn(null, own, fill, BG), fill) >= 3.9, `${own} on ${fill}: ${inkOn(null, own, fill, BG)}`);
  assert.equal(inkOn(null, INK, "#1f4e78", BG), INK, "the page's own where it can be read");
});

test("a colour somebody chose stays as it is on a fill, and gets lighter in its own hue on the dark page", () => {
  assert.equal(inkOn("#9c0006", INK, "#ffc7ce", BG), "#9c0006");
  for (const c of ["#0000ff", "#000000", "#1f4e78", "#c00000", "#7f7f7f"]) assert.ok(contrast(inkOn(c, INK, null, BG), BG) >= 4.5, c);
  const [r, g, b] = rgbOf(inkOn("#0000ff", INK, null, BG));
  assert.ok(b > r + 60 && b > g + 60, `still blue: ${r}, ${g}, ${b}`);
  assert.equal(inkOn("#7bd88f", INK, null, BG), "#7bd88f", "one that can be read is left alone");
  assert.equal(inkOn(null, INK, null, BG), INK);
  assert.ok(contrast(lineOn("#000000", BG), BG) >= 2.5, "a black border");
});

test("colours written another way, and names nobody can work out", () => {
  assert.deepEqual([rgbOf("#abc"), rgbOf("rgb(1, 2, 3)"), rgbOf("rgba(1 2 3 / 0.5)"), rgbOf("#11223344"), rgbOf("tomato"), rgbOf(null)], [[170, 187, 204], [1, 2, 3], [1, 2, 3], [17, 34, 51], null, null]);
  assert.equal(inkOn("tomato", INK, null, BG), "tomato");
});

test("a colour written any way people do is one #rrggbb; one that lets through is as it looks on white; the rest is none", () => {
  for (const [said, hex] of Object.entries({ yellow: "#ffff00", "Light Green": "#90ee90", "dark-grey": "#a9a9a9", "#Ff0": "#ffff00", "#fde68a": "#fde68a", ffcc00: "#ffcc00", "#ff000080": "#ff7f7f", "rgb(255, 0, 0)": "#ff0000", "rgba(0 0 255 / 50%)": "#8080ff",
    "rgb(100%,0%,0%)": "#ff0000", "hsl(120, 100%, 25%)": "#008000", "hsl(210deg 50% 40%)": "#336699" })) assert.equal(hexOf(said), hex, said);
  for (const none of ["", null, undefined, "none", "reddish", "brand/accent", "rgb(1,2)", "rgb(a,b,c)", "hsl(1,2,3)", "var(--accent)", "url(x)", "constructor", 7]) assert.equal(hexOf(none), null, String(none));
});
