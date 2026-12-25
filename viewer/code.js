// OpenRender code render: a web page, a React component, an SVG, a Mermaid diagram or a code file. Preview runs it in a
// sandboxed frame (lib/code-frame.mjs) and Code is an editor that saves as you type; Changes compares versions.
//
// The frame's code is untrusted. Every message is taken only from the frame shown, checked for type and size, and
// put on the page as text, never as HTML. Opening a link or saving a file for it waits for the person's yes.

import { LINK_DROP_SAID } from "./link-drop.js";
import { icon, esc, toast, openMenu, confirmDialog, relTime } from "./ui.js";
import { errorBox, copyErrors, fixText } from "./broken.js";
import { serverInfo, save as saveOut, fileName as nameSent } from "./share.js";
import { handoffItem, detailsItems, sizeText } from "./details.js";
import { openShortcuts, K, pressed } from "./keys.js";
import { KINDS, STARTER, editorLanguage, extOf } from "./code-kinds.js";
import { LANGUAGES, languageOf } from "./code-langs.js";
import { renderOf, followRender } from "./tabs.js";
import { keptCount, many, runtimeInfo } from "./render-call.js";
import { merge3, diffLines, hunks } from "./code-diff.js";
import { setParam } from "./part-params.js";
import { mdPage } from "./md-page.js";
import { said } from "./md-words.js";
import { askText } from "./doc-ask.js";
import { wordsPicked } from "./tell-selected.js";
import { later } from "./later.js";

// What of the page comes after its first look (viewer/later.js).
export const parts = { comments: later("./comments.js"), versions: later("./versions.js") };

