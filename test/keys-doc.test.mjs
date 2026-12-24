// A doc's shortcut list against its page: what is listed does something, what does something is listed.
import { test } from "node:test";
import { openDoc, tick, document } from "./doc-dom.mjs";
import { pressKey } from "./fake-dom.mjs";
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform: "MacIntel", userAgent: "node" } });
const { checkKeys, same } = await import("./key-presses.mjs");
const ui = await import("../viewer/ui.js");

const make = document.createElement.bind(document);
document.createElement = (tag) => { const el = make(tag); if (tag === "dialog") { el.showModal = () => el.setAttribute("open", ""); el.close = () => el.remove(); } return el; };

let opened = 0;
globalThis.window.open = () => { opened++; };

const MD = "# One\n\nwords here\n\n- [ ] task\n- item\n- second\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n[a link](https://example.com)\n";

test("every key of the list does something in a doc, and no other key does", async () => {
  let d = null;
  const open = async () => { ui.closeMenu(); document.querySelectorAll("dialog, .toast").forEach((x) => x.remove()); d = openDoc(MD); await tick(); };
  const kinds = () => d.E.blocks.map((b) => b.type);
  const at = (type, n = 1) => async () => { await open(); const i = kinds().indexOf(type); d.caret(i, n); };
  const page = {
    contexts: {
      heading: at("h1"), words: async () => { await open(); d.select(1, 0, 1, 5); }, task: at("check"), item: async () => { await open(); d.caret(4, 1); },
      link: async () => { await open(); d.caret(kinds().length - 1, 2); },
      reading: async () => { await open(); document.activeElement.blur(); },
    },
    press: (p) => pressKey(document, p.key, p),
    state: () => JSON.stringify([d.md(), document.querySelectorAll(".menu, .pop, dialog, .mcard, .doc-card").length, document.activeElement?.className, d.E.getSel(), opened]),
    // A letter or a sign is typed.
    skip: (p, c) => c !== "reading" && p.key.length === 1 && !p.metaKey && !p.ctrlKey,
  };
  const { silent, unlisted } = await checkKeys("doc", page, { rest: () => tick(), loose: true });
  same(unlisted, [], "done and not listed");
  same(silent, [
    "all ⌘A", "newline ⇧↵",                                           // the browser's own, in the text
    "slash /", "at @", "emoji :",                                     // typed: doc-at.test.mjs, doc-keys.test.mjs
    "editArt ↵", "editArt F2", "deleteArt ⌫ (Backspace)", "deleteArt ⌫ (Delete)",   // a chart picked: doc-art.test.mjs
    "moveTab ↑", "moveTab ↓", "openTab ↵", "moveTab Home", "moveTab End", "renameTab F2", "tabMenu ⇧F10", "deleteTab ⌫ (Backspace)", "deleteTab ⌫ (Delete)",          // in the list of tabs: doc-reader.test.mjs
    "comment ⌥⌘M", "link ⌘K", "post ↵", "postLine ⇧↵", "close Esc",   // the page's bar and a comment's box: doc.js, doc-side.js
    "find ⌘F", "replace ⇧⌘H", "search ⇧⌘K", "toolbar ⌥⌘.", "full ⇧⌘F",                      // the page's round it: keys.test.mjs
  ], "listed and silent");
});
