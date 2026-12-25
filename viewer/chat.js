// OpenRender chat beside an artifact: the person and the agent talk about this artifact in a panel on the
// right. Each message the person writes is a thread of kind "chat"; the agent reads it when asked (list_comments)
// and answers in it (reply_to_comment).

import { icon, esc, toast } from "./ui.js";
import { serverInfo } from "./server-info.js";
import { avatarColor, initial, face, shown, shortTime } from "./threads.js";
import { draftStore } from "./comment-drafts.js";
import { sendBox, sendsOnEnter, leftOver } from "./send-box.js";

// The words to give an agent so it reads the chat on a render, naming it: said to an agent that hasn't got it open.
// What a message the page wrote says to the agent alone, "(request: remix, format: letter, draft: drafts/dX1y2Z3)".
const ASIDE = / \(request: [^()]*\)/g;
export const readChatWords = (title) => `Read the chat on ‘${String(title || "this render").replace(/\s+/g, " ").trim().slice(0, 120)}’ in OpenRender.`;

// title(): the render's name; notify(): the row that turns notices on or off (notices.js), or nothing where they can't be;
// tour(thread, message): shows the guided tour a message brings along (a sheet's, sheet-tour.js).
export function initChat(threads, { onPanel = () => {}, title = () => "", notify = () => null, tour = () => {} } = {}) {
  const btn = document.querySelector("#chat-btn");
  let panel = null, drawn = {}, nobody = false;
  const COPY = `${icon("copy", 14)}Copy`;
  const drafts = draftStore(threads.state.id);      // a message not sent yet stays, with the panel closed or the page

  function open(prefill = "") {
    if (!panel) build();
    const ta = panel.querySelector("textarea");
    if (prefill && !ta.value.startsWith(prefill)) ta.value = prefill + ta.value;
    grow(ta);
    // On a phone the keyboard would cover the thread the moment it opens: there, it comes up when the box is tapped.
    if (!prefill && matchMedia("(pointer: coarse)").matches) return;
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }

  function close() {
    if (!panel) return;
    const had = panel.contains(document.activeElement);
    panel.remove();
    panel = null;
    if (had) btn?.focus();          // (back to the button that opened it, not to the page)
    document.body.classList.remove("chat-open");
    btn?.setAttribute("aria-pressed", "false");
    if (location.hash === "#chat") history.replaceState(null, "", location.pathname + location.search);
  }

  // On the hosted site an account may have no agent yet: then nobody reads this, and it says where to connect one.
  async function lookForAgent() {
    if (!(await serverInfo())?.hosted) return;
    const j = await fetch("/api/tokens", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null), () => null);
    if (!Array.isArray(j?.tokens) || nobody === !j.tokens.length) return;
    nobody = !j.tokens.length;
    render();
  }
  window.addEventListener("focus", () => { if (panel && nobody) lookForAgent(); });      // (back from Connect)

  function build() {
    onPanel("chat");
    lookForAgent();
    panel = document.createElement("aside");
    panel.id = "chat-panel";
    panel.setAttribute("aria-label", "Chat with your agent");
    panel.innerHTML = `<div class="chat-head"><span class="title">${icon("chat", 16)}Chat</span><span class="grow"></span>
        <button type="button" class="icon-btn chat-close" aria-label="Close chat">${icon("x", 16)}</button></div>
      <div class="chat-log" role="log" aria-live="polite"></div>
      <div class="chat-foot">
        <div class="chat-box"><textarea rows="1" placeholder="Message your agent about this render" aria-label="Message your agent"></textarea>
        <button type="button" class="c-send" aria-label="Send">${icon("send", 15)}</button></div></div>`;
    document.body.append(panel);
    document.body.classList.add("chat-open");
    btn?.setAttribute("aria-pressed", "true");
    const ta = panel.querySelector("textarea"), send = panel.querySelector(".c-send");
    panel.querySelector(".chat-close").addEventListener("click", close);
    panel.querySelector(".chat-log").addEventListener("click", (e) => {
      const b = e.target.closest("[data-do]");
      if (b?.dataset.do === "copy") {
        const words = readChatWords(title());
        Promise.resolve(navigator.clipboard?.writeText(words)).then(() => { b.innerHTML = `${icon("check", 14)}Copied`; setTimeout(() => { if (b.isConnected) b.innerHTML = COPY; }, 1600); }, () => toast(words, { ms: 10000 }));
      }
      if (b?.dataset.do === "tour") tour(b.dataset.t, b.dataset.m);
      if (b?.dataset.do === "notify") Promise.resolve(notify()?.onSelect()).then(render, () => {});
    });
    let busy = false;
    const post = async () => {
      const sent = ta.value, text = sent.trim();
      if (!text || busy) return;
      busy = true;
      sb.busy(true);
      try {
        await threads.create({ kind: "chat", text });
        await sb.composed();
        ta.value = leftOver(sent, ta.value);      // words typed while it was sending stay
        drafts.set("chat", ta.value);
        grow(ta);
      } catch (e) { toast(e.message, { error: true }); } finally { busy = false; sb.busy(false); sb.sync(); }
    };
    const sb = sendBox(ta, send, post);
    ta.value = drafts.get("chat") || "";
    ta.addEventListener("input", () => { grow(ta); drafts.set("chat", ta.value); });
    ta.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (sendsOnEnter(e)) { e.preventDefault(); post(); }
      if (e.key === "Escape") { e.preventDefault(); close(); }
    });
    render();
  }

  function grow(ta) { ta.style.height = "auto"; ta.style.height = Math.min(180, ta.scrollHeight) + "px"; }

  // An answer that came while the panel was closed: a mark on the button until it is opened. Kept in this browser.
  const SEEN = `oa-chat-seen:${threads.state.id}`;
  function markNew() {
    const newest = threads.chats().flatMap((t) => t.messages).filter((m) => m.author?.kind === "agent").map((m) => m.at).sort().at(-1) || "";
    let seen = null;
    try { seen = localStorage.getItem(SEEN); } catch { return; }
    if (newest && (panel || seen == null)) { try { localStorage.setItem(SEEN, newest); } catch {} }
    const isNew = !panel && seen != null && newest > seen;
    btn?.classList.toggle("has-new", isNew);
    if (isNew) btn?.setAttribute("aria-label", "Chat, a new answer"); else btn?.removeAttribute("aria-label");
  }

  function render() {
    markNew();
    if (!panel) return;
    const log = panel.querySelector(".chat-log");
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const msgs = [];
    for (const t of threads.chats()) {
      t.messages.forEach((m, i) => msgs.push({ t, m, i }));
    }
    msgs.sort((a, b) => a.m.at.localeCompare(b.m.at));
    let html = "";
    for (const { t, m } of msgs) {
      const agent = m.author?.kind === "agent";
      html += `<div class="chat-msg ${agent ? "agent" : "person"}">
        <div class="c-who"><span class="avatar" style="--av:${avatarColor(m.author)}">${agent ? icon("sparkle", 11) : face(m.author)}</span>
          <span class="name">${esc(shown(m.author)?.name || "")}</span>${agent ? '<span class="agent-tag">agent</span>' : ""}<span class="time">${m.waiting ? "Waiting for the connection" : esc(shortTime(m.at))}</span></div>
        <div class="bubble">${esc(m.text.replace(ASIDE, ""))}</div>${m.tour?.steps?.length ? `
        <button type="button" class="btn chat-tour" data-do="tour" data-t="${esc(t.id)}" data-m="${esc(m.id)}">${icon("play", 13)}Start the tour<small>${m.tour.steps.length} step${m.tour.steps.length === 1 ? "" : "s"}</small></button>` : ""}
      </div>`;
    }
    // Nobody answered the last message yet: nothing reads it until the agent is asked to.
    const last = msgs.at(-1);
    const connect = `No agent is connected to your account yet, so nobody reads this. <a href="/connect" target="_blank">Connect your agent</a>`;
    if (last?.m.waiting) html += `<p class="chat-empty waits">No connection. This waits here and goes by itself when you're back.</p>`;
    else if (last && last.m.author?.kind !== "agent" && !last.t.resolved) {
      const n = notify();
      html += `<div class="chat-empty waits"><p>${nobody ? `${connect}, then tell it: “` : "Waiting for your agent. It reads this when you tell it: “"}${esc(readChatWords(title()))}”</p>
        <button type="button" class="text-btn" data-do="copy">${COPY}</button>${n && !n.checked ? `<button type="button" class="text-btn" data-do="notify">${icon("bell", 14)}Notify me when it's done</button>` : ""}</div>`;
    }
    html ||= `<p class="chat-empty">${nobody ? `${connect} first, or leave a message for later.` : "Write a change or a question about this render. Your agent reads the messages here when you ask it to, and answers in this panel."}</p>`;
    // (drawn again only when it says something else: a button in it keeps the keys)
    if (drawn.log === log && drawn.html === html) return;
    drawn = { log, html };
    log.innerHTML = html;
    if (atBottom || !msgs.length) log.scrollTop = log.scrollHeight;
  }

  btn?.addEventListener("click", () => (panel ? close() : open()));
  threads.subscribe(render);
  setInterval(() => { if (panel) render(); }, 60000);
  const fromHash = () => { if (location.hash === "#chat") open(); };
  window.addEventListener("hashchange", fromHash);
  threads.load().then(fromHash);

  return { open, close, get isOpen() { return !!panel; } };
}
