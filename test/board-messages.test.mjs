// What a board says is saved only when that board says it (viewer/inspect.js asks saidByBoard): any frame or opener can post a message.
import { test } from "node:test";
import assert from "node:assert/strict";
import { saidByBoard } from "../viewer/board-source.js";

test("a board's words are taken from its own frame only", () => {
  const home = {}, other = {}, opener = {};
  assert.equal(saidByBoard({ source: home }, "Home.dc.html", home), true);
  assert.equal(saidByBoard({ source: other }, "Home.dc.html", home), false, "another board writing as this one");
  assert.equal(saidByBoard({ source: opener }, "Home.dc.html", home, "Home.dc.html"), false, "a page that opened this one");
  assert.equal(saidByBoard({ source: other }, "Gone.dc.html", null), false);
  assert.equal(saidByBoard({ source: null }, "Home.dc.html", home), false, "a window already closed");
  assert.equal(saidByBoard({ source: null }, "Home.dc.html", null, "Home.dc.html"), true, "the last words of the frame being typed in, taken away meanwhile");
  assert.equal(saidByBoard({ source: home }, undefined, home), false);
});
