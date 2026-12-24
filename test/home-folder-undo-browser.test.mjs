// Your renders: two picked, Move, New folder: the line that says so has Undo, as a move to a folder that is there has;
// Undo puts each render back where it was and takes the new folder away. A real Chrome, real mouse and keys
// (test/journey-kit.mjs). Made-up names.
import { test } from "node:test";
import { journey, skip } from "./journey-kit.mjs";

test("renders moved into a new folder from the bar come back out with Undo, and the folder goes", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const pastries = await J.call("/api/folders", { name: "Pastries" });
    const croissant = await J.call("/api/artifacts", { type: "doc", title: "Croissant notes" });
    const bagel = await J.call("/api/artifacts", { type: "doc", title: "Bagel notes" });
    await J.call(`/api/artifacts/${croissant.id}`, { folder: pastries.id }, "PATCH");
    // [the folder each render is in, by name, and every folder's name]
    const where = async () => {
      const fs = await J.call("/api/folders"), r = await J.call("/api/artifacts"), list = Array.isArray(r) ? r : r.artifacts;
      const name = (id) => fs.find((f) => f.id === list.find((a) => a.id === id)?.folder)?.name || null;
      return { croissant: name(croissant.id), bagel: name(bagel.id), names: fs.map((f) => f.name) };
    };

    await J.open("/");
    const card = (id) => `document.querySelector('#results [data-id="${id}"]')`;
    await J.until(`!!${card(croissant.id)} && !!${card(bagel.id)}`, "both renders are listed");
    for (const id of [croissant.id, bagel.id]) {
      await J.run(`${card(id)}.querySelector(".pick").scrollIntoView({ block: "center" }), 1`);
      await J.click(`${card(id)}.querySelector(".pick")`, "its pick box");
    }
    await J.click(`document.querySelector('#pick-bar [data-act="move"]')`, "Move on the bar");
    await J.click(`document.querySelector("dialog[open] [data-new]")`, "New folder");
    await J.until(`document.activeElement?.matches("dialog[open] input")`, "the name to type");
    await J.type("Morning bakes");
    await J.key("Enter");
    await J.server(where, (w) => w.croissant === "Morning bakes" && w.bagel === "Morning bakes", "both are in the new folder");
    await J.toast(/Moved to “Morning bakes”/, "a line says so");
    await J.toastAction(/Moved to “Morning bakes”/, "its Undo");
    await J.server(where, (w) => w.croissant === "Pastries" && w.bagel === null && !w.names.includes("Morning bakes"), "each is back where it was, and the new folder is gone");
  });
});
