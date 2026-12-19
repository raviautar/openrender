"use client";

import { useEffect, useRef, useState } from "react";
import "../renders/list.css";

export type Trashed = { id: string; type: string; title: string; deletedAt: string; goesAt: string };

const KIND_LABEL: Record<string, string> = {
  design: "Design", doc: "Doc", whiteboard: "Whiteboard", slides: "Slides", sheet: "Sheet", data: "Dashboard", "design-system": "Design system",
};
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "short" });   // "Dec 18", as on every other date in OpenRender
const named = (r: Trashed) => (r.title ? `“${r.title}”` : `the ${(KIND_LABEL[r.type] || "render").toLowerCase()}`);

// The hosted trash: bring a render back, or delete it for good (a second press, so one slip can't do it).
export function TrashList({ initial }: { initial: Trashed[] }) {
  const [items, setItems] = useState(initial);
  const [local, setLocal] = useState(false);
  useEffect(() => setLocal(true), []);
  const [sure, setSure] = useState<string | null>(null);
  const armed = useRef(0);   // when "Sure?" showed up: the second click of a double-click isn't a yes
  const [busy, setBusy] = useState<string[]>([]);   // every row with an answer still to come
  const [note, setNote] = useState<{ text: string; href?: string; link?: string; error?: boolean } | null>(null);

  async function act(r: Trashed, what: "restore" | "purge") {
    if (busy.includes(r.id)) return;
    setBusy((ids) => [...ids, r.id]);
    const res = await fetch(`/api/renders/${encodeURIComponent(r.id)}/${what}`, { method: "POST", headers: { accept: "application/json" } }).catch(() => null);
    setBusy((ids) => ids.filter((x) => x !== r.id));
    setSure((id) => (id === r.id ? null : id));
    // Restored or deleted somewhere else meanwhile (another tab, its time was up): it isn't here any more.
    if (res?.status === 404) {
      setItems((list) => list.filter((x) => x.id !== r.id));
      setNote({ text: `Not in the Trash any more: ${named(r)} was restored or deleted somewhere else.`, href: "/renders", link: "See your renders" });
      return;
    }
    if (!res?.ok) {
      setNote({ text: what === "restore" ? "Couldn't restore it just now. Try again." : "Couldn't delete it just now. Try again.", error: true });
      return;
    }
    setItems((list) => list.filter((x) => x.id !== r.id));
    setNote(what === "restore"
      ? { text: `Restored ${named(r)}.`, href: `/a/${encodeURIComponent(r.id)}` }
      : { text: `Deleted ${named(r)} for good` });
  }

  return (
    <>
      {note && (
        <p className={note.error ? "app-error" : "app-note"} role={note.error ? "alert" : "status"}>
          {note.text}{note.href && <> <a href={note.href} className="app-side-link">{note.link || "Open it"}</a></>}
        </p>
      )}
      {items.length === 0 ? (
        <div className="app-empty">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="app-empty-art" src="/art/empty/empty-renders.svg" alt="" width={160} height={107} />
          <p className="app-empty-title">The Trash is empty</p>
          <p className="app-empty-help">When you delete a render, it waits here first, so you can still restore it.</p>
        </div>
      ) : (
        <ul className="app-list app-trash">
          {items.map((r) => (
            <li key={r.id} className="app-row app-trash-row">
              <span className="app-kind">{KIND_LABEL[r.type] || r.type}</span>
              <span className="app-name">
                <span className="app-title" title={r.title}>{r.title || KIND_LABEL[r.type] || "Untitled"}</span>
                <span className="app-summary">{local ? `Deleted ${day(r.deletedAt)} · gone for good on ${day(r.goesAt)}` : "\u00a0"}</span>
              </span>
              <span className="app-trash-acts">
                <button type="button" className="app-chip" disabled={busy.includes(r.id)} onClick={() => act(r, "restore")}>Restore</button>
                {sure === r.id
                  ? <button type="button" className="app-chip app-chip-danger" disabled={busy.includes(r.id)} onClick={() => { if (Date.now() - armed.current > 500) act(r, "purge"); }} onMouseDown={(e) => e.preventDefault()} onBlur={() => setSure(null)} autoFocus>Sure? Delete for good</button>
                  : <button type="button" className="app-link" disabled={busy.includes(r.id)} onClick={() => { armed.current = Date.now(); setSure(r.id); }}>Delete for good</button>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
