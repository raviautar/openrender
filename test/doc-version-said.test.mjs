// A doc's version says a table or a picture that came or went by name ("a table removed"), not as a line among
// lines: the version before a table was deleted ten steps ago is the one to find in the list (lib/docs.mjs docChanges).
import { test } from "node:test";
import assert from "node:assert/strict";
import { docChanges } from "../lib/docs.mjs";

const v = (md, title = "Tab 1") => ({ tabs: [{ id: "t1", title }], md: { t1: md } });
const TABLE = "| Day | Rise |\n|---|---|\n| Mon | 2x |\n| Tue | 3x |\n";

test("a table deleted, then lines typed: the version says the table", () => {
  assert.equal(docChanges(v(`Feeding log.\n\n${TABLE}\nKeep it warm.\n`), v("Feeding log.\n\nKeep it warm.\n\nDay six.\n\nDay seven.\n")), "a table removed · 2 lines added");
  assert.equal(docChanges(v("Feeding log.\n"), v(`Feeding log.\n\n${TABLE}`)), "a table added");
  assert.equal(docChanges(v(`A.\n\n${TABLE}\nB.\n\n${TABLE}`), v("A.\n\nB.\n")), "2 tables removed");
});

test("a picture that went, and one that came, by name", () => {
  assert.equal(docChanges(v("Loaf.\n\n![The loaf](loaf.png)\n"), v("Loaf.\n")), "a picture removed");
  assert.equal(docChanges(v("Loaf.\n"), v("Loaf.\n\n![The loaf](loaf.png)\n\n![The oven](oven.png)\n")), "2 pictures added");
});

test("a table changed inside stays a changed line; words alone are counted as before", () => {
  assert.equal(docChanges(v(`Log.\n\n${TABLE}`), v(`Log.\n\n${TABLE.replace("3x", "4x")}`)), "1 line changed");
  assert.equal(docChanges(v("One.\n"), v("One.\n\nTwo.\n")), "1 line added");
});
