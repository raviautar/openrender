// OpenRender palette (⌘K): jump to a render, search the words inside every render, make a new one, go to a folder.
// Opened by palette-key.js.
//
// Nothing typed: the renders used last, then what can be made. Typed: names match at once, the words inside a moment
// later, each with its place; a click or Return opens the render there. ⌘Return opens it in a new tab.

import * as ui from "./ui.js";
import { markText, hitHtml, createAsker } from "./hits.js";
import { importItems } from "./design-files.js";
import { systemItem } from "./ds-choose.js";

const { api, icon, markOf, esc, relTime, toast, TYPES, MENU_ORDER } = ui;
const fold = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const touch = () => matchMedia("(hover: none) and (pointer: coarse)").matches;

let cssIn = false, alone = false;
// Kept to these on a page that isn't the app's: the palette, and the toast and screen reader boxes ui.js adds.
export const ALONE_SCOPE = "dialog.palette, .toasts, .say";
export const aloneCss = (theme) => `@scope (${ALONE_SCOPE}) {\n${theme.replace(/:root/g, ":scope")}\n}`;
function css() {
  if (cssIn) return;
  cssIn = true;
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = "/viewer/palette.css";
  document.head.append(l);
  // A page that isn't the app's own (the hosted site's Your renders, Trash, Connect and Account) has none of its
  // colours, icons or type marks: theme.css comes too, kept to the palette so the page itself stays as it is, and light
  // as those pages are.
  const own = globalThis.getComputedStyle?.(document.documentElement).getPropertyValue?.("--surface");
  if (own == null || own.trim()) return;
  alone = true;
  for (const el of document.querySelectorAll(".toasts, .say")) el.dataset.theme = "light";
  fetch("/viewer/theme.css").then((r) => (r.ok ? r.text() : "")).then((t) => {
    const st = document.createElement("style");
    st.textContent = aloneCss(t);
    document.head.append(st);
  }).catch(() => {});
}

// What the list shows for the words typed. Plain data in, plain data out, so the tests can run it.
//   items: the renders; found: the server's answer for these words, or null while it's on its way
// A command's name as the palette shows it: "Import a design…", "New with a design system…", "New sheet".
const newName = (label) => (/^(Import|With) /.test(label) ? label.replace(/^With /, "New with ") : `New ${label.toLowerCase()}`);

export function rowsFor(q, { items = [], found = null, folders = [], here = null, news = [], places = [] } = {}) {
  const words = fold(q).split(/\s+/).filter(Boolean);
  const has = (t) => { const f = fold(t); return words.every((w) => f.includes(w)); };
  const used = (a) => Math.max(Date.parse(a.openedAt || 0) || 0, Date.parse(a.updatedAt || 0) || 0);
  if (!words.length) {
    const recent = items.filter((a) => a.id !== here && !a.archivedAt).sort((a, b) => used(b) - used(a)).slice(0, 7);
    return [
      ...(recent.length ? [{ head: "Recent" }, ...recent.map((a) => ({ kind: "render", a, url: a.url }))] : []),
      { head: "New" }, ...news,
      ...(places.length ? [{ head: "Go to" }, ...places] : []),
    ];
  }
  const out = [];
  // Until the answer is there, the names that match; then the answer, which has those too, best first.
  const list = found && !found.failed ? found.results : items.filter((a) => has(`${a.title} ${TYPES[a.type]?.one || a.type}`)).sort((a, b) => used(b) - used(a)).slice(0, 12);
  for (const a of list) {
    out.push({ kind: "render", a, url: a.url });
    for (const h of a.hits || []) out.push({ kind: "hit", a, h, url: h.url });
  }
  if (out.length) out.unshift({ head: found?.day ? `Made, changed or opened ${/^(today|yesterday|(last|this) (week|month)|\d+ weeks ago)$/.test(found.day) ? found.day : `${/^[A-Z][a-z]+( \d{4})?$/.test(found.day) ? "in" : "on"} ${found.day}`}` : list[0]?.near ? `Nothing has “${q.trim()}”; names close to it` : "Renders" });
  const fs = folders.filter((f) => has(f.name)).slice(0, 5).map((f) => ({ kind: "go", icon: "folder", label: f.name, note: "Folder", url: `/?folder=${encodeURIComponent(f.id)}` }));
  const go = places.filter((p) => has(p.label));
  if (fs.length || go.length) out.push({ head: "Go to" }, ...fs, ...go);
  const make = news.filter((n) => has(`new ${n.label}`));
  // Words that are the start of a command's name ("import a design", "new sheet"): the command comes first, above every
  // render that has those words in it, so Return makes it.
  const typed = fold(q).trim().replace(/\s+/g, " ");
  if (make.length && typed.length >= 3 && make.some((n) => fold(newName(n.label)).startsWith(typed))) return [{ head: "New" }, ...make, ...out];
  if (make.length) out.push({ head: "New" }, ...make);
  return out;
}

