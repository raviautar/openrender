// OpenRender: ⌘K opens the palette (palette.js), from home and from inside a render. The palette itself loads the
// first time it's opened.
//
// An editor that uses ⌘K keeps it: a doc's is Link while you write in it (it takes the key first), so ⇧⌘K opens the
// palette there, as it does everywhere. On a Mac, Ctrl+K stays the text field's own (it deletes to the line's end).

import { toast } from "./ui.js";

const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");

export const isPaletteKey = (e, mac = MAC) => !e.defaultPrevented && !e.altKey && !e.isComposing && String(e.key).toLowerCase() === "k"
  && (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);

export async function openPalette(ctx = {}) {
  try { (await import("./palette.js")).open(ctx); } catch (e) { toast("Couldn't open the search. Reload the page and try again.", { error: true }); }
}

// context(): what the page knows when it opens: {here: the render's id, create(type), folders}
export function bindPalette(context = () => ({})) {
  document.addEventListener("keydown", (e) => {
    if (!isPaletteKey(e)) return;
    const open = document.querySelector("dialog[open]");
    if (open && !open.classList.contains("palette")) return;        // a question is waiting for its answer
    e.preventDefault();
    if (!open) openPalette(context());
  });
}
