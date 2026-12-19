// A link cut off or typed by hand may hold a % that is no code: the render opens all the same, at that page when there is one.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { openBoard, shown, document } from "./wb-page.mjs";
import * as ui from "../viewer/ui.js";
import { playTarget } from "../viewer/play.js";

test("a % that is no code stays as it is", () => {
  assert.equal(ui.decoded("#page-50%"), "#page-50%");
  assert.equal(ui.decoded("#page-a%20b"), "#page-a b");
  assert.equal(playTarget("#play-50%", { "50%.dc.html": {} }), "50%.dc.html");
});

test("a whiteboard opens from a link with a stray %, on its first page", async () => {
  location.hash = "#page-50%";
  await openBoard({ v: 2, pages: [{ id: "p1", name: "Page 1" }], order: ["a"], items: { a: { kind: "sticky", page: "p1", x: 0, y: 0, w: 180, h: 180, text: "a" } } });
  assert.equal(shown().items.a.text, "a");
  assert.equal(document.querySelector("#page-name").textContent, "Page 1");
});

test("no page reads its address with a decode that can throw", () => {
  const dir = new URL("../viewer/", import.meta.url);
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith(".js"))) {
    for (const line of fs.readFileSync(new URL(f, dir), "utf8").split("\n")) if (/decodeURIComponent\([^)]*(location|hash)/.test(line)) assert.match(line, /try/, `${f}: ${line.trim()}`);
  }
});
