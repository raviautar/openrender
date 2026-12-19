"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CountUp } from "../count-up";
import { CardPreview, type Card } from "./card-preview";
import { TRASH_DAYS } from "@/lib/trash-days.mjs";
import "./list.css";

export type Render = { id: string; type: string; title: string; summary?: string; pinned?: boolean; updatedAt: string; createdAt?: string; card?: Card | null };

// A render without a title of its own goes by its kind and when it was made ("Doc, 17 Dec 17:34").
// Times are the person's own local time, the same as the name New design gives ("Design, 17 Dec 16:52"). They're
// filled in once the page runs in the browser: the server only knows UTC.
const stamp = (iso: string, year = false) => new Date(iso)
  .toLocaleString("en-GB", { day: "numeric", month: "short", year: year ? "numeric" : undefined, hour: "2-digit", minute: "2-digit" })
  .replace(",", "");

// A box being typed in on a phone: once the keyboard is up, the page scrolls so the box shows above it (iOS leaves a
// box that got its focus from the page, not a tap, where it was, under the keyboard).
function keepInSight(el: HTMLElement) {
  const vv = window.visualViewport;
  if (!vv) return;
  const check = () => {
    const r = el.getBoundingClientRect(), bottom = vv.offsetTop + vv.height - 56;
    // The list scrolls inside its sheet, not the page (moving the page would slide the header off).
    const box = el.closest<HTMLElement>(".app-sheet");
    if (document.activeElement === el && r.bottom > bottom) (box || window).scrollBy({ top: r.bottom - bottom, behavior: "smooth" });
  };
  vv.addEventListener("resize", check);
  setTimeout(check, 400);
  setTimeout(() => vv.removeEventListener("resize", check), 1500);   // the keyboard is up by then
}

function name(r: Render, local = true) {
  if (r.title?.trim() && !/^Untitled( \w+)?$/.test(r.title.trim())) return r.title;
  const kind = KIND_LABEL[r.type] || "Render";
  return local ? `${kind}, ${stamp(r.createdAt || r.updatedAt)}` : kind;
}

const KIND_LABEL: Record<string, string> = {
  design: "Design", doc: "Doc", whiteboard: "Whiteboard", slides: "Slides", sheet: "Sheet", data: "Dashboard", "design-system": "Design system",
};
// The kinds in one order everywhere (the laptop's home uses it too), whatever order the renders came in.
const KIND_ORDER = ["doc", "slides", "sheet", "design", "data", "whiteboard", "design-system"];
const byKind = (a: string, b: string) => (KIND_ORDER.indexOf(a) + 1 || 99) - (KIND_ORDER.indexOf(b) + 1 || 99);

const SORTS = { recent: "Last changed", name: "Name", oldest: "Oldest first" } as const;
type Sort = keyof typeof SORTS;

// A small mark per kind for the phone list, where the big pictures don't fit.
const ICON: Record<string, React.ReactNode> = {
  design: <svg viewBox="0 0 20 20"><rect x="3" y="4" width="6" height="12" rx="1.5" /><rect x="11" y="4" width="6" height="7" rx="1.5" /></svg>,
  doc: <svg viewBox="0 0 20 20"><path d="M5 3h7l3 3v11H5z" /><path d="M8 9h5M8 12h5M8 15h3" /></svg>,
  slides: <svg viewBox="0 0 20 20"><rect x="3" y="4" width="14" height="10" rx="1.5" /><path d="M10 14v3M7 17h6" /></svg>,
  sheet: <svg viewBox="0 0 20 20"><rect x="3" y="4" width="14" height="12" rx="1.5" /><path d="M3 8h14M3 12h14M8 4v12" /></svg>,
  whiteboard: <svg viewBox="0 0 20 20"><rect x="3" y="4" width="14" height="12" rx="1.5" /><path d="M6 12c2-4 4 1 6-3l2 1" /></svg>,
  data: <svg viewBox="0 0 20 20"><path d="M4 16V9M8 16V5M12 16v-5M16 16V7" /></svg>,
  "design-system": <svg viewBox="0 0 20 20"><circle cx="7" cy="7" r="3" /><circle cx="13" cy="7" r="3" /><circle cx="10" cy="13" r="3" /></svg>,
};

function when(iso: string, now: number) {
  const d = new Date(iso);
  const s = (now - d.getTime()) / 1000;
  // the same words as the laptop's home and every ··· menu: "just now", "5m ago", "3h ago", then "Dec 18"
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return d.toLocaleDateString("en", { day: "numeric", month: "short", year: d.getFullYear() === new Date(now).getFullYear() ? undefined : "numeric" });
}

