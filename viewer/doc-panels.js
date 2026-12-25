// OpenRender doc page: the panels beside the words, which nobody needs to read or to type: the list of comments, version
// history with a version shown and a part of it put back, and the export window. They come after the page's first look.
//
//   createPanels(C) -> {openPanel(filter), renderPanel(), openHistory(tab), loadHistory(), openExport(info), download(kind, o)}
//                      C: what viewer/doc-side.js gives it to work with

import { icon, esc, toast, menuOpen, confirmDialog, touchOnly, whenUsed } from "./ui.js";
import * as versions from "./versions.js";
import { askWords, noVersions } from "./version-name.js";
import { K } from "./keys.js";
import { pairBlocks, markWords, counted, saidOf } from "./doc-compare.js";
import { avatarColor, face, shown } from "./threads.js";
import { parseDoc, readText, hashText, blockKey, TEXT_TYPES } from "./doc-md.js";
import { isArt } from "./doc-art.js";
import { FILES } from "./file-parts.js";
import { fetchExport } from "./doc-send.js";
import { locateSpan, diffBlocks, sgParts, lcs, lostLine } from "./doc-edits.js";

export function createPanels(C) {
  const { ctx, S, E, id, base, req, own, enc, closePanel, renderMargin, activate, openCard, decideAll, who, quoted, blank, paperOf, places } = C;
  const { threads } = ctx;

  // ---------- the comments panel

  function openPanel(filter = "open") {
    ctx.onPanel("comments");
    closePanel();
    const p = document.createElement("aside");
    p.className = "doc-panel";
    p.setAttribute("aria-label", "Comments");
    S.panel = { el: p, kind: "comments", filter, from: document.activeElement };
    show(p);
    document.body.classList.add("doc-panel-open");
    renderPanel();
    renderMargin();
    ctx.onPanelNow?.();
  }
  function show(p) {
    p.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menuOpen()) { e.preventDefault(); p.querySelector(".dp-close").click(); } });
    document.body.append(p);
  }
  // Drawn again whole: the focus goes back to the button or the row at the same place.
  function keepFocus(p) {
    const all = () => [...p.querySelectorAll("button, a, .dp-item")], k = p.contains(document.activeElement) ? all().indexOf(document.activeElement) : -1;
    return () => { if (k >= 0) (all()[k] || all()[0])?.focus({ preventScroll: true }); };
  }
  // A phone's list covers the doc, so it steps aside for what is picked in it.
  const aside = () => { if (innerWidth <= 640) closePanel(); };
  function renderPanel() {
    if (!S.panel || S.panel.kind !== "comments") return;
    const p = S.panel.el;
    // Drawn again on every change (a reply, a moved comment): the list keeps its scroll and the item in focus.
    const keepTop = p.querySelector(".dp-list")?.scrollTop || 0;
    const refocus = keepFocus(p), focusId = p.contains(document.activeElement) ? document.activeElement.closest?.(".dp-item")?.dataset.tid : null;
    const all = threads.comments().filter((t) => typeof t.anchor?.quote === "string");
    const list = all.filter((t) => (S.panel.filter === "resolved" ? t.resolved : S.panel.filter === "all" ? true : !t.resolved));
    const sgs = S.panel.filter === "resolved" ? [] : S.items.filter((s) => !s.id.startsWith("tmp-") || s.refused);
    // The suggestions waiting are open too, and listed under Open and All: counted there.
    const waiting = S.items.filter((s) => !s.id.startsWith("tmp-") || s.refused).length;
    const counts = { open: all.filter((t) => !t.resolved).length + waiting, resolved: all.filter((t) => t.resolved).length, all: all.length + waiting };
    const tabs = ctx.tabs();
    const tabName = (tid) => tabs.find((x) => x.id === tid)?.title || "A deleted tab";
    p.innerHTML = `<div class="dp-head"><span class="title">${icon("comment", 16)}Comments</span><span class="grow"></span>
        <button type="button" class="icon-btn dp-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="dp-tabs" role="tablist">${["open", "resolved", "all"].map((f) => `<button type="button" role="tab" data-f="${f}" aria-selected="${S.panel.filter === f}">${f[0].toUpperCase() + f.slice(1)}${counts[f] ? ` <span class="dp-count">${counts[f]}</span>` : ""}</button>`).join("")}</div>
      <div class="dp-list">${list.length || sgs.length ? "" : `<p class="dp-empty">${S.panel.filter === "resolved" ? "No resolved comments." : counts.resolved ? "No open comments. Resolved ones are under Resolved." : touchOnly() ? "No comments yet. Tap in a paragraph, then the comment button." : "No comments yet. Select words and press the comment button to start one."}</p>`}</div>`;
    const box = p.querySelector(".dp-list");
    // Two or more suggestions on this tab: accept or reject them all from here.
    const here = sgs.filter((x) => x.tab === ctx.tab() && !x.refused);
    if (here.length > 1 && !ctx.readOnly?.()) {
      const bar = document.createElement("div");
      bar.className = "dp-bulk";
      bar.innerHTML = `<span>${here.length} suggestions on this tab</span><span class="grow"></span><button type="button" class="btn dp-acc">Accept all</button><button type="button" class="btn dp-rej">Reject all</button>`;
      bar.querySelector(".dp-acc").addEventListener("click", () => decideAll("accept"));
      bar.querySelector(".dp-rej").addEventListener("click", async () => { if (await confirmDialog({ title: `Reject all ${here.length} suggestions?`, body: "Their words go; the doc stays as it is.", confirm: "Reject all", danger: true })) decideAll("reject"); });
      box.before(bar);
    }
    const gone = (t) => t.anchor.tab === ctx.tab() && !places().some((x) => x.kind === "thread" && x.id === t.id && x.bid);
    for (const t of list) {
      const it = document.createElement("div");
      it.setAttribute("role", "button");
      it.tabIndex = 0;
      it.className = "dp-item" + (t.resolved ? " resolved" : "");
      it.dataset.tid = t.id;
      const m = t.messages[0];
      const where = t.resolved ? "" : gone(t) ? `<div class="dp-gone">Its words are no longer in the doc</div>` : "";
      it.innerHTML = `<div class="dp-where">${esc(tabName(t.anchor.tab))} · ${esc(quoted(t.anchor.quote.slice(0, 60)))}${t.resolved ? ` · <span class="dp-state">Resolved</span>` : ""}</div>
        <div class="mc-head">${who(m?.author, m?.at)}${t.resolved ? `<span class="grow"></span><button type="button" class="dp-reopen">Reopen</button>` : ""}</div>
        <div class="mc-text">${esc((m?.text || "").slice(0, 200))}</div>${where}${t.messages.length > 1 ? `<div class="dp-n">${t.messages.length - 1} repl${t.messages.length === 2 ? "y" : "ies"}</div>` : ""}`;
      const reopen = async () => {
        try {
          await threads.resolve(t.id, false);
          if (t.anchor.tab !== ctx.tab()) await ctx.goTab(t.anchor.tab);
          activate("thread", t.id, true);
          renderPanel();
          toast("Comment reopened");
        } catch (er) { toast(er.message, { error: true }); }
      };
      const open = async (e) => {
        if (e.target.closest(".dp-reopen")) { reopen(); return; }
        if (t.anchor.tab !== ctx.tab()) await ctx.goTab(t.anchor.tab);
        if (t.resolved) {
          // A resolved comment's words, if they are still there, are selected so they can be seen.
          const at = locateSpan(E.blocks, t.anchor);
          if (at) aside();
          if (at) E.selectText(at.bi, at.start, at.end, at.bi2);
          else toast("Its words are no longer in the doc");
          return;
        }
        aside();
        if (e.type === "keydown") openCard("thread", t.id, true); else activate("thread", t.id, true);
      };
      it.addEventListener("click", open);
      it.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === it) { e.preventDefault(); open(e); } });
      box.append(it);
    }
    for (const s of sgs) {
      const it = document.createElement("button");
      it.type = "button";
      it.className = "dp-item sgi";
      const sgGone = s.tab === ctx.tab() && !places().some((x) => x.kind === "sg" && x.id === s.id && (x.bid || x.ghost));
      it.innerHTML = `<div class="dp-where">${esc(tabName(s.tab))} · suggestion</div><div class="mc-head">${who(s.author, s.at)}</div>
        <div class="mc-text">${esc(sgParts(s).map(([k, v]) => (v.trim() ? `${k} “${v.trim().replace(/\s*\n\s*/g, " ")}”` : `${k} ${blank(v)}`)).join(" · "))}</div>${lostLine(s) != null ? `<div class="dp-gone">Which line it is for can't be told any more</div>` : sgGone ? `<div class="dp-gone">Its words are no longer in the doc</div>` : ""}`;
      it.addEventListener("click", async (e) => { if (s.tab !== ctx.tab()) await ctx.goTab(s.tab); aside(); (e.detail ? activate : openCard)("sg", s.id, true); });      // (detail 0: pressed with a key)
      box.append(it);
    }
    p.querySelector(".dp-close").addEventListener("click", closePanel);
    for (const b of p.querySelectorAll("[data-f]")) b.addEventListener("click", () => { S.panel.filter = b.dataset.f; renderPanel(); });
    refocus();
    if (S.panel.shown === S.panel.filter) {
      box.scrollTop = keepTop;
      if (focusId) box.querySelector(`.dp-item[data-tid="${CSS.escape(focusId)}"]`)?.focus({ preventScroll: true });
    }
    S.panel.shown = S.panel.filter;
  }

  // ---------- version history

  async function openHistory(tabName = "history") {
    ctx.onPanel("history");
    closePanel();
    const p = document.createElement("aside");
    p.className = "doc-panel history";
    p.setAttribute("aria-label", "Version history");
    const from = document.activeElement;
    let byKeys = false;
    try { byKeys = !!from?.matches?.(":focus-visible") && from !== document.body; } catch {}
    S.panel = { el: p, kind: "history", tab: tabName, versions: [], files: [], open: null, from };
    show(p);
    document.body.classList.add("doc-panel-open");
    ctx.onPanelNow?.();
    await loadHistory();
    // Opened from the keyboard (the title menu, Enter): the focus goes into the panel, to its tab, so Tab and the arrows
    // go through the versions from there, not along the top bar into the doc's words.
    if (byKeys && S.panel?.el === p && !p.contains(document.activeElement)) p.querySelector('[role="tab"][aria-selected="true"]')?.focus();
  }
  async function loadHistory() {
    if (!S.panel || S.panel.kind !== "history") return;
    const p = S.panel;
    p.missed = false;
    try {
      const [v, f] = await Promise.all([req("GET", `${base}/versions`), req("GET", `${base}/assets`)]);
      p.versions = v;
      p.files = f;
    } catch (er) { p.missed = true; toast(er.message, { error: true }); }
    renderHistory();
  }
  const day = (iso) => {
    const d = new Date(iso), n = new Date();
    const t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    if (d.toDateString() === n.toDateString()) return `Today at ${t}`;
    const y = new Date(n); y.setDate(n.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return `Yesterday at ${t}`;
    return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() !== n.getFullYear() ? { year: "numeric" } : {}) })} at ${t}`;
  };
  // A version as a person names it: its name, else when it was; the current one says so.
  const verLabel = (v) => (v.current ? (v.name ? `Now (“${v.name}”)` : "Now") : v.name ? `“${v.name}”` : day(v.at));

  // A name for a version ("handed in"), asked for; "" takes it off.
  async function nameVersion(v) {
    const name = await askWords(v);
    if (name == null || name.trim() === (v.name || "")) return null;
    try {
      const r = await req("PATCH", `${base}/versions/${enc(v.id)}`, { name: name.trim() });
      if (r.name) v.name = r.name; else delete v.name;
      toast(r.name ? `Named “${r.name}”` : "Name taken off");
      renderHistory();
      return v;
    } catch (er) { toast(er.message, { error: true }); return null; }
  }

  function renderHistory() {
    const P = S.panel;
    if (!P || P.kind !== "history") return;
    const p = P.el, refocus = keepFocus(p);
    p.innerHTML = `<div class="dp-head"><span class="title">Version history</span><span class="grow"></span><button type="button" class="icon-btn dp-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="dp-tabs" role="tablist"><button type="button" role="tab" data-h="history" aria-selected="${P.tab === "history"}">History</button><button type="button" role="tab" data-h="files" aria-selected="${P.tab === "files"}">Files</button></div>
      ${P.tab === "history" && P.versions.length && ctx.canName?.() ? `<div class="dp-sub"><button type="button" class="link-btn ver-name-now">${P.versions[0].name ? `Rename the current version` : `Name the current version`}</button></div>` : ""}
      <div class="dp-list"></div>`;
    const box = p.querySelector(".dp-list");
    p.querySelector(".ver-name-now")?.addEventListener("click", () => nameVersion(P.versions[0]));
    if (P.tab === "history") {
      if (!P.versions.length) box.innerHTML = noVersions(P.missed, "Versions show up here as the doc is edited.");
      for (const v of P.versions) {
        const it = document.createElement("button");
        it.type = "button";
        it.className = "dp-item ver" + (P.open === v.id ? " on" : "");
        it.innerHTML = `${v.name ? `<div class="ver-name">${esc(v.name)}</div>` : ""}<div class="ver-when">${esc(day(v.at))}${v.current ? '<span class="cur">Current</span>' : ""}</div>
          <div class="mc-head"><span class="avatar" aria-hidden="true" style="background:${avatarColor(v.author)}">${face(v.author)}</span><span class="name">${esc((v.authors?.length ? v.authors : v.author ? [v.author] : []).map(shown).map((a) => (a.name || "") + (a.kind === "agent" ? " (agent)" : "")).join(", "))}</span></div>
          ${v.restoredFrom ? `<div class="dp-n">Restored an earlier version</div>` : v.undoOf ? `<div class="dp-n">${v.undid ? `Undid ${esc(v.undid)}'s change` : `Put back ${esc(v.putBack)}'s change`}</div>` : v.changes ? `<div class="dp-n ver-what">${esc(v.changes)}</div>` : ""}`;
        it.addEventListener("click", () => showVersion(v));
        box.append(it);
      }
    } else {
      if (!P.files.length) box.innerHTML = `<p class="dp-empty">Pictures, videos and other files in this doc show up here.</p>`;
      for (const f of P.files) {
        const it = document.createElement("a");
        it.className = "dp-item file";
        it.href = `/a/${enc(id)}/files/${f.path.split("/").map(enc).join("/")}`;
        it.target = "_blank";
        it.innerHTML = `${f.video ? `<span class="fthumb">${icon("video", 18)}</span>` : `<img class="fthumb" src="${esc(it.href)}" alt="" loading="lazy">`}<span class="fname">${esc(f.path.slice(7))}</span><span class="dp-n">${(f.size / 1024).toFixed(f.size < 10240 ? 1 : 0)} KB</span>`;
        box.append(it);
      }
    }
    p.querySelector(".dp-close").addEventListener("click", () => { ctx.closeVersion(); closePanel(); });
    for (const b of p.querySelectorAll("[data-h]")) b.addEventListener("click", () => { P.tab = b.dataset.h; renderHistory(); });
    refocus();
  }

  // A version, marked against the one before it, or against any other (against: its id): always from the older of the
  // two to the newer, the newer's words shown, with what came marked and what went struck through.
  async function showVersion(v, against = null) {
    const P = S.panel;
    against ??= versions.startWith(P.versions, v);
    if (v.current && !against) { P.open = null; ctx.closeVersion(); renderHistory(); return; }
    try {
      const data = await req("GET", `${base}/versions/${enc(v.id)}`);
      const other = against === "now" ? P.versions.find((x) => x.current && x.id !== v.id) : against ? P.versions.find((x) => x.id === against) : null;
      const odata = other ? await req("GET", `${base}/versions/${enc(other.id)}`) : null;
      P.open = v.id;
      renderHistory();
      // P.versions is newest first (by id: the list may have been read again since v was picked from it).
      const at = (x) => P.versions.findIndex((y) => y.id === x.id);
      const vNewer = !other || at(v) < at(other);
      const newer = vNewer ? data : odata, older = other ? (vNewer ? odata : data) : data.previous;
      const tab = newer.tabs.find((t) => t.id === ctx.tab()) || newer.tabs.find((t) => t.id === data.tabs[0]?.id) || newer.tabs[0];
      const now = parseDoc(newer.md[tab.id] || "");
      const before = parseDoc(older?.md?.[tab.id] ?? "");
      const textOf = (b) => (Array.isArray(b.inl) && TEXT_TYPES.includes(b.type) && !isArt(b) ? readText(b.inl) : null);
      const ops = older ? pairBlocks(diffBlocks(before, now), textOf) : now.map((b) => ({ op: "same", block: b }));
      const blocks = ops.map((o) => o.block);
      const cls = new Map(ops.map((o) => [o.block, o.op === "add" ? "v-add" : o.op === "del" ? "v-del" : o.op === "chg" ? "v-chg" : ""]));
      const n = counted(ops);
      // A picture that was replaced or deleted since shows as it was then.
      let html = E.renderStatic(blocks, (b) => cls.get(b) || "");
      // (A picture written over since the page opened has ?v= on its address: doc.js.)
      const shownId = vNewer ? v.id : other.id;
      for (const rel of Object.keys(newer.pictures || {})) {
        const at = `/a/${enc(id)}/files/${rel.split("/").map(enc).join("/")}`.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        html = html.replace(new RegExp(`"${at}(?:\\?v=\\d+)?"`, "g"), `"${base}/versions/${enc(shownId)}/picture?path=${enc(rel)}"`);
      }
      // The changed paragraphs once, their words marked; one whose drawn words aren't its text shows twice, as before.
      const box = document.createElement("div");
      box.innerHTML = html;
      const els = [...box.children];
      // A part not in today's doc as it is shown (a paragraph, a list, a table, a picture): Put back, there.
      const today = tab.id === ctx.tab() && ctx.canName?.() !== false ? new Set(E.blocks.map(blockKey)) : null;
      const putBtn = (el, b, k, was) => { if (!today || today.has(blockKey(b)) || b.type === "pending" || b.type === "toc") return false; el.insertAdjacentHTML("beforeend", `<button type="button" class="vb-put" data-vk="${k}"${was ? ' data-was="1"' : ""} title="Put this back in today's doc, where it was">Put back</button>`); return true; };
      if (els.length === blocks.length) {
        ops.forEach((o, k) => {
          const put = putBtn(els[k], o.block, k, false);
          if (o.op !== "chg") return;
          if (markWords(els[k], o.words)) {
            // Compared with a later one (the first version opens against now): its words are the ones marked out, and they go back.
            if (!vNewer && !put) putBtn(els[k], o.was, k, true);
          } else {
            const was = document.createElement("div");
            was.innerHTML = E.renderStatic([o.was], () => "v-del");
            els[k].classList.replace("v-chg", "v-add");
            for (const el of was.children) putBtn(el, o.was, k, true);
            els[k].before(...was.children);
          }
        });
        html = box.innerHTML;
      }
      const from = other ? (vNewer ? other : v) : null, to = other ? (vNewer ? v : other) : v;
      const summary = !older ? "The first version" : other ? `From ${verLabel(from)} to ${verLabel(to)}: ${saidOf(n).toLowerCase()}` : `${saidOf(n)} since the version before`;
      ctx.openVersion({
        v, tab, html, summary, label: verLabel(v), parts: versions,
        // (from this version's own lines where the part is one of them: shown against a later one, today's lines stand between)
        putBack: (k, was) => { const b = was ? ops[k].was : blocks[k], mine = vNewer ? now : before; putBack(mine.includes(b) ? mine : blocks, b); },
        compare: { value: against || "", list: P.versions, labelOf: verLabel, pick: (to) => showVersion(v, to) },
        name: !ctx.canName?.() ? null : async () => { const r = await nameVersion(v); if (r) showVersion(v, against); },
        restore: v.current ? null : async () => {
          try { await ctx.flush?.(); await own(async (made) => { await req("POST", `${base}/versions/${enc(v.id)}/restore`, {}); made(hashText(data.md[ctx.tab()] ?? "")); }); P.open = null; ctx.closeVersion(); toast("Restored. The text before is kept as a version too."); loadHistory(); }
          catch (er) { toast(er.message, { error: true }); }
        },
      });
    } catch (er) { toast(er.message, { error: true }); }
  }

  // ---------- a part of an older version, put back

  const LIST = ["bullet", "number", "check"];
  const copyOf = (b) => { const c = structuredClone(b); delete c.id; return c; };
  const kindSaid = (list) => (list.length > 1 && LIST.includes(list[0].type) ? "The list" : list[0].type === "table" ? "The table" : list[0].type === "image" ? "The picture" : isArt(list[0]) ? `The ${list[0].type}` : LIST.includes(list[0].type) ? "The line" : /^h[1-6]$/.test(list[0].type) ? "The heading" : "The paragraph");
  // Where block b of an older version (shown as the blocks V) goes in today's doc: over the line it became since, else
  // after the line that came before it then (at the top when none did). A list item brings its whole list, the items
  // not in today's doc. {list, at} or {list, over}; null when it is there already.
  function putBackPlan(V, b) {
    const T = E.blocks, keys = new Set(T.map(blockKey));
    let k = V.indexOf(b), from = k, to = k;
    if (k < 0) { V = [b]; k = from = to = 0; }
    if (LIST.includes(b.type)) { while (from > 0 && LIST.includes(V[from - 1].type)) from--; while (to < V.length - 1 && LIST.includes(V[to + 1].type)) to++; }
    const part = V.slice(from, to + 1).filter((x) => !keys.has(blockKey(x)));
    if (!part.length) return null;
    const textOf = (x) => (Array.isArray(x.inl) && TEXT_TYPES.includes(x.type) && !isArt(x) ? readText(x.inl) : null);
    // Each block of the version that is in today's doc, the same or changed since: where it is today.
    const vt = new Map(lcs(V.map(blockKey), T.map(blockKey)));
    for (const o of pairBlocks(diffBlocks(V, T), textOf)) if (o.op === "chg") vt.set(V.indexOf(o.was), T.indexOf(o.block));
    if (part.length === 1 && vt.has(V.indexOf(part[0]))) return { list: [copyOf(part[0])], over: T[vt.get(V.indexOf(part[0]))].id };
    // After the nearest line before it that is still there; past the new lines that stand where the lines between were.
    const start = V.indexOf(part[0]);
    let vi = start - 1;
    while (vi >= 0 && !vt.has(vi)) vi--;
    const ti = vi >= 0 ? vt.get(vi) : -1, mapped = new Set(vt.values());
    let fresh = 0;
    while (ti + 1 + fresh < T.length && !mapped.has(ti + 1 + fresh)) fresh++;
    return { list: part.map(copyOf), at: ti + 1 + Math.min(start - 1 - vi, fresh) };
  }
  // Put back: today's doc again, the part in it, one Undo (⌘Z, or on the line).
  function putBack(V, b) {
    const plan = putBackPlan(V, b);
    if (!plan) { toast("That is in today's doc already"); return; }
    S.panel.open = null;
    ctx.closeVersion();
    renderHistory();
    if (E.readOnly) { toast("Viewing. Choose Edit to put it back"); return; }
    if (E.held("put it back")) return;
    const first = E.putBlocks(plan.list, plan);
    if (!first) { toast("Couldn't put it back: the doc changed. Look at the version again"); return; }
    const el = E.els.get(first);
    el?.scrollIntoView({ block: "center" });
    el?.classList.add("flash"); setTimeout(() => el?.classList.remove("flash"), 1200);
    const back = E.undoOnly();
    toast(`${kindSaid(plan.list)} is back where it was`, { action: { label: "Undo", onClick: () => { if (!back()) toast(`Couldn't undo that: something changed since. ${K("⌘Z")} takes back one step at a time`); } } });
  }

  // ---------- export

  // The file made and downloaded: this tab (all: every tab) on this paper. True once it is saved.
  async function download(f, { all = false, paper = paperOf() } = {}) {
    await ctx.flush?.();
    const busy = toast(f === "pdf" ? "Making the PDF…" : "Exporting…", { ms: 60000 });
    try {
      const [res, { tellLeft }] = await Promise.all([fetchExport(base, f, all ? null : ctx.tab(), { paper }), whenUsed(FILES())]);
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || res.statusText);
      const cd = res.headers.get("content-disposition") || "";
      const m = /filename\*=UTF-8''([^;]+)/i.exec(cd);
      const name = m ? decodeURIComponent(m[1]) : `document.${f}`;
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      busy.remove();
      if (!tellLeft(res, "What isn't in the file", "Everything else is in the file. These parts are missing or different:")) toast(`Exported ${name}`);
      return true;
    } catch (er) { busy.remove(); toast(`Couldn't export it: ${er.message}`, { error: true }); return false; }
  }
  async function openExport(info) {
    const d = document.createElement("dialog");
    d.className = "oa-dialog doc-export";
    d.setAttribute("aria-labelledby", "dx-title");
    const row = (f, label, badge, ok = true, note = "") => `<button type="button" class="dx-row" data-f="${f}" ${ok ? "" : "disabled"}><span class="dx-ic dx-${f}">${badge}</span><span class="dx-label">${label}${note ? `<span class="dx-note">${esc(note)}</span>` : ""}</span>${icon("download", 16)}</button>`;
    d.innerHTML = `<div class="dx-head"><h2 id="dx-title">Export</h2><button type="button" class="icon-btn dx-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="dx-sec">Export as</div>
      ${row("docx", "Word", "W")}
      ${row("pdf", "PDF", "PDF", !!info.export, info.export ? "" : "PDF needs Chrome or Chromium where OpenRender runs")}
      ${row("md", "Markdown", "M↓")}
      ${row("html", "HTML", "&lt;/&gt;")}
      ${row("txt", "Plain text", "Aa")}
      <div class="dx-paper" role="radiogroup" aria-label="Paper for Word and PDF"><span>Paper for Word and PDF</span>${["a4", "letter"].map((k) => `<label><input type="radio" name="dx-paper" value="${k}"${k === paperOf() ? " checked" : ""}> ${k === "a4" ? "A4" : "Letter"}</label>`).join("")}</div>
      <p class="dx-foot">${ctx.tabs().length > 1 ? `Exports “${esc(ctx.tabTitle())}”. <button type="button" class="link-btn dx-all">Export every tab</button>` : ""}</p>`;
    document.body.append(d);
    for (const r of d.querySelectorAll('input[name="dx-paper"]')) r.addEventListener("change", () => { try { localStorage.setItem("openrender.paper", r.value); } catch {} });
    let all = false;
    d.querySelector(".dx-close").addEventListener("click", () => d.close());
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    d.addEventListener("close", () => d.remove());
    d.querySelector(".dx-all")?.addEventListener("click", (e) => { all = !all; e.target.textContent = all ? "Export only this tab" : "Export every tab"; d.querySelector(".dx-foot").firstChild.textContent = all ? "Exports every tab. " : `Exports “${ctx.tabTitle()}”. `; });
    for (const b of d.querySelectorAll(".dx-row")) {
      b.addEventListener("click", async () => {
        if (await download(b.dataset.f, { all, paper: d.querySelector('input[name="dx-paper"]:checked')?.value || paperOf() })) d.close();
      });
    }
    d.showModal();
    d.querySelector(".dx-row:not([disabled])")?.focus();
  }

  return { openPanel, renderPanel, openHistory, loadHistory, openExport, download };
}
