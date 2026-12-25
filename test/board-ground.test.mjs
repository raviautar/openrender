// An artboard's background in Properties (viewer/board-edits.js groundOf, withGround): the page's own ground, or that of
// the element that covers it, and only that is changed.
import test from "node:test";
import assert from "node:assert/strict";
import { groundOf, withGround } from "../viewer/board-edits.js";
import { BLANK_BOARD } from "../viewer/canvas-ops.js";

const box = { w: 1080, h: 1080 }, board = (inner, css = "") => `<!doctype html>\n<html><head><meta charset="utf-8"></head><body>\n<x-dc><helmet>${css ? `<style>${css}</style>` : ""}</helmet>${inner}</x-dc>\n</body></html>\n`;

test("a new artboard's ground is the page's own; in another colour nothing else changes", () => {
  assert.deepEqual(groundOf(BLANK_BOARD, box), { colour: "#fff" });
  const next = withGround(BLANK_BOARD, "#fde68a");
  assert.equal(next, BLANK_BOARD.replace("background:#fff", "background:#fde68a"));
  assert.deepEqual(groundOf(next, box), { colour: "#fde68a" });
});

test("the last rule for the page counts; without one it gets a rule of its own", () => {
  const two = board("<h1>A</h1>", "body{margin:0;background:#fff}.body{background:red}main,body { color: red; background-color : rgb(1, 2, 3) ; }");
  assert.equal(groundOf(two, box).colour, "rgb(1, 2, 3)");
  assert.match(withGround(two, "#000000"), /background-color : #000000;/);
  assert.match(withGround(two, "#000000"), /body\{margin:0;background:#fff\}\.body\{background:red\}/);
  const none = board("<h1>A</h1>");
  assert.deepEqual(groundOf(none, box), { colour: null });
  assert.equal(groundOf(withGround(none, "#123456"), box).colour, "#123456");
  assert.equal(groundOf(withGround(`<x-dc><h1>A</h1></x-dc>`, "#123456"), box).colour, "#123456");
});

test("an element as large as the artboard carries the ground; one that isn't doesn't", () => {
  const at = (st) => groundOf(board(`<div style="${st}"><h1>A</h1></div>`, "body{background:#fff}"), box);
  for (const st of ["width:1080px;height:1080px;background:#0a0a23", "min-height:100vh;background:#0a0a23", "position:absolute;inset:0;background-color:#0a0a23", "width:100%;height:100%;background:#0a0a23"]) assert.deepEqual(at(st), { colour: "#0a0a23", path: [0, 0], tag: "div" }, st);
  for (const st of ["height:300px;background:#0a0a23", "width:50%;height:100%;background:#0a0a23", "height:100%", "height:100%;background:transparent"]) assert.deepEqual(at(st), { colour: "#fff" }, st);
  assert.deepEqual(at("height:100%;background:url(a.png)"), { colour: "", path: [0, 0], tag: "div" }, "a picture: no plain colour");
});

test("a whole web page as an artboard, without our own tags: its ground is changed too", () => {
  const page = (head, body) => `<!doctype html><html><head><title>A</title>${head}</head><body${body}><h1>A</h1></body></html>`;
  for (const [head, body, was] of [["", "", null], ["<style>body{margin:0}</style>", "", null], ["<style>body{background:#fff}</style>", ' class="a" style="margin:0; background: #eee"', "#eee"], ["", " style='background-color:#eee;color:red'", "#eee"]]) {
    const text = page(head, body), next = withGround(text, "#123456");
    assert.equal(groundOf(text, box).colour, was, text);
    assert.equal(groundOf(next, box).colour, "#123456", next);
    assert.match(next, /<h1>A<\/h1><\/body><\/html>$/);
    if (was) assert.equal(next, text.replace("#eee", "#123456"), "nothing else is touched");
  }
});