// On the hosted site, words for what it doesn't have (folders, the archive, the kinds it doesn't keep) get a sentence
// saying so, not "Nothing matches". not: the types /api/info says aren't kept there.
const NOT_KEPT = { code: ["Code renders", ["code"]], motion: ["Animations", ["animation", "motion"]] };
export function notHereSay(q, { hosted = false, not = [] } = {}) {
  const words = fold(q).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4);
  if (!hosted || !words.length) return "";
  if (words.some((w) => "folders".startsWith(w) || w.startsWith("folder") || "archived".startsWith(w) || w.startsWith("archiv"))) return "Folders and the archive aren't on the hosted site yet.";
  for (const t of not) {
    const [what, names] = NOT_KEPT[t] || [];
    if (what && words.some((w) => names.some((n) => n.startsWith(w) || w.startsWith(n)))) return `${what} work in OpenRender on your own computer. The hosted site doesn't keep them yet.`;
  }
  return "";
}

// The types that can be made, as rows; ui.newItems adds the kinds a type comes in, where there is one.
function newRows(make) {
  const flat = (its) => its.flatMap((it) => (!it || it === "-" || it.head || it.disabled ? [] : it.items ? flat(it.items) : [{ kind: "new", label: it.label, iconHtml: it.iconHtml || (it.icon ? icon(it.icon, 16) : ""), run: it.onSelect }]));
  if (typeof ui.newItems === "function") return flat([...ui.newItems(make), systemItem(), ...importItems()]);
  return MENU_ORDER.filter((t) => TYPES[t].creatable).map((t) => ({ kind: "new", label: TYPES[t].one, iconHtml: `<span class="type-ink" data-type="${t}">${icon(t, 16)}</span>`, run: () => make(t) }))
    .concat(importItems().map((it) => ({ kind: "new", label: it.label, iconHtml: it.iconHtml, run: it.onSelect })));
}

