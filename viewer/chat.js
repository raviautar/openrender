// OpenRender chat beside an artifact: the person and the agent talk about this artifact in a panel on the
// right. Each message the person writes is a thread of kind "chat", sent to the agent at once; the agent answers
// in it (wait_for_comments, reply_to_comment). When no agent has listened lately, the panel says so.

import { icon, esc, toast } from "./ui.js";
import { avatarColor, initial, shortTime } from "./threads.js";

export function initChat(threads, { onPanel = () => {} } = {}) {
  const btn = document.querySelector("#chat-btn");
  let panel = null;

  function open(prefill = "") {
    if (!panel) build();
    const ta = panel.querySelector("textarea");
    if (prefill && !ta.value.startsWith(prefill)) ta.value = prefill + ta.value;
    grow(ta);
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }

  function close() {
    if (!panel) return;
    panel.remove();
    panel = null;
    document.body.classList.remove("chat-open");
    btn?.setAttribute("aria-pressed", "false");
    if (location.hash === "#chat") history.replaceState(null, "", location.pathname + location.search);
  }

  function build() {
    onPanel("chat");
    panel = document.createElement("aside");
    panel.id = "chat-panel";
    panel.setAttribute("aria-label", "Chat with the agent");
    panel.innerHTML = `<div class="chat-head"><span class="title">${icon("chat", 16)}Chat</span><span class="chat-agent"></span><span class="grow"></span>
        <button type="button" class="icon-btn chat-close" aria-label="Close chat">${icon("x", 16)}</button></div>
      <div class="chat-log" role="log" aria-live="polite"></div>
      <div class="chat-foot"><p class="chat-idle" hidden>No agent is listening. Ask yours to run the comments loop.</p>
        <div class="chat-box"><textarea rows="1" placeholder="Message the agent about this artifact" aria-label="Message the agent"></textarea>
        <button type="button" class="c-send" aria-label="Send" disabled>${icon("send", 15)}</button></div></div>`;
    document.body.append(panel);
    document.body.classList.add("chat-open");
    btn?.setAttribute("aria-pressed", "true");
    const ta = panel.querySelector("textarea"), send = panel.querySelector(".c-send");
    panel.querySelector(".chat-close").addEventListener("click", close);
    let busy = false;
    const post = async () => {
      const text = ta.value.trim();
      if (!text || busy) return;
      busy = true;
      try {
        await threads.create({ kind: "chat", text });
        ta.value = "";
        grow(ta);
      } catch (e) { toast(e.message, { error: true }); } finally { busy = false; send.disabled = !ta.value.trim(); }
    };
    ta.addEventListener("input", () => { grow(ta); send.disabled = !ta.value.trim(); });
    ta.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); post(); }
      if (e.key === "Escape") { e.preventDefault(); close(); }
    });
    send.addEventListener("click", post);
    render();
    threads.agents();
  }

  function grow(ta) { ta.style.height = "auto"; ta.style.height = Math.min(180, ta.scrollHeight) + "px"; }

  function render() {
    if (!panel) return;
    const T = threads.state;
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
      const last = t.messages[t.messages.length - 1] === m;
      const waiting = !agent && last && !t.messages.some((x) => x.author?.kind === "agent" && x.at >= (t.sentAt || ""));
      html += `<div class="chat-msg ${agent ? "agent" : "person"}">
        <div class="c-who"><span class="avatar" style="--av:${avatarColor(m.author)}">${agent ? icon("sparkle", 11) : esc(initial(m.author))}</span>
          <span class="name">${esc(m.author?.name || "")}</span>${agent ? '<span class="agent-tag">agent</span>' : ""}<span class="time">${esc(shortTime(m.at))}</span></div>
        <div class="bubble">${esc(m.text)}</div>
        ${waiting ? `<div class="chat-wait">Sent to agent · waiting</div>` : ""}
      </div>`;
    }
    log.innerHTML = html || `<p class="chat-empty">Ask the agent for a change or a question about this artifact. It reads the messages here and answers in this panel.</p>`;
    if (atBottom || !html) log.scrollTop = log.scrollHeight;
    panel.querySelector(".chat-idle").hidden = T.listening;
    const who = panel.querySelector(".chat-agent");
    who.textContent = T.listening ? "Agent listening" : "";
    who.classList.toggle("on", T.listening);
  }

  btn?.addEventListener("click", () => (panel ? close() : open()));
  threads.subscribe(render);
  setInterval(() => { if (panel) render(); }, 60000);
  const fromHash = () => { if (location.hash === "#chat") open(); };
  window.addEventListener("hashchange", fromHash);
  threads.load().then(fromHash);

  return { open, close, get isOpen() { return !!panel; } };
}
