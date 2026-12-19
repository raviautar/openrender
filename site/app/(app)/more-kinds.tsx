"use client";

import { useState } from "react";
import { ImportFile } from "./import-file";
import { NewRender } from "./new-render";

const KINDS: [string, string][] = [
  ["doc", "Doc"], ["slides", "Slides"], ["sheet", "Sheet"], ["design", "Design"], ["data", "Dashboard"], ["whiteboard", "Whiteboard"], ["design-system", "Design system"],
];

// The banner's other kinds: "More" opens them in place as chips (a menu would be cut off by the banner's rounded
// edge), so every kind a render's own + New offers can be started from here too, and a file brought in.
export function MoreKinds({ skip }: { skip: string[] }) {
  const [open, setOpen] = useState(false);
  const rest = KINDS.filter(([k]) => !skip.includes(k));
  if (!open) return <button type="button" className="app-banner-chip" aria-expanded="false" onClick={() => setOpen(true)}>More…</button>;
  return (
    <>
      {rest.map(([k, label]) => <NewRender key={k} kind={k} className="app-banner-chip">New {label.toLowerCase()}</NewRender>)}
      <ImportFile className="app-banner-chip" />
    </>
  );
}
