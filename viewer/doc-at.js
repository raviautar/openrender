// "@" and ":" in a doc's words. "@" offers days, the people who wrote in this doc's comments, its other tabs and other
// renders; ":" and two letters offers emoji. Both work from the keyboard and by touch, and from the + menu.
//
// Neither gets in the way: "@" only opens after a space, a bracket or at a line's start, so an email address never
// does; ":" needs letters right after it and a space before it, so a time, an address and :) stay as typed; neither
// opens in code. A pick puts in what Markdown can say: a date (@2026-12-24) or a link ([@Sam](#person=Sam),
// [Plan](#tab=t2), [Budget](/a/abc)).

import { api, esc, icon, typeMark, shownBottom } from "./ui.js";
import { avatarColor, face } from "./threads.js";
import { plainRuns, prettyDate, TEXT_TYPES } from "./doc-md.js";
import { marksAt } from "./doc-edits.js";
import { later } from "./later.js";

// The emoji (emoji.js) come after the page's first look: a word after ":" typed before that asks for them (typed, below).
const EMOJI = later("./emoji.js");
const findEmoji = (q) => EMOJI.now()?.findEmoji(q) || [], emojiNamed = (q) => EMOJI.now()?.emojiNamed(q) || null;

const OPEN = "(?:^|[\\s([{\"“‘'\u2014\u2013/])";
const AT = new RegExp(`${OPEN}@([^@\\n\uFFFC]{0,40})$`, "u");
const COLON = new RegExp(`${OPEN}:([a-z+-][a-z0-9_+-]{1,24})$`, "i");
const WHOLE = new RegExp(`${OPEN}:([a-z+-][a-z0-9_+-]{1,24}):$`, "i");

// What is being typed in the text before the caret: {kind: "at" | "emoji" | "named", q, len} (len: from the sign to the
// caret), or null.
export function askedIn(before) {
  let m = WHOLE.exec(before);
  if (m && emojiNamed(m[1].toLowerCase())) return { kind: "named", q: m[1].toLowerCase(), len: m[1].length + 2 };
  m = COLON.exec(before);
  if (m) return { kind: "emoji", q: m[1].toLowerCase(), len: m[1].length + 1 };
  m = AT.exec(before);
  return m ? { kind: "at", q: m[1], len: m[1].length + 1 } : null;
}

// The list open at the caret, told to a screen reader while the words keep the focus: which one it is and which of its
// rows is marked. Without el it is closed.
export function listAt(root, el = null, row = null) {
  for (const [k, v] of [["aria-controls", el?.id], ["aria-activedescendant", row?.id]]) if (v) root.setAttribute(k, v); else root.removeAttribute(k);
}

// ---------- days

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
// A day as the docs write it, in the time of the one who writes.
export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const on = (y, m, d) => { const x = new Date(y, m, d); return x.getMonth() === m && x.getDate() === d ? x : null; };
// The days q may mean: [{label, value}]. Days without a year are the next ones to come.
export function daysFor(q, now = new Date()) {
  const t = String(q || "").trim().toLowerCase().replace(/\s+/g, " "), today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const plus = (n) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + n), out = [];
  const add = (label, d) => { if (d && !out.some((x) => x.value === iso(d))) out.push({ label, value: iso(d) }); };
  for (const [w, n] of [["today", 0], ["tomorrow", 1], ["yesterday", -1]]) if (t ? w.startsWith(t) : n >= 0) add(w[0].toUpperCase() + w.slice(1), plus(n));
  if (!t) return out;
  let m = /^(?:(next|this) )?([a-z]{2,})$/.exec(t);
  if (m) DAYS.forEach((w, i) => { if (w.startsWith(m[2])) { const n = (i - today.getDay() + 7) % 7 || 7; add(`${m[1] === "next" ? "Next " : ""}${w[0].toUpperCase() + w.slice(1)}`, plus(m[1] === "next" && n < 7 && i > today.getDay() ? n + 7 : n)); } });
  if (t === "next week") add("Next week", plus((8 - today.getDay()) % 7 || 7));
  m = /^in (\d{1,3}) (day|week|month)s?$/.exec(t);
  if (m) add(`In ${m[1]} ${m[2]}${m[1] === "1" ? "" : "s"}`, m[2] === "month" ? new Date(today.getFullYear(), today.getMonth() + Number(m[1]), today.getDate()) : plus(Number(m[1]) * (m[2] === "week" ? 7 : 1)));
  const month = (w) => (w.length >= 3 ? MONTHS.findIndex((x) => x.startsWith(w.replace(/\.$/, ""))) : -1);
  const dated = (mo, d, y) => {
    if (mo < 0) return;
    let x = on(y ?? today.getFullYear(), mo, d);
    if (x && y == null && x < today) x = on(today.getFullYear() + 1, mo, d);
    if (x) add(prettyDate(iso(x)), x);
  };
  if ((m = /^([a-z]{3,9}\.?) (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?$/.exec(t))) dated(month(m[1]), Number(m[2]), m[3] && Number(m[3]));
  if ((m = /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3,9}\.?)(?:,? (\d{4}))?$/.exec(t))) dated(month(m[2]), Number(m[1]), m[3] && Number(m[3]));
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t))) dated(Number(m[2]) - 1, Number(m[3]), Number(m[1]));
  return out;
}

