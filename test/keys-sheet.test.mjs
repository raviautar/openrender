// A sheet's shortcut list against its page: what is listed does something, what does something is listed.
import { test, after } from "node:test";
import { openSheet, sleep, $ } from "./sheet-page.mjs";
import { pressKey } from "./fake-dom.mjs";
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform: "MacIntel", userAgent: "node" } });
const { checkKeys, same } = await import("./key-presses.mjs");

after(() => setTimeout(() => process.exit(), 50));       // the page's own clocks

test("every key of the list does something in a sheet, and no other key does", async () => {
  const s = await openSheet([
    { op: "cells.set", sheet: "s1", cells: { A1: "one", B1: 2, A2: 3, B2: "=B1*2", A3: "end" } },
    { op: "cells.format", range: "C1", type: "checkbox" },
  ]);
  try {
    const ui = await import("../viewer/ui.js");
    const press = (key, o = {}) => pressKey(document, key, o);
    const editor = () => document.querySelector(".sx-editor textarea");
    const go = async (cell) => {
      ui.closeMenu();
      for (let n = 0; n < 2; n++) press("Escape");        // (what @ opened)
      for (const d of document.querySelectorAll("dialog")) d.close?.();
      if (editor()) { editor().focus(); press("Escape"); }
      $(".sx-name").value = cell;
      pressKey(document, "Enter", {}, { target: $(".sx-name") });
      $(".sx-sink").focus();
    };
    const typing = async (text) => { await go("B3"); press(text[0]); editor().value = text; editor().focus(); };
    const page = {
      contexts: { cell: () => go("B2"), checkbox: () => go("C1"), typing: () => typing("x"), formula: () => typing("=B1") },
      press: (p) => press(p.key, p),
      state: () => JSON.stringify([$(".sx-name").value, !!editor(), editor()?.value, document.querySelectorAll(".menu, .sx-pop, dialog").length]),
      // A letter or a sign is typed into the cell.
      skip: (p, c, row) => (p.key.length === 1 && !p.metaKey && !p.ctrlKey && !["tick", "at", "row"].includes(row?.id) && (c !== "checkbox" || !row)) || ((c === "typing" || c === "formula") && row && row.group !== "While typing in a cell"),
      fresh: () => sleep(5),
    };
    const { silent, unlisted } = await checkKeys("sheet", page, { rest: () => sleep(2), loose: true });
    await go("A1");
    press("Escape");         // (what was copied is let go, or its moving border keeps the test going)
    same(unlisted, [], "done and not listed");
    // (Copy, cut and paste come as the browser's own events; F6 moves the focus, in test/sheet-areas-browser; the rest are
    // the page's round the sheet.)
    same(silent, ["area F6", "area ⌘F6", "areaBack ⇧F6", "areaBack ⇧⌘F6", "copy ⌘C", "cut ⌘X", "paste ⌘V", "pasteValues ⇧⌘V", "find ⌘F", "replace ⇧⌘H", "search ⇧⌘K", "help ⌘/", "toolbar ⌥⌘.", "full ⇧⌘F"], "listed and silent");
  } finally { await s.stop(); }
});
