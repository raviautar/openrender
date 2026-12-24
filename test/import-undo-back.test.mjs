// One Undo after a drop on home takes what the drop made to the Trash, and never a render a file came back onto (a deck's
// PowerPoint, a doc's Word file, a sheet's Excel file come back from someone): that render was his before the drop.
import { test } from "node:test";
import assert from "node:assert/strict";
import { undoIds } from "../viewer/import-many.js";

test("Undo of a drop: what it made, not the deck, doc or sheet a file came back onto", () => {
  const made = [
    { name: "Plan.md", r: { id: "new1", type: "doc", made: [] } },
    { name: "Shed plan FJ.pptx", r: { id: "deck1", type: "slides", back: true, made: [] } },
    { name: "Plan mila.docx", r: { id: "doc1", type: "doc", back: true, made: [] } },
    { name: "Books.xlsx", r: { id: "sheet1", type: "sheet", backTo: true, made: [] } },
    { name: "Hall.png", r: { id: "des1", type: "design", made: ["des1"] } },
    { name: "Garden.png", r: { id: "des1", type: "design" }, also: true },
  ];
  assert.deepEqual(undoIds(made), ["new1", "des1"]);
});