// ---------- the rows for "@"

const found = (name, q) => { const n = name.toLowerCase(), w = q.trim().toLowerCase(); return !w ? 1 : n.startsWith(w) ? 3 : n.split(/[\s\-_/.]+/).some((x) => x.startsWith(w)) ? 2 : w.length > 2 && n.includes(w) ? 1 : 0; };
// (A name may hold half of an emoji, which has no address.)
const enc = (s) => encodeURIComponent(String(s).replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "\ufffd"));
// {head} or {icon, label, hint, runs}: what a pick puts in the words. src: {people, tabs, renders, now}.
export function rowsForAt(q, { people = [], tabs = [], renders = [], now } = {}) {
  const t = String(q || "").trim().toLowerCase();
  const score = (name) => (name.toLowerCase() === t ? 4 : found(name, q));
  const best = (list, name, n) => list.map((x, i) => [score(name(x)), i, x]).filter(([s]) => s).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, n).map(([, , x]) => x);
  // The groups in the order they match: a name that starts with the words typed comes before a day whose name only starts
  // with them ("@Sa": Sam, then Saturday), a day written out ("@saturday", "@march 3") before a name that merely has it.
  const groups = [], group = (head, rows, s) => { if (rows.length) groups.push({ head, rows, s: Math.max(...rows.map(s)) }); };
  const dayScore = (d) => (!t ? 1 : d.label.toLowerCase() === t ? 4 : d.label.toLowerCase().startsWith(t) ? 2 : 4);
  group("Dates", daysFor(q, now).slice(0, 4).map((d) => ({ kind: "date", label: d.label, hint: d.label === prettyDate(d.value) ? "" : prettyDate(d.value), runs: [{ atom: "date", value: d.value }], d })), (r) => dayScore(r.d));
  const named = [], seen = new Set();
  for (const p of people) { const k = p.name.toLowerCase(); if (p.name && !seen.has(k)) { seen.add(k); named.push(p); } }
  group("People", best(named, (p) => p.name, q ? 5 : 3).map((p) => ({ kind: "person", person: p, label: p.name, hint: p.kind === "agent" ? "Agent" : "", runs: [{ text: `@${p.name}`, link: `#person=${enc(p.name)}` }] })), (r) => score(r.label));
  group("Tabs", best(tabs, (t) => t.title, q ? 5 : 3).map((t) => ({ kind: "tab", label: t.title, hint: "", runs: [{ text: t.title, link: `#tab=${encodeURIComponent(t.id)}` }] })), (r) => score(r.label));
  group("Renders", best(renders, (a) => a.title, q ? 6 : 4).map((a) => ({ kind: "render", type: a.type, label: a.title, hint: "", runs: [{ text: a.title, link: `/a/${encodeURIComponent(a.id)}` }] })), (r) => score(r.label));
  return groups.map((g, i) => ({ ...g, i })).sort((a, b) => b.s - a.s || a.i - b.i).flatMap((g) => [{ head: g.head }, ...g.rows.map(({ d, ...r }) => r)]);
}

