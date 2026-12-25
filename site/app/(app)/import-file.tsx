"use client";

import { useEffect, useRef, useState } from "react";

// Files brought in: picked here or dropped anywhere on the page. Both go through the app's own viewer/import-many.js
// (served from /viewer/), as on a computer: each file that can come in does, one dialog at the end says what came in
// and what didn't with why, and one Undo takes the lot back. One file on its own that came in whole opens.
type Many = {
  dropped: (dt: DataTransfer) => Promise<unknown>;
  picked: (files: FileList) => unknown;
  importMany: (list: unknown, opt?: { done?: () => void }) => Promise<void>;
};
const URL_OF = "/viewer/import-many.js";
let loading: Promise<Many> | null = null;
const load = () => (loading ||= (import(/* webpackIgnore: true */ /* turbopackIgnore: true */ URL_OF as string) as Promise<Many>).catch((e) => { loading = null; throw e; }));
// A link from another page let go here: which one that is and what is said, as on every page of the app (viewer/link-drop.js).
type Links = { outsideLink: (e: DragEvent) => boolean; LINK_DROP_SAID: string };
const LINKS = "/viewer/link-drop.js";
// The list looks again once they're in (renders-list.tsx looks on focus).
const done = () => dispatchEvent(new Event("focus"));

const ACCEPT = ".pptx,.ppsx,.potx,.pptm,.ppsm,.potm,.zip,.md,.markdown,.txt,.xlsx,.csv,.tsv,.docx,.json,.tokens,.png,.jpg,.jpeg,.gif,.webp,.svg";

export function ImportFile({ className, label = "Import files…" }: { className: string; label?: string }) {
  const pick = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  return (
    <>
      <input
        ref={pick} type="file" hidden multiple aria-label="Files to bring in" accept={ACCEPT}
        onChange={async (e) => {
          const files = e.currentTarget.files;
          if (!files?.length) return;
          try { const m = await load(); await m.importMany(m.picked(files), { done }); setError(""); } catch { setError("Not imported: the page couldn't load what brings files in. Reload it and try again."); }
          if (pick.current) pick.current.value = "";
        }}
      />
      <button type="button" className={className} onClick={() => pick.current?.click()}>{label}</button>
      {error && <p role="alert" className="app-error" style={{ flexBasis: "100%", margin: 0 }}>{error}</p>}
    </>
  );
}

// Files or a folder dropped anywhere on the page come in, with a sign over the page while they hang there.
export function DropToImport({ say }: { say: (text: string) => void }) {
  const [over, setOver] = useState(false), saying = useRef(say);
  useEffect(() => { saying.current = say; });
  useEffect(() => {
    let mod: Many | null = null;
    load().then((m) => { mod = m; }, () => {});
    let links: Links | null = null;
    (import(/* webpackIgnore: true */ /* turbopackIgnore: true */ LINKS as string) as Promise<Links>).then((m) => { links = m; }, () => {});
    let off: ReturnType<typeof setTimeout> | undefined;
    const holds = (e: DragEvent) => [...(e.dataTransfer?.types || [])].includes("Files");
    // A link dragged here (a card of this list let go, an address from another tab) would open over the page: it goes
    // nowhere, and for one from elsewhere a line says what to do, as on the laptop's home.
    const link = (e: DragEvent) => { const t = [...(e.dataTransfer?.types || [])]; return t.includes("text/uri-list") && !t.includes("Files") && !(e.target as Element | null)?.closest?.("input, textarea, [contenteditable]"); };
    const dragover = (e: DragEvent) => {
      if (link(e)) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = links?.outsideLink(e) ? "copy" : "none"; return; }
      if (!holds(e)) return;
      e.preventDefault();      // else the browser opens the file in place of the page
      const blocked = !!document.querySelector("dialog[open]");
      if (e.dataTransfer) e.dataTransfer.dropEffect = blocked ? "none" : "copy";
      setOver(!blocked);
      clearTimeout(off);
      off = setTimeout(() => setOver(false), 250);
    };
    const drop = (e: DragEvent) => {
      if (link(e)) { e.preventDefault(); if (links?.outsideLink(e)) saying.current(links.LINK_DROP_SAID); return; }
      if (!holds(e)) return;
      e.preventDefault();
      setOver(false);
      if (!e.dataTransfer || document.querySelector("dialog[open]") || !mod) return;
      // Taken now: the browser empties what was dropped once this handler is over.
      const m = mod, list = m.dropped(e.dataTransfer);
      list.then((l) => m.importMany(l, { done }));
    };
    document.addEventListener("dragover", dragover);
    document.addEventListener("drop", drop);
    return () => { document.removeEventListener("dragover", dragover); document.removeEventListener("drop", drop); clearTimeout(off); };
  }, []);
  if (!over) return null;
  return (
    <div aria-hidden="true" style={{ position: "fixed", inset: 10, zIndex: 60, display: "grid", placeItems: "center", borderRadius: 16, border: "2px dashed #3b5bdb", background: "rgba(59, 91, 219, .08)", pointerEvents: "none" }}>
      <div style={{ padding: "10px 16px", borderRadius: 10, background: "#fff", boxShadow: "0 6px 24px rgba(0,0,0,.15)", fontSize: 14 }}>
        Drop files or a folder to bring them in: Word, Excel or CSV, PowerPoint, Markdown or text, pictures, a design&apos;s .zip
      </div>
    </div>
  );
}
