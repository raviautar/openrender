"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePicks, PickBox, PickBar, SureButton } from "../renders/pick-bar";
import { eachOf, postFor, said, many, afterGood } from "../renders/picks.mjs";
import { keysAway } from "../renders/search-on.mjs";
import { filterTrash, kindLabel, kindsOf, kindsOn, nothingLine, toggleKind } from "./trash-filter.mjs";
import "../renders/list.css";

export type Trashed = { id: string; type: string; title: string; editedAt?: string; deletedAt: string; goesAt: string };

const KIND_LABEL: Record<string, string> = {
  design: "Design", doc: "Doc", whiteboard: "Whiteboard", slides: "Slides", sheet: "Sheet", data: "Dashboard", "design-system": "Design system",
};
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { day: "numeric", month: "short" });   // "Dec 18", as on every other date in OpenRender
const named = (r: Trashed) => (r.title ? `“${r.title}”` : `the ${(KIND_LABEL[r.type] || "render").toLowerCase()}`);

// Deleting for good waits this long with Undo on the line, as on a local OpenRender (viewer/home.js purgeMany).
const LEAVING_MS = 10000;
const purgeBody = (x: Trashed) => JSON.stringify({ deletedAt: x.deletedAt });

// The hosted trash: bring a render back, or delete it for good (a second press, so one slip can't do it).
export function TrashList({ initial }: { initial: Trashed[] }) {
  const [items, setItems] = useState(initial);
  const [local, setLocal] = useState(false);
  useEffect(() => setLocal(true), []);
  const [busy, setBusy] = useState<string[]>([]);   // every row with an answer still to come
  const [note, setNote] = useState<{ text: string; href?: string; link?: string; error?: boolean; undo?: Trashed[]; undoLeaving?: boolean } | null>(null);
  // For good: gone from the list at once, from the site only after a few seconds in which the line can undo it. Leaving
  // the page meanwhile deletes them then, as locally.
  const leaving = useRef(new Map<string, Trashed>());
  const leavingAll = useRef(false);
  const leavingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // how many wait their few seconds: their Undo stays on a line of its own when another line (a restore) takes the note
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    const away = () => {
      for (const x of leaving.current.values()) fetch(`/api/renders/${encodeURIComponent(x.id)}/purge`, { method: "POST", keepalive: true, headers: { accept: "application/json", "content-type": "application/json" }, body: purgeBody(x) }).catch(() => {});
      leaving.current.clear();
    };
    addEventListener("pagehide", away);
    // (a link within the site leaves the page without a pagehide)
    return () => { removeEventListener("pagehide", away); if (leavingTimer.current) clearTimeout(leavingTimer.current); away(); };
  }, []);
  // A name to find and kinds to show, on the page: after a tidy-up of forty, one is found without reading the list.
  const [q, setQ] = useState("");
  const [types, setTypes] = useState<string[]>([]);
  const kinds = useMemo(() => kindsOf(items), [items]);
  const shown = useMemo(() => filterTrash(items, { q, types }), [items, q, types]);
  const picks = usePicks(useMemo(() => shown.map((r) => r.id), [shown]));
  const [batching, setBatching] = useState(false);

  // The Trash as it is now (after a batch, or an Undo that put renders back in).
  // Answers the ids in it now, or null when it couldn't be read.
  async function again(): Promise<string[] | null> {
    const fresh = await fetch("/api/trash").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!Array.isArray(fresh)) return null;
    // (those waiting their few seconds to go for good stay out of the list)
    setItems(fresh.filter((x: { id: string }) => !leaving.current.has(x.id)).map((x: Trashed & { trashId?: string }) => ({ id: x.id, type: x.type, title: x.title, editedAt: x.editedAt, deletedAt: x.deletedAt, goesAt: x.goesAt })));
    return fresh.map((x: { id: string }) => x.id);
  }

  // Several at once (the picked ones, or all for Restore all and Empty trash): one at a time to the server, one note.
  // For good, each goes with the time the page showed it went in the Trash (one put back in since stays), and what's
  // said after is read from the Trash again: exactly which are gone, which are still there, and what came in meanwhile.
  async function runAll(list: Trashed[], what: "restore" | "purge", { all = false } = {}) {
    if (!list.length || batching) return;
    if (what === "purge") { leave(list, { all }); return; }
    setBatching(true);
    picks.clear();
    const r = await eachOf(list, (x) => postFor(x.id, what, fetch, null));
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

  // Deleted for good, after the few seconds with Undo.
  function leave(list: Trashed[], { all = false } = {}) {
    picks.clear();
    for (const x of list) leaving.current.set(x.id, x);
    setWaiting(leaving.current.size);
    leavingAll.current ||= all;
    setItems((left) => left.filter((x) => !leaving.current.has(x.id)));
    const one = list.length === 1;
    setNote({ text: `${all ? `Emptying the Trash: ${one ? named(list[0]) : `${list.length} renders`}` : `Deleting ${one ? named(list[0]) : `${list.length} renders`} for good`} in a few seconds. Leaving this page deletes ${one ? "it" : "them"} at once.`, undoLeaving: true });
    if (leavingTimer.current) clearTimeout(leavingTimer.current);
    leavingTimer.current = setTimeout(goForGood, LEAVING_MS);
  }
  async function undoLeaving() {
    if (leavingTimer.current) clearTimeout(leavingTimer.current);
    const back = [...leaving.current.values()];
    leaving.current.clear();
    setWaiting(0);
    leavingAll.current = false;
    if (!back.length) { setNote({ text: "Too late: it was deleted for good a moment ago", error: true }); return; }
    if (!(await again())) setItems((left) => [...back.filter((x) => !left.some((y) => y.id === x.id)), ...left]);
    setNote({ text: back.length === 1 ? `${named(back[0])} is back in the Trash` : `The ${back.length} renders are back in the Trash` });
  }
  // The few seconds are up: what is still waiting goes for good; what is said comes from the Trash read again.
  async function goForGood() {
    const list = [...leaving.current.values()], all = leavingAll.current;
    leaving.current.clear();
    setWaiting(0);
    leavingAll.current = false;
    if (!list.length) return;
    setBatching(true);
    const r = await eachOf(list, (x) => postFor(x.id, "purge", fetch, { deletedAt: x.deletedAt }));
    const now = await again();
    const o = afterGood(list, now, r, { all });
    setNote({ text: o.text, error: o.error });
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

  // Delete for good waits its few seconds with Undo (leave); a restore is at once.
  async function act(r: Trashed, what: "restore" | "purge") {
    if (busy.includes(r.id)) return;
    if (what === "purge") { leave([r]); return; }
    setBusy((ids) => [...ids, r.id]);
    const res = await fetch(`/api/renders/${encodeURIComponent(r.id)}/restore`, { method: "POST", headers: { accept: "application/json" } }).catch(() => null);
    setBusy((ids) => ids.filter((x) => x !== r.id));
    // Restored or deleted somewhere else meanwhile (another tab, its time was up): it isn't here any more.
    if (res?.status === 404) {
      setItems((list) => list.filter((x) => x.id !== r.id));
      setNote({ text: `Not in the Trash any more: ${named(r)} was restored or deleted somewhere else.`, href: "/renders", link: "See your renders" });
      return;
    }
    if (!res?.ok) { setNote({ text: "Couldn't restore it just now. Try again.", error: true }); return; }
    setItems((list) => list.filter((x) => x.id !== r.id));
    setNote({ text: `Restored ${named(r)}.`, href: `/a/${encodeURIComponent(r.id)}` });
  }

  return (
    <>
      {items.length > 0 && (
        <div className="app-trash-find">
          <label className="app-search">
            <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></svg>
            <input type="search" placeholder="Find in the Trash…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={keysAway} aria-label="Find in the Trash by name" enterKeyHint="search" />
          </label>
          {kinds.length > 1 && (
            <div className="app-filter" role="group" aria-label="Show">
              {["all", ...kinds].map((k) => (
                <button key={k} type="button" className="app-chip" aria-pressed={k === "all" ? !kindsOn(types, items).length : types.includes(k)} onClick={() => setTypes(k === "all" ? [] : toggleKind(types, k))}>
                  {k === "all" ? "All" : kindLabel(k)}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {items.length > 0 && (
        <div className="app-trash-tools">
          <button type="button" className="app-chip" disabled={batching} onClick={() => runAll([...items], "restore")}>Restore all</button>
          <SureButton label="Empty trash" sure={`Sure? Delete all ${items.length} for good`} disabled={batching} onYes={() => runAll([...items], "purge", { all: true })} />
        </div>
      )}
      {note && (
        <p className={`${note.error ? "app-error" : "app-note"} app-said`} role={note.error ? "alert" : "status"}>
          {note.text}{note.href && <> <a href={note.href} className="app-side-link">{note.link || "Open it"}</a></>}
          {note.undo && <> <button type="button" className="app-link" disabled={batching} onClick={undoRestore}>Undo</button></>}
          {note.undoLeaving && <> <button type="button" className="app-link" onClick={undoLeaving}>Undo</button></>}
        </p>
      )}
      {waiting > 0 && !note?.undoLeaving && (
        <p className="app-note app-said" role="status">
          {waiting === 1 ? "One render is" : `${waiting} renders are`} deleted for good in a few seconds. <button type="button" className="app-link" onClick={undoLeaving}>Undo</button>
        </p>
      )}
      {items.length === 0 ? (
        <div className="app-empty">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="app-empty-art" src="/art/empty/empty-renders.svg" alt="" width={160} height={107} />
          <p className="app-empty-title">The Trash is empty</p>
          <p className="app-empty-help">When you delete a render, it waits here first, so you can still restore it.</p>
        </div>
      ) : shown.length === 0 ? (
        <div className="app-empty">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="app-empty-art" src="/art/empty/empty-search.svg" alt="" width={160} height={107} />
          <p className="app-empty-title">{nothingLine(items, { q, types })}</p>
          <p className="app-empty-help">{items.length === 1 ? "One render is" : `${items.length} renders are`} in the Trash, but not these.</p>
          <button type="button" className="app-chip" onClick={() => { setQ(""); setTypes([]); }}>Show all</button>
        </div>
      ) : (
        <ul className={`app-list app-trash${picks.size ? " app-picking" : ""}`}>
          {shown.map((r) => (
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
                <span className="app-summary">{local ? `${r.editedAt ? `Edited ${day(r.editedAt)} · ` : ""}Deleted ${day(r.deletedAt)} · gone for good on ${day(r.goesAt)}` : "\u00a0"}</span>
              </span>
              <span className="app-trash-acts">
                <button type="button" className="app-chip" disabled={busy.includes(r.id)} onClick={() => act(r, "restore")}>Restore</button>
                <SureButton label="Delete for good" sure="Sure? Delete for good" className="app-link app-trash-gone" disabled={busy.includes(r.id)} onYes={() => act(r, "purge")} />
              </span>
            </li>
          ))}
        </ul>
      )}
      <PickBar n={picks.size} shown={shown.length} onAll={picks.all} onClear={picks.clear}>
        <button type="button" className="app-chip" disabled={batching} onClick={() => runAll(items.filter((x) => picks.has(x.id)), "restore")}>Restore</button>
        <SureButton label="Delete for good" sure={`Sure? Delete ${many(picks.size)} for good`} disabled={batching} onYes={() => runAll(items.filter((x) => picks.has(x.id)), "purge")} />
      </PickBar>
    </>
  );
}
