// What his agent is making, in tabs (home, round 10). Three parts, on every page that isn't a picture or an export:
//
//   - The line: when one of his agents starts a render, the page says so, one line a job ("Claude Code is making Street
//     party poster and 2 more · Open"): in a render's top bar, in place (never over the page), at the top right of the
//     home page. It goes by itself 30 s after the job's last new one; its x means not again for that job in this
//     browser tab. Open puts them in the row and goes to the newest. Its menu has "Open new ones by themselves": then
//     they go into the row behind the page he is on. Nothing ever takes the page he is on. What was made is read from
//     GET /api/made (lib/made.mjs): here when the page hears "created", on the hosted site each time it reads again.
//   - The row: the renders open in this browser tab, a thin row above the top bar while there are two or more (none on
//     a phone). Only what he opened makes tabs: going from one render to the next with one open replaces it; with tabs
//     open, a render opened comes in beside. A tab is a link, so a tab not in front is no page at all: it costs nothing
//     until it is clicked. The list lives in sessionStorage: a reload keeps it, another browser tab has its own. The
//     others an agent made with this render are "3 more from this job" beside the title: one click lists them, opens
//     one, or all of them in tabs. On a phone that is the only part, under the title, with the other tabs in its list.
//   - Being made: a render an agent made a few minutes ago says it is being made while its page is still empty, where
//     the page would say "This design is empty" and the like.
//
//   const tabs = initTabs(A)        on a render's page, once A is read; tabs.onEvent(evt), tabs.check() after a read
//   const made = initMade()         on the home page: the line alone
//   initMaking(A, page) -> {onEvent, check(A)}  the note on a render being made: its title, what it will show, who makes it
//
// The list's rules are plain functions (land, beside, join, close, move, fit) the tests run without a page.

import { api, esc, icon, inkOf, openMenu, oneOf } from "./ui.js";

const KEY = "or-tabs";                 // sessionStorage: {list: [{id, type, title, session?, kind?, icon?}], cur}
const SINCE = "or-made-since";         // sessionStorage: the server's "now" of the last look at what agents made
const SAID = "or-made-said";           // sessionStorage: the ids already said (a few seconds are read twice)
const AUTO = "or-tabs-auto";           // localStorage: "1" = new ones open in the row by themselves
export const MOST = 200;               // tabs kept; the oldest beyond go
export const FRESH_JOB_MS = 3 * 3600 * 1000;     // a render made this lately brings its job's others in beside it
export const MAKING_MS = 15 * 60 * 1000;         // how long after it was made an untouched render says it is being made
const PHONE = "(max-width: 640px)";
const enc = encodeURIComponent;

// ---------- the list, without a page

const card = (a) => ({ id: a.id, type: a.type, title: String(a.title || "Untitled"), ...(a.kind ? { kind: a.kind } : {}), ...(a.icon ? { icon: a.icon } : {}), ...(a.session ? { session: a.session } : {}) });
const at = (s, id) => s.list.findIndex((t) => t.id === id);
const trim = (s) => { while (s.list.length > MOST) s.list.splice(s.list[0].id === s.cur ? 1 : 0, 1); return s; };

