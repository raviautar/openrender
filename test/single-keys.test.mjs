// The Single-key shortcuts switch holds on a whiteboard too (its tools, its zoom keys), and ? opens the list of keys on
// every kind that has one, only while nobody types.
import test from "node:test";
import assert from "node:assert/strict";
import { openBoard, net, key, view, document, stage } from "./wb-page.mjs";
import * as keys from "../viewer/keys.js";

await openBoard({ v: 2, pages: [{ id: "p1", name: "Page 1" }], order: ["a"], items: { a: { kind: "sticky", page: "p1", x: 0, y: 0, w: 180, h: 180, text: "a" } } });
const tool = () => document.querySelectorAll("#toolbar [data-tool]").find((b) => b.getAttribute("aria-pressed") === "true")?.dataset.tool;

test("a whiteboard's one-key tools and zoom keys do nothing while the switch is off", () => {
  globalThis.openRender.zoomTo(0.5);
  keys.setSingleKeys(false);
  try {
    key("s");
    assert.equal(tool(), "select");
    key(")", { shiftKey: true, code: "Digit0" });
    assert.equal(view().z, 0.5);
    key("0", { metaKey: true, code: "Digit0" });
    assert.equal(view().z, 1, "with Cmd it still zooms");
  } finally { keys.setSingleKeys(true); }
  key("s");
  assert.equal(tool(), "sticky");
  key("Escape");
  globalThis.openRender.zoomTo(0.5);
  key(")", { shiftKey: true, code: "Digit0" });
  assert.equal(view().z, 1);
});

test("? asks for the list of keys, not while typing, with the switch off, over a menu, or where there is no list", () => {
  const at = (target, o = {}) => ({ key: "?", shiftKey: true, target, ...o });
  for (const kind of ["design", "whiteboard", "slides", "code"]) assert.equal(keys.asksShortcuts(at(stage), kind), true, kind);
  assert.equal(keys.asksShortcuts({ key: "/", metaKey: true, target: stage }, "design"), true);
  for (const kind of ["doc", "sheet", "data", "design-system"]) assert.equal(keys.asksShortcuts({ key: "/", metaKey: true, target: stage }, kind), false, kind);
  assert.equal(keys.asksShortcuts(at(stage, { defaultPrevented: true }), "design"), false, "it went into a text");
  const field = document.createElement("input"), menu = document.createElement("div");
  document.body.append(field);
  assert.equal(keys.asksShortcuts(at(field), "design"), false);
  menu.className = "menu";
  document.body.append(menu);
  assert.equal(keys.asksShortcuts(at(stage), "design"), false);
  menu.remove();
  keys.setSingleKeys(false);
  assert.equal(keys.asksShortcuts(at(stage), "design"), false);
  assert.equal(keys.asksShortcuts({ key: "/", ctrlKey: true, target: stage }, "design"), true);
  keys.setSingleKeys(true);
  assert.equal(net.posts.length, 0);
});
