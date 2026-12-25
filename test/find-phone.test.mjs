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

test("a sheet's find: the page knows how high the bar is, so the grid begins under it on a phone, and the bar steps aside from a cell it lies over", async () => {
  touch = false;
  const at = (left) => ({ left, top: 120, right: left + 92, bottom: 142 }), hits = [900, 100, null].map((x) => ({ label: "a cell", go() {}, ...(x == null ? {} : { box: () => at(x) }) }));
  const find = initFind({ search: async () => hits, setup: { toggles: [["whole", "Whole cell"]] } });
  await find.open();
  const bar = document.querySelector("#find-bar"), aside = () => bar.classList.contains("aside");
  assert.equal(document.body.style.getPropertyValue("--find-room"), `${(bar.offsetHeight || 0) + 14}px`);
  bar.getBoundingClientRect = () => (aside() ? { left: 60, right: 530, top: 104, bottom: 170 } : { left: 798, right: 1268, top: 104, bottom: 170 });
  await find.open("cell"); assert.equal(aside(), true, "over the cell at the right");
  const next = () => bar.dispatchEvent({ type: "click", bubbles: true, target: bar.querySelector('[data-f="next"]'), preventDefault() {}, stopPropagation() {} });
  next(); assert.equal(aside(), false, "the next one is at the left: back where it was");
  next(); assert.equal(aside(), false);
  find.close();
  assert.equal(document.body.style.getPropertyValue("--find-room"), "0px");
});
