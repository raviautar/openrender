// OpenRender comments on the canvas: the comment tool (the bubble in the page bar, or C), pins, the composer,
// a thread's popover, and the All comments panel. Threads come from threads.js; the canvas they sit on is the
// host's (design.js for a design, whiteboard.js for a whiteboard).
//
// host: {
//   stage, readOnly, kind: "design" | "whiteboard",
//   toWorld(clientX, clientY) -> {x, y}      canvas pixels
//   toScreen(x, y) -> {x, y}                 pixels from the stage's top left
//   z() -> zoom, pageId() -> the page shown (null on a whiteboard), pages() -> [{id, name}], go(pageId)
//   centerOn(x, y, z?), board(file) -> {x, y, w, h, title, page} | null, note(id) -> {x, y, box, kind, text, page} | null
//   item(id) -> {x, y, box, kind, text, page} | null        a whiteboard's item
//   hit({x, y}) -> {board} | {note} | {item} | null, onView(fn), onRender(fn), focusOpen() -> bool
// }

import { icon, esc, toast, openMenu } from "./ui.js";
import { statusOf, hasUnsent, avatarColor, initial, shortTime } from "./threads.js";
import { singleKeys } from "./keys.js";

const PIN = 28;

export function initComments(host, threads, { onPanel = () => {} } = {}) {
  const stage = host.stage;
  const layer = document.createElement("div");
  layer.id = "pins";
  document.body.append(layer);
  const pins = new Map();        // thread id -> pin element
  const C = {
    on: false, draft: null, open: null, pop: null, panel: null, filter: "open", hover: null, forced: null,
  };
  const btn = document.querySelector("#comments-btn"), more = document.querySelector("#comments-more");

  // ---------- where a thread sits

  function anchorTarget(t) {
    const a = t.anchor || {};
    if (a.board) return { kind: "board", it: host.board(a.board) };
    if (a.note) return { kind: "note", it: host.note(a.note) };
    if (a.item) return { kind: "item", it: host.item?.(a.item) ?? null };
    return { kind: "canvas", it: null };
  }

  function pointOf(t) {
    const a = t.anchor || { x: 0, y: 0 };
    const { kind, it } = anchorTarget(t);
    if (it) return { x: it.x + a.x, y: it.y + a.y };
    if (kind !== "canvas") return a.cx != null ? { x: a.cx, y: a.cy } : null;
    return { x: a.x, y: a.y };
  }

  const pageOfThread = (t) => anchorTarget(t).it?.page ?? t.page ?? null;

  function anchorLabel(t) {
    const a = t.anchor || {};
    if (a.board) return (host.board(a.board)?.title || a.board.replace(/\.dc\.html$/, "")) + (a.element ? ` · ${a.element}` : "");
    if (a.note) {
      const n = host.note(a.note);
      if (!n) return "Note";
      if (n.kind === "sticky") return n.text ? `Sticky “${n.text.split("\n")[0].slice(0, 24)}”` : "Sticky";
      if (n.kind === "title1") return n.text ? `“${n.text.slice(0, 24)}”` : "Text";
      return { rect: "Rectangle", oval: "Ellipse", arrow: "Arrow", line: "Line", pen: "Drawing" }[n.kind] || "Note";
    }
    if (a.item) {
      const it = host.item?.(a.item);
      if (!it) return "Item";
      const kind = { sticky: "Sticky", text: "Text", shape: "Shape", section: "Section", connector: "Arrow", stroke: "Drawing", sticker: "Sticker", image: "Picture" }[it.kind] || "Item";
      return it.text ? `${kind} “${it.text.split("\n")[0].slice(0, 24)}”` : kind;
    }
    return host.kind === "whiteboard" ? "Whiteboard" : host.kind === "slides" ? "Slide" : "Canvas";
  }

  // ---------- pins

  function renderPins() {
    const cur = host.pageId();
    const want = new Set();
    for (const t of threads.comments()) {
      if (t.resolved && C.open !== t.id && C.forced !== t.id) continue;
      if (pageOfThread(t) !== cur || !pointOf(t)) continue;
      want.add(t.id);
      let el = pins.get(t.id);
      if (!el) {
        el = document.createElement("button");
        el.type = "button";
        el.className = "pin";
        el.dataset.thread = t.id;
        el.addEventListener("click", (e) => { e.stopPropagation(); if (C.open === t.id) closePop(); else openThread(t.id); });
        layer.append(el);
        pins.set(t.id, el);
      }
      const first = t.messages[0];
      const agentSpoke = t.messages.some((m) => m.author?.kind === "agent");
      const st = statusOf(t);
      const sig = [first?.author?.name, agentSpoke, st, C.open === t.id].join("|");
      if (el.dataset.sig !== sig) {
        el.dataset.sig = sig;
        el.style.setProperty("--pin", avatarColor(first?.author));
        el.innerHTML = `<span class="pin-face">${esc(initial(first?.author))}</span>${agentSpoke ? `<span class="pin-agent" title="The agent replied">${icon("sparkle", 10)}</span>` : ""}`;
        el.classList.toggle("open", C.open === t.id);
        el.classList.toggle("resolved", !!t.resolved);
        el.classList.toggle("waiting", st === "sent");
        el.setAttribute("aria-label", `Comment by ${first?.author?.name || "someone"}: ${(first?.text || "").slice(0, 80)}`);
      }
    }
    for (const [tid, el] of pins) if (!want.has(tid)) { el.remove(); pins.delete(tid); }
    place();
  }

  function place() {
    for (const [tid, el] of pins) {
      const t = threads.thread(tid);
      const p = t && pointOf(t);
      if (!p) continue;
      const s = host.toScreen(p.x, p.y);
      el.style.transform = `translate(${Math.round(s.x)}px, ${Math.round(s.y - PIN)}px)`;
    }
    if (C.draft) {
      const p = draftPoint();
      const s = host.toScreen(p.x, p.y);
      C.draft.pin.style.transform = `translate(${Math.round(s.x)}px, ${Math.round(s.y - PIN)}px)`;
      placeCard(C.draft.card, s);
    }
    if (C.pop) {
      const t = threads.thread(C.pop.tid);
      const p = t && pointOf(t);
      if (p) placeCard(C.pop.card, host.toScreen(p.x, p.y));
    }
    if (C.hover) placeHover();
  }

  // A card to the right of its pin, kept inside the stage.
  function placeCard(card, s) {
    const W = layer.clientWidth, H = layer.clientHeight;
    const w = card.offsetWidth, h = card.offsetHeight;
    let x = s.x + PIN + 10, y = s.y - PIN - 6;
    if (x + w > W - 8) x = Math.max(8, s.x - w - 10);
    y = Math.max(8, Math.min(y, H - h - 8));
    card.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  // ---------- the comment tool

  function setMode(on) {
    if (on && host.focusOpen()) return;
    C.on = on;
    stage.classList.toggle("commenting", on);
    btn?.setAttribute("aria-pressed", String(on));
    if (!on) { setHover(null); if (C.draft && !C.draft.ta.value.trim()) cancelDraft(); }
  }

  function hitAt(e) {
    const w = host.toWorld(e.clientX, e.clientY);
    return { w, hit: host.hit(w) };
  }

  function setHover(hit) {
    C.hover = hit;
    let el = layer.querySelector(".c-hover");
    if (!hit) { el?.remove(); return; }
    if (!el) { el = document.createElement("div"); el.className = "c-hover"; layer.prepend(el); }
    placeHover();
  }
  function placeHover() {
    const el = layer.querySelector(".c-hover");
    const h = C.hover;
    const box = h?.board ? host.board(h.board) : h?.note ? host.note(h.note)?.box : h?.item ? host.item?.(h.item)?.box : null;
    if (!el || !box) { el?.remove(); return; }
    const a = host.toScreen(box.x, box.y), z = host.z();
    Object.assign(el.style, { left: a.x + "px", top: a.y + "px", width: box.w * z + "px", height: box.h * z + "px" });
  }

  stage.addEventListener("pointerdown", (e) => {
    if (!C.on || e.button !== 0 || stage.classList.contains("space")) return;
    if (e.target.closest("#float-bar, .menu, .pop")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (C.draft && C.draft.ta.value.trim()) { C.draft.ta.focus(); return; }
    closePop();
    const { w, hit } = hitAt(e);
    startDraft(w, hit);
  }, true);
  for (const type of ["dblclick", "contextmenu"]) {
    stage.addEventListener(type, (e) => { if (C.on) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  }
  stage.addEventListener("pointermove", (e) => {
    if (!C.on || e.buttons) return;
    const { hit } = hitAt(e);
    const keyOf = (h) => (h ? (h.board ? "b:" + h.board : h.item ? "i:" + h.item : "n:" + h.note) : null);
    const key = keyOf(hit), was = keyOf(C.hover);
    if (key !== was) setHover(hit);
  });
  stage.addEventListener("pointerleave", () => setHover(null));

  // A new comment's spot: on a board or a note (it moves with them), else on the canvas.
  function anchorFor(w, hit) {
    if (hit?.board) {
      const b = host.board(hit.board);
      return { anchor: { board: hit.board, x: w.x - b.x, y: w.y - b.y, cx: w.x, cy: w.y, ...(hit.element ? { element: hit.element } : {}) }, page: b.page ?? host.pageId() };
    }
    if (hit?.note) {
      const n = host.note(hit.note);
      return { anchor: { note: hit.note, x: w.x - n.x, y: w.y - n.y, cx: w.x, cy: w.y }, page: n.page ?? host.pageId() };
    }
    if (hit?.item) {
      const it = host.item?.(hit.item);
      if (it) return { anchor: { item: hit.item, x: w.x - it.x, y: w.y - it.y, cx: w.x, cy: w.y }, page: it.page ?? host.pageId() };
    }
    return { anchor: { x: w.x, y: w.y }, page: host.pageId() };
  }

  function draftPoint() {
    const d = C.draft;
    return pointOf({ anchor: d.anchor }) || { x: d.anchor.cx ?? d.anchor.x, y: d.anchor.cy ?? d.anchor.y };
  }

  function startDraft(w, hit) {
    cancelDraft();
    const { anchor, page } = anchorFor(w, hit);
    const pin = document.createElement("div");
    pin.className = "pin draft";
    pin.style.setProperty("--pin", avatarColor(threads.state.user));
    pin.innerHTML = `<span class="pin-face">${esc(initial(threads.state.user))}</span>`;
    const card = document.createElement("div");
    card.className = "c-card c-composer";
    const box = composer({
      placeholder: "Add a comment",
      onPost: async (text, check, sendAll) => {
        const t = await threads.create({ text, anchor, page, queued: check });
        if (sendAll) await sendQueued();
        cancelDraft();
        return t;
      },
      onCancel: cancelDraft,
    });
    card.append(box.el);
    layer.append(pin, card);
    C.draft = { anchor, page, pin, card, ta: box.ta, box };
    place();
    box.ta.focus({ preventScroll: true });
    // On a slide, the element at the point, in words, for the agent (slides.js).
    if (anchor.board && !anchor.element && host.describeAt) {
      host.describeAt(anchor.board, anchor.x, anchor.y).then((el) => { if (el) anchor.element = el; }).catch(() => {});
    }
  }

  function cancelDraft() {
    if (!C.draft) return;
    C.draft.pin.remove();
    C.draft.card.remove();
    C.draft = null;
  }

  // A comment on a note or an item, from the bar above it.
  function commentOn(key) {
    const [type, name] = [key.slice(0, 1), key.slice(2)];
    if (type === "i") {
      const it = host.item?.(name);
      if (it) startDraft({ x: it.box.x + it.box.w - 6, y: it.box.y + 6 }, { item: name });
    } else if (type === "b") {
      const b = host.board(name);
      if (b) startDraft({ x: b.x + b.w - 12, y: b.y + 12 }, { board: name });
    } else {
      const n = host.note(name);
      if (n) startDraft({ x: n.box.x + n.box.w - 6, y: n.box.y + 6 }, { note: name });
    }
  }

  // ---------- the composer: a text box, "Queue for agent", and a send arrow
  //
  // With nothing queued, ticking "Queue for agent" queues the comment. With N queued, the box reads
  // "Send N+1 to agent": ticked, the comment goes out together with the queued ones. Its ▾ switches between
  // the two and can send the queued ones at once.

  // A reply's thread (tid) counts once, queued or not: the box sends distinct threads.
  function composer({ placeholder, onPost, onCancel, reply = false, tid = null }) {
    const el = document.createElement("div");
    el.className = "c-compose" + (reply ? " reply" : "");
    el.innerHTML = `<textarea rows="1" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}"></textarea>
      <div class="c-row"><label class="c-check"><input type="checkbox"><span class="lbl"></span></label>
      <button type="button" class="icon-btn c-caret" aria-label="More ways to send" aria-haspopup="menu" hidden>${icon("down", 14)}</button>
      <span class="grow"></span>
      <button type="button" class="c-send" aria-label="Post" disabled>${icon("send", 15)}</button></div>`;
    const ta = el.querySelector("textarea"), cb = el.querySelector("input"), send = el.querySelector(".c-send"), caret = el.querySelector(".c-caret");
    let mode = "send";           // with comments queued: "send" them all with this one, or "queue" this one too
    const sendsAll = () => threads.queuedCount() > 0 && mode === "send";
    const withThis = () => threads.queuedCount() + (tid && threads.thread(tid)?.queued ? 0 : 1);
    const sync = () => {
      const n = threads.queuedCount();
      el.querySelector(".lbl").textContent = sendsAll() ? `Send ${withThis()} to agent` : "Queue for agent";
      caret.hidden = !n;
      send.disabled = !ta.value.trim();
    };
    sync();
    const unsub = threads.subscribe(sync);
    const grow = () => { ta.style.height = "auto"; ta.style.height = Math.min(160, ta.scrollHeight) + "px"; };
    let busy = false;
    const post = async () => {
      const text = ta.value.trim();
      if (!text || busy) return;
      busy = true;
      send.disabled = true;
      try {
        await onPost(text, cb.checked, cb.checked && sendsAll());
        ta.value = "";
        cb.checked = false;
        mode = "send";
        grow();
      } catch (e) { toast(e.message, { error: true }); } finally { busy = false; sync(); }
    };
    ta.addEventListener("input", () => { grow(); sync(); });
    ta.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); post(); }
      else if (e.key === "Escape") { e.preventDefault(); onCancel?.(); }
    });
    send.addEventListener("click", post);
    cb.addEventListener("change", () => ta.focus({ preventScroll: true }));   // keep typing; Enter still posts
    caret.addEventListener("click", (e) => {
      e.stopPropagation();
      const n = threads.queuedCount();
      const pick = (m) => { mode = m; cb.checked = true; sync(); ta.focus(); };
      openMenu(caret, [
        { label: `Send ${withThis()} to agent`, checked: mode === "send", onSelect: () => pick("send") },
        { label: "Queue for agent", checked: mode === "queue", onSelect: () => pick("queue") },
        "-",
        { label: `Send the ${n} queued now`, icon: "send", onSelect: sendQueued },
      ]);
    });
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    return { el, ta, destroy: unsub };
  }

  async function sendQueued() {
    try {
      const r = await threads.send();
      if (r.sent.length) toast(`Sent ${r.sent.length} to the agent${threads.state.listening ? "" : ". No agent is listening yet"}`);
    } catch (e) { toast(e.message, { error: true }); }
  }

  // ---------- a thread's popover

  function openThread(tid) {
    cancelDraft();
    closePop();
    const t = threads.thread(tid);
    if (!t) return;
    C.open = tid;
    const card = document.createElement("div");
    card.className = "c-card c-thread";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Comment thread");
    card.innerHTML = '<div class="c-msgs"></div><div class="c-status"></div>';
    const box = composer({
      placeholder: "Reply", reply: true, tid,
      onPost: async (text, check, sendAll) => {
        await threads.reply(tid, text, check);
        if (sendAll) await sendQueued();
      },
      onCancel: closePop,
    });
    card.append(box.el);
    card.addEventListener("pointerdown", (e) => e.stopPropagation());
    layer.append(card);
    C.pop = { tid, card, box, editing: null };
    renderPop();
    renderPins();
  }

  function closePop() {
    if (!C.pop) { C.open = null; return; }
    C.pop.box.destroy();
    C.pop.card.remove();
    C.pop = null;
    C.open = null;
    C.forced = null;
    renderPins();
  }

  function msgHtml(t, m, i) {
    const agent = m.author?.kind === "agent";
    const head = i === 0;
    const editing = C.pop?.editing === m.id;
    const actions = head
      ? `<button type="button" class="icon-btn c-resolve" aria-pressed="${!!t.resolved}" aria-label="${t.resolved ? "Reopen" : "Resolve"}" data-tip="${t.resolved ? "Reopen" : "Resolve"}">${icon("check", 15)}</button>
         <button type="button" class="icon-btn c-more" data-m="${m.id}" aria-label="More" aria-haspopup="menu">${icon("more", 15)}</button>
         <button type="button" class="icon-btn c-close" aria-label="Close">${icon("x", 15)}</button>`
      : `<button type="button" class="icon-btn c-more small" data-m="${m.id}" aria-label="More" aria-haspopup="menu">${icon("more", 14)}</button>`;
    return `<div class="c-msg${agent ? " agent" : ""}" data-m="${m.id}">
      <div class="c-who"><span class="avatar" style="--av:${avatarColor(m.author)}">${agent ? icon("sparkle", 11) : esc(initial(m.author))}</span>
        <span class="name">${esc(m.author?.name || "Someone")}</span>${agent ? '<span class="agent-tag">agent</span>' : ""}
        <span class="time" title="${esc(new Date(m.at).toLocaleString())}">${esc(shortTime(m.at))}${m.editedAt ? " · edited" : ""}</span>
        <span class="acts">${actions}</span></div>
      ${editing ? `<textarea class="c-edit" aria-label="Edit comment">${esc(m.text)}</textarea>` : `<div class="c-text">${esc(m.text)}</div>`}
    </div>`;
  }

  function renderPop() {
    if (!C.pop) return;
    const t = threads.thread(C.pop.tid);
    if (!t) { closePop(); return; }
    const { card } = C.pop;
    const msgs = card.querySelector(".c-msgs");
    const keepScroll = msgs.scrollTop;
    msgs.innerHTML = t.messages.map((m, i) => msgHtml(t, m, i)).join("");
    msgs.scrollTop = keepScroll;
    const st = statusOf(t);
    const status = card.querySelector(".c-status");
    let html = "";
    if (t.resolved) html = `<span class="c-note">${icon("check", 13)}Resolved${t.resolvedBy ? ` by ${esc(t.resolvedBy.name)}` : ""}</span>`;
    else if (st === "sent") html = `<span class="c-note sent">${icon("send", 13)}Sent to agent · waiting${threads.state.listening ? "" : " · no agent is listening"}</span>`;
    else if (hasUnsent(t)) html = `${t.queued ? '<span class="c-note">Queued</span>' : ""}<button type="button" class="c-btn c-send-one">${icon("send", 13)}Send to agent</button>`;
    status.innerHTML = html;
    status.hidden = !html;
    const ed = msgs.querySelector(".c-edit");
    if (ed) {
      ed.focus();
      ed.setSelectionRange(ed.value.length, ed.value.length);
      ed.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          const v = ed.value.trim(), mid = C.pop.editing;
          C.pop.editing = null;
          if (v) threads.edit(t.id, mid, v).catch((er) => toast(er.message, { error: true }));
          renderPop();
        } else if (e.key === "Escape") { e.preventDefault(); C.pop.editing = null; renderPop(); }
      });
    }
    place();
  }

  layer.addEventListener("click", (e) => {
    if (!C.pop || !C.pop.card.contains(e.target)) return;
    const t = threads.thread(C.pop.tid);
    if (!t) return;
    const b = e.target.closest("button");
    if (!b) return;
    if (b.classList.contains("c-close")) closePop();
    else if (b.classList.contains("c-resolve")) {
      const was = !!t.resolved;
      threads.resolve(t.id, !was).then(() => { if (!was) { toast("Resolved"); closePop(); } }).catch((er) => toast(er.message, { error: true }));
    } else if (b.classList.contains("c-send-one")) {
      threads.sendOne(t.id).then(() => { if (!threads.state.listening) toast("Sent. No agent is listening yet: ask yours to run the comments loop."); })
        .catch((er) => toast(er.message, { error: true }));
    } else if (b.classList.contains("c-more")) {
      const m = t.messages.find((x) => x.id === b.dataset.m);
      if (!m) return;
      const mine = m.author?.kind === "person";
      const head = m === t.messages[0];
      openMenu(b, [
        { label: "Edit", icon: "edit", disabled: !mine, onSelect: () => { C.pop.editing = m.id; renderPop(); } },
        { label: head ? "Delete thread" : "Delete", icon: "trash", danger: true, disabled: !mine,
          onSelect: () => (head ? threads.removeThread(t.id).then(closePop) : threads.removeMessage(t.id, m.id)).catch((er) => toast(er.message, { error: true })) },
        "-",
        { label: "Copy link to comment", icon: "link", onSelect: () => copyLink(t.id) },
      ], { align: "right" });
    }
  });

  function copyLink(tid) {
    const url = `${location.origin}${location.pathname}#comment-${tid}`;
    try { navigator.clipboard.writeText(url).then(() => toast("Link to the comment copied"), () => toast(url, { ms: 6000 })); } catch { toast(url, { ms: 6000 }); }
  }

  // Go to a thread: its page, its pin in the middle, its popover open.
  async function focusThread(tid) {
    if (!threads.state.loaded) await threads.load();
    let t = threads.thread(tid);
    if (!t) { await threads.load(); t = threads.thread(tid); }     // made a moment ago, perhaps
    if (!t) { toast("That comment is not here any more"); return false; }
    if (t.kind === "chat") return false;
    const page = pageOfThread(t);
    if (page && page !== host.pageId()) host.go(page);
    const p = pointOf(t);
    if (p) host.centerOn(p.x, p.y, Math.max(host.z(), 0.4));
    if (t.resolved) C.forced = t.id;
    openThread(t.id);
    return true;
  }

  // ---------- the All comments panel

  function togglePanel(open = !C.panel) {
    if (!open) { C.panel?.remove(); C.panel = null; more?.setAttribute("aria-expanded", "false"); return; }
    if (C.panel) return;
    onPanel("comments");
    const el = document.createElement("aside");
    el.className = "c-panel";
    el.id = "comments-panel";
    el.setAttribute("aria-label", "All comments");
    el.innerHTML = `<div class="c-panel-head"><span class="title">All comments</span><span class="grow"></span>
      <button type="button" class="text-btn c-resolve-all">Resolve all</button>
      <button type="button" class="icon-btn c-filter" aria-label="Filter" aria-haspopup="menu" data-tip="Filter" data-tip-pos="left">${icon("filter", 16)}</button>
      <button type="button" class="icon-btn c-panel-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="c-panel-body"></div>`;
    document.body.append(el);
    C.panel = el;
    el.querySelector(".c-panel-close").addEventListener("click", () => togglePanel(false));
    el.querySelector(".c-resolve-all").addEventListener("click", () => {
      threads.resolveAll().then((r) => toast(r.resolved ? `Resolved ${r.resolved}` : "Nothing to resolve")).catch((er) => toast(er.message, { error: true }));
    });
    el.querySelector(".c-filter").addEventListener("click", (e) => {
      const set = (f) => { C.filter = f; renderPanel(); };
      openMenu(e.currentTarget, [
        { label: "Open", checked: C.filter === "open", onSelect: () => set("open") },
        { label: "Resolved", checked: C.filter === "resolved", onSelect: () => set("resolved") },
        { label: "Sent to agent", checked: C.filter === "sent", onSelect: () => set("sent") },
      ], { align: "right" });
    });
    el.querySelector(".c-panel-body").addEventListener("click", (e) => {
      const item = e.target.closest("[data-thread]");
      if (!item) return;
      const tid = item.dataset.thread;
      if (e.target.closest(".c-send-one")) {
        e.stopPropagation();
        threads.sendOne(tid).catch((er) => toast(er.message, { error: true }));
        return;
      }
      focusThread(tid);
    });
    renderPanel();
  }

  function renderPanel() {
    if (!C.panel) return;
    const body = C.panel.querySelector(".c-panel-body");
    const keep = (t) => (C.filter === "resolved" ? t.resolved : C.filter === "sent" ? !t.resolved && !!t.sentAt : !t.resolved);
    const list = threads.comments().filter(keep).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const pages = host.pages();
    const groups = new Map(pages.map((p) => [p.id, []]));
    for (const t of list) {
      const pg = pageOfThread(t);
      if (!groups.has(pg)) groups.set(pg, []);
      groups.get(pg).push(t);
    }
    const cur = host.pageId();
    const name = (pid) => pages.find((p) => p.id === pid)?.name || (host.kind === "whiteboard" ? "Whiteboard" : "Other");
    let html = "";
    for (const [pid, ts] of groups) {
      if (!ts.length) continue;
      html += `<section><div class="c-group"><span>${esc(name(pid))}</span>${pid === cur ? '<span class="viewing">Viewing</span>' : ""}</div>`;
      for (const t of ts) {
        const m = t.messages[0];
        const st = statusOf(t);
        const replies = t.messages.length - 1;
        html += `<div class="c-item${C.open === t.id ? " open" : ""}" data-thread="${t.id}" role="button" tabindex="0">
          <div class="c-who"><span class="avatar" style="--av:${avatarColor(m.author)}">${esc(initial(m.author))}</span>
          <span class="name">${esc(m.author?.name || "")}</span><span class="time">${esc(shortTime(m.at))}</span><span class="where">· ${esc(anchorLabel(t))}</span></div>
          <div class="c-text">${esc(m.text)}</div>
          <div class="c-foot">${replies ? `<span class="c-replies">${replies} repl${replies === 1 ? "y" : "ies"}${t.messages.some((x) => x.author?.kind === "agent") ? " · agent answered" : ""}</span>` : ""}
          ${t.resolved ? "" : st === "sent" ? '<span class="c-note sent">Sent to agent · waiting</span>' : hasUnsent(t) ? '<button type="button" class="c-btn c-send-one">Send to agent</button>' : ""}</div>
        </div>`;
      }
      html += "</section>";
    }
    const empty = { open: "No open comments. Turn on the comment tool (C) and click the canvas to add one.", resolved: "No resolved comments.", sent: "Nothing sent to the agent." }[C.filter];
    body.innerHTML = html || `<p class="c-empty">${esc(empty)}</p>`;
    C.panel.querySelector(".c-resolve-all").disabled = !threads.comments().some((t) => !t.resolved);
  }

  // ---------- the page bar's button, keys, live

  btn?.addEventListener("click", () => setMode(!C.on));
  more?.addEventListener("click", (e) => {
    const n = threads.queuedCount();
    const items = [{ label: "Show all comments", icon: "list", checked: !!C.panel, onSelect: () => togglePanel() }];
    if (n) items.push("-", { label: `Send ${n} queued to agent`, icon: "send", onSelect: sendQueued });
    openMenu(e.currentTarget, items, { align: "right" });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (document.querySelector(".menu")) return;
    if (C.pop?.editing) return;
    if (C.draft) { e.stopImmediatePropagation(); cancelDraft(); return; }
    if (C.pop) { e.stopImmediatePropagation(); closePop(); return; }
    if (C.on) { e.stopImmediatePropagation(); setMode(false); }
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.target.closest?.("input, textarea, select, [contenteditable], dialog") || host.focusOpen()) return;
    if ((e.metaKey || e.ctrlKey) && e.altKey && e.code === "KeyM") { e.preventDefault(); setMode(!C.on); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "c" && !e.shiftKey && singleKeys()) { e.preventDefault(); setMode(!C.on); }
    else if (C.on && "vhtasprolf".includes(k) && k.length === 1) setMode(false);
  });
  document.querySelector("#toolbar")?.addEventListener("pointerdown", (e) => { if (C.on && e.target.closest("[data-tool]")) setMode(false); });

  // A click away from the open thread closes it; an empty draft goes too.
  document.addEventListener("pointerdown", (e) => {
    if (e.target.closest?.(".c-card, .pin, .menu, .c-panel, dialog")) return;
    if (C.on && stage.contains(e.target)) return;    // the comment tool handles it
    if (C.pop) closePop();
    if (C.draft && !C.draft.ta.value.trim()) cancelDraft();
  }, true);

  host.onView(place);
  host.onRender(() => { renderPins(); renderPanel(); });
  threads.subscribe(() => { renderPins(); renderPop(); renderPanel(); });
  window.addEventListener("resize", place);
  setInterval(() => { if (C.panel) renderPanel(); if (C.pop && !C.pop.editing) renderPop(); }, 60000);

  function fromHash() {
    const m = decodeURIComponent(location.hash || "").match(/^#comment-(.+)$/);
    if (m) focusThread(m[1]);
  }
  window.addEventListener("hashchange", fromHash);
  threads.load().then(() => { renderPins(); fromHash(); });

  // A comment on an element inside a board: x, y from the board's top left, element in words.
  function commentOnElement(file, x, y, element) {
    const b = host.board(file);
    if (b) startDraft({ x: b.x + x, y: b.y + y }, { board: file, element });
  }

  return {
    setMode, togglePanel, commentOn, commentOnElement, focusThread,
    closePanel: () => togglePanel(false),
    get on() { return C.on; },
  };
}