// The page of render a was opened, by a link, Back or a reload (how). Without tabs, it takes the place of the one render
// open (no row). With tabs open, one he opens (from home, the palette, a link) joins them after the one in front and is
// in front, so the row stays in sight; Back or a reload to one that isn't among them (closed) leaves the tabs as they were.
export function land(s, a, how = "navigate") {
  s = { list: [...(s?.list || [])], cur: s?.cur ?? null, jobs: [...(s?.jobs || [])] };
  const i = at(s, a.id);
  if (i >= 0) { const { icon: _, ...was } = s.list[i]; s.list[i] = { ...was, ...card(a) }; s.cur = a.id; }
  else if (s.list.length <= 1) { s.list = [card(a)]; s.cur = a.id; }
  else if (how === "navigate") { const c = at(s, s.cur); s.list.splice(c >= 0 ? c + 1 : s.list.length, 0, card(a)); s.cur = a.id; }
  return trim(s);
}
// Others put in beside the one in front (Cmd+click), or after the last of their own job when it has tabs already.
export function beside(s, list) {
  s = { ...s, list: [...s.list] };
  let last = null;        // a batch keeps its order: each after the one put in before it
  for (const a of list) {
    if (at(s, a.id) >= 0) continue;
    const mates = a.session ? s.list.map((t, i) => (t.session === a.session ? i : -1)).filter((i) => i >= 0) : [];
    const after = mates.length ? mates.at(-1) : last ? at(s, last) : at(s, s.cur);
    s.list.splice(after >= 0 ? after + 1 : s.list.length, 0, card(a));
    last = a.id;
  }
  return trim(s);
}
// The others its job made, in the order they were made, around it: once a job (closing one doesn't bring it back).
export function join(s, a, together) {
  if (!a.session || s.jobs?.includes(a.session) || !together?.length) return s;
  s = { ...s, list: [...s.list], jobs: [...(s.jobs || []), a.session].slice(-50) };
  const all = together.filter((t) => t.id !== a.id).map((t) => ({ ...t, session: a.session }));
  // by when they were made, it among them (a server that gives no times: after it, in their order)
  const timed = all.every((t) => Number.isFinite(Date.parse(t.createdAt))) && Number.isFinite(Date.parse(a.createdAt));
  const before = timed ? all.filter((t) => Date.parse(t.createdAt) < Date.parse(a.createdAt)) : [];
  const fresh = (l) => l.filter((t) => at(s, t.id) < 0).map(card);
  const b = fresh(before), rest = fresh(all.filter((t) => !before.includes(t)));
  s.list.splice(at(s, a.id), 0, ...b);
  s.list.splice(at(s, a.id) + 1, 0, ...rest);
  return trim(s);
}
// Closed: the one to go to when it was in front (the next, else the one before, else none).
export function close(s, id) {
  const i = at(s, id);
  if (i < 0) return { s, go: null };
  const list = s.list.filter((t) => t.id !== id);
  const go = s.cur === id ? (list[i] || list[i - 1] || null) : null;
  return { s: { ...s, list, cur: go ? s.cur : s.cur === id ? null : s.cur }, go };
}
export function move(s, id, to) {
  const i = at(s, id);
  if (i < 0) return s;
  const list = [...s.list], [t] = list.splice(i, 1);
  list.splice(Math.max(0, Math.min(to, list.length)), 0, t);
  return { ...s, list };
}
// How many fit in a row this wide, the one in front always among them: [shown ids, the rest].
export function fit(s, width, { min = 124, more = 96 } = {}) {
  const n = s.list.length;
  if (n * min <= width) return [s.list.map((t) => t.id), []];
  const k = Math.max(1, Math.floor((width - more) / min));
  let shown = s.list.slice(0, k);
  const c = at(s, s.cur);
  if (c >= k) shown = [...shown.slice(0, k - 1), s.list[c]];
  const ids = new Set(shown.map((t) => t.id));
  return [shown.map((t) => t.id), s.list.filter((t) => !ids.has(t.id)).map((t) => t.id)];
}

// What the line says for a job: "Claude Code is making Street party poster", "... and 2 more".
// here: the page's render ({id, type}); what was made from it is said as made from this one.
const HERE_IS = { whiteboard: "whiteboard", design: "design", doc: "doc", slides: "deck", sheet: "sheet", data: "dashboard" };
export function lineOf(made, here = null) {
  const who = made.find((a) => a.agent)?.agent || "Your agent";
  const of = here ? made.filter((a) => a.from === here.id) : [];
  const last = of.at(-1) || made.at(-1), title = `“${String(last.title || "Untitled").slice(0, 60)}”`;
  const more = made.length > 1 ? ` and ${made.length - 1} more` : "";
  return of.length ? `${who} made ${title} from this ${HERE_IS[here.type] || "render"}${more}` : `${who} is making ${title}${more}`;
}

