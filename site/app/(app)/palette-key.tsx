"use client";

import { useEffect } from "react";

// ⌘K (Ctrl+K off a Mac) on the signed-in pages opens the same palette as inside a render: the viewer's own
// palette-key.js and palette.js, served from /viewer/ like the render pages' code, loaded the first time it's pressed.
// The palette brings its own look on these pages and leaves theirs alone (palette.js css()).
type PaletteKey = { isPaletteKey: (e: KeyboardEvent) => boolean; openPalette: (ctx?: object) => Promise<void> };
const load = () => import(/* webpackIgnore: true */ /* turbopackIgnore: true */ "/viewer/palette-key.js" as string) as Promise<PaletteKey>;

export const isPaletteKey = (e: KeyboardEvent, mac: boolean) => !e.defaultPrevented && !e.altKey && !e.isComposing && e.key.toLowerCase() === "k"
  && (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);

export function PaletteKey() {
  useEffect(() => {
    const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    const onKey = (e: KeyboardEvent) => {
      if (!isPaletteKey(e, mac)) return;
      const open = document.querySelector("dialog[open]");
      if (open && !open.classList.contains("palette")) return;   // a question is waiting for its answer
      e.preventDefault();
      if (!open) load().then((m) => m.openPalette({})).catch((err) => console.error("palette", err));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return null;
}