// ---------- in the page

// ctx: {E, id, page: {tabs(), tab(), people(), readOnly(), suggesting()}}
export function initDocAt({ E, id, page }) {
  let M = null;                 // the open list: {el, kind, q, len, rows, i, spot}
  let off = null;               // the place whose list was closed with Escape: it stays closed for that word
  let renders = null, asked = 0;

  // The words of the caret's line or cell up to it, as they show now (a phone's keyboard may still be composing).
  function before(sel) {
    const b = E.byId(sel.a.bid);
    if (!b || !(sel.a.cell || TEXT_TYPES.includes(b.type))) return null;
    const el = E.els.get(b.id), tx = el && E.txOf(el, sel.a.cell);
    if (!tx) return null;
    const runs = E.readRuns(tx), text = plainRuns(runs);
    if (sel.a.off > 0 && marksAt(runs, sel.a.off).code) return null;
    return text.slice(0, sel.a.off);
  }
  const spotOf = (sel, hit) => `${sel.a.bid}|${sel.a.cell || ""}|${sel.a.off - hit.len}`;

  function load() {
    if (Date.now() - asked < 30000) return;
    asked = Date.now();
    api.list().then((r) => {
      const list = (Array.isArray(r) ? r : r.artifacts || []).filter((a) => a.id !== id && !a.archivedAt && !a.demo);
      renders = list.sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
      if (M?.kind === "at") { rowsNow(); draw(); }
    }, () => { asked = 0; });
  }
  function rowsNow() {
    M.rows = M.kind === "emoji" ? findEmoji(M.q).map((e) => ({ kind: "emoji", label: e.name.replace(/_/g, " "), ch: e.ch, runs: [{ text: e.ch }] }))
      : rowsForAt(M.q, { people: page.people(), tabs: page.tabs().filter((t) => t.id !== page.tab()), renders: renders || [] });
    M.picks = M.rows.filter((r) => !r.head);
  }
  function draw() {
    if (!M.picks.length) { if (M.kind === "at" && !renders && asked) { M.el.innerHTML = `<div class="menu-head">Looking…</div>`; put(); return; } close(); return; }
    M.i = Math.min(M.i, M.picks.length - 1);
    const mark = (r) => r.kind === "emoji" ? `<span class="em">${r.ch}</span>` : r.kind === "person" ? `<span class="avatar sm" style="background:${avatarColor(r.person)}">${face(r.person)}</span>`
      : r.kind === "render" ? typeMark(r.type, 20, 13) : icon(r.kind === "date" ? "clock" : "text", 16);
    let n = -1;
    M.el.innerHTML = M.rows.map((r) => (r.head ? `<div class="menu-head">${esc(r.head)}</div>` : `<button type="button" role="option" data-n="${++n}" id="da-${n}" aria-selected="${n === M.i}" class="${n === M.i ? "key" : ""}">${mark(r)}<span class="label">${esc(r.label)}</span>${r.hint ? `<span class="hint">${esc(r.hint)}</span>` : ""}</button>`)).join("");
    M.el.querySelector(".key")?.scrollIntoView?.({ block: "nearest" });
    listAt(E.root, M.el, M.el.querySelector(".key"));
    put();
  }
  function put() {
    const r = E.caretRect();
    if (!r || !M) return;
    const w = M.el.offsetWidth, h = M.el.offsetHeight;
    let y = r.bottom + 6;
    if (y + h > shownBottom() - 8) y = Math.max(8, r.top - h - 6);
    M.el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
    M.el.style.top = `${y}px`;
  }
  function open(kind, hit, spot) {
    const el = document.createElement("div");
    el.className = `menu doc-slash doc-at ${kind}`;
    el.id = "doc-at-list";
    el.setAttribute("role", "listbox");
    el.setAttribute("aria-label", kind === "at" ? "Dates, people, tabs and renders" : "Emoji");
    el.addEventListener("mousedown", (e) => e.preventDefault());
    el.addEventListener("click", (e) => { const b = e.target.closest("[data-n]"); if (b) choose(M.picks[b.dataset.n]); });
    document.body.append(el);
    M = { el, kind, q: hit.q, len: hit.len, spot, i: 0, rows: [], picks: [] };
    if (kind === "at") load();
    rowsNow(); draw();
  }
  function close() { if (M) listAt(E.root); M?.el.remove(); M = null; }

  // After each change to the words, and when the caret moves. fresh: words were typed (only that opens a list).
  function typed(sel, fresh = false) {
    if (!sel?.collapsed || E.readOnly || page.readOnly() || page.suggesting()) { close(); return; }
    const text = before(sel);
    let hit = text == null ? null : askedIn(text);
    // the emoji aren't in yet: the list opens, or the name turns into its emoji, as they are, if nothing was typed since
    if (fresh && !EMOJI.now() && (hit?.kind === "emoji" || WHOLE.test(text || ""))) { EMOJI().then(() => { const now = E.getSel(); if (now?.collapsed && before(now) === text) typed(now, true); }, () => {}); return; }
    // Opened from the + menu: a ":" with nothing after it yet counts.
    if (M?.from && text?.[M.from - 1] === ":" && text.length >= M.from && /^[\w+-]{0,24}$/.test(text.slice(M.from)) && M.spot.startsWith(`${sel.a.bid}|`)) hit = { kind: "emoji", q: text.slice(M.from).toLowerCase(), len: text.length - M.from + 1 };
    if (!hit) { off = null; close(); return; }
    const spot = spotOf(sel, hit);
    if (hit.kind === "named") { close(); if (fresh) { const e = emojiNamed(hit.q); M = { el: document.createElement("i"), len: hit.len }; choose({ runs: [{ text: e.ch }], tight: true }); } return; }
    if (off === spot || /^\s|\s\s/.test(hit.q)) { close(); return; }
    if (!M) { if (fresh) open(hit.kind, hit, spot); return; }
    if (M.spot !== spot || M.kind !== hit.kind) { close(); if (fresh) open(hit.kind, hit, spot); return; }
    if (M.q === hit.q && M.len === hit.len) return;
    M.q = hit.q; M.len = hit.len; M.i = 0;
    rowsNow(); draw();
  }

  function choose(row) {
    const sel = E.getSel(), len = M?.len;
    close();
    if (!row || !sel) return;
    const a = { ...sel.a, off: sel.a.off - len };
    E.remember(true);
    E.setSel(a, sel.a);
    E.deleteSelection(E.getSel());
    // A space after it, unless one (or a full stop, a bracket) is there already.
    const b = E.byId(a.bid), runs = a.cell ? b.rows[a.cell[0]][a.cell[1]] : b.inl, next = plainRuns(runs)[a.off];
    E.insertInline([...row.runs, ...(row.tight || (next && /[\s.,;:!?)\]]/.test(next)) ? [] : [{ text: " " }])]);
  }

  // True: the key was the list's.
  function key(e) {
    if (!M || e.isComposing || e.keyCode === 229) return false;
    if (e.key === "Escape") { e.preventDefault(); off = M.spot; close(); return true; }
    if (!M.picks.length) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); M.i = (M.i + (e.key === "ArrowDown" ? 1 : M.picks.length - 1)) % M.picks.length; draw(); return true; }
    if ((e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey) || (e.key === "Tab" && !e.shiftKey)) { e.preventDefault(); choose(M.picks[M.i]); return true; }
    return false;
  }

  // From the + menu: the sign goes in as if typed, with its list.
  function start(kind) {
    if (E.held("add or change blocks")) return;
    E.root.focus({ preventScroll: true });
    const sel = E.getSel() || E.restoreSel();
    if (!sel) return;
    const text = before(sel);
    if (text == null) return;
    const gap = text && !/[\s([{]$/.test(text) ? " " : "";
    E.insertInline([{ text: gap + (kind === "emoji" ? ":" : "@") }]);
    off = null;
    if (kind !== "emoji") { typed(E.getSel(), true); return; }
    const s2 = E.getSel(), hit = { q: "", len: 1 };
    open("emoji", hit, spotOf(s2, hit));
    if (M) M.from = s2.a.off;
  }
  document.addEventListener("pointerdown", (e) => { if (M && !M.el.contains(e.target)) close(); }, true);

  return { typed, key, start, close, get open() { return !!M; } };
}