// ---------- kept in this browser tab

const read = (store, k, d) => { try { return JSON.parse(store.getItem(k)) ?? d; } catch { return d; } };
const write = (store, k, v) => { try { store.setItem(k, JSON.stringify(v)); } catch {} };
const load = () => { const s = read(sessionStorage, KEY, null); return s && Array.isArray(s.list) ? s : { list: [], cur: null, jobs: [] }; };
const save = (s) => write(sessionStorage, KEY, s);
const howOpened = () => { try { return performance.getEntriesByType("navigation")[0]?.type || "navigate"; } catch { return "navigate"; } };
export const autoOpen = () => { try { return localStorage.getItem(AUTO) === "1"; } catch { return false; } };
const setAuto = (on) => { try { if (on) localStorage.setItem(AUTO, "1"); else localStorage.removeItem(AUTO); } catch {} };
const phone = () => !!globalThis.matchMedia?.(PHONE).matches;

// A Cmd (or Ctrl) click a moment ago: a menu's item opens beside instead of here.
let mods = { at: 0, beside: false };
globalThis.addEventListener?.("click", (e) => { mods = { at: Date.now(), beside: e.metaKey || e.ctrlKey }; }, true);
globalThis.addEventListener?.("keydown", (e) => { if (e.key === "Enter") mods = { at: Date.now(), beside: e.metaKey || e.ctrlKey }; }, true);
const wantsBeside = () => mods.beside && Date.now() - mods.at < 1000;

// Open a render from a menu or the line: here, or beside the one in front with Cmd.
export function openRender(a) {
  if (!a?.url) return;
  if (wantsBeside() && document.body.classList.contains("has-tabs-page")) { save(beside(inTabs(load()), [a])); draw(); return; }
  location.href = a.url;
}
// A link in a doc or a page to another render of his (/a/<id> on this site): it opens here, in the same browser tab
// (Back comes back), with this page and it in the tab row; with Cmd or Ctrl, in the row beside this one. Only his own:
// one the server doesn't give him as his own (someone else's, read only, gone) isn't followed. False: not such a link.
export const renderOf = (href, base = globalThis.location?.href) => {
  let u;
  try { u = new URL(String(href), base); } catch { return null; }
  if (!globalThis.location || u.origin !== location.origin || u.username || u.password) return null;
  const m = /^\/(?:v\/[^/]+\/)?a\/([A-Za-z0-9][A-Za-z0-9_-]{0,63})\/?$/.exec(u.pathname);
  return m ? { id: m[1], hash: u.hash } : null;
};
export async function followRender(href, { aside = wantsBeside() } = {}) {
  const r = renderOf(href);
  if (!r) return false;
  if (A && r.id === A.id) { if (r.hash) location.hash = r.hash; return true; }
  const a = await fetch(`/api/artifacts/${enc(r.id)}`, { headers: { accept: "application/json" } }).then((x) => (x.ok ? x.json() : null), () => null);
  if (!a || a.readOnly || typeof a.type !== "string") return "not yours";
  const url = `/a/${enc(r.id)}${r.hash || ""}`;
  save(beside(inTabs(load()), [{ ...a, id: r.id }]));
  if (aside) { draw(); return true; }
  location.href = url;
  return true;
}
// Tabs made from a page that isn't one yet: it is the first of them.
const inTabs = (s) => (A && !s.list.some((t) => t.id === A.id) ? { ...s, list: [...s.list, card(A)], cur: A.id } : s);

// ---------- the line: what an agent started

const QUIET = "or-made-quiet";         // sessionStorage: the jobs he said not to be told of again
export const LINE_MS = 30000;          // the line goes this long after the job's last new render