const enc = encodeURIComponent;
const $ = (s, el = document) => el.querySelector(s);
const CLIENT = Math.random().toString(36).slice(2, 10);
const SAVE_MS = 900;              // after the last key
const WATCH_S = 3;                // how long a run is watched before it counts as without errors
const SLOW_MS = 10000;            // a render that hasn't drawn by then is offered a stop
const CI = {
  code: '<path d="m8.5 7.5-4.5 4.5 4.5 4.5M15.5 7.5l4.5 4.5-4.5 4.5"/>',
  eye: '<path d="M3.5 12s3-6 8.5-6 8.5 6 8.5 6-3 6-8.5 6-8.5-6-8.5-6z"/><circle cx="12" cy="12" r="2.6"/>',
  diff: '<path d="M8 4.5v7M4.5 8h7M4.5 18h7M15 5.5h4.5M15 18.5h4.5M15 12h4.5"/>',
};
const svg = (d, n = 16) => `<svg class="i" width="${n}" height="${n}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;

async function req(method, url, body, extra = {}) {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined, ...extra });
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) throw Object.assign(new Error(data?.error || "That didn't work. Try again."), { status: res.status, data });
  return data;
}
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
// Words from the frame, as one line of text of a length we choose.
const words = (v, n) => (typeof v === "string" ? v : "").replace(/[\u0000-\u0008\u000b-\u001f\u202a-\u202e\u2066-\u2069]/g, " ").slice(0, n);
export const safeFileName = (v) => words(v, 120).replace(/[\\/:*?"<>|\n\t]+/g, "_").replace(/^[.\s]+/, "").trim() || "file";

export async function startCode(A, ctx = {}) {
  const base = `/api/artifacts/${enc(A.id)}/code`;
  const bare = !!ctx.bare, version = ctx.version || null;
  // OpenRender's own browser (lib/look.mjs): how many seconds it watches, and whether it may read what is saved.
  const own = new URLSearchParams(bare ? location.search : ""), watch = bare ? Math.min(60, Number(own.get("watch")) || 0) : WATCH_S;
  const threads = ctx.threads || null;
  const body = document.body;
  body.classList.add("is-code");
  if (bare) body.classList.add("cv-bare");
  for (const s of ["#stage", "#zoom", "#empty", "#toolbar"]) { const el = $(s); if (el) el.hidden = true; }

  const S = {
    c: await req("GET", version ? `${base}?version=${enc(version)}` : base),
    view: "preview", frame: null, next: null, rt: null, errors: [], ed: null, edReady: null, dirty: false, saving: null, timer: null, conflict: null,
    scroll: { x: 0, y: 0, z: 1 }, full: false, comment: false, asks: new Map(), refused: 0, asking: false, ran: null, stopped: false, reloads: [], hidden: new Set(),
  };
  const kind = () => S.c.kind, K1 = () => KINDS[S.c.kind];
  // A Markdown file is read as a page (Preview, drawn here as a doc draws it, no script), and changed in Code.
  const md = () => kind() === "code" && S.c.language === "markdown";
  const plain = () => kind() === "code" && !md();          // a code file with no page of its own
  const ro = () => !!(A.readOnly || version || S.c.readOnly);
  const on = { view: new Set(), render: new Set() };
  const fire = (what, arg) => { for (const fn of on[what]) fn(arg); };
  const dark = () => { const t = document.documentElement.dataset.theme; return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches; };

  // ---------- the page's parts

  const stage = document.createElement("main");
  stage.id = "code-stage";
  stage.setAttribute("aria-label", "Render");
  stage.innerHTML = `<div class="cv-preview"></div><div class="cv-code" hidden></div><div class="cv-changes" hidden></div><div class="cv-shield"></div>
    <div class="cv-note" role="status" hidden></div><section class="broken cv-problem" role="alert" hidden></section>
    <div class="cv-zoom" hidden><button type="button" class="icon-btn" data-z="out" aria-label="Zoom out">${icon("minus", 15)}</button><button type="button" class="cv-zval" data-z="fit" aria-label="Fit the window" data-tip="Fit the window">100%</button><button type="button" class="icon-btn" data-z="in" aria-label="Zoom in">${icon("plus", 15)}</button></div>
    <button type="button" class="icon-btn cv-unfull" aria-label="Leave full screen" hidden>${icon("x", 18)}</button>`;
  body.insertBefore(stage, $("#toolbar"));
  const pv = $(".cv-preview", stage), cv = $(".cv-code", stage), dv = $(".cv-changes", stage), shield = $(".cv-shield", stage);
  const note = $(".cv-note", stage), problem = $(".cv-problem", stage), zoomEl = $(".cv-zoom", stage);

  const left = $(".subbar .left"), right = $(".subbar .right");
  const btn = (id, ic, label, tip = label) => `<button type="button" class="icon-btn" id="${id}" aria-label="${label}" data-tip="${esc(tip)}" data-tip-pos="left">${ic}</button>`;
  if (!bare) {
    left.insertAdjacentHTML("beforeend", `<div class="cv-seg" role="group" aria-label="View"></div><nav class="cv-files" aria-label="Files of this page" hidden></nav><button type="button" class="text-btn cv-lang" aria-haspopup="menu" hidden></button><span class="cv-state" role="status"></span>`);
    if (!version) right.insertAdjacentHTML("afterbegin", `<span class="cv-edit" hidden>${btn("cv-undo", icon("undo", 16), "Undo", `Undo  ${K("⌘Z")}`)}${btn("cv-redo", icon("redo", 16), "Redo", `Redo  ${K("⇧⌘Z")}`)}</span>
      ${btn("cv-copy", icon("copy", 16), "Copy the code")}${btn("cv-download", icon("download", 16), "Download")}${btn("cv-reload", icon("refresh", 16), "Reload")}${btn("cv-full", icon("fullscreen", 16), "Full screen")}`);
    $(".cv-seg", left).addEventListener("click", (e) => { const b = e.target.closest("[data-view]"); if (b) setView(b.dataset.view); });
    $(".cv-lang", left).addEventListener("click", (e) => openMenu(e.currentTarget, languageItems()));
    $("#cv-undo")?.addEventListener("click", () => { if (byStep()) return step(true); S.ed?.undo(); S.ed?.focus(); });
    $("#cv-redo")?.addEventListener("click", () => { if (byStep()) return step(false); S.ed?.redo(); S.ed?.focus(); });
    $("#cv-copy")?.addEventListener("click", copyCode);
    $("#cv-download")?.addEventListener("click", (e) => { const items = exportItems(); if (items.length === 1) items[0].onSelect(); else openMenu(e.currentTarget, items, { align: "right" }); });
    $("#cv-reload")?.addEventListener("click", () => run({ again: true }));
    $("#cv-full")?.addEventListener("click", () => fullScreen(true));
    if (!version) {
      $("#more-btn").insertAdjacentHTML("afterend", `<button type="button" class="icon-btn" id="new-btn" aria-label="New" aria-haspopup="menu" data-tip="New">${icon("plus", 16)}</button>`);
      $("#new-btn").addEventListener("click", (e) => ctx.newMenu?.(e.currentTarget));
    }
  }

  function bar() {
    if (bare) return;
    const views = [...(plain() ? [] : [["preview", "Preview", CI.eye]]), ["code", "Code", CI.code], ...(version ? [["changes", "Changes", CI.diff]] : [])];
    $(".cv-seg", left).innerHTML = views.map(([v, label, ic]) => `<button type="button" data-view="${v}" aria-pressed="${S.view === v}">${svg(ic, 15)}<span>${label}</span></button>`).join("");
    files();
    const lang = $(".cv-lang", left);
    lang.hidden = !(S.view === "code" && kind() === "code");
    lang.disabled = ro();
    lang.innerHTML = `<span>${esc(languageOf(S.c.language)?.name || "Plain text")}</span>${ro() ? "" : icon("down", 13)}`;
    const ed = $(".cv-edit", right);
    if (ed) ed.hidden = !(S.view === "code" || byStep()) || ro();
    const reload = $("#cv-reload"), full = $("#cv-full");
    if (reload) reload.hidden = S.view !== "preview";
    if (full) full.hidden = S.view !== "preview";
    syncUndo();
    state();
  }
  // A page in several files: its own .css and .js, each a render of its own, a press away; on a file, the page it is in.
  function files() {
    const nav = $(".cv-files", left);
    if (!nav) return;
    const go = (id, text, tip) => `<a class="cv-file" href="/a/${encodeURIComponent(id)}" data-tip="${esc(tip)}">${esc(text)}</a>`;
    const list = kind() === "html" ? (S.c.files || []).map((f) => f.id ? go(f.id, f.name, `Open ${f.name}`) : `<span class="cv-file missing" data-tip="${esc(`No code file titled ${f.name} made with this page`)}">${esc(f.name)}</span>`)
      : [...(S.c.pages || []).map((p) => go(p.id, `In ${p.title}`, `The page that loads this file`).replace("cv-file", "cv-file in")), ...(S.sibs || []).map((f) => go(f.id, f.name, `Open ${f.name}`))];
    nav.innerHTML = list.join("");
    nav.hidden = !list.length;
  }
  function syncUndo() {
    const u = $("#cv-undo"), r = $("#cv-redo");
    if (u) { u.disabled = byStep() ? !steps.done.length : !S.ed?.canUndo(); r.disabled = byStep() ? !steps.undone.length : !S.ed?.canRedo(); }
  }
  function state(text) {
    const el = $(".cv-state", left);
    if (!el) return;
    if (text != null) S.said = text;
    const t = version ? "" : S.conflict || S.failed ? "Not saved" : S.saving || S.dirty ? "Saving…" : S.view === "code" && S.said ? S.said : "";
    el.textContent = t;
    // On a phone it is a dot (code.css): grey while saving, red when not saved; the words stay for a screen reader.
    el.title = t;
    el.dataset.s = !t ? "" : t === "Saving…" ? "busy" : /^Not saved/.test(t) ? "bad" : "ok";
  }

  // ---------- views

  async function setView(v, { focus = true } = {}) {
    if (plain() && v === "preview") v = "code";
    S.view = v;
    stage.dataset.view = v;
    pv.classList.toggle("off", v !== "preview");
    pv.inert = v !== "preview";
    cv.hidden = v !== "code";
    dv.hidden = v !== "changes";
    zoomEl.hidden = v !== "preview" || !K1().picture || bare;
    bar();
    if (v === "preview") {
      if (S.dirty) await flush();
      if (S.ran !== S.c.hash && !S.stopped) (S.outside ? runWhenFree() : run());
    }
    if (v === "code") { await editor(); if (focus && S.view === "code" && !matchMedia("(pointer: coarse)").matches) S.ed.focus(); }
    if (v === "changes") showChanges();
    showProblem();
    fire("render"); fire("view");
  }

  // ---------- Code: the editor, saved as you type

  function editor() {
    return (S.edReady ||= (async () => {
      const { createEditor } = await import("./vendor/code/editor.js");
      S.ed = createEditor({
        parent: cv, doc: S.c.text, language: editorLanguage(S.c.kind, S.c.language), readOnly: ro(), dark: dark(),
        onChange: () => { if (ro()) return; S.dirty = true; S.said = ""; state(); syncUndo(); if (keeping) keepWords(); clearTimeout(S.timer); S.timer = setTimeout(flush, SAVE_MS); fire("view"); },
        onSave: () => { if (!ro()) flush().then((ok) => { if (ok) state("Saved"); }); },
      });
      S.ed.view.scrollDOM.addEventListener("scroll", () => fire("view"), { passive: true });
      syncUndo();
      return S.ed;
    })().catch((e) => { S.edReady = null; cv.innerHTML = `<p class="cv-empty">The editor didn't load. Reload the page to try again.</p>`; throw e; }));
  }

  // One save at a time, each from the hash it was made on. A save refused because the text changed puts the two
  // edits together when they touch different lines, else asks.
  async function flush() {
    clearTimeout(S.timer);
    if (S.saving) { await S.saving; return S.dirty ? flush() : true; }
    if (!S.dirty || !S.ed || S.conflict) return !S.conflict;
    const text = S.ed.getText();
    S.dirty = false;
    let ok = true;
    S.saving = (async () => {
      try {
        const r = await req("PUT", base, { text, base: S.c.hash, client: CLIENT });
        took({ ...S.c, ...clean(r), text });
        S.failed = false;
        if (!S.dirty) unkeepWords(); else if (keeping) keepWords();
      } catch (e) {
        ok = false;
        S.dirty = true;
        keepWords();
        let why = e;
        if (e.status === 409) try { await bringIn(); why = null; } catch (e2) { why = e2; }
        const first = !S.failed;
        S.failed = !!why;
        if (why) { state("Not saved"); if (first) toast(why.status ? `Not saved: ${why.message}` : "OpenRender can't be reached. Your changes are kept here and saved when it's back.", { error: true }); clearTimeout(S.timer); S.timer = setTimeout(flush, 5000); }
      }
    })();
    state();
    await S.saving;
    S.saving = null;
    if (ok) state("Saved");
    state();
    return ok;
  }
  // ---------- a 3D part's parameters: one changed beside the part goes into its code, a step of Undo each

  const steps = { done: [], undone: [] };
  const byStep = () => kind() === "part" && S.view === "preview";
  let paramTurn = Promise.resolve(), coming = 0;       // coming: changes whose save hasn't answered yet, so steps.done hasn't got them
  const keepParam = (name, value, o = {}) => {
    if (o.step !== false) coming++;
    return (paramTurn = paramTurn.then(() => putParam(name, value, o)).catch((e) => toast(`Not saved: ${e.message}`, { error: true })).finally(() => { if (o.step !== false) coming--; }));
  };
  async function putParam(name, value, { step = true } = {}) {
    if (ro() || bare) return;
    if (S.dirty || S.saving) await flush();
    for (let again = 0; ; again++) {
      const set = setParam(S.c.text, name, value), was = S.c.hash;
      if (!set) return toast(`“${name}” is worked out in the code, so this change stays on this page only. Ask your agent to change it.`, { ms: 7000 });
      let r;
      try { r = await req("PUT", base, { text: set.text, base: was, client: CLIENT }); } catch (e) { if (e.status !== 409 || again > 1) throw e; await bringIn(); continue; }
      S.c = { ...S.c, ...clean(r), text: set.text };
      // the part shown is this one already
      if (S.ran === was) { S.ran = r.hash; if (S.frame?.hash === was) S.frame.hash = r.hash; }
      S.ed?.setText(set.text, { external: true });
      if (step) { steps.done.push({ name, from: set.was, to: value }); steps.undone = []; }
      bar(); fire("render"); report();
      return;
    }
  }
  // ⌘Z right after a change waits for that change's save: else it finds nothing to take back, or takes back the one before.
  const step = (back) => (coming ? paramTurn.then(() => stepNow(back)) : stepNow(back));
  function stepNow(back) {
    const s = (back ? steps.done : steps.undone).pop();
    if (!s || ro()) return;
    (back ? steps.undone : steps.done).push(s);
    const v = back ? s.from : s.to;
    tell("param-set", { name: s.name, value: v });
    keepParam(s.name, v, { step: false });
    syncUndo();
  }
  addEventListener("keydown", (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== "z" || !byStep() || e.defaultPrevented || e.target?.closest?.("input, textarea, [contenteditable]")) return;
    e.preventDefault();
    step(!e.shiftKey);
  });

  // What a write answers, as the fields read() gives.
  const clean = (r) => ({ hash: r.hash, version: r.version, kind: r.kind, language: r.language, file: r.file, problem: r.problem, external: r.external, refused: r.refused, untouched: false });
  function took(c, { outside = false } = {}) {
    const was = S.c;
    S.c = c;
    if (was.kind !== c.kind || was.language !== c.language) { A.kind = c.kind; A.language = c.language; S.ed?.setLanguage(editorLanguage(c.kind, c.language)); }
    if (was.hash !== c.hash || was.kind !== c.kind) { S.errors = []; S.stopped = false; S.hidden.clear(); S.outside = outside; if (S.view === "preview") (outside ? runWhenFree() : run()); }
    bar();
    showProblem();
  }

  // Somebody else's text, taken in: as it is when nothing here waits to be saved, else put together with it.
  async function bringIn() {
    const theirs = await req("GET", base);
    if (theirs.hash === S.c.hash && theirs.kind === S.c.kind && theirs.language === S.c.language) { S.c = { ...S.c, ...theirs }; return; }
    const mine = S.ed?.getText();
    if (S.ed && (S.dirty || S.saving) && mine !== S.c.text) {
      const m = merge3(S.c.text, mine, theirs.text);
      if (m.conflict) { conflict(theirs); return; }
      took(theirs, { outside: true });
      S.ed.setText(m.text, { external: true });
      S.dirty = m.text !== theirs.text;
      if (S.dirty) { clearTimeout(S.timer); S.timer = setTimeout(flush, SAVE_MS); }
      toast(`${who(theirs.author)} changed this too. Both changes are in.`);
      return;
    }
    took(theirs, { outside: true });
    S.ed?.setText(theirs.text, { external: true });
    S.dirty = false;
    fire("render");
  }
  const who = (a) => (a?.kind === "agent" ? a.name || "Your agent" : "Another tab");
  function conflict(theirs, said = `${who(theirs.author)} changed the same lines while you were typing.`) {
    S.conflict = theirs;
    note.hidden = false;
    note.innerHTML = `<span>${esc(said)}</span><button type="button" class="btn small" data-k="theirs">Use theirs</button><button type="button" class="btn small primary" data-k="mine">Keep mine</button>`;
    state();
  }
  note.addEventListener("click", (e) => {
    const k = e.target.closest("[data-k]")?.dataset.k;
    if (!k) return;
    const theirs = S.conflict;
    note.hidden = true;
    if (!theirs) { if (k === "run") { S.stopped = false; run({ again: true }); } if (k === "stop") stop(); if (k === "take") run(); return; }
    S.conflict = null;
    if (k === "theirs") { S.dirty = false; unkeepWords(); took(theirs); S.ed.setText(theirs.text, { external: true }); state(); toast("Theirs is in. Undo brings yours back.", { ms: 4000 }); return; }
    // Their text stays in the version history; mine becomes the newest.
    const mine = S.ed.getText();
    took(theirs);
    S.dirty = mine !== theirs.text;
    flush();
  });

  // Words not saved yet are also kept in this browser, so a closed tab, a crash or a server that is gone loses nothing:
  // the next visit saves them, put together with what changed since, or asks when the same lines changed.
  const KEEP = `oa-code-unsaved:${A.id}`;
  let keeping = false;           // a copy is kept: each change updates it, until a save has it all
  function keepWords() {
    if (ro() || !S.ed || (!S.dirty && !S.saving)) return;
    keeping = true;
    try { localStorage.setItem(KEEP, JSON.stringify({ base: S.c.hash, was: S.c.text, text: S.ed.getText(), at: Date.now() })); } catch {}
  }
  function unkeepWords() { keeping = false; try { localStorage.removeItem(KEEP); } catch {} }
  async function recover() {
    let k = null;
    try { k = JSON.parse(localStorage.getItem(KEEP) || "null"); } catch {}
    if (!k || typeof k.text !== "string" || ro()) return;
    if (k.text === S.c.text) return unkeepWords();
    const at = new Date(k.at || Date.now()), when = at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const day = at.toDateString() === new Date().toDateString() ? when : `${at.toLocaleDateString([], { weekday: "long" })} ${when}`;
    const m = k.base === S.c.hash ? { text: k.text } : typeof k.was === "string" ? merge3(k.was, k.text, S.c.text) : { conflict: true };
    if (m.conflict) {
      await setView("code", { focus: false });
      S.ed.setText(k.text);
      keeping = true;
      conflict(S.c, `What you typed here at ${day} wasn't saved, and the same lines changed since.`);
      return;
    }
    await editor();
    S.ed.setText(m.text);
    keeping = true;
    flush().then((ok) => { if (ok) toast(`What you typed here at ${day} wasn't saved then. It is now.`, { ms: 8000, action: { label: "Undo", onClick: () => S.ed.undo() } }); });
  }

  addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && S.dirty) { keepWords(); flush(); } });
  addEventListener("pagehide", keepWords);
  addEventListener("beforeunload", (e) => {
    if (!S.dirty && !S.saving) return;
    keepWords();
    if (S.dirty && S.ed && !S.conflict) req("PUT", base, { text: S.ed.getText(), base: S.c.hash, client: CLIENT }, { keepalive: S.ed.getText().length < 60000 }).catch(() => {});
    e.preventDefault();
  });

  function languageItems() {
    return LANGUAGES.map((l) => ({ label: l.name, checked: l.id === S.c.language, onSelect: () => setKind("code", l.id) }));
  }
  async function setKind(k, language) {
    await flush();
    try { took({ ...S.c, ...clean(await req("PUT", base, { kind: k, language, base: S.c.hash, client: CLIENT })), text: S.c.text }); ctx.renamed?.({ kind: S.c.kind, language: S.c.language }); } catch (e) { toast(e.message, { error: true }); }
    if (plain() && S.view === "preview") setView("code");
  }

  // ---------- Preview of a Markdown file: the page, as a doc draws it (links that run a script stay words)

  let sheet = null;                // what is drawn there (md-page.js)
  function page() {
    drop(S.next); drop(S.frame); S.next = S.frame = null;
    S.ran = S.c.hash;
    let art = pv.querySelector(".cv-md");
    const y = art?.scrollTop || 0;
    if (!art) {
      art = document.createElement("article");
      art.className = "cv-md";
      art.addEventListener("scroll", () => { S.scroll = { x: art.scrollLeft, y: art.scrollTop, z: 1 }; fire("view"); }, { passive: true });
      // a picture that comes in, a part folded open or the window made narrower moves the words under it
      const moved = () => { fire("render"); fire("view"); };
      art.addEventListener("load", moved, true);
      art.addEventListener("toggle", moved, true);
      new ResizeObserver(() => requestAnimationFrame(moved)).observe(art);
      pv.replaceChildren(art);
      sheet = mdPage(art);
    }
    sheet.draw(S.c.text);
    art.scrollTop = y;
    S.scroll = { x: art.scrollLeft, y: art.scrollTop, z: 1 };
    fire("render");
  }

  // ---------- Preview: the frame

  const runKey = `oa-running:${A.id}`;
  const mem = { get: () => { try { return JSON.parse(sessionStorage.getItem(runKey) || "null"); } catch { return null; } }, set: (v) => { try { if (v) sessionStorage.setItem(runKey, JSON.stringify(v)); else sessionStorage.removeItem(runKey); } catch {} } };
  // A render that hung this page the last time waits to be started by hand.
  const before = mem.get();
  if (!bare && !version && before && before.hash === S.c.hash && Date.now() - before.at > 4000) { S.stopped = true; mem.set(null); }

  function drop(f) { if (!f) return; f.rt?.detach?.(); clearTimeout(f.slow); clearTimeout(f.lost); f.el.remove(); }
  function stop() {
    drop(S.next); drop(S.frame);
    S.next = S.frame = null; S.ran = null; S.stopped = true; mem.set(null);
    paused("The render is stopped.");
  }
  function paused(text) { note.hidden = false; note.innerHTML = `<span>${esc(text)}</span><button type="button" class="btn small primary" data-k="run">Run it</button>`; }

  // A change made elsewhere (an agent, another tab) while the person has words typed in the page and not sent: the new
  // version waits, so those words aren't swept away with the old page, and comes in once they're sent or cleared, or
  // when the person asks for it. A frame that doesn't answer in time has nothing to keep.
  let free = 0;
  async function runWhenFree() {
    const f = S.frame, mine = ++free;
    clearTimeout(S.wait);
    if (!f || !f.ready || bare || version || S.stopped || S.view !== "preview" || kind() === "code") return run();
    const r = await ask("typed", {}, 600);
    if (mine !== free || S.frame !== f || S.ran === S.c.hash || S.view !== "preview") return;
    if (r?.on !== true) return run();
    if (!S.conflict) { note.hidden = false; note.innerHTML = `<span>The page changed while you were typing in it, so it waits. Showing the new version clears what you typed.</span><button type="button" class="btn small primary" data-k="take">Show the new version</button>`; }
    S.wait = setTimeout(() => { if (mine === free) runWhenFree(); }, 1500);
  }

  function run({ again = false } = {}) {
    free++; clearTimeout(S.wait); S.outside = false;
    if (md()) return page();
    if (kind() === "code") return;
    if (S.stopped) return paused("This render didn't finish starting the last time, so it waits for you.");
    if (!S.conflict) note.hidden = true;
    S.errors = [];
    S.ran = S.c.hash;
    drop(S.next); S.next = null;
    if (S.c.problem) { if (again || !S.frame) { drop(S.frame); S.frame = null; } report(); showProblem(); return; }
    const el = document.createElement("iframe");
    el.setAttribute("sandbox", "allow-scripts allow-forms");
    el.setAttribute("referrerpolicy", "no-referrer");
    el.title = A.title;
    el.className = "cv-frame next";
    const f = { el, hash: S.c.hash, loads: 0, hello: 0, ready: false };
    S.next = f;
    if (!bare && !version) mem.set({ hash: f.hash, at: Date.now() });
    el.addEventListener("load", () => {
      f.loads++;
      // Loaded without our first words: the code took its frame somewhere else, which the page's policy stops.
      clearTimeout(f.lost);
      const heard = f.hello;
      f.lost = setTimeout(() => {
        if ((S.frame !== f && S.next !== f) || f.hello > heard || (f.loads === 1 && f.hello)) return;
        drop(f); if (S.frame === f) S.frame = null; if (S.next === f) S.next = null;
        mem.set(null);
        addError({ kind: "left", message: f.loads === 1 ? "The render didn't load. Reload it." : "The render tried to leave its page. That's blocked, so it stopped." });
      }, bare ? 150 : 1200);
    });
    f.slow = setTimeout(() => {
      if (f.ready || (S.next !== f && S.frame !== f)) return;
      show(f);
      if (S.view === "preview" && !bare) { note.hidden = false; note.innerHTML = `<span>The render is still starting.</span><button type="button" class="btn small" data-k="stop">Stop it</button>`; }
    }, SLOW_MS);
    el.src = `/a/${enc(A.id)}/run/?${new URLSearchParams({ h: S.c.hash, ...(version ? { v: version } : {}), ...(bare ? { card: 1 } : {}), ...(dark() && (kind() === "mermaid" || kind() === "part") ? { theme: "dark" } : {}), ...(kind() === "part" ? { ...(bare && new URLSearchParams(location.search).get("views") === "4" ? { views: 4 } : {}), ...(S.cam ? { cam: S.cam.join() } : {}) } : {}), ...(again ? { r: Date.now() } : {}) })}`;
    if (K1().runs) bridge(f).finally(() => { if (S.next === f) pv.append(el); }); else pv.append(el);
    showProblem();
  }
  // The runtime bridge (viewer/render-host.js): Claude, storage, files and connectors for the render, listening before
  // its first line runs. Without it, or when it fails, the render runs on its own.
  let hostModule = null;
  // A page in a frame gets none, except an older version in its own history: that one reads what is saved, so its
  // data doesn't look lost, and can't write or ask (render-host.js refuses both there).
  async function bridge(f) {
    if (window.top !== window && !bare && !version) return;
    try {
      const { attachRuntime } = await (hostModule ||= import("./render-host.js"));
      if (S.next === f) f.rt = attachRuntime(f.el, { id: A.id, hash: f.hash, readOnly: ro(), version, title: () => A.title, oneLoad: true, save: saveKept, trial: bare ? (own.get("saved") === "1" ? "saved" : "empty") : null });
    } catch {}
  }
  function show(f) {
    if (S.next !== f) return;
    drop(S.frame);
    S.frame = f; S.next = null;
    f.el.classList.remove("next");
    fire("view");
  }

  // ---------- what the frame says

  addEventListener("message", (e) => {
    const f = S.frame && e.source === S.frame.el.contentWindow ? S.frame : S.next && e.source === S.next.el.contentWindow ? S.next : null;
    const m = e.data;
    if (!f || !e.source || !m || typeof m !== "object" || m.or !== 1 || m.ch !== "frame") return;
    switch (m.type) {
      case "hello":
        // Its own code loaded it again: a fresh frame, so nothing of the old one carries over. One that keeps at it stops.
        if (++f.hello > 1) {
          const now = Date.now();
          S.reloads = [...S.reloads.filter((t) => now - t < 10000), now];
          if (S.reloads.length <= 5) return run({ again: true });
          drop(f); if (S.frame === f) S.frame = null; if (S.next === f) S.next = null;
          mem.set(null);
          addError({ kind: "left", message: "The render keeps loading itself again, so it stopped." });
        // a part takes a moment to make: its page is there from the start and says so
        } else if (kind() === "part" && !S.frame && !bare) show(f);
        return;
      case "ready":
        if (f.ready) return;
        f.ready = true;
        f.since = Date.now();
        f.loadedAt = Number.isFinite(m.at) ? m.at : null;
        clearTimeout(f.slow);
        if (!S.conflict && !S.stopped) note.hidden = true;
        mem.set(null);
        show(f);
        toAnchor();
        setTimeout(() => { if (S.frame === f) report(); }, bare ? 30 : 700);
        if (watch) setTimeout(() => { if (S.frame === f) report(); }, watch * 1000 + 50);
        return;
      case "error": {
        const n = (v) => (Number.isInteger(v) && v > 0 && v < 1e7 ? v : undefined);
        if (S.frame !== f) show(f);
        // find: a bit of the render's own text, for a line the frame can't know (a page's <style>)
        const found = !n(m.line) && typeof m.find === "string" && m.find && S.c.text ? S.c.text.indexOf(m.find) : -1;
        return addError({ kind: ["blocked", "compile", "load", "promise", "empty"].includes(m.kind) ? m.kind : "runtime", message: words(m.message, 1000) || "The render stopped.", line: found >= 0 ? S.c.text.slice(0, found).split("\n").length : n(m.line), col: n(m.col), at: Number.isFinite(m.at) ? m.at : null, frame: f });
      }
      // what of it shows nothing, a while after it loaded: for lib/look.mjs to say beside its picture
      case "drawn": if (bare && S.frame === f) window.openRenderChecked = Array.isArray(m.problems) ? m.problems.map((t) => words(t, 400)) : []; return;
      case "scroll": {
        const num = (v, d) => (typeof v === "number" && Number.isFinite(v) ? v : d);
        if (S.frame !== f) return;
        S.scroll = { x: num(m.x, 0), y: num(m.y, 0), z: Math.min(100, Math.max(0.01, num(m.z, 1))) };
        return fire("view");
      }
      // A 3D part: how it is turned (kept over a new version of it), a parameter let go of, ⌘Z in it, and what came out.
      case "cam": if (S.frame === f && Array.isArray(m.at) && (m.at.length === 3 || m.at.length === 4) && m.at.every(Number.isFinite)) S.cam = m.at.map(Number); return;
      case "param": if (S.frame === f && kind() === "part" && typeof m.name === "string" && m.name.length < 200 && ["number", "string", "boolean"].includes(typeof m.value) && String(m.value).length <= 200) keepParam(m.name, m.value); return;
      case "step": if (S.frame === f && byStep()) step(m.back === true); return;
      case "made": f.made = m; return;
      case "view": if (typeof m.z === "number" && m.z > 0 && m.z < 100) $(".cv-zval", stage).textContent = `${Math.round(m.z * 100)}%`; return;
      case "at": case "exported": case "part": case "typed": {
        const a = typeof m.id === "string" ? S.asks.get(m.id) : null;
        if (a) { S.asks.delete(m.id); clearTimeout(a.t); a.resolve(m); }
        return;
      }
      case "link": return openLink(m.url);
      case "download": return saveFile(m);
      case "copy": return copyFor(f, m);
      case "link-drop": if (f === S.frame) toast(LINK_DROP_SAID, { ms: 8000 }); return;
      case "drop": return droppedOnRender(f, m);
    }
  });
  // A file dropped on the page around the render (or on the Code view, where the editor didn't take it): a render of
  // its own, as on a dashboard, and this one stays open; one line says where it went. Dropped on the render itself and
  // not taken by it: he says whether to keep it, as the render's word alone makes nothing.
  const holdsFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  const keep = async (files) => { const { keepAside } = await import("./design-files.js"); for (const x of files) await keepAside(x); };
  addEventListener("dragover", (e) => { if (holdsFiles(e) && !e.defaultPrevented) { e.preventDefault(); e.dataTransfer.dropEffect = document.querySelector("dialog[open]") ? "none" : "copy"; } });
  addEventListener("drop", (e) => { if (!holdsFiles(e) || e.defaultPrevented) return; e.preventDefault(); if (!document.querySelector("dialog[open]")) keep([...e.dataTransfer.files].slice(0, 10)); });
  function droppedOnRender(f, m) {
    const files = Array.isArray(m.files) ? m.files.filter((x) => x instanceof File).slice(0, 10) : [];
    if (!files.length || bare || S.frame !== f || S.view !== "preview") return;
    const what = files.length === 1 ? `“${words(files[0].name, 60)}”` : `these ${files.length} files`;
    toast(`The render doesn't take ${what}`, { ms: 10000, action: { label: files.length === 1 ? "Keep it as a render" : "Keep them as renders", onClick: () => keep(files) } });
  }
  function ask(type, more, ms = 4000) {
    const f = S.frame;
    if (!f) return Promise.resolve(null);
    const id = Math.random().toString(36).slice(2);
    return new Promise((resolve) => {
      S.asks.set(id, { resolve, t: setTimeout(() => { S.asks.delete(id); resolve(null); }, ms) });
      f.el.contentWindow?.postMessage({ or: 1, ch: "frame", type, id, ...more }, "*");
    });
  }
  // A link to one spot of the page: /a/<id>#prices goes to the element with that id.
  const OURS = /^(chat$|comment-|(view|page)\b|preview$|code$|changes$)/;
  function toAnchor() {
    let h = location.hash.slice(1);
    try { h = decodeURIComponent(h); } catch {}
    if (h && !OURS.test(h) && K1().runs) tell("anchor", { name: h.slice(0, 200) });
  }
  if (!bare) addEventListener("hashchange", toAnchor);
  const tell = (type, more) => S.frame?.el.contentWindow?.postMessage({ or: 1, ch: "frame", type, ...more }, "*");

  // One question at a time, and a render that was told no three times stops asking.
  async function permit(q) {
    if (bare || S.asking || S.refused >= 3 || S.view !== "preview") return false;
    S.asking = true;
    try { const yes = await confirmDialog({ ...q, careful: true }); if (!yes) S.refused++; return yes; } finally { S.asking = false; }
  }
  // Text the render wants on the clipboard: only right after a click or a key in it, and the person sees what it was.
  async function copyFor(f, m) {
    const id = typeof m.id === "string" ? m.id.slice(0, 64) : "", text = typeof m.text === "string" ? m.text : "";
    let ok = false;
    if (text && text.length <= 1e6 && !bare && S.view === "preview" && S.frame === f && navigator.userActivation?.isActive !== false) {
      try { await navigator.clipboard.writeText(text); ok = true; } catch {}
      if (ok) toast(`The render copied “${words(text, 60).replace(/\s+/g, " ").trim()}${text.length > 60 ? "…" : ""}”`);
    }
    f.el.contentWindow?.postMessage({ or: 1, ch: "frame", type: "copied", id, ok }, "*");
  }
  // This server under any name this computer has for itself.
  const ourOwn = (u) => u.host === location.host || (u.port === location.port && /^(localhost|.*\.localhost|127(\.\d+){3}|0\.0\.0\.0|\[::1?\]|\[::ffff:[0-9a-f:.]+\])$/i.test(u.hostname));
  async function openLink(v) {
    let u;
    try { u = new URL(words(v, 2000), location.href); } catch { return; }
    if (!["http:", "https:", "mailto:"].includes(u.protocol) || u.username || u.password) return;
    // Another render of his opens here, in the tab row, when he clicked the link himself (a click in the frame makes
    // this page active too); never by the page's own script, and never in OpenRender's own browser.
    if (ourOwn(u) && renderOf(u.href)) {
      if (SAID) { SAID.push("It would open another of the person's renders, on their own click."); return; }
      if (!navigator.userActivation?.isActive) return addError({ kind: "blocked", message: "The render tried to open another render by itself. Only a click opens one." });
      if ((await followRender(u.href)) === "not yours") addError({ kind: "blocked", message: "That link goes to a render that isn't yours, or is gone." });
      return;
    }
    if (ourOwn(u)) return addError({ kind: "blocked", message: "The render tried to open an address of OpenRender itself. That's blocked." });
    if (SAID) SAID.push(`It opens ${u.href.slice(0, 200)} in a new tab, once the person says yes.`);
    if (await permit({ title: "Open this link?", body: u.href.length > 300 ? `${u.href.slice(0, 300)}…` : u.href, confirm: "Open" })) window.open(u.href, "_blank", "noopener,noreferrer");
  }
  async function saveFile(m) {
    if (!(m.blob instanceof Blob) || m.blob.size > 100 * 1024 * 1024) return;
    const name = safeFileName(m.name);
    if (await permit({ title: `Save “${name}”?`, body: `The render made this file (${sizeText(m.blob.size)}). Save it only if you asked for it.`, confirm: "Save" })) saveBlob(new Blob([m.blob], { type: "application/octet-stream" }), name);
  }

  // A file the render keeps (render-files.js): whether the person has it now.
  async function saveKept(file) {
    const name = safeFileName(file.name);
    if (!(await permit({ title: `Save “${name}”?`, body: `The render keeps this file (${sizeText(file.size)}). Save it only if you asked for it.`, confirm: "Save" }))) return false;
    saveBlob(new Blob([file], { type: "application/octet-stream" }), name);
    return true;
  }

  // ---------- errors

  // In OpenRender's own browser: what came of a link the page opened, for lib/look.mjs to say after a step.
  const SAID = bare ? (window.openRenderSaid = []) : null;
  function addError(e) {
    if (SAID && e.kind === "blocked") SAID.push(e.message);
    if (S.errors.length >= 20 || S.errors.some((x) => x.message === e.message && x.line === e.line)) return;
    S.errors.push(e);
    showProblem();
    report();
  }
  let reportTimer = null;
  // For a picture: scrolls the render to part n of its page. Each part starts a little above where the last one ended,
  // so a bar that stays on top hides nothing. null: the render doesn't say how tall it is.
  if (bare) window.openRenderPart = async (n) => {
    const a = await ask("part"), px = (v) => (typeof v === "number" && v > 0 ? Math.min(1e5, Math.round(v)) : 0);
    if (!a) return null;
    const h = px(a.h), view = Math.min(innerHeight, px(a.view));
    if (view < 200 || h <= view + 60) return { part: 1, parts: 1, h: innerHeight };
    const step = Math.floor(view * 0.9), parts = 1 + Math.ceil((h - view) / step), part = Math.min(parts, Math.max(1, n));
    if (part > 1 && !(await ask("part", { y: (part - 1) * step }, 15000))) return null;       // it may still show the first part: not called another
    return { part, parts, h: innerHeight + h - view };
  };
  function report() {
    if (bare) window.openRenderDrawn = true;        // the card's picture is taken from here on (lib/thumbs.mjs)
    if (version || (A.readOnly && !(bare && watch))) return;
    clearTimeout(reportTimer);
    // For the card's picture the browser quits the moment it has it: there the report goes out at once and waited for.
    const send = (b) => {
      if (!bare) return void req("POST", `${base}/report`, b).catch(() => {});
      try { const x = new XMLHttpRequest(); x.open("POST", `${base}/report`, false); x.setRequestHeader("content-type", "application/json"); x.send(JSON.stringify(b)); } catch {}
    };
    reportTimer = setTimeout(() => {
      if (S.ran !== S.c.hash) return;
      // A check that watches for some seconds counts them on the render's own clock, from when it loaded: an error past
      // them stays out, however late this page heard that it loaded or got round to saying so.
      const f = S.frame, end = bare && watch && f?.loadedAt != null ? f.loadedAt + watch * 1000 : Infinity;
      const errors = (S.c.problem ? [S.c.problem] : S.errors.filter((e) => e.frame !== f || e.at == null || e.at <= end).sort((a, b) => (a.kind === "blocked") - (b.kind === "blocked"))).map(({ kind: k, message, line, col }) => ({ kind: k, message, line, col }));
      const watched = S.frame?.since ? Math.floor((Date.now() - S.frame.since) / 1000) : 0;
      const m = S.frame?.made, made = m && kind() === "part" ? { made: { size: m.size, volume: m.volume, solids: m.solids, parts: m.parts, gap: m.gap } } : {};
      send({ hash: S.c.hash, errors, watched, ...made, ...(bare ? { by: "server" } : {}) });
      if (bare && watch && watched >= watch) window.openRenderWatched = true;
      else if (bare && errors.some((e) => e.kind !== "blocked")) setTimeout(() => { window.openRenderWatched = true; }, 400);
    }, bare ? 0 : 250);
  }
  function showProblem() {
    const all = S.c.problem ? [{ ...S.c.problem }] : S.errors;
    const hard = all.find((e) => e.kind !== "blocked"), e = hard || all[0];
    const key = e && `${S.c.hash}:${e.message}`;
    problem.hidden = bare || !e || S.hidden.has(key) || S.view === "changes" || (S.view === "code" && !hard);
    if (problem.hidden) return;
    const same = [e, ...all.filter((x) => x !== e && (x.kind !== "blocked") === !!hard)];
    const title = e.kind === "compile" ? (kind() === "react" ? "The code can't run" : "The code has a mistake in it") : e.kind === "blocked" ? "Something was blocked" : e.kind === "load" ? "Part of it didn't load" : "This render stopped with an error";
    problem.classList.toggle("soft", e.kind === "blocked");
    problem.innerHTML = errorBox({ title, errors: same, say: !!threads && !ro(), actions: S.view === "preview" || e.line ? [["code", e.line ? `Go to line ${e.line}` : "Show the code"]] : [] });
    problem.onclick = async (ev) => {
      const p = ev.target.closest("[data-p]")?.dataset.p;
      if (p === "x") { S.hidden.add(key); showProblem(); }
      if (p === "copy") copyErrors(same);
      if (p === "code") { await setView("code"); if (e.line) S.ed.goTo(e.line, e.col || 1); }
      // Into the chat's box, not sent: the words came from the render, so the person reads them first.
      if (p === "fix") ctx.chat?.()?.open(fixText({ noun: K1().one === "SVG" ? "SVG" : K1().one.toLowerCase(), errors: same }));
    };
  }

  // ---------- zoom of an SVG or a diagram, and full screen

  zoomEl.addEventListener("click", (e) => {
    const z = e.target.closest("[data-z]")?.dataset.z;
    if (z) tell("zoom", z === "fit" ? { fit: true } : { by: z === "in" ? 1.25 : 0.8 });
  });
  const unfull = $(".cv-unfull", stage);
  unfull.addEventListener("click", () => fullScreen(false));
  async function fullScreen(want) {
    if (want && S.view !== "preview") await setView("preview");
    // A phone's browser without full screen for a page: it fills the window instead.
    if (want) { if (stage.requestFullscreen) { try { await stage.requestFullscreen(); } catch { full(true); } } else full(true); S.frame?.el.focus(); }
    else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else full(false);
  }
  function full(v) { S.full = v; body.classList.toggle("cv-filled", v); unfull.hidden = !v; requestAnimationFrame(() => fire("view")); }
  document.addEventListener("fullscreenchange", () => full(document.fullscreenElement === stage));
  document.addEventListener("keydown", (e) => {
    if (!pressed("code", e).has("full") || kind() === "code" || e.repeat) return;
    e.preventDefault();
    fullScreen(!S.full);
  }, true);
  addEventListener("keydown", (e) => { if (e.key === "Escape" && S.full && !document.fullscreenElement) { e.preventDefault(); full(false); } });

  // ---------- copy, download

  async function copyCode() {
    const t = S.ed && !version ? S.ed.getText() : S.c.text;
    try { await navigator.clipboard.writeText(t); toast("Code copied"); } catch { await setView("code"); toast("Couldn't copy it. Select the code and copy it yourself.", { error: true }); }
  }
  const fileName = (ext) => `${safeFileName(A.title).slice(0, 80)}.${ext}`;
  async function picture(as) {
    await setView("preview");
    const r = await ask("export", { as }, kind() === "part" ? 90000 : 15000);
    if (as === "svg" && r?.ok === true && typeof r.svg === "string") return saveBlob(new Blob([r.svg], { type: "image/svg+xml" }), fileName("svg"));
    if (as === "png" && r?.ok === true && r.png instanceof Blob && r.png.size < 100 * 1024 * 1024) return saveBlob(new Blob([r.png], { type: "image/png" }), fileName("png"));
    if (r?.ok === true && r.file instanceof Blob && r.file.size < 300 * 1024 * 1024) return saveBlob(new Blob([r.file], { type: "application/octet-stream" }), fileName(as));
    toast(words(r?.error, 200) || "The picture isn't drawn yet. Fix its error first, then download it.", { error: true, ms: 5000 });
  }
  // For an agent's export the server opens the bare page and asks it for the picture a person would save (lib/page-file.mjs).
  if (bare) window.openRenderFile = async (as) => {
    const r = await ask("export", { as }, kind() === "part" ? 70000 : 15000);
    if (as === "svg" && r?.ok === true && typeof r.svg === "string") return { text: r.svg };
    const blob = r?.ok === true && (as === "png" ? r.png : r.file);
    if (blob instanceof Blob && blob.size < 100 * 1024 * 1024) {
      return { data: await new Promise((done) => { const f = new FileReader(); f.onload = () => done(String(f.result).split(",")[1]); f.readAsDataURL(blob); }) };
    }
    return { error: words(r?.error, 200) || "the picture isn't drawn: fix the render's error first" };
  };
  // The file holds the code only: said when the render keeps files.
  async function filesStay() {
    if (!K1().runs) return;
    const f = (await runtimeInfo(A.id)).files, n = keptCount(f);
    if (n) toast(`The ${many(n, "file")} it keeps ${n === 1 ? "isn't" : "aren't"} in it.${f.personal ? ` Find ${n === 1 ? "it" : "them"} in Details, Storage.` : ""}`, { ms: 6000 });
  }
  function exportItems() {
    const ext = extOf(S.c.kind, S.c.language);
    const own = { label: `Download .${ext}`, icon: "download", desc: kind() === "mermaid" ? "The diagram's text" : undefined, onSelect: async () => { if (S.dirty) await flush(); location.href = `${base}/download${version ? `?version=${enc(version)}` : ""}`; filesStay(); } };
    if (kind() === "svg") return [own, { label: "Download as PNG", icon: "image", onSelect: () => picture("png") }];
    if (kind() === "mermaid") return [{ label: "Download as SVG", icon: "image", onSelect: () => picture("svg") }, { label: "Download as PNG", icon: "image", onSelect: () => picture("png") }, own];
    if (kind() === "part") return [
      { label: "STL", icon: "download", desc: "For 3D printing", onSelect: () => picture("stl") }, { label: "3MF", icon: "download", desc: "For 3D printing, with its colours and names", onSelect: () => picture("3mf") },
      { label: "STEP", icon: "download", desc: "For CAD: exact, not triangles", onSelect: () => picture("step") }, { label: "PNG", icon: "image", desc: "The part as it is turned now", onSelect: () => picture("png") }, own];
    // A Markdown file goes out as a doc does (lib/docs.mjs): with its headings, tables and code laid out.
    if (md() && !version) return [{ label: "Word", icon: "doc", onSelect: () => asDoc("docx") }, { label: "PDF", icon: "download", onSelect: () => asDoc("pdf") }, { label: "HTML", icon: "code", desc: "One file that opens anywhere", onSelect: () => asDoc("html") }, "-", own];
    return [own];
  }
  async function asDoc(format) {
    if (S.dirty) await flush();
    const info = await serverInfo();
    if (format === "pdf" && !info.export) { toast("PDF needs Chrome or Chromium where OpenRender runs", { error: true, ms: 5000 }); return; }
    const busy = toast("Exporting…", { ms: 120000 });
    try {
      const res = await fetch(`/api/artifacts/${enc(A.id)}/doc/export?format=${format}`);
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "OpenRender couldn't do that just now. Try again.");
      const name = nameSent(res, `document.${format}`);
      saveOut(await res.blob(), name);
      busy.remove(); toast(`Exported ${name}`);
    } catch (e) { busy.remove(); toast(`Couldn't export it: ${e.message}`, { error: true }); }
  }

  // ---------- Changes: this version against the one before it, or against now

  let against = "";           // "": not picked yet: the version before, or now when there is none before it
  async function showChanges() {
    dv.innerHTML = `<p class="cv-empty">Comparing…</p>`;
    let d;
    try { d = await req("GET", `${base}/diff?${new URLSearchParams(against === "now" ? { from: version } : { to: version || "current" })}`); } catch (e) { dv.innerHTML = `<p class="cv-empty"></p>`; dv.firstChild.textContent = e.message; return; }
    if (!against) { against = d.from || !version ? "before" : "now"; if (against === "now") return showChanges(); }
    const lines = diffLines(d.before, d.after);
    const head = d.from ? (d.added || d.removed ? `<b class="add">+${d.added}</b> <b class="del">−${d.removed}</b>` : "No lines changed") : "The first version";
    dv.innerHTML = `<div class="cv-dh"><span class="cv-seg small"><button type="button" data-a="before" aria-pressed="${against === "before"}">From the version before</button><button type="button" data-a="now" aria-pressed="${against === "now"}">To now</button></span><span class="cv-dn">${head}${d.renamed ? ` · ${esc(d.renamed.from)} → ${esc(d.renamed.to)}` : ""}</span></div><div class="cv-dl" role="table" aria-label="Changed lines"></div>`;
    dv.onclick = (e) => {
      const a = e.target.closest("[data-a]")?.dataset.a;
      if (a) { against = a; showChanges(); }
      const g = e.target.closest("[data-from]");
      if (g) g.replaceWith(rows(lines.slice(Number(g.dataset.from), Number(g.dataset.to))));
    };
    const box = $(".cv-dl", dv);
    let at = 0;
    const gap = (from, to) => { if (to <= from) return; const b = document.createElement("button"); b.type = "button"; b.className = "cv-gap"; b.dataset.from = from; b.dataset.to = to; b.textContent = `${to - from} unchanged line${to - from === 1 ? "" : "s"}`; box.append(b); };
    for (const h of hunks(lines)) { gap(at, h.from); box.append(rows(h.lines)); at = h.to; }
    gap(at, lines.length);
  }
  function rows(list) {
    const out = document.createDocumentFragment();
    for (const l of list.slice(0, 20000)) {
      const r = document.createElement("div");
      r.className = `cv-l${l.op === "+" ? " add" : l.op === "-" ? " del" : ""}`;
      r.setAttribute("role", "row");
      r.innerHTML = `<span class="n">${l.a ?? ""}</span><span class="n">${l.b ?? ""}</span><span class="op">${l.op === "-" ? "−" : l.op === "+" ? "+" : ""}</span><code></code>`;
      r.lastChild.textContent = l.text.length > 2000 ? `${l.text.slice(0, 2000)}…` : l.text;
      out.append(r);
    }
    return out;
  }

  // ---------- comments: on a point of the preview, or on a line of the code (comments.js draws them)

  const cm = () => S.ed?.view;
  const LINE = /^L(\d+) ([\s\S]*)$/;
  // The line a comment was made on: the same words, nearest to where they were. count lines, line(n) the text of one.
  function nearest(name, count, line) {
    const m = LINE.exec(name), want = Number(m?.[1]);
    if (!m) return null;
    const is = (n) => n >= 1 && n <= count && line(n).trim().slice(0, 160) === m[2];
    for (let d = 0; d <= count; d++) { if (is(want - d)) return want - d; if (is(want + d)) return want + d; if (d > want && want + d > count) break; }
    return null;
  }
  function lineFor(name) {
    const doc = cm()?.state.doc, n = doc ? nearest(name, doc.lines, (k) => doc.line(k).text) : null;
    return n && doc.line(n);
  }
  // On a Markdown file's page: the lines of the file as it is drawn, and the line of one of its names.
  const onPage = () => S.view === "preview" && md() && !!sheet;
  let read = { text: null, lines: [] };
  const linesNow = () => { if (read.text !== S.c.text) read = { text: S.c.text, lines: (S.c.text || "").split("\n") }; return read.lines; };
  const pageLine = (name) => { const l = linesNow(); return nearest(name, l.length, (k) => l[k - 1]); };
  const nameOf = (n) => `L${n} ${(linesNow()[n - 1] || "").trim().slice(0, 160)}`;
  const rect = () => stage.getBoundingClientRect();
  const inCode = () => S.view === "code";
  const codeLeft = () => cm().contentDOM.getBoundingClientRect().left;
  const host = {
    stage, get readOnly() { return A.readOnly; }, kind: "code",
    toWorld(x, y) { if (inCode() && cm()) return { x: x - codeLeft(), y: y - cm().documentTop }; const r = rect(), s = S.scroll; return { x: (x - r.left + s.x) / s.z, y: (y - r.top + s.y) / s.z }; },
    toScreen(x, y) { const r = rect(); if (inCode() && cm()) return { x: x + codeLeft() - r.left, y: y + cm().documentTop - r.top }; const s = S.scroll; return { x: x * s.z - s.x, y: y * s.z - s.y }; },
    z: () => (inCode() ? 1 : S.scroll.z),
    pageId: () => S.view, pages: () => (plain() ? [{ id: "code", name: "Code" }] : [{ id: "preview", name: "Preview" }, { id: "code", name: "Code" }]),
    go: (p) => setView(p === "code" ? "code" : "preview", { focus: false }),
    centerOn(x, y) { const r = rect(), art = md() && pv.querySelector(".cv-md"); if (inCode()) { if (cm()) cm().scrollDOM.scrollTop += cm().documentTop + y - r.top - r.height / 2; } else if (art) art.scrollTo({ left: Math.max(0, x - r.width / 2), top: Math.max(0, y - r.height / 2) }); else tell("scrollTo", { x: Math.max(0, x * S.scroll.z - r.width / 2), y: Math.max(0, y * S.scroll.z - r.height / 2) }); },
    board: (f) => (f === "preview" ? { x: 0, y: 0, w: rect().width, h: rect().height, title: "Preview", page: "preview" } : null),
    note: () => null,
    item(name) {
      if (onPage()) {
        const n = pageLine(name), b = n && sheet.box(n);
        return b ? { x: 0, y: b.y, box: b, kind: "line", text: said(linesNow()[n - 1]).trim(), page: "preview" } : null;
      }
      if (!inCode()) { const m = LINE.exec(name); return m ? { x: 0, y: 0, box: { x: 0, y: 0, w: 0, h: 0 }, kind: "line", text: m[2], page: "code" } : null; }
      const l = lineFor(name);
      if (!l) return null;
      const b = cm().lineBlockAt(l.from);
      return { x: 0, y: b.top, box: { x: 0, y: b.top, w: cm().contentDOM.clientWidth, h: b.height }, kind: "line", text: l.text.trim(), page: "code" };
    },
    hit(w) {
      // On the page: the sentence pressed, which holds on any screen; the line, where a block shows no words.
      if (onPage()) {
        const r = rect(), y = w.y - S.scroll.y + r.top, p = sheet.sentenceAt(w.x - S.scroll.x + r.left, y), n = p?.line || sheet.lineAt(y);
        return n ? { item: nameOf(n), ...(p ? { words: p.words, box: p.box } : {}) } : { board: "preview" };
      }
      if (!inCode()) return { board: "preview" };
      const v = cm();
      if (!v) return null;
      const l = v.state.doc.lineAt(v.lineBlockAtHeight(w.y).from);
      return { item: `L${l.number} ${l.text.trim().slice(0, 160)}` };
    },
    describeAt: (f, x, y) => ask("at", { x: x * S.scroll.z - S.scroll.x, y: y * S.scroll.z - S.scroll.y }, 1500).then((r) => words(r?.element, 160).replace(/\s+/g, " ").trim() || null),
    onView: (fn) => on.view.add(fn), onRender: (fn) => on.render.add(fn),
    focusOpen: () => false, clearSelection() {}, typingInto: () => !!document.activeElement?.closest?.(".cv-code"),
    // A page's files beside it, the page a file is in, and that page's other files: their comments count with these.
    async related() {
      if (version) return [];
      const out = new Map();
      for (const f of S.c.files || []) if (f.id) out.set(f.id, f.name);
      const sibs = new Map();
      for (const p of S.c.pages || []) {
        out.set(p.id, p.title);
        try { for (const f of (await req("GET", `/api/artifacts/${enc(p.id)}/code`)).files || []) if (f.id) { out.set(f.id, f.name); if (f.id !== A.id) sibs.set(f.id, f.name); } } catch {}
      }
      // A Markdown file: the other files of the same job, so asks left in several go to the agent as one.
      if (md()) try { for (const f of await req("GET", `/api/artifacts/${enc(A.id)}/together`)) if (f.type === "code" && f.kind === "code" && f.url && !f.archivedAt) out.set(f.id, f.title); } catch {}
      out.delete(A.id);
      if (sibs.size) { S.sibs = [...sibs].map(([id, name]) => ({ id, name })); files(); }
      group = new Set(out.keys());
      return [...out].map(([id, title]) => ({ id, title }));
    },
    marks(list) { S.marks = list; drawMarks(); },
    // Where a comment's pin stands on a Markdown file's page: beside the last of its words, or its line.
    spot: (a) => (onPage() ? S.spots?.get(`${a.item}\n${a.words || ""}`) || null : null),
    said: (words) => (onPage() ? said(words) : words), margin: () => onPage(),
  };
  // While commenting, the shield over the frame takes the clicks; the wheel still scrolls what is under it.
  shield.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (inCode()) { cm()?.scrollDOM.scrollBy(e.deltaX, e.deltaY); return; }
    if (onPage()) { pv.querySelector(".cv-md").scrollBy(e.deltaX, e.deltaY); return; }
    tell("scrollTo", { x: S.scroll.x + e.deltaX, y: S.scroll.y + e.deltaY });
  }, { passive: false });
  addEventListener("resize", () => fire("view"));

  // ---------- words picked in the code, or on a Markdown file's page: Comment (⌥⌘M) and Ask agent by them, and a mark on
  // the words each comment is on

  let group = new Set();
  const pick = document.createElement("div");
  pick.className = "cv-pick";
  pick.hidden = true;
  pick.setAttribute("role", "group");
  pick.setAttribute("aria-label", "The words picked");
  pick.innerHTML = `<button type="button" data-p="comment" data-tip="Comment on these words  ${K("⌥⌘M")}">${icon("comment", 14)}<span>Comment</span></button><button type="button" data-p="ask" data-tip="Ask your agent about these words">${icon("sparkle", 14)}<span>Ask agent</span></button>`;
  pick.addEventListener("pointerdown", (e) => e.preventDefault());       // the words stay picked
  pick.addEventListener("click", (e) => { const p = e.target.closest("[data-p]")?.dataset.p; if (p === "comment") commentPicked(); if (p === "ask") askPicked(); });
  if (!bare && !version) stage.append(pick);
  // What is picked: {words, line, last, item: its line's name, spot: where it ends in the window}, or null.
  function picked() {
    if (ro() || bare || version) return null;
    if (onPage()) { const p = sheet.picked(); return p && { ...p, item: nameOf(p.line) }; }
    const v = cm();
    if (!v || !inCode()) return null;
    const { from, to } = v.state.selection.main, words = v.state.sliceDoc(from, to);
    if (from === to || !words.trim()) return null;
    const doc = v.state.doc, l = doc.lineAt(from), c = v.coordsAtPos(to, -1) || v.coordsAtPos(from);
    return { words, line: l.number, last: doc.lineAt(from + words.trimEnd().length).number, item: `L${l.number} ${l.text.trim().slice(0, 160)}`, spot: c && { x: c.right, y: c.bottom } };
  }
  function placePick() {
    const p = ctx.comments?.()?.on ? null : picked(), r = rect();
    if (!p?.spot || p.spot.y < r.top || p.spot.y > r.bottom) { pick.hidden = true; return; }
    pick.hidden = false;
    pick.style.left = `${Math.max(8, Math.min(p.spot.x - r.left + 6, r.width - pick.offsetWidth - 8))}px`;
    pick.style.top = `${Math.max(8, Math.min(p.spot.y - r.top + 4, r.height - pick.offsetHeight - 8))}px`;
  }
  function commentPicked() {
    const p = picked(), comments = ctx.comments?.();
    if (!p?.spot || !comments?.commentOnWords) return false;
    pick.hidden = true;
    // On a page the pin stands in the margin beside the words, as it will once posted (markPage): over the next ones, a drag
    // from there would be the pin's.
    const w = host.toWorld(p.spot.x, p.spot.y);
    comments.commentOnWords(p.item, p.words, onPage() ? { x: sheet.margin(), y: w.y } : w);
    return true;
  }
  // The words go along whole with the message, and the lines they are on.
  function askPicked() {
    const p = picked();
    if (!p) return;
    pick.hidden = true;
    ctx.chat?.()?.open(askText(onPage() ? said(p.words) : p.words, "", { what: "the file", at: p.last > p.line ? `, lines ${p.line} to ${p.last}` : `, line ${p.line}` }));
  }
  document.addEventListener("keydown", (e) => {
    if (!(e.altKey && (e.metaKey || e.ctrlKey) && e.code === "KeyM") || !picked()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    commentPicked();
  }, true);
  for (const type of ["mouseup", "keyup"]) for (const el of [cv, pv]) el.addEventListener(type, () => requestAnimationFrame(placePick));
  // A finger picks with the phone's own handles, which send no mouse and no key: once they hold still.
  let still = null;
  document.addEventListener("selectionchange", () => {
    clearTimeout(still);
    if (!pick.hidden && getSelection()?.isCollapsed) pick.hidden = true;
    else if (matchMedia("(pointer: coarse)").matches) still = setTimeout(placePick, 350);
  });
  on.view.add(() => { if (!pick.hidden || picked()) placePick(); if (!onPage()) drawMarks(); });

  // Where a comment's words are now: in its line, else the nearest place they are.
  function wordsAt(m) {
    if (!m.words) return null;
    const l = lineFor(m.item), v = cm();
    if (!l || !v) return null;
    const doc = v.state.doc.toString(), at = doc.indexOf(m.words, l.from);
    const near = at >= 0 && at <= l.to ? at : (() => { let best = -1; for (let i = doc.indexOf(m.words); i >= 0; i = doc.indexOf(m.words, i + 1)) if (best < 0 || Math.abs(i - l.from) < Math.abs(best - l.from)) best = i; return best; })();
    return near >= 0 ? { from: near, to: near + m.words.length } : null;
  }
  // On the page they are drawn once, on what scrolls; there is where the comments' pins stand too.
  function markPage() {
    const art = pv.querySelector(".cv-md"), html = [];
    let layer = art.querySelector(":scope > .cv-marks");
    S.spots = new Map();
    S.marked = [];
    const text = S.c.text || "", lines = linesNow();
    for (const m of S.marks || []) {
      const n = pageLine(m.item), at = n ? lines.slice(0, n - 1).reduce((a, l) => a + l.length + 1, 0) : 0, near = (() => { let i = text.indexOf(m.words, at); if (n && i >= 0 && i <= at + lines[n - 1].length) return i; let best = -1; for (i = text.indexOf(m.words); i >= 0; i = text.indexOf(m.words, i + 1)) if (best < 0 || Math.abs(i - at) < Math.abs(best - at)) best = i; return best; })();
      const rs = m.words && near >= 0 ? sheet.rects(near, near + m.words.length) : [], b = !rs.length && n ? sheet.box(n) : null, end = rs.at(-1) || (b && { y: b.y, h: Math.min(b.h, 28) });
      if (end) {
        // Its pin in the margin beside them, a second one next to the first, as its card hangs under it; where the margin
        // is as wide as one pin (a phone), under it.
        const left = sheet.margin(), there = (x, y) => [...S.spots.values()].some((s) => Math.abs(s.y - y) < 30 && Math.abs(s.x - x) < 30);
        let x = left, y = end.y + end.h;
        while (there(x, y)) { if (x + 64 < art.clientWidth) x += 32; else { x = left; y += 30; } }
        S.spots.set(`${m.item}\n${m.words}`, { x, y });
        if (m.id && rs.length) S.marked.push({ id: m.id, rs });
      }
      for (const r of rs) html.push(`<i class="${m.open ? "on" : ""}" style="left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px"></i>`);
    }
    if (!layer && html.length) { layer = document.createElement("div"); layer.className = "cv-marks"; layer.setAttribute("aria-hidden", "true"); art.append(layer); }
    if (layer) layer.innerHTML = html.join("");
  }
  // A press on marked words opens their comment, as its pin does; the shortest, where two are on the same words.
  const markedAt = (e) => {
    const art = pv.querySelector(".cv-md"), r = art?.getBoundingClientRect(), x = e.clientX - r?.left + art?.scrollLeft, y = e.clientY - r?.top + art?.scrollTop, size = (m) => m.rs.reduce((a, q) => a + q.w * q.h, 0);
    return onPage() && !e.target.closest?.("a, input, button") ? (S.marked || []).filter((m) => m.rs.some((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h)).sort((a, b) => size(a) - size(b))[0] || null : null;
  };
  pv.addEventListener("click", (e) => { const m = getSelection()?.isCollapsed !== false && !bare && !version ? markedAt(e) : null; if (m) ctx.comments?.()?.openThread(m.id); });
  pv.addEventListener("mousemove", (e) => { const art = !e.buttons && pv.querySelector(".cv-md"); if (art) art.style.cursor = markedAt(e) ? "pointer" : ""; });
  function drawMarks() {
    if (onPage()) return markPage();
    const v = cm();
    if (!v) return;
    let layer = v.scrollDOM.querySelector(".cv-marks");
    if (!layer) { layer = document.createElement("div"); layer.className = "cv-marks"; layer.setAttribute("aria-hidden", "true"); v.scrollDOM.style.position ||= "relative"; v.scrollDOM.append(layer); }
    const sr = v.scrollDOM.getBoundingClientRect(), html = [];
    for (const m of S.marks || []) {
      const r = wordsAt(m);
      if (!r) continue;
      for (let pos = r.from; pos < r.to;) {
        const line = v.state.doc.lineAt(pos), end = Math.min(r.to, line.to);
        const a = v.coordsAtPos(pos, 1), b = v.coordsAtPos(end, -1);
        if (a && b && b.right > a.left) html.push(`<i class="${m.open ? "on" : ""}" style="left:${a.left - sr.left + v.scrollDOM.scrollLeft}px;top:${a.top - sr.top + v.scrollDOM.scrollTop}px;width:${b.right - a.left}px;height:${a.bottom - a.top}px"></i>`);
        pos = line.to + 1;
      }
    }
    layer.innerHTML = html.join("");
  }

  // ---------- the title menu

  // The libraries a web page loads: kept beside it from its first run on (lib/code-libs.mjs), or still from the web.
  async function libraryItems() {
    if (!S.c.external?.length) return [];
    let kept = null;
    try { ({ kept } = await (await fetch(`/api/artifacts/${enc(A.id)}/code/libs`, { cache: "no-store" })).json()); } catch {}
    const here = kept?.hosts || [], web = S.c.external.filter((h) => !here.includes(h)), row = (h) => ({ label: h, onSelect: () => {} });
    const again = async () => {
      try { const r = await fetch(`/api/artifacts/${enc(A.id)}/code/libs`, { method: "POST" }); if (!r.ok) throw new Error((await r.json()).error); } catch (e) { toast(e.message, { error: true }); return; }
      await setView("preview"); run({ again: true });
    };
    return [{ label: "Libraries", icon: "globe", items: [
      ...(here.length ? [{ head: `Kept beside this page · ${sizeText(kept.bytes)}` }, ...here.map(row)] : []),
      ...(web.length ? [{ head: "Needs a connection to" }, ...web.map(row)] : []),
      ...(here.length && !ro() ? ["-", { label: "Get them again", icon: "refresh", tip: "Loads them from the web once more, the newest where the page names no version. The copies stay when that fails.", onSelect: again }] : []),
    ] }];
  }
  async function moreMenu(anchor, H) {
    const libraries = await libraryItems();
    const phone = matchMedia("(max-width: 640px)").matches;
    const items = [{ head: `${K1().one} · Edited ${relTime(A.updatedAt) === "now" ? "just now" : relTime(A.updatedAt)}` },
      { label: "Version history", icon: "history", onSelect: () => ctx.versions?.()?.open() },
      ...(H.agentChanges ? [{ label: "What agents changed", icon: "sparkle", onSelect: () => H.agentChanges() }] : []), "-",
      { label: "Export", icon: "download", items: exportItems() },
      { label: "Copy the code", icon: "copy", onSelect: copyCode },
      handoffItem(A, md() ? "file" : null), "-",
      ...(ro() ? [] : [{ label: "Edit", icon: "undo", items: [
        { label: "Undo", hint: K("⌘Z"), disabled: !S.ed?.canUndo(), onSelect: () => S.ed.undo() },
        { label: "Redo", hint: K("⇧⌘Z"), disabled: !S.ed?.canRedo(), onSelect: () => S.ed.redo() },
        { label: "Find", hint: K("⌘F"), onSelect: () => find() },
      ] }, { label: "Kind", icon: "turnInto", items: Object.entries(KINDS).map(([k, v]) => ({ label: v.one, checked: k === kind(), onSelect: () => { if (k !== kind()) setKind(k); } })) },
        ...(phone && kind() === "code" ? [{ label: "Language", icon: "text", items: languageItems() }] : [])]),
      ...libraries,
      ...(kind() === "code" ? [] : [{ label: "Reload", icon: "refresh", onSelect: () => setView("preview").then(() => run({ again: true })) }, { label: "Full screen", icon: "fullscreen", hint: K("⇧⌘F"), onSelect: () => fullScreen(true) }]), "-",
      { label: A.pinned ? "Unpin" : "Pin", icon: A.pinned ? "unpin" : "pin", onSelect: () => H.togglePin() },
      ...(A.readOnly ? [] : [{ label: "Rename", icon: "edit", onSelect: () => $("#title-btn")?.click() }]), ...(A.iconItem?.() || []),
      ...(H.turnItems?.({ before: async () => { await flush(); return !S.dirty; } }) || []),
      { label: "Duplicate", icon: "copy", onSelect: () => H.duplicate() },
      { label: "Details", icon: "layers", items: detailsItems(A, {
        pins: { hidden: () => body.classList.contains("hide-pins"), set: (v) => body.classList.toggle("hide-pins", v) },
        extra: [
          { label: "Copy link", icon: "link", onSelect: () => navigator.clipboard?.writeText(`${location.origin}/a/${enc(A.id)}`).then(() => toast("Link copied")) },
          { label: "Open chat", icon: "chat", onSelect: () => ctx.chat?.()?.open("") },
          ...(phone ? [] : [{ label: "Keyboard shortcuts", hint: K("⌘/"), onSelect: () => openShortcuts("code", { readOnly: A.readOnly }) }]),
        ],
      }) },
      ...(A.readOnly ? [] : ["-", { label: "Delete", icon: "trash", danger: true, onSelect: () => H.remove() }]),
    ];
    openMenu(anchor, items.filter(Boolean));
  }

  // The editor's find bar. With words (opened from a search): on the match whose line holds the words around it there.
  async function find(q = "", near = "") {
    await setView("code");
    if (q && S.ed) {
      const doc = S.ed.view.state.doc, text = doc.toString(), low = text.toLowerCase(), want = q.toLowerCase();
      const flat = (t) => t.replace(/<[^<>]*>/g, " ").replace(/[\s·￼]+/g, " ").trim().toLowerCase(), by = flat(String(near || ""));
      let at = -1;
      if (low.length === text.length) for (let i = low.indexOf(want), n = 0; i >= 0 && n < 500; i = low.indexOf(want, i + want.length), n++) {
        if (at < 0) at = i;
        const line = flat(doc.lineAt(i).text.slice(0, 5000));
        if (by && line && (line.includes(by) || by.includes(line))) { at = i; break; }
      }
      if (at >= 0) S.ed.view.dispatch({ selection: { anchor: at, head: at + want.length }, scrollIntoView: true });
    }
    S.ed?.openSearch();
  }

  // ---------- live

  let live = null;
  function onChange(path, evt = {}) {
    if (version || evt.client === CLIENT) return;
    if (!/^project\//.test(path || "")) return;
    clearTimeout(live);
    live = setTimeout(() => { if (!S.conflict) bringIn().catch(() => {}); }, 60);
  }
  async function refresh() { if (S.dirty) await flush(); await bringIn(); if (S.view === "preview") run({ again: true }); }
  // A file a page loads beside it (style.css, app.js: lib/code.mjs files) changed, or one of that name came or went:
  // the preview runs again with it.
  let other = null;
  function onOther(evt) {
    if (evt.type === "comments" && group.has(evt.id)) document.dispatchEvent(new Event("or-recount"));
    if (version || kind() !== "html" || !/<(?:link|script)\b[^>]*\b(?:href|src)\s*=\s*["']?(?:\.\/)?[\w-][\w.-]*\.(?:css|m?js|json|txt)\b/i.test(S.ed?.getText() ?? S.c.text ?? "")) return;
    const mine = (S.c.files || []).some((f) => f.id === evt.id);
    if (!mine && !/^(renamed|created|deleted|restored|folders)$/.test(evt.type)) return;
    clearTimeout(other);
    other = setTimeout(async () => {
      const was = JSON.stringify(S.c.files || []);
      try { const r = await req("GET", base); S.c = { ...S.c, files: r.files || [] }; } catch { return; }
      files();
      if ((mine || JSON.stringify(S.c.files) !== was) && S.view === "preview") run({ again: true });
    }, 150);
  }

  const restyle = () => { S.ed?.setDark(dark()); if (kind() === "part") tell("theme", { dark: dark() }); if (kind() === "mermaid" && S.ran) { S.ran = null; if (S.view === "preview") run(); } };
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", restyle);
  new MutationObserver(restyle).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  addEventListener("pagehide", () => { mem.set(null); });

  // ---------- start

  const want = /^#(?:view|page)=?-?(preview|code|changes)$/.exec(location.hash)?.[1];
  if (bare) { pv.inert = false; stage.dataset.view = "preview"; run(); }
  else {
    await serverInfo();
    await setView(want === "changes" && !version ? "code" : want || (plain() ? "code" : "preview"), { focus: false });
    if (!version) await recover().catch((e) => console.error(e));
  }

  return {
    onChange, onOther, onRuntime: (evt) => S.frame?.rt?.onEvent?.(evt), refresh, moreMenu, exportItems, commentHost: () => host, find,
    closePanels() {}, refocus() {},
    view: () => S.view,
    // Never written yet: what a new one starts with (viewer/tabs.js initMaking).
    blank: () => S.c?.text === STARTER[kind()] && !S.dirty && (S.view === "preview" || plain()),
    // The words picked, for his agent (tell-selected.js)
    selectedWords() { const p = picked(); return p ? [`the words ${wordsPicked(p.words)} on ${p.last > p.line ? `lines ${p.line} to ${p.last}` : `line ${p.line}`}`] : []; },
    flush, unsaved: () => S.dirty || !!S.saving || !!S.conflict,       // agent-live.js waits for them before it undoes anything
    history: { get canUndo() { return byStep() ? !!steps.done.length : !!S.ed?.canUndo(); }, get canRedo() { return byStep() ? !!steps.undone.length : !!S.ed?.canRedo(); }, undo: () => (byStep() ? step(true) : S.ed?.undo()), redo: () => (byStep() ? step(false) : S.ed?.redo()) },
    _state: S,
  };
}
