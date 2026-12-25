"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { CardMenu, type MenuItem } from "./card-menu";
import { CardPreview, type Card } from "./card-preview";
import { TRASH_DAYS } from "@/lib/trash-days.mjs";
import {
  CHANGED, FRESH, SORTS, VIEWS, asksYou, byAgent, makersOf, dayFirst, dayWord, filterRenders, filtersOn, headingsOf, hitLabel, inWords, kindLabel, kindsOf, readChoice, segments, sortRenders, titled, toggleType, typesOn,
  type Changed, type Choice, type Sort, type View,
} from "./filter.mjs";
import type { HostFound, HostSearch } from "@/lib/supabase/host.mjs";
import { usePicks, PickBox, PickBar, SureButton } from "./pick-bar";
import { eachOf, many, postFor, said } from "./picks.mjs";
import { AFTER_CHANGE, freshList, keepPlaces, lookIn, newsOf, STILL_BELOW, type Held } from "./fresh.mjs";
import { INSIDE_AFTER, lettersToGo, looksInside, searchOn } from "./search-on.mjs";
import { EXAMPLE } from "../connect/commands";
import { DropToImport, ImportFile } from "../import-file";
import { NewRender } from "../new-render";
import { MadeLine } from "./made-line";
import { openTogether } from "./tabs-store.mjs";
import "./list.css";

export type Render = { id: string; type: string; title: string; summary?: string; pinned?: boolean; updatedAt: string; createdAt?: string; openedAt?: string | null; card?: Card | null };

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
  if (titled(r)) return r.title;
  return local ? `${kindLabel(r.type)}, ${stamp(r.createdAt || r.updatedAt)}` : kindLabel(r.type);
}

// Words with the found ones marked: plain text pieces, so nothing in a render is ever read as markup here.
function Marked({ text, marks }: { text: string; marks: [number, number][] }) {
  return segments(text, marks).map((p, i) => (p.match ? <mark key={i}>{p.text}</mark> : p.text));
}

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

const PIN = "M6 2h4l-.6 4.2L12 8.5V10H8.7v4L8 14.6 7.3 14v-4H4V8.5l2.6-2.3z";

// The same words as the laptop's home and every ··· menu: "just now", "5m ago", "3h ago", then within the week
// "yesterday" or the day's name (filter.mjs dayWord, in the browser's own days once it runs), then "Dec 18".
function when(iso: string, now: number, local = true) {
  const d = new Date(iso);
  const s = (now - d.getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  // (until the page runs in the browser, the date as UTC has it on both sides, so the server's page and the browser's agree)
  if (local) return dayWord(iso, now) || d.toLocaleDateString("en", { day: "numeric", month: "short", year: d.getFullYear() === new Date(now).getFullYear() ? undefined : "numeric" });
  return d.toLocaleDateString("en", { day: "numeric", month: "short", year: d.getUTCFullYear() === new Date(now).getUTCFullYear() ? undefined : "numeric", timeZone: "UTC" });
}

const url = (r: { id: string }) => `/a/${encodeURIComponent(r.id)}`;
// A render as a file to send someone, from its card, without opening it: the kind's usual file (what its own Export
// menu gives first). Boards and dashboards have none of their own here: they're opened and exported there.
const DOWNLOADS: Record<string, [string, string]> = {
  doc: ["Download as Word", "doc/export?format=docx"],
  slides: ["Download as PowerPoint", "export?format=pptx&fonts=current"],
  sheet: ["Download as Excel", "sheet/export?format=xlsx"],
  design: ["Download as a web page", "export?format=html"],
  "design-system": ["Download as .zip", "ds/export?format=zip"],
};
// What scrolls the list: the signed-in pages' sheet (app.css .app-sheet), not the window, which never moves there.
const scroller = () => (typeof document === "undefined" ? null : (document.querySelector(".app-sheet") as HTMLElement | null) || document.scrollingElement);

const KINDS: [string, string][] = [["design", "Design"], ["doc", "Doc"], ["slides", "Slides"], ["sheet", "Sheet"], ["whiteboard", "Whiteboard"], ["data", "Dashboard"], ["design-system", "Design system"]];
// New: one button, its kinds in a small menu (and a file brought in), in place of the banner's buttons.
function NewMenu() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div className="app-make" ref={box}>
      <button type="button" className="app-make-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" /></svg><span>New</span>
      </button>
      {open && <div className="app-make-menu" role="menu">
        {KINDS.map(([k, label]) => <NewRender key={k} kind={k} className="app-make-item">{label}</NewRender>)}
        <ImportFile className="app-make-item" />
      </div>}
    </div>
  );
}
const VIEW_ICON: Record<View, React.ReactNode> = {
  grid: <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="9" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="2.5" y="9" width="4.5" height="4.5" rx="1" /><rect x="9" y="9" width="4.5" height="4.5" rx="1" /></svg>,
  list: <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" /></svg>,
};
const CHOICE_KEY = "or-renders-choice";
const NOTHING_FOUND = { q: "", hits: new Map<string, HostFound>(), total: 0, unread: 0, stuck: false, failed: false, day: "", inDay: false, named: 0, near: false };