// where: "bar" (a render's top bar, in place, never over the page), "float" (the home page, top right), "none" (a phone's
// render page: what is made only counts into "N more from this job"). onMade(list): every new one, said or not.
function initLine({ here = null, hereType = null, where = "float", onMade = () => {} } = {}) {
  let since = read(sessionStorage, SINCE, null), said = new Set(read(sessionStorage, SAID, []));
  const jobs = new Map();          // session -> {made: [...], el}
  let busy = null, again = false, timer = 0;
  let box = null;
  const holder = () => {
    if (box) return box;
    box = Object.assign(document.createElement("div"), { className: `made-lines${where === "bar" ? " in-bar" : ""}` });
    box.setAttribute("role", "status");
    const bar = document.querySelector(".topbar"), chat = bar?.querySelector("#chat-btn");
    if (where === "bar" && bar) bar.insertBefore(box, chat || null); else document.body.append(box);
    return box;
  };

  async function look() {
    if (busy) { again = true; return busy; }
    busy = (async () => {
      let r;
      try { r = await fetch(`/api/made${since ? `?since=${enc(since)}` : ""}`, { headers: { accept: "application/json" } }).then((x) => (x.ok ? x.json() : null)); } catch { r = null; }
      if (!r || typeof r.now !== "string") return;
      since = r.now;
      write(sessionStorage, SINCE, since);
      if (r.more) again = true;           // more than one answer holds: the rest next
      const fresh = (r.made || []).filter((a) => a && typeof a.id === "string" && !said.has(a.id) && a.id !== here);
      if (!fresh.length) return;
      for (const a of fresh) said.add(a.id);
      write(sessionStorage, SAID, [...said].slice(-300));
      // made from this one: its Related list is read again (viewer/together.js)
      if (here && fresh.some((a) => a.from === here)) dispatchEvent(new CustomEvent("or-made-from-here"));
      onMade(fresh);
      if (where === "none") return;
      const quiet = new Set(read(sessionStorage, QUIET, []));
      for (const a of fresh) {
        const k = a.session || a.id;
        if (quiet.has(k)) continue;
        const j = jobs.get(k) || { made: [] };
        j.made.push(a);
        jobs.set(k, j);
        show(k, j);
      }
    })().finally(() => { busy = null; if (again) { again = false; look(); } });
    return busy;
  }
  const rowHere = () => document.body.classList.contains("has-tabs-page");
  function show(k, j) {
    const el = j.el ||= holder().appendChild(document.createElement("div"));
    el.className = "made-line";
    // put in tabs by themselves only where there is a row: on the home page they wait for Open
    const auto = autoOpen() && rowHere(), last = j.made.at(-1), says = lineOf(j.made, here ? { id: here, type: hereType } : null);
    const fromHere = !!here && j.made.some((a) => a.from === here);
    el.innerHTML = `${inkOf(last, 14)}
      <span class="made-says" title="${esc(says)}">${esc(says)}${auto ? `<span class="made-where">, in a tab</span>` : ""}</span>
      ${auto ? "" : `<button type="button" class="made-open">Open</button>`}
      <button type="button" class="made-more icon-btn" aria-label="More" aria-haspopup="menu">${icon("more", 14)}</button>
      <button type="button" class="made-x icon-btn" aria-label="Don't tell me about this job again">${icon("x", 12)}</button>`;
    el.querySelector(".made-open")?.addEventListener("click", (e) => {
      const list = j.made.filter((a) => a.url);
      if (!(e.metaKey || e.ctrlKey) || rowHere()) gone(k);
      if (!list.length) return;
      // from a render's page: it and these; from the home page: these, beside tabs he has, else alone
      const was = load();
      save(beside(rowHere() ? inTabs(was) : was.list.length > 1 ? was : { list: [], cur: null, jobs: was.jobs || [] }, list));
      if (e.metaKey || e.ctrlKey) {
        if (rowHere()) draw();
        else window.open(list.at(-1).url, "_blank");     // the home page has no row: a browser tab of its own
        return;
      }
      location.href = list.at(-1).url;
    });
    // Dismissed: not again for this job, as long as this browser tab is open
    el.querySelector(".made-x").addEventListener("click", () => { write(sessionStorage, QUIET, [...read(sessionStorage, QUIET, []), k].slice(-50)); gone(k); });
    el.querySelector(".made-more").addEventListener("click", (e) => openMenu(e.currentTarget, [
      { label: "Open new ones by themselves", desc: "In a tab behind the page you're on", checked: autoOpen(), onSelect: () => {
        setAuto(!autoOpen());
        // these too, not only the next ones
        if (autoOpen() && rowHere()) { save(beside(inTabs(load()), j.made.filter((a) => a.url))); draw(); }
        for (const [kk, jj] of jobs) show(kk, jj);
      } },
      ...j.made.filter((a) => a.url).map((a) => ({ label: a.title, iconHtml: inkOf(a, 16), hint: oneOf(a), onSelect: () => openRender(a) })),
    ], { align: "right" }));
    // it goes by itself a while after the job's last new one (the time it waits for its turn not counted)
    // what was made from this page stays until he opens it or says no more
    j.until = fromHere && !auto ? Infinity : Date.now() + (auto ? 8000 : LINE_MS);
    tick();
  }
  function gone(k) {
    const j = jobs.get(k);
    if (!j) return;
    j.el?.remove();
    jobs.delete(k);
    if (!jobs.size) { clearInterval(ticking); ticking = 0; }
  }
  // One sentence in the bar at a time: what an agent does on this page ("Claude Code is writing in ...", its card's
  // chip) goes first; the line waits hidden meanwhile. (Looked for each time: that part may come in later.)
  let ticking = 0, last = Date.now();
  const barBusy = () => where === "bar" && [...document.querySelectorAll(".topbar .al-sign, .topbar .al-chip")].some((e) => !e.hidden);
  function tick() {
    const now = Date.now(), wait = barBusy();
    if (box) box.hidden = wait;
    for (const [k, j] of jobs) { if (wait) j.until += now - last; else if (now >= j.until) gone(k); }
    last = now;
    if (jobs.size && !ticking) ticking = setInterval(tick, 500);
  }
  // The first look only learns the server's now: nothing made before the page opened is said.
  look();
  return {
    onEvent(evt) { if (evt?.type === "created") { clearTimeout(timer); timer = setTimeout(look, 250); } },
    check: () => look(),
    // a job whose renders are all tabs now has nothing left to say
    tidy(open) { for (const [k, j] of jobs) if (j.made.every((a) => open.has(a.id))) gone(k); },
  };
}

