// OpenRender: ⌘K opens the palette (palette.js), from home and from inside a render. The palette itself loads the
// first time it's opened.
//
// An editor that uses ⌘K keeps it: a doc's is Link while you write in it (it takes the key first), so ⇧⌘K opens the
// palette there, as it does everywhere. On a Mac, Ctrl+K stays the text field's own (it deletes to the line's end).

import { toast, whenUsed } from "./ui.js";
import { later } from "./later.js";

const PALETTE = later("./palette.js", { rare: true });
const MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");

export const isPaletteKey = (e, mac = MAC) => !e.defaultPrevented && !e.altKey && !e.isComposing && String(e.key).toLowerCase() === "k"
  && (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);

// The palette's code comes the first time it's opened. Letters typed while it is on its way go into its box when it
// opens, not lost and not into the page under it; Esc in that time leaves it closed.
export async function openPalette(ctx = {}) {
  let typed = "", gone = false;
  const hold = (e) => {
    if (e.isComposing || e.defaultPrevented) return;
    const plain = !e.metaKey && !e.ctrlKey && !e.altKey;
    if (plain && e.key.length === 1) typed += e.key;
    else if (plain && e.key === "Backspace") typed = typed.slice(0, -1);
    else if (e.key === "Escape") gone = true;
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  window.addEventListener("keydown", hold, true);
  try {
    const palette = await whenUsed(PALETTE());
    window.removeEventListener("keydown", hold, true);
    if (!gone) palette.open({ ...ctx, typed });
  } catch (e) { if (!gone) toast(e.message, { error: true }); }
  finally { window.removeEventListener("keydown", hold, true); }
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