// The list: pinned renders first, find by name or by what's inside, filter and sort, and a ··· menu on each card.
// Deleting is done at once, with Undo (it goes to the trash first).
// agent: one is connected already (it has a token): an empty list says to ask it, else to connect one.
export function RendersList({ initial, now, agent = true }: { initial: Render[]; now: number; agent?: boolean }) {
  const [items, setItemsNow] = useState(initial);
  // Every change made here counts, so a look at the server that started before one is dropped (fresh.mjs), and the
  // renders just sent to the Trash from here don't come back with a look that beat the server to it.
  const changed = useRef({ n: 0, at: 0 });
  const gone = useRef(new Set<string>());
  // Renamed here: their old times, so the order holds (fresh.mjs keepPlaces).
  const held = useRef<Held>(new Map());
  // What the server has new while he is at work in the list: waits behind one button (fresh.mjs).
  const [pending, setPendingNow] = useState<Render[] | null>(null);
  const pendingNow = useRef<Render[] | null>(null);
  const setPending = (v: Render[] | null) => { pendingNow.current = v; setPendingNow(v); };
  const still = useRef<() => boolean>(() => false);
  // When the list on screen was last the server's, for the line said offline.
  const [asOf, setAsOf] = useState(now);
  const [offline, setOffline] = useState(false);
  // His own change (a rename, a pin, a delete): what waits behind Show was read before it and would bring the old back, so
  // it goes; the next look reads it again with his change in it.
  const setItems: typeof setItemsNow = (v) => { changed.current = { n: changed.current.n + 1, at: Date.now() }; if (pendingNow.current) setPending(null); setItemsNow(v); };
  const [local, setLocal] = useState(false);   // in the browser now, so local times can show
  useEffect(() => setLocal(true), []);
  const [q, setQ] = useState("");
  // The search stays in the address (?q=), so a reload, or Back from a render, finds it again, as on the laptop.
  const askedRead = useRef(false);
  useEffect(() => {
    const asked = new URLSearchParams(location.search).get("q");
    if (asked) setQ(asked);
    askedRead.current = true;
  }, []);
  // The filters, the order and the view picked last time, on this browser (read once in the browser, so the first paint
  // matches the server's).
  const [choice, setChoice] = useState<Choice>(FRESH);
  const [clock, setClock] = useState(now);   // "today" and "last 7 days" count from when the filter was picked
  const [wide, setWide] = useState(false);   // where the list is a grid of cards unless told otherwise (wide.css)
  useEffect(() => {
    try { setChoice(readChoice(localStorage.getItem(CHOICE_KEY), localStorage.getItem("or-renders-sort"))); } catch {}
    setClock(Date.now());
    const mq = matchMedia("(min-width: 1100px)"), see = () => setWide(mq.matches);
    see();
    mq.addEventListener("change", see);
    return () => mq.removeEventListener("change", see);
  }, []);
  const pick = (part: Partial<Choice>) => {
    const next = { ...choice, ...part };
    setChoice(next);
    setClock(Date.now());
    try { localStorage.setItem(CHOICE_KEY, JSON.stringify(next)); } catch {}
  };
  const clearFilters = () => pick({ types: [], pinned: false, agent: false, asks: false, maker: null, changed: "any" });

  // On a phone everything but the search waits behind one button.
  const [opts, setOpts] = useState(false);
  const tools = useRef<HTMLDivElement>(null);
  const optsButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!opts) return;
    const away = (e: PointerEvent) => { if (!tools.current?.contains(e.target as Node)) setOpts(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); setOpts(false); optsButton.current?.focus(); } };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [opts]);

  // What the server found for the search words, in names and inside renders, asked a moment after typing stops.
  const [answer, setAnswer] = useState(NOTHING_FOUND);
  const term = q.trim().replace(/\s+/g, " ");
  useEffect(() => {
    if (!askedRead.current) return;
    const u = new URL(location.href);
    if (term) u.searchParams.set("q", term); else u.searchParams.delete("q");
    if (u.href !== location.href) history.replaceState(history.state, "", u.pathname + u.search + u.hash);
  }, [term]);
  useEffect(() => {
    if (!looksInside(term)) return;
    const ctl = new AbortController();
    // tz: this browser's clock, so "yesterday" and "tuesday" are its days, not the server's.
    const get = () => fetch(`/api/search?limit=200&tz=${new Date().getTimezoneOffset()}&q=${encodeURIComponent(term)}`, { signal: ctl.signal })
      .then((r) => (r.ok ? (r.json() as Promise<HostSearch>) : Promise.reject(new Error(String(r.status)))));
    const t = setTimeout(() => {
      // Past the newest renders: asked again while it gets further (search-on.mjs).
      searchOn(get, (j) => setAnswer({ q: term, hits: new Map(j.results.map((r) => [r.id, r])), total: j.total, unread: j.unread || 0, stuck: !!j.stuck, failed: false, day: j.day || "", inDay: j.results.some((r) => r.day), named: j.named || 0, near: !!j.results[0]?.near }), () => ctl.signal.aborted)
        .catch((e) => { if (e?.name !== "AbortError" && !ctl.signal.aborted) setAnswer({ ...NOTHING_FOUND, q: term, failed: true }); });
    }, INSIDE_AFTER);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [term]);
  // While a word is being finished, the answer for its beginning stays (what holds "roadmap" holds "road"), so the list
  // doesn't empty and fill again with every letter. Under other words an old answer never shows.
  const answered = looksInside(term) && answer.q === term;
  const found = looksInside(term) && answer.q && term.startsWith(answer.q) ? answer : NOTHING_FOUND;

  const [renaming, setRenamingState] = useState<string | null>(null);
  const renamingNow = useRef<string | null>(null);   // Enter and the blur that follows it save once
  // A name half typed stays in this tab: Back to here after leaving the page puts it in its field again, as the laptop does.
  const DRAFT = "or-renaming";
  const draft = useRef<{ id: string; v: string } | null>(null);
  const setRenaming = (id: string | null) => { renamingNow.current = id; setRenamingState(id); if (!id) { draft.current = null; try { sessionStorage.removeItem(DRAFT); } catch {} } };
  useEffect(() => {
    let d: { id?: unknown; v?: unknown } | null = null;
    try { d = JSON.parse(sessionStorage.getItem(DRAFT) || "null"); } catch {}
    if (d && typeof d.id === "string" && typeof d.v === "string" && initial.some((x) => x.id === d.id)) { draft.current = { id: d.id, v: d.v.slice(0, 200) }; setRenaming(d.id); }
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  const [menu, setMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  const [toast, setToast] = useState<{ r: Render; at: number; error?: string; note?: string; busy?: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => setItems(initial), [initial]);
  // A render an agent made, or changed, shows here without a reload: a look when the page is shown again or gets the
  // focus back (back from the terminal), when another window of theirs saved something, and every little while it stays
  // shown, less often the longer nothing changes. The line about an agent's new ones asks only when something did.
  const [moves, setMoves] = useState(0);
  useEffect(() => {
    let stop = false, last = 0, seen: string | null = null, moved = Date.now(), was: string | null = null;
    const look = async () => {
      if (stop || document.hidden || Date.now() - last < AFTER_CHANGE || Date.now() - changed.current.at < AFTER_CHANGE) return;
      last = Date.now();
      const n = changed.current.n;
      // First how many there are and the newest change (well under a KB); the whole list (some 50 KB for 200) only when
      // that is another.
      const stamp = await fetch("/api/renders?stamp=1").then((x) => (x.ok ? x.text() : null)).catch(() => null);
      if (stop || stamp == null) return;
      if (stamp !== was) { if (was != null) setMoves((n) => n + 1); was = stamp; moved = Date.now(); }
      if (stamp === seen) return;
      const fresh = await fetch("/api/renders").then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (stop || !Array.isArray(fresh) || n !== changed.current.n) return;
      seen = stamp;
      const next = keepPlaces(fresh as Render[], held.current);
      if (still.current()) setPending(next);
      else { setPending(null); setItemsNow((list) => freshList(list, next, gone.current)); setAsOf(Date.now()); }
    };
    const shown = () => { if (!document.hidden) look(); };
    let every: ReturnType<typeof setTimeout>;
    const again = () => { every = setTimeout(async () => { await look(); if (!stop) again(); }, lookIn(Date.now() - moved)); };
    again();
    const windows = typeof BroadcastChannel === "function" ? new BroadcastChannel("or-saved") : null;
    if (windows) windows.onmessage = () => { if (Date.now() - last > 5000) look(); };
    // Back at the top with nothing in hand: what waited comes in.
    const scrolled = () => { const p = pendingNow.current; if (p && !still.current()) { setPending(null); setItemsNow((list) => freshList(list, keepPlaces(p, held.current), gone.current)); setAsOf(Date.now()); } };
    const net = () => setOffline(!navigator.onLine);
    net();
    addEventListener("focus", look);
    document.addEventListener("scroll", scrolled, { passive: true, capture: true });   // the sheet's scroll too (it doesn't bubble)
    addEventListener("online", net);
    addEventListener("offline", net);
    document.addEventListener("visibilitychange", shown);
    return () => { stop = true; clearTimeout(every); windows?.close(); removeEventListener("focus", look); document.removeEventListener("scroll", scrolled, { capture: true }); removeEventListener("online", net); removeEventListener("offline", net); document.removeEventListener("visibilitychange", shown); };
  }, []);

  const kinds = useMemo(() => kindsOf(items), [items]);
  const makers = useMemo(() => makersOf(items), [items]);
  // Where an agent asks him something, the newest first.
  const waiting = useMemo(() => items.filter(asksYou).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)), [items]);
  const shown = useMemo(() => { const list = sortRenders(filterRenders(items, { choice, q: term, inside: found.hits, now: clock }), choice.sort); return found.day ? dayFirst(list, found.hits) : list; }, [items, choice, term, found, clock]);
  const on = filtersOn(choice, kinds), types = typesOn(choice, kinds);
  const menuFor = menu && shown.find((r) => r.id === menu.id);
  const view: View = choice.view || (wide ? "grid" : "list");
  const picks = usePicks(useMemo(() => shown.map((r) => r.id), [shown]));
  still.current = () => picks.size > 0 || !!menu || !!renamingNow.current || opts || (scroller()?.scrollTop ?? 0) > STILL_BELOW;
  const showNew = () => { const p = pendingNow.current; setPending(null); if (p) { setItems((list) => freshList(list, keepPlaces(p, held.current), gone.current)); setAsOf(Date.now()); } scroller()?.scrollTo({ top: 0, behavior: "smooth" }); };
  const news = useMemo(() => (pending ? newsOf(items, pending, gone.current) : null), [pending, items]);
  // (UTC's days until the page runs here, as the server drew it, then this browser's: "4h ago" isn't under Yesterday)
  const heads = useMemo(() => headingsOf(shown, choice.sort, clock, term.length > 1, !local), [shown, choice.sort, clock, term, local]);
  const [busy, setBusy] = useState(false);
  // What a batch did, with Undo for the renders it moved to the Trash.
  const [bulk, setBulk] = useState<{ text: string; error?: boolean; undo?: Render[]; back?: () => void } | null>(null);
  const bulkTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tell = (b: typeof bulk) => {
    if (bulkTimer.current) clearTimeout(bulkTimer.current);
    if (b) setToast(null);
    setBulk(b);
    if (b) bulkTimer.current = setTimeout(() => setBulk(null), b.undo || b.back ? 10000 : 6000);
  };

  const flash = (t: typeof toast) => {
    if (timer.current) clearTimeout(timer.current);
    // the newest says what happened: a batch's toast still up would hide this one and its Undo
    if (t && bulk) { if (bulkTimer.current) clearTimeout(bulkTimer.current); setBulk(null); }
    setToast(t);
    timer.current = setTimeout(() => setToast(null), t?.error ? 6000 : t?.note ? 4000 : 10000);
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

  async function remove(r: Render) {
    const i = shown.findIndex((x) => x.id === r.id);
    const next = shown[i + 1] || shown[i - 1];
    if (next) backTo(next.id);   // the card that takes its place, for someone on the keyboard
    const at = items.findIndex((x) => x.id === r.id);
    gone.current.add(r.id);
    setItems((list) => list.filter((x) => x.id !== r.id));
    const res = await fetch(`/api/renders/${encodeURIComponent(r.id)}/delete`, { method: "POST", headers: { accept: "application/json" } }).catch(() => null);
    if (!res?.ok) {
      gone.current.delete(r.id);
      setItems((list) => [...list.slice(0, at), r, ...list.slice(at)]);
      flash({ r, at, error: "Couldn't delete it just now. Try again." });
      return;
    }
    flash({ r, at });
  }

  // Several at once: out of the list at once, to the Trash one by one, and one toast with one Undo for them all.
  async function removeMany() {
    const list = items.filter((r) => picks.has(r.id));
    if (!list.length || busy) return;
    setBusy(true);
    picks.clear();
    for (const x of list) gone.current.add(x.id);
    setItems((all) => all.filter((x) => !list.includes(x)));
    const r = await eachOf(list, (x) => postFor(x.id, "delete"));
    const done = r.done.map((x) => x.item);
    for (const x of r.failed) gone.current.delete(x.item.id);
    if (r.failed.length) setItems((all) => [...r.failed.map((x) => x.item), ...all]);
    const o = said("Moved", r, " to the Trash");
    tell({ text: o.text, error: o.error, undo: done.length ? done : undefined });
    setBusy(false);
  }

  // Several pinned, or unpinned, at once: all unpinned ones picked get pinned, else all are unpinned. One Undo.
  // Only those whose pin changes: one pinned already stays pinned after an Undo.
  async function pinMany(pinned: boolean, list = items.filter((r) => picks.has(r.id) && !!r.pinned !== pinned)) {
    if (!list.length || busy) return;
    setBusy(true);
    const ids = new Set(list.map((x) => x.id));
    setItems((all) => all.map((x) => (ids.has(x.id) ? { ...x, pinned } : x)));
    const r = await eachOf(list, async (x) => { const res = await patch(x.id, { pinned }); if (!res?.ok) throw new Error("not saved"); });
    const bad = new Set(r.failed.map((x) => x.item.id));
    if (bad.size) setItems((all) => all.map((x) => (bad.has(x.id) ? { ...x, pinned: !pinned } : x)));
    const o = said(pinned ? "Pinned" : "Unpinned", r);
    const back = r.done.map((x) => x.item);
    tell({ text: o.text, error: o.error, back: back.length ? () => { tell(null); pinMany(!pinned, back); } : undefined });
    setBusy(false);
  }

  async function undoMany() {
    const back = bulk?.undo;
    if (!back?.length || busy) return;
    setBusy(true);
    setBulk({ text: `Restoring ${back.length === 1 ? "it" : `${back.length} renders`}…` });
    const r = await eachOf(back, (x) => postFor(x.id, "restore"));
    for (const x of r.done) gone.current.delete(x.item.id);
    await refresh();
    const o = said("Restored", r);
    tell({ text: o.text, error: o.error });
    setBusy(false);
  }

  // ⌘Z (Ctrl+Z) takes back what the toast offers to: a delete, a batch, a rename, a pin. Not while typing in a field.
  const undoKey = useRef<() => boolean>(() => false);
  undoKey.current = () => {
    if (bulk?.undo) { undoMany(); return true; }
    if (bulk?.back) { bulk.back(); return true; }
    if (toast && !toast.error && !toast.note && !toast.busy) { undo(); return true; }
    return false;
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z") return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (undoKey.current()) e.preventDefault();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);

  // Along the list with the keys, as on the laptop's home: arrows to the next card (in a grid, up and down a row), Home
  // and End to the first and last. Not while renaming or in a menu.
  function moveAlong(e: React.KeyboardEvent<HTMLUListElement>) {
    if (e.altKey || e.metaKey || e.ctrlKey || !/^(Arrow(Up|Down|Left|Right)|Home|End)$/.test(e.key)) return;
    const at = (e.target as HTMLElement).closest?.(".app-open") as HTMLElement | null;
    if (!at || renaming) return;
    const links = [...e.currentTarget.querySelectorAll<HTMLElement>(":scope > .app-row > .app-open")], i = links.indexOf(at);
    if (i < 0) return;
    const box = (x: HTMLElement) => x.getBoundingClientRect(), here = box(at);
    const grid = links.length > 1 && Math.abs(box(links[0]).top - box(links[1]).top) < 4;
    let to: HTMLElement | undefined;
    if (e.key === "Home") to = links[0];
    else if (e.key === "End") to = links.at(-1);
    else if (!grid || e.key === "ArrowLeft" || e.key === "ArrowRight") to = links[i + (/Down|Right/.test(e.key) ? 1 : -1)];
    else {
      // the card above or below: the nearest one in the next row, by how far its middle is from this one's
      const down = e.key === "ArrowDown", row = links.filter((x) => (down ? box(x).top > here.top + 4 : box(x).top < here.top - 4));
      const near = down ? Math.min(...row.map((x) => box(x).top)) : Math.max(...row.map((x) => box(x).top));
      to = row.filter((x) => Math.abs(box(x).top - near) < 4).sort((a, b) => Math.abs(box(a).left - here.left) - Math.abs(box(b).left - here.left))[0];
    }
    if (!to) return;
    e.preventDefault();
    to.focus();
    to.scrollIntoView({ block: "nearest" });
  }

  // Back to a card's ··· button, once what its menu started is done.
  const backTo = (id: string) => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-menu="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }));

  const patch = (id: string, body: object) => fetch(`/api/artifacts/${encodeURIComponent(id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  // The server's list now (after a copy, or a batch put back): offline it stays as it is, and says so.
  async function refresh() {
    const fresh = await fetch("/api/renders").then((x) => x.ok ? x.json() : null).catch(() => null);
    if (Array.isArray(fresh)) { setPending(null); setItems(keepPlaces(fresh as Render[], held.current)); setAsOf(Date.now()); }
    else tell({ text: "Couldn't load your list just now: it shows what it had. It comes again by itself.", error: true });
  }

  async function setPinned(r: Render, pinned: boolean) {
    const put = (p: boolean) => setItems((list) => list.map((x) => (x.id === r.id ? { ...x, pinned: p } : x)));
    put(pinned);
    backTo(r.id);
    if ((await patch(r.id, { pinned }))?.ok) { flash({ r, at: 0, note: pinned ? "Pinned. It stays at the top." : "Unpinned." }); return; }
    put(!pinned);
    flash({ r, at: 0, error: `Couldn't ${pinned ? "pin" : "unpin"} it just now. Try again.` });
  }

  async function duplicate(r: Render) {
    backTo(r.id);
    hold();
    setToast({ r, at: 0, note: `Duplicating “${name(r)}”…` });   // a big one takes a moment
    const res = await fetch(`/api/artifacts/${encodeURIComponent(r.id)}/duplicate`, { method: "POST" }).catch(() => null);
    const made = res?.ok ? await res.json().catch(() => null) : null;
    if (!made) { flash({ r, at: 0, error: "Couldn't duplicate it just now. Try again." }); return; }
    await refresh();
    flash({ r, at: 0, note: made.title ? `Made “${made.title}”` : "Made a copy" });
  }

  async function copyLink(r: Render) {
    backTo(r.id);
    try { await navigator.clipboard.writeText(location.origin + url(r)); flash({ r, at: 0, note: "Link copied. Only you can open it, for now." }); }
    catch { flash({ r, at: 0, error: "Couldn't copy the link. Open the render and copy its address instead." }); }
  }

  // Fetched first, so what can't be made says so here instead of a file of an error; its name is the one the server gives.
  async function download(r: Render) {
    backTo(r.id);
    flash({ r, at: 0, note: "Making the file…" });
    try {
      const res = await fetch(`/api/artifacts/${encodeURIComponent(r.id)}/${DOWNLOADS[r.type][1]}`);
      if (!res.ok) { let why = ""; try { why = (await res.json()).error || ""; } catch {} throw new Error(why || `It couldn't be made (${res.status}).`); }
      const blob = await res.blob(), cd = res.headers.get("content-disposition") || "";
      const m = /filename\*=UTF-8''([^;]+)/i.exec(cd) || /filename="?([^";]+)"?/i.exec(cd);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = m ? decodeURIComponent(m[1]) : name(r);
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      flash({ r, at: 0, note: `Downloaded “${a.download}”.` });
    } catch (e) { flash({ r, at: 0, error: e instanceof Error && e.message ? e.message : "It couldn't be made just now. Open it and use Export." }); }
  }

  // The renders one agent job made (its session), for tidying up after it: picked together.
  const jobOf = (r: Render) => (r.card?.job ? items.filter((x) => x.card?.job === r.card?.job) : []);
  const menuItems = (r: Render): MenuItem[] => [
    { label: "Open", href: url(r) },
    { label: "Select", run: () => picks.add(r.id) },
    ...(jobOf(r).length > 1 ? [{ label: `Select this job's ${jobOf(r).length}`, run: () => { for (const x of jobOf(r)) picks.add(x.id); } }] : []),
    { label: "Rename", run: () => setRenaming(r.id) },
    { label: "Duplicate", run: () => duplicate(r) },
    { label: r.pinned ? "Unpin" : "Pin", run: () => setPinned(r, !r.pinned) },
    { label: "Copy link", run: () => copyLink(r) },
    ...(DOWNLOADS[r.type] ? [{ label: DOWNLOADS[r.type][0], run: () => download(r) }] : []),
    { label: "Delete", danger: true, run: () => remove(r) },
  ];

  // Rename from the list: the name becomes a field; Enter or leaving it saves, Escape keeps the old name.
  async function rename(r: Render, title: string) {
    if (renamingNow.current !== r.id) return;
    setRenaming(null);
    backTo(r.id);
    const t = title.replace(/\s+/g, " ").trim();
    if (!t || t === r.title) return;
    if (await renameTo(r, t, r.title)) tell({ text: `Renamed to “${t}”`, back: () => { tell(null); renameTo(r, r.title, t); } });
  }
  // A rename says so with an Undo (a rename back), as a delete does.
  async function renameTo(r: Render, t: string, had: string) {
    setItems((list) => list.map((x) => (x.id === r.id ? { ...x, title: t } : x)));
    const res = await patch(r.id, { title: t.slice(0, 200) });
    if (res?.ok) { if (!held.current.has(r.id)) held.current.set(r.id, { updatedAt: r.updatedAt, openedAt: r.openedAt ?? null, at: Date.now() }); return true; }
    setItems((list) => list.map((x) => (x.id === r.id ? { ...x, title: had } : x)));
    flash({ r, at: 0, error: "Couldn't rename it just now. Try again." });
    return false;
  }

  async function undo() {
    if (!toast) return;
    const { r, at } = toast;
    if (toast.busy) return;
    hold();
    setToast({ r, at, busy: true });   // a restore takes a moment: say it's on its way
    const done = () => setToast((t) => (t?.busy && t.r.id === r.id ? null : t));   // a newer toast stays
    const res = await fetch(`/api/renders/${encodeURIComponent(r.id)}/restore`, { method: "POST", headers: { accept: "application/json" } }).catch(() => null);
    if (!res?.ok) { flash({ r, at, error: "Couldn't restore it just now. Try again in a moment." }); return; }
    gone.current.delete(r.id);
    // One deleted from its own page isn't in this list: the list comes again, with it.
    if (at < 0) {
      await refresh();
      done();
      return;
    }
    setItems((list) => [...list.slice(0, at), r, ...list.slice(at)]);
    done();
  }

  return (
    <>
      <DropToImport />
      {/* What his agents start while this page is open: one quiet line, at the bottom. */}
      <MadeLine moves={moves} onMade={() => { changed.current = { ...changed.current, at: 0 }; dispatchEvent(new Event("focus")); }} />
      {/* His renders first: the name of the page, the search, one button for filters and order, and New. Nothing to find
          or filter until there are renders. */}
      {items.length > 0 && <div className="app-tools" ref={tools}>
        <h1 className="app-head-title">Your renders</h1>
        <label className="app-search">
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></svg>
          <input type="search" placeholder="Search names, words, a day…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search your renders" enterKeyHint="search" />
        </label>
        <button type="button" ref={optsButton} className="app-opts-btn" aria-expanded={opts} aria-controls="app-opts" aria-label={on ? `Filter and sort, ${on} on` : "Filter and sort"} onClick={() => setOpts(!opts)}>
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 6h14M5.5 10h9M8 14h4" /></svg>
          {on > 0 && <span className="app-opts-on">{on}</span>}
        </button>
        {opts && <div className="app-scrim" onClick={() => setOpts(false)} />}
        <div id="app-opts" className={`app-opts${opts ? " app-opts-open" : ""}`}>
          <div className="app-filter" role="group" aria-label="Show">
            {kinds.length > 1 && ["all", ...kinds].map((k) => (
              <button key={k} type="button" className="app-chip" aria-pressed={k === "all" ? !types.length : types.includes(k)} onClick={() => pick({ types: k === "all" ? [] : toggleType(types, k) })}>
                {k === "all" ? "All" : kindLabel(k)}
              </button>
            ))}
            <button type="button" className="app-chip app-chip-pin" aria-pressed={choice.pinned} onClick={() => pick({ pinned: !choice.pinned })}>
              <svg className="app-pin" viewBox="0 0 16 16" aria-hidden="true"><path d={PIN} /></svg>Pinned
            </button>
            {items.some(byAgent) && <button type="button" className="app-chip" aria-pressed={!!choice.agent} onClick={() => pick({ agent: !choice.agent })}>By an agent</button>}
            {items.some(asksYou) && <button type="button" className="app-chip" aria-pressed={!!choice.asks} onClick={() => pick({ asks: !choice.asks })}>Asks you</button>}
          </div>
          {/* Who made it, as it was made: a later edit by him or another agent doesn't change it. */}
          {makers.length > 0 && <div className="app-filter" role="group" aria-label="Made by">
            <span className="app-filter-label">Made by</span>
            {makers.map((m) => <button key={m || "me"} type="button" className="app-chip" aria-pressed={choice.maker === m} onClick={() => pick({ maker: choice.maker === m ? null : m })}>{m || "Me"}</button>)}
          </div>}
          <label className="app-sort">
            <span>Changed</span>
            <select value={choice.changed} onChange={(e) => pick({ changed: e.target.value as Changed })}>
              {(Object.keys(CHANGED) as Changed[]).map((k) => <option key={k} value={k}>{CHANGED[k]}</option>)}
            </select>
          </label>
          <label className="app-sort">
            <span>Sort</span>
            <select value={choice.sort} onChange={(e) => pick({ sort: e.target.value as Sort })}>
              {(Object.keys(SORTS) as Sort[]).map((k) => <option key={k} value={k}>{SORTS[k]}</option>)}
            </select>
          </label>
          <div className="app-sort">
            <span aria-hidden="true">View</span>
            <div className="app-view" role="group" aria-label="View">
              {(Object.keys(VIEWS) as View[]).map((v) => <button key={v} type="button" aria-label={VIEWS[v]} title={VIEWS[v]} aria-pressed={view === v} onClick={() => pick({ view: v })}>{VIEW_ICON[v]}</button>)}
            </div>
          </div>
          <div className="app-opts-foot">
            {on > 0 && <button type="button" className="app-chip" onClick={clearFilters}>Clear filters</button>}
            <button type="button" className="app-chip app-opts-done" onClick={() => { setOpts(false); optsButton.current?.focus(); }}>{shown.length ? `Show ${shown.length} ${shown.length === 1 ? "render" : "renders"}` : "Close"}</button>
          </div>
        </div>
        <NewMenu />
      </div>}
      {/* An agent waits for his answer: one quiet line, straight to the question; none when nothing waits. */}
      {waiting.length > 0 && !choice.asks && (() => {
        const r = waiting[0], a = r.card!.asks!, more = waiting.length - 1;
        return (
          <p className="app-asking" role="status">
            <span className="app-asking-mark" aria-hidden="true">?</span>
            <a href={`/a/${encodeURIComponent(r.id)}#comment-${encodeURIComponent(a.thread)}`} title={a.text || undefined}>
              {a.by} asks you {a.n > 1 ? `${a.n} things` : "something"} in <b>{name(r, local)}</b>
            </a>
            {more > 0 && <button type="button" className="app-asking-more" onClick={() => pick({ asks: true })}>{more} more</button>}
          </p>
        );
      })()}
      {/* A day asked for ("tuesday", "last week"): which day it is taken to be, above what was made, changed or opened then. */}
      {answered && found.day && shown.length > 0 && (() => {
        // "on Tuesday, Dec 22", "in November", and the rest as said ("last week", "3 weeks ago", "last month")
        const on = /^(today|yesterday|(last|this) (week|month)|\d+ weeks ago)$/.test(found.day) ? found.day : /^[A-Z][a-z]+( \d{4})?$/.test(found.day) ? `in ${found.day}` : `on ${found.day}`;
        return <p className="app-trash-foot app-found-day">{`${found.named ? `Named “${term}” first, then ${found.inDay ? "" : "those words in what was "}made` : found.inDay ? "Made" : "With those words, in what was made"}, changed or opened ${on}:`}</p>;
      })()}
      {/* Nothing had the words as typed: what came are names close to them, and that is said above them. */}
      {answered && !found.day && found.near && shown.length > 0 && <p className="app-trash-foot app-found-day">Nothing has “{term}”. Names close to it:</p>}
      {/* How many a search found, as the headings go while it is on. */}
      {answered && !found.day && !found.near && term.length > 1 && shown.length > 0 && <p className="app-trash-foot app-found-day" role="status">{many(shown.length, "render", "renders")} with “{term}”:</p>}
      {/* Offline: what's here is the list as it was, and it says when. */}
      {offline && items.length > 0 && <p className="app-trash-foot app-offline" role="status">Offline. This is your list as it was at {local ? new Date(asOf).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "the last look"}.</p>}
      {/* New or changed while he was at work in the list: one quiet button; nothing moved meanwhile. */}
      {news && (news.added + news.changed + news.gone) > 0 && (
        <button type="button" className="app-news" onClick={showNew}>
          {[news.added && `${news.added} new`, news.changed && `${news.changed} changed`, news.gone && `${news.gone} gone`].filter(Boolean).join(" · ")} · Show
        </button>
      )}
      {shown.length === 0 ? (
        <div className="app-empty">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="app-empty-art" src={items.length ? "/art/empty/empty-search.svg" : "/art/empty/empty-renders.svg"} alt="" width={160} height={107} />
          <p className="app-empty-title">{!items.length ? "Nothing here yet" : term ? `Nothing matches “${term}”` : "Nothing here matches the filter"}</p>
          <p className="app-empty-help">{!items.length ? (agent ? <>Ask your agent, for example: “{EXAMPLE}” It shows up here.</> : <><a href="/connect" className="app-side-link">Connect your agent</a> and ask it for something, or make something yourself above.</>)
            : looksInside(term) && !answered ? "No name matches. Looking inside your renders…"
            : on ? `The filter shows only ${inWords(choice, kinds)}.`
            : !looksInside(term) ? `Type ${lettersToGo(term) > 1 ? "two more letters" : "one more letter"} and search looks inside your renders too.`
            : found.failed ? "No name matches, and we couldn't look inside your renders just now. Try again in a moment."
            : "Try another word, or clear the search."}</p>
          {!items.length && <p className="app-empty-help">Have a file already? <ImportFile className="app-word-button" label="Choose it" /><span className="app-can-drop"> or drop it here</span>: Word, PowerPoint, Excel, CSV, Markdown or a picture.</p>}
          {items.length > 0 && <button type="button" className="app-chip" onClick={on ? clearFilters : () => setQ("")}>{on ? "Clear filters" : "Clear search"}</button>}
        </div>
      ) : (
        <ul className={`app-list app-renders ${choice.view === "list" ? "app-rows" : "app-cards"}${choice.view === "grid" ? " app-grid" : ""}${picks.size ? " app-picking" : ""}`} onKeyDown={moveAlong}>
          {shown.map((r, i) => {
            const prev = CardPreview({ type: r.type, card: r.card ?? null });
            const hit = found.hits.get(r.id);
            const opened = choice.sort === "opened" && r.openedAt;
            // Oldest first and Newest made go by when it was made: the card says that date, not another one out of order.
            const madeAt = (choice.sort === "oldest" || choice.sort === "made") && r.createdAt;
            return (
            <Fragment key={r.id}>
            {heads[i] && <li className="app-day" role="presentation"><h2>{heads[i]}</h2></li>}
            <li className={`app-row${picks.has(r.id) ? " app-picked" : ""}`}>
              <PickBox id={r.id} label={name(r, local)} on={picks.has(r.id)} onPick={picks.click} />
              <a href={url(r)} className="app-open" onClick={(e) => {
                // While some are picked (or with shift), a click picks it instead of opening it. ⌘ or Ctrl still opens.
                if (renaming === r.id || e.metaKey || e.ctrlKey || e.altKey || !(picks.size || e.shiftKey)) return;
                e.preventDefault();
                picks.click(r.id, e.shiftKey);
              }}>
                {/* The render's own picture (as the laptop's home draws it), else its kind's: a design's boards, a doc's
                    page, or the kind's mark drawn big on a sheet (previews.css). */}
                {prev
                  ? <span className="app-thumb app-thumb-real" data-kind={r.type} aria-hidden="true">{prev}</span>
                  : <span className="app-thumb" data-kind={r.type} aria-hidden="true">{r.type === "design" || r.type === "doc" ? <><i /><i /><i /></> : <span className="app-thumb-mark">{ICON[r.type] || ICON.doc}</span>}</span>}
                <span className="app-ico" data-kind={r.type} aria-hidden="true">{r.card?.icon ? <span className="app-own">{r.card.icon}</span> : ICON[r.type] || ICON.doc}</span>
                <span className="app-kind">{r.pinned && <svg className="app-pin" viewBox="0 0 16 16" role="img" aria-label="Pinned"><title>Pinned</title><path d={PIN} /></svg>}{kindLabel(r.type)}</span>
                <span className="app-name">
                  {renaming === r.id
                    ? <input className="app-title app-rename" defaultValue={draft.current?.id === r.id ? draft.current.v : r.title} aria-label="Name" maxLength={200} autoFocus
                        onChange={(e) => { try { sessionStorage.setItem(DRAFT, JSON.stringify({ id: r.id, v: e.currentTarget.value })); } catch {} }}
                        onFocus={(e) => { e.currentTarget.select(); keepInSight(e.currentTarget); }}
                        onClick={(e) => e.preventDefault()}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || e.keyCode === 229) return;   // a word still being composed has the keyboard
                          if (e.key === "Enter") { e.preventDefault(); rename(r, e.currentTarget.value); }
                          if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setRenaming(null); backTo(r.id); }
                        }}
                        onBlur={(e) => { if (document.hasFocus()) rename(r, e.currentTarget.value); }} />   /* a switch to another window isn't leaving */
                    : <span className="app-title" title={name(r, local)}>{r.card?.icon ? <span className="app-own" aria-hidden="true">{r.card.icon} </span> : null}{hit?.title === r.title && titled(r) ? <Marked text={r.title} marks={hit.titleMarks} /> : name(r, local)}</span>}
                  {!hit?.hits.length && r.summary && r.summary.trim().toLowerCase() !== (r.title || "").trim().toLowerCase()   // a doc's first line is often its title
                    ? <span className="app-summary" title={r.summary}>{r.summary}</span> : null}
                </span>
                {madeAt
                  ? <time className="app-when" dateTime={madeAt} title={local ? `Made ${stamp(madeAt, true)}` : undefined}>{asksYou(r) ? <><span className="app-asks">Asks you</span> · </> : null}Made {when(madeAt, now, local)}</time>
                  : opened
                  ? <time className="app-when" dateTime={opened} title={local ? `Opened ${stamp(opened, true)}` : undefined}>{asksYou(r) ? <><span className="app-asks">Asks you</span> · </> : null}Opened {when(opened, clock, local)}</time>
                  : <time className="app-when" dateTime={r.updatedAt} title={local ? `${byAgent(r) ? `Changed by ${r.card!.by!.name}` : "Edited"} ${stamp(r.updatedAt, true)}` : undefined}>{asksYou(r) ? <><span className="app-asks">Asks you</span> · </> : byAgent(r) ? <><span className="app-by">{r.card!.by!.name}</span> · </> : null}{when(r.updatedAt, now, local)}</time>}
              </a>
              <button type="button" className="app-dots" data-menu={r.id} aria-label={`More for ${name(r, local)}`} aria-haspopup="menu" aria-expanded={menu?.id === r.id}
                onClick={(e) => setMenu(menu?.id === r.id ? null : { id: r.id, anchor: e.currentTarget })}
                onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setMenu({ id: r.id, anchor: e.currentTarget }); } }}>
                <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3" cy="8" r="1.3" /><circle cx="8" cy="8" r="1.3" /><circle cx="13" cy="8" r="1.3" /></svg>
              </button>
              {/* Where the words are inside it; each one opens the render there. */}
              {!!hit?.hits.length && <ul className="app-hits">
                {hit.hits.slice(0, 3).map((h, i) => (
                  <li key={i}><a href={h.url} className="app-hit" data-kind={h.kind}>
                    {hitLabel(h) && <span className="app-hit-where">{hitLabel(h)}</span>}
                    <span className="app-hit-text"><Marked text={h.text} marks={h.marks} /></span>
                  </a></li>
                ))}
              </ul>}
            </li>
            </Fragment>
          ); })}
        </ul>
      )}
      {answered && found.total > found.hits.size && <p className="app-trash-foot">The best {found.hits.size} of {found.total} are here. Add a word to narrow it down.</p>}
      {answered && found.unread > 0 && (found.stuck
        ? <p className="app-trash-foot">Search looked inside your newest renders. {found.unread} older {found.unread === 1 ? "one wasn't" : "ones weren't"} searched. Add a word to narrow it down.</p>
        : <p className="app-trash-foot" role="status">Looking in {many(found.unread, "older render", "older renders")}…</p>)}
      {menuFor && menu && <CardMenu key={menu.id} anchor={menu.anchor} label={name(menuFor, local)} items={menuItems(menuFor)} onClose={() => setMenu(null)} />}
      {/* The way to deleted renders from the list itself (on a phone the sidebar's Trash isn't a tab). */}
      {items.length > 0 && <p className="app-trash-foot"><a href="/trash" className="app-side-link">Trash</a>: deleted renders wait there for {TRASH_DAYS} days.</p>}
      <PickBar n={picks.size} shown={shown.length} onAll={picks.all} onClear={picks.clear}>
        {picks.size > 1 && picks.size <= 12 && <button type="button" className="app-chip" onClick={() => { location.href = openTogether(items.filter((x) => picks.has(x.id)).map((x) => ({ id: x.id, type: x.type, title: name(x), ...(x.card?.icon ? { icon: x.card.icon } : {}), ...(x.card?.job ? { session: x.card.job } : {}) }))); }}>Open together</button>}
        {(() => { const some = items.filter((x) => picks.has(x.id)), pin = some.some((x) => !x.pinned); return <button type="button" className="app-chip" disabled={busy} onClick={() => pinMany(pin)}>{pin ? "Pin" : "Unpin"}</button>; })()}
        <SureButton label="Delete" sure={`Sure? Delete ${picks.size}`} disabled={busy} onYes={removeMany} />
      </PickBar>
      <div className={`app-toast-wrap${picks.size ? " app-toast-up" : ""}`} aria-live="polite">
        {bulk && (
          <div className={`app-toast${bulk.error ? " app-toast-error" : ""}`} role="status" onMouseEnter={() => bulkTimer.current && clearTimeout(bulkTimer.current)} onMouseLeave={() => tell(bulk)}>
            <span>{bulk.text}{!bulk.error && bulk.undo && <> <a href="/trash">Open the Trash</a></>}</span>
            {bulk.undo && <button type="button" onClick={undoMany} disabled={busy}>Undo</button>}
            {bulk.back && <button type="button" onClick={bulk.back}>Undo</button>}
          </div>
        )}
        {!bulk && toast && (
          <div className={`app-toast${toast.error ? " app-toast-error" : ""}`} role="status" onMouseEnter={hold} onMouseLeave={release} onFocus={hold} onBlur={release}>
            <span>{toast.error || toast.note || (toast.busy ? <>Restoring “<strong>{name(toast.r)}</strong>”…</> : <>Moved “<strong>{name(toast.r)}</strong>” to the <a href="/trash">Trash</a></>)}</span>
            {!toast.error && !toast.note && !toast.busy && <button type="button" onClick={undo}>Undo</button>}
          </div>
        )}
      </div>
    </>
  );
}