// The home page: the line alone, at the top right (its own list shows the new card too).
export function initMade() {
  return initLine({ where: "float" });
}

// ---------- the row

let S = null, A = null, row = null, dragging = null, tidy = () => {};

function draw() {
  S = load();
  tidy(new Set(S.list.map((t) => t.id)));
  if (A && !S.list.some((t) => t.id === A.id)) return;
  const many = S.list.length > 1;
  document.body.classList.toggle("has-tabs", many && !phone());
  drawMore();
  if (!many || phone()) { row?.remove(); row = null; return; }
  if (!row) {
    row = document.createElement("nav");
    row.className = "tabs-row";
    row.setAttribute("aria-label", "Open renders");
    document.querySelector(".topbar")?.prepend(row);
    row.addEventListener("pointerdown", dragStart);
  }
  const width = row.clientWidth || innerWidth;
  const [shown, rest] = fit(S, width - 16);
  const tab = (t, i) => {
    const prev = S.list[i - 1], cur = t.id === S.cur;
    return `<a class="tab${cur ? " cur" : ""}${prev && t.session && prev.session === t.session ? " joined" : ""}" href="/a/${enc(t.id)}" data-id="${esc(t.id)}"${cur ? ' aria-current="page"' : ""} title="${esc(t.title)}">
      ${inkOf(t, 13)}<span class="tab-t">${esc(t.title)}</span>
      <button type="button" class="tab-x" aria-label="Close ${esc(t.title)}" tabindex="-1">${icon("x", 10)}</button></a>`;
  };
  row.innerHTML = S.list.map((t, i) => (shown.includes(t.id) ? tab(t, i) : "")).join("") + (rest.length ? `<button type="button" class="tabs-more" aria-haspopup="menu">${rest.length} more</button>` : "");
  for (const x of row.querySelectorAll(".tab-x")) x.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); shut(x.closest(".tab").dataset.id); });
  for (const a of row.querySelectorAll(".tab")) a.addEventListener("auxclick", (e) => { if (e.button === 1) { e.preventDefault(); shut(a.dataset.id); } });
  // the name is in the tab, not the bar: a double click on the one in front renames it there
  const curTab = row.querySelector(".tab.cur");
  curTab?.addEventListener("click", (e) => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) e.preventDefault(); });     // here already
  curTab?.addEventListener("dblclick", (e) => { e.preventDefault(); document.querySelector("#title-btn")?.click(); });
  row.querySelector(".tabs-more")?.addEventListener("click", (e) => openMenu(e.currentTarget, rest.map((id) => S.list.find((t) => t.id === id)).map((t) => ({
    label: t.title, iconHtml: inkOf(t, 16), hint: oneOf(t), onSelect: () => { location.href = `/a/${enc(t.id)}`; },
  })), { align: "right", label: "More open renders" }));
}

