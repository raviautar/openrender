// What a toast says when something went wrong: a person's words, not the browser's or the API's.

import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
const { plainError } = await import("../viewer/ui.js");

test("the browser's words for no connection, and the API's for a render that is gone, are said plainly", () => {
  for (const s of ["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."])
    assert.equal(plainError(s), "OpenRender can't be reached. Try again in a moment.");
  assert.equal(plainError("Not saved: Failed to fetch. Your words stay here."), "Not saved: OpenRender can't be reached. Your words stay here.");
  assert.equal(plainError("no artifact 4fk-2_x"), "This render isn't here any more. It may be in the Trash.");
  assert.equal(plainError("Couldn't move it: no artifact abc1"), "Couldn't move it: this render isn't here any more");
});

test("a reason that stands alone starts with a capital, a file's name stays as it is, and signed out is still found", () => {
  assert.equal(plainError("that tab was deleted"), "That tab was deleted");
  assert.equal(plainError("app.js isn't valid"), "app.js isn't valid");
  assert.match(plainError("You're signed out."), /signed out/);
  assert.equal(plainError(undefined), "");
});