let D = null;
export function open(ctx = {}) {
  if (D) { D.querySelector("input").select(); return; }
  css();
  const S = { q: "", items: [], folders: [], found: null, rows: [], at: 0, places: [], loaded: false, hosted: false, not: [] };
  const asker = createAsker();
  // Where the person was: the focus, and in a doc the caret too, so closing puts them back to go on typing there.
  const back = document.activeElement, sel = globalThis.getSelection?.(), was = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
  const d = D = document.createElement("dialog");
  d.className = "palette";
  if (alone) d.dataset.theme = "light";
  d.setAttribute("aria-label", "Search every render");
  d.innerHTML = `<div class="pal-top"><span class="ic">${icon("search", 18)}</span>
      <input type="text" role="combobox" aria-expanded="true" aria-controls="pal-list" aria-autocomplete="list" aria-label="Search every render, or make a new one" placeholder="Search every render, or make a new one" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go">
      <button type="button" class="icon-btn pal-close" aria-label="Close">${icon("x", 18)}</button></div>
    <div class="pal-list" id="pal-list" role="listbox" aria-label="Results"></div>
    <p class="pal-say" role="status"></p>`;
  document.body.append(d);
  const input = d.querySelector("input"), list = d.querySelector(".pal-list"), say = d.querySelector(".pal-say");

  let making = false;
  addEventListener("pagehide", () => { making = false; });         // Back to this page: it makes again
  const make = async (type, kind) => {
    if (making) return;
    making = true;
    try { location.href = (await (ctx.create || ((t, k) => api.create(t, null, k)))(type, kind)).url; }
    catch (e) { making = false; toast(e.message, { error: true }); }
  };
  let news = newRows(make);

  const rowHtml = (r, i) => {
    if (r.head) return `<div class="pal-head" role="presentation">${esc(r.head)}</div>`;
    const attrs = `class="pal-row ${r.kind}" role="option" id="pal-${i}" data-i="${i}" aria-selected="${i === S.at}"`;
    if (r.kind === "render") {
      const a = r.a;
      return `<a ${attrs} href="${esc(a.url)}" tabindex="-1">${markOf(a, 22, 14)}<span class="pal-title">${markText(a.title, a.titleMarks)}</span><span class="pal-note">${esc(TYPES[a.type]?.one || "")}${TYPES[a.type] ? " · " : ""}${a.archivedAt ? "Archived" : esc(relTime(a.openedAt > a.updatedAt ? a.openedAt : a.updatedAt))}</span></a>`;   // the kind in words: a design and a doc of one name
    }
    if (r.kind === "hit") return `<a ${attrs} href="${esc(r.url)}" tabindex="-1">${hitHtml(r.h)}</a>`;
    if (r.kind === "go") return `<a ${attrs} href="${esc(r.url)}" tabindex="-1"><span class="ic">${icon(r.icon, 16)}</span><span class="pal-title">${esc(r.label)}</span>${r.note ? `<span class="pal-note">${esc(r.note)}</span>` : ""}</a>`;
    return `<button type="button" ${attrs} tabindex="-1"><span class="ic">${r.iconHtml}</span><span class="pal-title">${esc(newName(r.label))}</span></button>`;
  };

  // keep: the row stays the one picked (an answer came in under it), else the first.
  function draw({ keep = false } = {}) {
    const key = (r) => r && (r.url || r.label), was = keep ? key(S.rows[S.at]) : null;
    S.rows = rowsFor(S.q, { items: S.items, found: S.found, folders: S.folders, here: ctx.here, news, places: S.places });
    // "New …" isn't picked for someone while what they look for may still come in.
    const first = S.rows.findIndex((r) => !r.head && (r.kind !== "new" || settled()));
    S.at = was ? S.rows.findIndex((r) => !r.head && key(r) === was) : first;
    if (S.at < 0) S.at = first;
    list.innerHTML = S.rows.map(rowHtml).join("");
    const none = S.q.trim() && !S.rows.some((r) => r.kind === "render");
    const f = S.found, older = f?.unread ? `${f.unread} older render${f.unread === 1 ? "" : "s"}` : "", going = older && !f.stuck;
    say.textContent = !none ? (!S.q.trim() || !f ? "" : going ? `Looking in ${older}…` : f.total > f.results.length ? `The best ${f.results.length} of ${f.total}. One more word narrows it down.`
      : older ? `${older[0].toUpperCase()}${older.slice(1)} ${f.unread === 1 ? "wasn't" : "weren't"} searched. One more word narrows it down.` : "")
      : f?.failed ? "Couldn't search just now. Try again." : !f ? "Searching…" : going ? `Nothing found yet for “${S.q.trim()}”. Looking in ${older}…`
      : older ? `Nothing found yet for “${S.q.trim()}”. One more word lets search reach your older renders.` : `Nothing matches “${S.q.trim()}”. Try another word.`;
    const away = S.q.trim() && f && !going ? notHereSay(S.q, S) : "";
    if (away && (none || !say.textContent)) say.textContent = away;
    point(false);
  }
  const settled = () => (S.q.trim() ? !!S.found : S.loaded);
  function point(scroll = true) {
    for (const el of list.querySelectorAll(".pal-row")) el.setAttribute("aria-selected", String(Number(el.dataset.i) === S.at));
    const el = list.querySelector(`[data-i="${S.at}"]`);
    if (el) input.setAttribute("aria-activedescendant", el.id); else input.removeAttribute("aria-activedescendant");
    if (scroll) el?.scrollIntoView({ block: "nearest" });
  }
  function move(by) {
    const can = S.rows.map((r, i) => (r.head ? -1 : i)).filter((i) => i >= 0);
    // Pressed while the list is still empty: kept, and done once the answer is in, like Return.
    if (!can.length) { if (!settled()) S.ahead = (S.ahead || 0) + by; return; }
    S.at = can[(can.indexOf(S.at) + by + can.length) % can.length];
    point();
  }
  async function typed() {
    S.q = input.value;
    S.found = null;
    S.enter = false;
    S.ahead = 0;
    draw();
    list.scrollTop = 0;
    if (!S.q.trim()) { asker.stop(); return; }
    const r = await asker.ask(S.q, 20, {}, (fuller) => { if (D === d) { S.found = fuller; draw({ keep: S.moved }); } });
    if (!r || D !== d) return;
    S.found = r;
    const ahead = S.ahead;
    S.ahead = 0;
    draw({ keep: S.moved });
    if (ahead) move(ahead);
    if (S.enter && S.rows[S.at]) pick(S.rows[S.at]);
  }

  input.addEventListener("input", () => { S.moved = false; typed(); });
  d.addEventListener("keydown", (e) => {
    e.stopPropagation();                                  // the page under it takes no keys
    if (e.isComposing) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); S.moved = true; move(e.key === "ArrowDown" ? 1 : -1); }
    else if (e.key === "Enter") {
      if (e.target.closest(".pal-close")) return;
      e.preventDefault();
      if (S.rows[S.at]) pick(S.rows[S.at], e.metaKey || e.ctrlKey);
      else if (!settled()) S.enter = true;                 // pressed early: done once the answer is in
    } else if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey) && !(e.ctrlKey && /Mac/.test(navigator.platform))) { e.preventDefault(); d.close(); }
  });
  function pick(r, tab = false) {
    if (r.run) r.run();
    else if (tab) { window.open(r.url, "_blank"); d.close(); }
    else go(r.url);
  }
  // The same render at another place only changes the address after #: the page has to be opened again to look there.
  function go(url) {
    const u = new URL(url, location.href);
    d.close();
    if (u.pathname === location.pathname && u.search === location.search && u.hash) {
      location.hash = u.hash;
      location.reload();
      return;
    }
    location.href = u.href;
  }
  list.addEventListener("click", (e) => {
    const el = e.target.closest(".pal-row");
    if (!el) return;
    const r = S.rows[Number(el.dataset.i)];
    if (r.run) { r.run(); return; }
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;     // the browser's own new tab or window
    e.preventDefault();
    go(r.url);
  });
  list.addEventListener("pointermove", (e) => {
    const i = Number(e.target.closest(".pal-row")?.dataset.i ?? -1);
    if (i >= 0 && i !== S.at && !touch()) { S.at = i; point(false); }
  });
  d.querySelector(".pal-close").addEventListener("click", () => d.close());
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  d.addEventListener("close", () => {
    asker.stop(); d.remove(); D = null;
    const now = document.activeElement;
    if (now !== document.body && now !== back) return;
    if (now !== back) back?.focus?.({ preventScroll: true });
    // The browser gives the focus back but not the caret: without this a doc has the focus and no caret, and what is
    // typed next goes nowhere.
    if (was && back?.contains?.(was.startContainer) && back.contains(was.endContainer)) { const s = getSelection(); s.removeAllRanges(); s.addRange(was); }
  });

  d.showModal();
  input.focus();
  draw();
  if (ctx.typed) { input.value = ctx.typed; typed(); }          // typed while the palette was on its way (palette-key.js)
  api.list().then((items) => { S.items = items; S.loaded = true; if (D === d) draw({ keep: S.moved }); }).catch(() => {});
  fetch("/api/info").then((r) => r.json()).then((i) => {
    if (i.not) { ui.leaveOut?.(i.not); news = newRows(make); S.not = i.not; }
    S.hosted = !!i.hosted;
    const home = i.hosted ? i.home || "/renders" : "/";
    S.places = [{ kind: "go", icon: "layers", label: i.hosted ? "Your renders" : "Renders", url: home }, ...(i.hosted ? [] : [{ kind: "go", icon: "archive", label: "Archive", url: "/?archive" }]), { kind: "go", icon: "trash", label: "Trash", url: "/trash" }];
    if (D === d) draw({ keep: S.moved });
    if (!i.hosted) return fetch("/api/folders").then((r) => (r.ok ? r.json() : [])).then((f) => { S.folders = f; });
  }).catch(() => {});
}