function shut(id) {
  const { s, go } = close(load(), id);
  save(s);
  if (go) location.href = `/a/${enc(go.id)}`;
  else if (id === A?.id) location.href = document.querySelector("[data-home]")?.getAttribute("href") || "/";
  else draw();
}

// Drag a tab along the row to put it elsewhere; a press that doesn't move is a click.
function dragStart(e) {
  const t = e.target.closest(".tab");
  if (!t || e.button !== 0 || e.target.closest(".tab-x")) return;
  const x0 = e.clientX, tabs = [...row.querySelectorAll(".tab")];
  dragging = { id: t.dataset.id, moved: false };
  const onMove = (m) => {
    const dx = m.clientX - x0;
    if (!dragging.moved && Math.abs(dx) < 5) return;
    dragging.moved = true;
    t.classList.add("dragged");
    t.style.transform = `translateX(${dx}px)`;
  };
  const onUp = (u) => {
    removeEventListener("pointermove", onMove);
    removeEventListener("pointerup", onUp);
    if (!dragging?.moved) { dragging = null; return; }
    // where it was let go: before the first tab whose middle is right of the pointer
    const others = tabs.filter((x) => x !== t), mid = (x) => { const r = x.getBoundingClientRect(); return r.left + r.width / 2; };
    const before = others.find((x) => mid(x) > u.clientX);
    const s = load(), to = before ? s.list.filter((x) => x.id !== dragging.id).findIndex((x) => x.id === before.dataset.id) : s.list.length - 1;
    save(move(s, dragging.id, to));
    const stop = (c) => { c.preventDefault(); c.stopPropagation(); };
    t.addEventListener("click", stop, { once: true, capture: true });
    setTimeout(() => t.removeEventListener("click", stop, { capture: true }), 0);
    dragging = null;
    draw();
  };
  addEventListener("pointermove", onMove);
  addEventListener("pointerup", onUp);
}

