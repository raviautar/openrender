"use client";

import { useEffect, useRef, useState } from "react";
import "../renders/list.css";

export type Trashed = { id: string; type: string; title: string; deletedAt: string; goesAt: string };

const KIND_LABEL: Record<string, string> = {
  design: "Design", doc: "Doc", whiteboard: "Whiteboard", slides: "Slides", sheet: "Sheet", data: "Dashboard", "design-system": "Design system",
};
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "short" });   // "Dec 18", as on every other date in OpenRender

// The hosted trash: bring a render back, or delete it for good (a second press, so one slip can't do it).
export function TrashList({ initial }: { initial: Trashed[] }) {
  const [items, setItems] = useState(initial);
  const [local, setLocal] = useState(false);
  useEffect(() => setLocal(true), []);
  const [sure, setSure] = useState<string | null>(null);
  const armed = useRef(0);   // when "Sure?" showed up: the second click of a double-click isn't a yes
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; href?: string; error?: boolean } | null>(null);

  async function act(r: Trashed, what: "restore" | "purge") {
    setBusy(r.id);
    const res = await fetch(`/api/renders/${encodeURIComponent(r.id)}/${what}`, { method: "POST", headers: { accept: "application/json" } }).catch(() => null);
    setBusy(null);
    setSure(null);
    if (!res?.ok) {
      setNote({ text: what === "restore" ? "Couldn't bring that one back just now. Try again?" : "Couldn't delete that one just now. Try again?", error: true });
      return;
    }
    setItems((list) => list.filter((x) => x.id !== r.id));
    setNote(what === "restore"
      ? { text: `${r.title || KIND_LABEL[r.type] || "It"} is back in Your renders.`, href: `/a/${encodeURIComponent(r.id)}` }
      : { text: `${r.title || KIND_LABEL[r.type] || "It"} is gone for good.` });
  }

  return (
    <>
      {note && (
        <p className={note.error ? "app-error" : "app-note"} role={note.error ? "alert" : "status"}>
          {note.text}{note.href && <> <a href={note.href} className="app-side-link">Open it</a></>}
        </p>
      )}
      {items.length === 0 ? (
        <div className="app-empty">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="app-empty-art" src="/art/empty/empty-renders.svg" alt="" width={160} height={107} />
          <p className="app-empty-title">Nothing in the trash</p>
          <p className="app-empty-help">What you delete lands here first, so a slip is never the end of it.</p>
        </div>
      ) : (
        <ul className="app-list app-trash">
          {items.map((r) => (
            <li key={r.id} className="app-row app-trash-row">
              <span className="app-kind">{KIND_LABEL[r.type] || r.type}</span>
              <span className="app-name">
                <span className="app-title" title={r.title}>{r.title || KIND_LABEL[r.type] || "Untitled"}</span>
                <span className="app-summary">{local ? `Deleted ${day(r.deletedAt)} · goes for good ${day(r.goesAt)}` : "\u00a0"}</span>
              </span>
              <span className="app-trash-acts">
                <button type="button" className="app-chip" disabled={busy === r.id} onClick={() => act(r, "restore")}>Restore</button>
                {sure === r.id
                  ? <button type="button" className="app-chip app-chip-danger" disabled={busy === r.id} onClick={() => { if (Date.now() - armed.current > 500) act(r, "purge"); }} onMouseDown={(e) => e.preventDefault()} onBlur={() => setSure(null)} autoFocus>Sure? Delete for good</button>
                  : <button type="button" className="app-link" disabled={busy === r.id} onClick={() => { armed.current = Date.now(); setSure(r.id); }}>Delete for good</button>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
