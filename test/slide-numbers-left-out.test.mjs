// A slide of big numbers given two of them has two: the others stood there as grey examples ("8:15", "90%", "What the
// number counts") on the person's page. One, two or three share the width; a slide made by hand keeps its four to fill in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { layoutHtml } from "../viewer/slide-layouts.js";

const stats = (html) => (html.match(/class="oa-stat"/g) || []).length, columns = (html) => /grid-template-columns: ([^;]+);/.exec(html)?.[1];
test("only the numbers that were given are on the slide", () => {
  const two = layoutHtml("numbers", { title: "We're hiring 2", figure1: "2", label1: "support hires", figure2: "10k", label2: "users to support" });
  assert.equal(stats(two), 2);
  assert.doesNotMatch(two, /8:15|90%/);
  assert.equal(columns(two), "1fr 1fr");
  const one = layoutHtml("numbers", { title: "Users", figure1: "10k", label1: "users" });
  assert.deepEqual([stats(one), columns(one)], [1, "1fr"]);
  const three = layoutHtml("numbers", { figure1: "1", figure2: "2", figure3: "3" });
  assert.deepEqual([stats(three), columns(three)], [3, "1fr 1fr 1fr"]);
  assert.match(three, /What the number counts/, "a number without its words still asks for them");
  assert.deepEqual([stats(layoutHtml("numbers", { figure1: "1", figure2: "2", figure3: "3", figure4: "4" })), stats(layoutHtml("numbers")), stats(layoutHtml("numbers", { title: "Later" }))], [4, 4, 4]);
});