// "3 more from this job": the others its job made that aren't tabs (and on a phone, where there is no row, the other
// tabs too), quietly beside the title; its list opens one (Cmd: beside), or all of them in tabs.
let mates = [], moreBtn = null, saying = null;
function drawMore() {
  const s = load(), open = new Set(s.list.map((t) => t.id));
  const job = mates.filter((t) => !open.has(t.id));
  const tabs = phone() && s.list.some((t) => t.id === A?.id) ? s.list.filter((t) => t.id !== A.id) : [];
  const others = [...tabs, ...job.filter((t) => !tabs.some((x) => x.id === t.id))];
  const wrap = document.querySelector(".topbar .title-wrap");
  if (!others.length || !wrap) { moreBtn?.remove(); moreBtn = null; return; }
  if (!moreBtn) {
    moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "tabs-job";
    moreBtn.setAttribute("aria-haspopup", "menu");
    moreBtn.addEventListener("click", () => {
      const s2 = load(), open2 = new Set(s2.list.map((t) => t.id)), job2 = mates.filter((t) => !open2.has(t.id));
      const tabs2 = phone() && s2.list.some((t) => t.id === A?.id) ? s2.list.filter((t) => t.id !== A.id) : [];
      const item = (t) => ({ label: t.title, iconHtml: inkOf(t, 16), hint: oneOf(t), onSelect: () => openRender({ ...t, url: t.url || `/a/${enc(t.id)}` }) });
      openMenu(moreBtn, [
        ...tabs2.map(item),
        ...(tabs2.length && job2.length ? ["-"] : []),
        ...job2.map(item),
        ...(!phone() && job2.length > 1 ? ["-", { label: "Open them all in tabs", icon: "copy", onSelect: () => { save(join({ ...inTabs(load()), jobs: [] }, A, mates)); draw(); } }] : []),
      ], { label: "More from this job" });
    });
    wrap.append(moreBtn);
  }
  // with a row, at its end, out of the bar; else quietly beside the title; on a phone a small count right of the title
  // and its Page 1, so the bar keeps two lines at most
  const inRow = !phone() && document.querySelector(".tabs-row");
  if (inRow) inRow.append(moreBtn);
  else if (phone()) { if (moreBtn.previousElementSibling !== wrap) wrap.after(moreBtn); }
  else if (moreBtn.parentNode !== wrap) wrap.append(moreBtn);
  moreBtn.classList.toggle("in-row", !!inRow);
  moreBtn.classList.toggle("count", phone());
  const fromJob = A?.session && others.every((t) => t.session === A.session);
  const whole = `${others.length} more ${fromJob ? "from this job" : "open"}`;
  moreBtn.textContent = phone() ? `+${others.length}` : saying && Date.now() < saying.until ? saying.text : whole;
  moreBtn.setAttribute("aria-label", whole);
  moreBtn.dataset.tip = phone() ? "" : whole;
}

export function initTabs(a) {
  A = a;
  document.body.classList.add("has-tabs-page");
  save(land(load(), a, howOpened()));
  draw();
  // made by an agent lately: the others of its job, a click away (not tabs until he asks)
  if (a.session && Date.now() - Date.parse(a.createdAt || 0) < FRESH_JOB_MS) {
    api.related(a.id).then((r) => {
      mates = (r?.together || []).filter((t) => t && t.url && typeof t.title === "string").map((t) => ({ ...t, session: a.session }));
      drawMore();
    }).catch(() => {});
  }
  addEventListener("resize", () => { clearTimeout(draw.t); draw.t = setTimeout(draw, 100); });
  // back to this page from the cache: read the list again
  addEventListener("pageshow", (e) => { if (e.persisted) { save(land(load(), A, "back_forward")); draw(); } });
  const line = initLine({
    here: a.id, hereType: a.type, where: phone() ? "none" : "bar",
    onMade: (list) => {
      if (autoOpen() && !phone()) { save(beside(inTabs(load()), list)); draw(); return; }
      // the job of this page: counted in "N more from this job"; on a phone every job's
      const mine = list.filter((x) => phone() || (a.session && x.session === a.session));
      if (mine.length) { mates = [...mates, ...mine.filter((x) => !mates.some((m) => m.id === x.id))]; drawMore(); }
      // a phone has no line: for a while the words under the title say what is being made
      if (phone() && mine.length && moreBtn) { saying = { text: lineOf(mine), until: Date.now() + LINE_MS }; drawMore(); setTimeout(drawMore, LINE_MS + 50); }
    },
  });
  tidy = (open) => line.tidy(open);
  return {
    onEvent(evt) {
      line.onEvent(evt);
      const s = load(), t = s.list.find((x) => x.id === evt?.id);
      if (!t) return;
      if (evt.type === "renamed" && evt.title) { t.title = evt.title; save(s); draw(); }
      else if (evt.type === "deleted" && evt.id !== A.id) { save(close(s, evt.id).s); draw(); }
    },
    check: () => line.check(),
    again(a) { save(land(load(), a, "reload")); draw(); },      // its icon is another one
  };
}