// The list: pinned renders first (pin one from its own page), find by name or text, filter by kind, delete at once
// with Undo (it goes to the trash for 30 days).
export function RendersList({ initial, now }: { initial: Render[]; now: number }) {
  const [items, setItems] = useState(initial);
  const [local, setLocal] = useState(false);   // in the browser now, so local times can show
  useEffect(() => setLocal(true), []);
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [sort, setSortState] = useState<Sort>("recent");
  // The order picked last time, on this browser (read once in the browser, so the first paint matches the server's).
  useEffect(() => {
    try { const s = localStorage.getItem("or-renders-sort"); if (s && Object.hasOwn(SORTS, s)) setSortState(s as Sort); } catch {}
  }, []);
  const setSort = (s: Sort) => { setSortState(s); try { localStorage.setItem("or-renders-sort", s); } catch {} };
  // Renders whose text holds the search words (asked of the server a moment after typing stops), for the query they
  // answer, so an old answer never shows under new words.
  const [inside, setInside] = useState<{ q: string; ids: Set<string> }>({ q: "", ids: new Set() });
  useEffect(() => {
    const term = q.trim();
    if (term.length < 3) return;
    const ctl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/renders?q=${encodeURIComponent(term)}`, { signal: ctl.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => setInside({ q: term, ids: new Set(j && Array.isArray(j.ids) ? j.ids : []) }))
        .catch((e) => { if (e?.name !== "AbortError") setInside({ q: term, ids: new Set() }); });
    }, 350);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);
  const [renaming, setRenamingState] = useState<string | null>(null);
  const renamingNow = useRef<string | null>(null);   // Enter and the blur that follows it save once
  const setRenaming = (id: string | null) => { renamingNow.current = id; setRenamingState(id); };
  // Right after a delete the next card slides under the pointer: its Delete stays hidden a moment, so a second
  // click (a double-click, an impatient one) can't take that one too.
  const [settling, setSettling] = useState(false);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [toast, setToast] = useState<{ r: Render; at: number; error?: string; busy?: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => setItems(initial), [initial]);

  const count = (k: string) => items.filter((r) => r.type === k).length;
  const kinds = useMemo(() => [...new Set(items.map((r) => r.type))].sort(byKind), [items]);
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const k = kinds.includes(kind) ? kind : "all";   // a kind that's no longer there shows everything
    const deep = inside.q === q.trim() ? inside.ids : null;
    const found = items.filter((r) => (k === "all" || r.type === k)
      && (words.every((w) => `${r.title} ${r.summary || ""} ${KIND_LABEL[r.type] || r.type}`.toLowerCase().includes(w)) || !!deep?.has(r.id)));
    const t = (r: Render) => new Date(r.updatedAt).getTime() || 0;
    const made = (r: Render) => new Date(r.createdAt || r.updatedAt).getTime() || 0;
    // By name: titled ones A to Z, then the untitled ones ("Doc, 17 Dec 17:34") oldest first, as their names read.
    const titled = (r: Render) => name(r, false) === r.title;
    const sorted = sort === "name" ? [...found].sort((a, b) => (Number(!titled(a)) - Number(!titled(b)))
        || (titled(a) ? a.title.localeCompare(b.title, "en", { sensitivity: "base", numeric: true }) : made(a) - made(b)))
      : sort === "oldest" ? [...found].sort((a, b) => made(a) - made(b))
      : [...found].sort((a, b) => t(b) - t(a));
    return [...sorted.filter((r) => r.pinned), ...sorted.filter((r) => !r.pinned)];
  }, [items, q, kind, kinds, sort, local, inside]);

  const flash = (t: typeof toast) => {
    if (timer.current) clearTimeout(timer.current);
    setToast(t);
    timer.current = setTimeout(() => setToast(null), t?.error ? 6000 : 10000);
  };
  // The toast stays while the pointer or focus is on it, and gives a few more seconds after.
  const hold = () => { if (timer.current) clearTimeout(timer.current); };
  const release = () => { hold(); timer.current = setTimeout(() => setToast(null), 4000); };

  // A render deleted from its own page comes back here with a note of it (viewer/artifact.js), for the same Undo.
  useEffect(() => {
    let f: { deleted?: string; id?: string; type?: string; createdAt?: string | null } | null = null;
    try { f = JSON.parse(sessionStorage.getItem("oa-flash") || "null"); sessionStorage.removeItem("oa-flash"); } catch {}
    if (f?.id && typeof f.deleted === "string") flash({ r: { id: f.id, type: f.type || "", title: f.deleted, createdAt: f.createdAt || undefined, updatedAt: new Date().toISOString() }, at: -1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function remove(r: Render, e: React.FormEvent) {
    e.preventDefault();
    setSettling(true);
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => setSettling(false), 900);
    const at = items.findIndex((x) => x.id === r.id);
    setItems((list) => list.filter((x) => x.id !== r.id));
    const res = await fetch(`/api/renders/${encodeURIComponent(r.id)}/delete`, { method: "POST", headers: { accept: "application/json" } }).catch(() => null);
    if (!res?.ok) {
      setItems((list) => [...list.slice(0, at), r, ...list.slice(at)]);
      flash({ r, at, error: "Hmm, that one wouldn't budge. Try deleting it again." });
      return;
    }
    flash({ r, at });
  }

  // Rename from the list: the name becomes a field; Enter or leaving it saves, Escape keeps the old name.
  // Keyboard users carry on from the card's Rename button once the field closes.
  const backToRename = (id: string) => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-rename="${CSS.escape(id)}"]`)?.focus());

  async function rename(r: Render, title: string) {
    if (renamingNow.current !== r.id) return;
    setRenaming(null);
    backToRename(r.id);
    const t = title.replace(/\s+/g, " ").trim();
    if (!t || t === r.title) return;
    setItems((list) => list.map((x) => (x.id === r.id ? { ...x, title: t } : x)));
    const res = await fetch(`/api/artifacts/${encodeURIComponent(r.id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: t.slice(0, 200) }) }).catch(() => null);
    if (!res?.ok) {
      setItems((list) => list.map((x) => (x.id === r.id ? { ...x, title: r.title } : x)));
      flash({ r, at: 0, error: "Couldn't rename that one just now. Try again?" });
    }
  }

  async function undo() {
    if (!toast) return;
    const { r, at } = toast;
    if (toast.busy) return;
    hold();
    setToast({ r, at, busy: true });   // a restore takes a moment: say it's on its way
    const done = () => setToast((t) => (t?.busy && t.r.id === r.id ? null : t));   // a newer toast stays
    const res = await fetch(`/api/renders/${encodeURIComponent(r.id)}/restore`, { method: "POST", headers: { accept: "application/json" } }).catch(() => null);
    if (!res?.ok) { flash({ r, at, error: "Couldn't fish it back out just now. Give it a sec and try again." }); return; }
    // One deleted from its own page isn't in this list: the list comes again, with it.
    if (at < 0) {
      const fresh = await fetch("/api/renders").then((x) => x.ok ? x.json() : null).catch(() => null);
      if (Array.isArray(fresh)) setItems(fresh); else location.reload();
      done();
      return;
    }
    setItems((list) => [...list.slice(0, at), r, ...list.slice(at)]);
    done();
  }

  return (
    <>
      {/* A brand-new account has nothing to count: the blank slate below says so, not three zeros. */}
      {items.length > 0 && <div className="app-stats">
        <div><strong><CountUp value={items.length} /></strong><span>{items.length === 1 ? "Render" : "Renders"}</span></div>
        <div><strong><CountUp value={count("design")} /></strong><span>{count("design") === 1 ? "Design" : "Designs"}</span></div>
        <div><strong><CountUp value={count("doc")} /></strong><span>{count("doc") === 1 ? "Doc" : "Docs"}</span></div>
      </div>}
      {/* Nothing to find or filter until there are renders; kinds to pick from once there are two. */}
      {items.length > 0 && <div className="app-tools">
        <label className="app-search">
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></svg>
          <input type="search" placeholder="Find a render…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a render" />
        </label>
        <label className="app-sort">
          <span>Sort</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort renders">
            {(Object.keys(SORTS) as Sort[]).map((k) => <option key={k} value={k}>{SORTS[k]}</option>)}
          </select>
        </label>
        {kinds.length > 1 && <div className="app-filter" role="group" aria-label="Show">
          {["all", ...kinds].map((k) => (
            <button key={k} type="button" className="app-chip" aria-pressed={(kinds.includes(kind) ? kind : "all") === k} onClick={() => setKind(k)}>
              {k === "all" ? "All" : KIND_LABEL[k] || k}
            </button>
          ))}
        </div>}
      </div>}
      {shown.length === 0 ? (
        <div className="app-empty">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="app-empty-art" src={items.length ? "/art/empty/empty-search.svg" : "/art/empty/empty-renders.svg"} alt="" width={160} height={107} />
          <p className="app-empty-title">{items.length ? "Nothing here, oddly" : "A blank slate!"}</p>
          <p className="app-empty-help">{!items.length ? "Start a design or a doc up top, or ask your agent to whip something up."
            : kind !== "all" && kinds.includes(kind) ? `No ${(KIND_LABEL[kind] || kind).toLowerCase()} matches. Try other words, or show every kind.`
            : q.trim().length < 3 ? "Keep typing: from three letters, search looks inside renders too."
            : inside.q !== q.trim() ? "Nothing by that name. Looking inside renders…" : "Nothing by that name or inside one. Try other words."}</p>
          {items.length > 0 && <button type="button" className="app-chip" onClick={() => { setQ(""); setKind("all"); }}>Show all renders</button>}
        </div>
      ) : (
        <ul className={`app-list app-cards${settling ? " app-settling" : ""}`}>
          {shown.map((r) => { const prev = CardPreview({ type: r.type, card: r.card ?? null }); return (
            <li key={r.id} className="app-row">
              <a href={`/a/${encodeURIComponent(r.id)}`} className="app-open">
                {/* The render's own picture (as the laptop's home draws it), else its kind's. */}
                {prev
                  ? <span className="app-thumb app-thumb-real" data-kind={r.type} aria-hidden="true">{prev}</span>
                  : <span className="app-thumb" data-kind={r.type} aria-hidden="true"><i /><i /><i /></span>}
                <span className="app-ico" data-kind={r.type} aria-hidden="true">{ICON[r.type] || ICON.doc}</span>
                <span className="app-kind">{r.pinned && <svg className="app-pin" viewBox="0 0 16 16" role="img" aria-label="Pinned"><title>Pinned</title><path d="M6 2h4l-.6 4.2L12 8.5V10H8.7v4L8 14.6 7.3 14v-4H4V8.5l2.6-2.3z" /></svg>}{KIND_LABEL[r.type] || r.type}</span>
                <span className="app-name">
                  {renaming === r.id
                    ? <input className="app-title app-rename" defaultValue={r.title} aria-label="Name" maxLength={200} autoFocus
                        onFocus={(e) => { e.currentTarget.select(); keepInSight(e.currentTarget); }}
                        onClick={(e) => e.preventDefault()}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") { e.preventDefault(); rename(r, e.currentTarget.value); }
                          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setRenaming(null); backToRename(r.id); }
                        }}
                        onBlur={(e) => { if (document.hasFocus()) rename(r, e.currentTarget.value); }} />   /* a switch to another window isn't leaving */
                    : <span className="app-title" title={name(r, local)}>{name(r, local)}</span>}
                  {r.summary && r.summary.trim().toLowerCase() !== (r.title || "").trim().toLowerCase()   // a doc's first line is often its title
                    ? <span className="app-summary" title={r.summary}>{r.summary}</span> : null}
                </span>
                <time className="app-when" dateTime={r.updatedAt} title={local ? `Changed ${stamp(r.updatedAt, true)}` : undefined}>{when(r.updatedAt, now)}</time>
              </a>
              <button type="button" className="app-link app-ren" aria-label={`Rename ${name(r, local)}`} data-rename={r.id} onClick={() => setRenaming(r.id)}><span className="app-ren-word">Rename</span><svg className="app-ren-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 3l2.5 2.5L6 12.5H3.5V10z" /><path d="M9 4.5l2.5 2.5" /></svg></button>
              <form action={`/api/renders/${encodeURIComponent(r.id)}/delete`} method="post" className="app-del" onSubmit={(e) => remove(r, e)}>
                <button type="submit" className="app-link" aria-label={`Delete ${name(r, local)}`}><span className="app-del-word">Delete</span><svg className="app-del-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" /></svg></button>
              </form>
            </li>
          ); })}
        </ul>
      )}
      {/* The way to deleted renders from the list itself (on a phone the sidebar's Trash isn't a tab). */}
      {items.length > 0 && <p className="app-trash-foot"><a href="/trash" className="app-side-link">Trash</a>: deleted renders wait there {TRASH_DAYS} days.</p>}
      <div className="app-toast-wrap" aria-live="polite">
        {toast && (
          <div className={`app-toast${toast.error ? " app-toast-error" : ""}`} role="status" onMouseEnter={hold} onMouseLeave={release} onFocus={hold} onBlur={release}>
            <span>{toast.error || (toast.busy ? <>Bringing back <strong>{name(toast.r)}</strong>…</> : <>Moved <strong>{name(toast.r)}</strong> to the <a href="/trash">Trash</a>.</>)}</span>
            {!toast.error && !toast.busy && <button type="button" onClick={undo}>Undo</button>}
          </div>
        )}
      </div>
    </>
  );
}
