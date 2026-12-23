// A render opened from a search on a phone: the find bar holds the words and the page is at the match, with the
// keyboard down. Showing the match selects its words in a doc, which would leave the focus (and so the keyboard) there.
import test from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

const { win } = makeWindow();
const { document } = win;
let touch = true;
Object.assign(globalThis, { document, window: globalThis, addEventListener: win.addEventListener, removeEventListener() {}, matchMedia: () => ({ matches: touch, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} } });
const { initFind } = await import("../viewer/find.js");

function editable() {
  const ed = document.createElement("div");
  ed.isContentEditable = true;
  let focused = false;
  ed.focus = () => { focused = true; document.activeElement = ed; };
  ed.blur = () => { focused = false; if (document.activeElement === ed) document.activeElement = document.body; };
  document.body.append(ed);
  return { ed, focused: () => focused };
}

test("on a phone, a match shown from a search's link leaves the doc's words without the focus, so no keyboard", async () => {
  document.activeElement = document.body;
  const { ed, focused } = editable();
  let shown = 0;
  const find = initFind({ search: async () => [{ label: "The zebra supplier", go: () => { shown++; ed.focus(); } }] });
  await find.open("zebra");
  assert.equal(shown, 1);
  assert.equal(focused(), false);
  assert.notEqual(document.activeElement, document.querySelector("#find-bar input"));
  find.close();
});