// ---------- being made

// Made by an agent a few minutes ago: while its page is still empty, it says so in place of the empty page's words.
export const beingMade = (a, now = Date.now()) => !!a?.session && !a.readOnly && now - Date.parse(a.createdAt || 0) < MAKING_MS;
// Whether the page shows nothing of it yet, by what each kind's page shows when it is empty. A kind not here: never.
const shown = (el) => !!el && !el.hidden && !el.closest("[hidden]");
export const EMPTY = {
  design: () => shown(document.querySelector("#empty")),
  whiteboard: () => shown(document.querySelector("#empty")),
  slides: () => shown(document.querySelector("#empty")),
  motion: () => shown(document.querySelector(".mo-note")),
  sheet: () => shown(document.querySelector(".sx-strip")),
  doc: () => { const e = document.querySelector(".doc-editor"); return !!e && !e.innerText.trim() && !e.querySelector("img, table, hr, .atom"); },
  // these know it themselves (blank() of dash.js, ds.js and code.js)
  data: (page) => !!page?.blank?.(),
  "design-system": (page) => !!page?.blank?.(),
  code: (page) => !!page?.blank?.(),
};
// Shown as a frame with its title and what it will show, not as a small note: the ones whose empty page has no title of its own.
const FRAMED = new Set(["design", "whiteboard", "slides", "motion", "data", "design-system", "code"]);
const CALLED = { slides: "deck", motion: "animation", data: "dashboard", "design-system": "design system", html: "web page", react: "component", svg: "picture", mermaid: "diagram", part: "3D part", code: "file" };

// page(): the kind's own module, once it runs.
export function initMaking(a, page = () => null) {
  let el = null, every = 0, drawn = "";
  const empty = EMPTY[a.type];
  const off = () => { el?.remove(); el = null; drawn = ""; document.body.classList.remove("oa-making"); };
  const on = () => {
    const key = JSON.stringify([a.title, a.about, a.agent]);
    if (el && drawn === key) return;
    drawn = key;
    if (!el) {
      el = document.createElement("div");
      el.className = "making-note";
      el.setAttribute("role", "status");
      document.body.append(el);
    }
    const what = CALLED[a.type === "code" ? a.kind : a.type] || a.type, says = `${esc(a.agent || "Your agent")} is making this ${esc(what)}`;
    el.innerHTML = FRAMED.has(a.type) && a.title && !/^Untitled/.test(a.title)
      ? `<div class="card mk-frame"><p class="mk-title">${esc(a.title)}</p>${a.about ? `<p class="mk-about">${esc(a.about)}</p>` : ""}<div class="mk-foot">${inkOf(a, 18)}<p class="mk-says">${says}</p><p class="mk-sub">It shows here as it comes.</p></div></div>`
      : `<div class="card">${inkOf(a, 22)}<p class="mk-says">${says}</p><p class="mk-sub">It shows here as it comes.</p></div>`;
    document.body.classList.add("oa-making");
  };
  // looked at every second while it may be being made: the page fills by itself as the agent writes
  const look = () => {
    if (!empty || !beingMade(a)) { off(); clearInterval(every); every = 0; return; }
    if (empty(page())) on(); else off();
  };
  if (empty && beingMade(a)) { every = setInterval(look, 1000); setTimeout(look, 300); }
  return {
    onEvent(evt) { if (evt?.id === a.id && evt.type === "deleted") { off(); clearInterval(every); } },
    check(now) { if (now) a = { ...a, ...now }; look(); },
    off,
  };
}
