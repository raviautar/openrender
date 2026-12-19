// An agent's change on the real whiteboard page (viewer/whiteboard.js): the outline is around the item, where the view
// puts it, and follows the view and the page shown.
import test from "node:test";
import assert from "node:assert/strict";
import { openBoard, net, theirs, view, document } from "./wb-page.mjs";

const { outliner } = await import("../viewer/agent-live.js");
const sticky = (x, page = "p1") => ({ kind: "sticky", page, x, y: 0, w: 180, h: 180, text: "x" });
const page = await openBoard({ v: 2, pages: [{ id: "p1", name: "Page 1" }, { id: "p2", name: "Two" }], order: ["a", "o"], items: { a: sticky(0), o: sticky(0, "p2") } });
const boxes = () => document.querySelectorAll(".al-box").filter((b) => !b.hidden);

test("an item an agent added is asked about again until the page has it, then boxed where the view puts it", async () => {
  const O = outliner("whiteboard", page), H = page.commentHost();
  theirs({ op: "item.add", id: "n", item: { kind: "sticky", page: "p1", x: 400, y: 100, w: 180, h: 180, text: "new" } });
  assert.equal(O.mark([{ item: "n", what: "added" }]), false, "the page has not read it yet");
  await page.refresh();
  assert.equal(O.mark([{ item: "n", what: "added" }]), true);
  assert.equal(boxes().length, 1);
  const s = boxes()[0].style, near = (a, b) => assert.ok(Math.abs(parseFloat(a) - b) < 0.5, `${a} is not ${b}`);
  const v = view();
  near(s.left, 400 * v.z + v.tx - 3); near(s.top, 100 * v.z + v.ty - 3); near(s.width, 180 * v.z + 6);
  H.go("p2");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(boxes().length, 0, "not on another page");
  O.go({ item: "n", what: "added" });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(H.pageId(), "p1", "a click on it goes there");
  assert.ok(boxes().length >= 1);
  assert.equal(net.posts.length, 0, "looking writes nothing");
});
