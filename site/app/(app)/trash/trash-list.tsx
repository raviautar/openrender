"use client";

import { useEffect, useRef, useState } from "react";
import { usePicks, PickBox, PickBar, SureButton } from "../renders/pick-bar";
import { eachOf, postFor, said, many } from "../renders/picks.mjs";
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
  const [note, setNote] = useState<{ text: string; href?: string; link?: string; error?: boolean; undo?: Trashed[] } | null>(null);
  const picks = usePicks(items.map((r) => r.id));
  const [batching, setBatching] = useState(false);

  // The Trash as it is now (after a batch, or an Undo that put renders back in).
  async function again() {
    const fresh = await fetch("/api/trash").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (Array.isArray(fresh)) setItems(fresh.map((x: Trashed & { trashId?: string }) => ({ id: x.id, type: x.type, title: x.title, deletedAt: x.deletedAt, goesAt: x.goesAt })));
  }

  // Several at once (the picked ones, or all for Restore all and Empty trash): one at a time to the server, one note.
  async function runAll(list: Trashed[], what: "restore" | "purge") {
    if (!list.length || batching) return;
    setBatching(true);
    picks.clear();
    const r = await eachOf(list, (x) => postFor(x.id, what));
    // Gone already (restored or deleted somewhere else) counts as done here: it isn't in the Trash either way.
    const out = new Set([...r.done.map((x) => x.item.id), ...r.failed.filter((x) => (x.error as { gone?: boolean })?.gone).map((x) => x.item.id)]);
    setItems((all) => all.filter((x) => !out.has(x.id)));
    const o = what === "restore" ? said("Restored", r) : said("Deleted", r, " for good");
    const back = r.done.map((x) => x.item);
    setNote(what === "restore" && !o.error
      ? (back.length === 1 ? { text: `Restored ${named(back[0])}.`, href: `/a/${encodeURIComponent(back[0].id)}` } : { text: o.text, href: "/renders", link: "See your renders", undo: back })
      : { text: o.text, error: o.error });
    setBatching(false);
  }

  // Undo of a restore: those go back in the Trash.
  async function undoRestore() {
    const back = note?.undo;
    if (!back?.length || batching) return;
    setBatching(true);
    const r = await eachOf(back, (x) => postFor(x.id, "delete"));
    await again();
    const o = said("Moved", r, " back to the Trash");
    setNote({ text: o.text, error: o.error });
    setBatching(false);
  }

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
      {items.length > 0 && (
        <div className="app-trash-tools">
          <button type="button" className="app-chip" disabled={batching} onClick={() => runAll([...items], "restore")}>Restore all</button>
          <SureButton label="Empty trash" sure={`Sure? Delete all ${items.length} for good`} disabled={batching} onYes={() => runAll([...items], "purge")} />
        </div>
      )}
      {note && (
        <p className={note.error ? "app-error" : "app-note"} role={note.error ? "alert" : "status"}>
          {note.text}{note.href && <> <a href={note.href} className="app-side-link">{note.link || "Open it"}</a></>}
          {note.undo && <> <button type="button" className="app-link" disabled={batching} onClick={undoRestore}>Undo</button></>}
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
        <ul className={`app-list app-trash${picks.size ? " app-picking" : ""}`}>
          {items.map((r) => (
            <li key={r.id} className={`app-row app-trash-row${picks.has(r.id) ? " app-picked" : ""}`}
              onClick={(e) => {
                // A row here opens nothing, so a click or tap on it picks it (shift: and all between). The way on a phone.
                if ((e.target as HTMLElement).closest("button, a")) return;
                picks.click(r.id, e.shiftKey);
              }}>
              <PickBox id={r.id} label={r.title || KIND_LABEL[r.type] || "Untitled"} on={picks.has(r.id)} onPick={picks.click} />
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
      <PickBar n={picks.size} shown={items.length} onAll={picks.all} onClear={picks.clear}>
        <button type="button" className="app-chip" disabled={batching} onClick={() => runAll(items.filter((x) => picks.has(x.id)), "restore")}>Restore</button>
        <SureButton label="Delete for good" sure={`Sure? Delete ${many(picks.size)} for good`} disabled={batching} onYes={() => runAll(items.filter((x) => picks.has(x.id)), "purge")} />
      </PickBar>
    </>
  );
}
