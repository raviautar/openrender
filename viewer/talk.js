// OpenRender: a talk given from one screen, and the same person's phone as its notes and clicker.
//
// The server gives the names (GET /api/artifacts/<id>/talk, lib/talk.mjs): the deck's lobby, a new one each day, and each
// talk's own. The presenter starts a talk (?start=1: its ticket and name) and says its ticket in the lobby; a phone there
// trades the ticket for the talk's name (?ticket=), which only the same person can, and hears the talk on it. So a name
// seen once is no good after its talk, nor the lobby's after its day. On one's own computer the server passes the words
// along; on the site Supabase Realtime's broadcast does, which needs no table (site/lib/supabase/host.mjs). Words:
//   {type: "talk", ticket}          the lobby: a talk is on (when it starts, and to a phone that says hello there)
//   {type: "at", slide, i, total}   the talk: where it is (on every slide, and when asked)
//   {type: "hello"}                 a phone that came: where is it?
//   {type: "go", slide}             the phone: go there
//   {type: "end"}                   the talk stopped
//
//   talkLink(id, {present}) -> {via, on(fn) -> off, send(word), close()} or null when this server offers none. present:
//                                  the presenter's, a new talk; else a phone's, on whichever talk comes
//   phoneRemote({id, deck, link})   on a phone in this deck: a bar when the talk is on, and the remote it opens

import { icon, esc } from "./ui.js";

const me = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");

export async function talkLink(id, { present = false } = {}) {
  const ask = async (q = "") => { try { const r = await fetch(`/api/artifacts/${encodeURIComponent(id)}/talk${q}`); return r.ok ? await r.json() : null; } catch { return null; } };
  const first = await ask(present ? "?start=1" : "");
  const via = first?.via === "local" ? "local" : first?.via === "realtime" && first.url && first.key && typeof WebSocket === "function" ? "realtime" : null;
  if (!via || !first.topic) return null;
  const chan = (topic) => (via === "local" ? localLink(topic) : realtimeLink({ url: first.url, key: first.key, topic }));
  const l = listeners();
  let closed = false, lobby = null, offLobby = null, timer = null, talk = null, ticket = null, newest = 0;
  // The lobby, again when its day is over (or the server forgot it): then said hello to, or told the talk is on.
  const lobbyOn = (n) => {
    lobby?.close();
    lobby = chan(n.topic);
    lobby.on((w) => {
      if (w.type === "gone") { clearTimeout(timer); timer = setTimeout(again, 2000); }
      else if (present && w.type === "hello" && ticket) lobby.send({ type: "talk", ticket });
      else if (!present && w.type === "talk") join(w.ticket);
    });
    lobby.send(present ? { type: "talk", ticket } : { type: "hello" });
    clearTimeout(timer);
    timer = setTimeout(again, Math.min(Math.max(1000, (n.ttl || 0) + 500 + Math.random() * 2000), 864e5));
  };
  const again = async () => { if (closed) return; const n = await ask(); if (closed) return; if (n?.topic) lobbyOn(n); else timer = setTimeout(again, 5000); };
  // The talk's own channel: what is heard there goes to the page; once gone (ended, or the server forgot it), no more.
  const talkOn = (topic) => {
    talk?.close();
    const t = (talk = chan(topic));
    t.on((w) => {
      if (talk !== t) return;
      if (w.type === "gone") { t.close(); talk = null; if (present) restart(); else l.emit({ type: "end" }); return; }
      l.emit(w);
      if (!present && w.type === "end") { t.close(); talk = null; }
    });
  };
  // A phone: the newest talk the lobby speaks of, if the server gives its name to this person.
  async function join(tk) {
    const at = parseInt(String(tk).split(".")[0], 36);
    if (!(at > newest)) return;
    newest = at;
    const n = await ask(`?ticket=${encodeURIComponent(tk)}`);
    if (closed || !n?.talk || at !== newest) return;
    talkOn(n.talk.topic);
    talk.send({ type: "hello" });
  }
  // The presenter's server forgot the talk (it started again): a new one.
  async function restart() { const n = await ask("?start=1"); if (closed || !n?.talk) return; ticket = n.talk.ticket; talkOn(n.talk.topic); lobbyOn(n); }
  if (present) { if (!first.talk) return null; ticket = first.talk.ticket; talkOn(first.talk.topic); }
  lobbyOn(first);
  return {
    via, on: l.on,
    send: (w) => talk?.send(w),
    close: () => { closed = true; clearTimeout(timer); talk?.close(); lobby?.close(); },
  };
}

function listeners() {
  const fns = new Set();
  return { on: (fn) => { fns.add(fn); return () => fns.delete(fn); }, emit: (w) => fns.forEach((fn) => { try { fn(w); } catch {} }) };
}

// One's own computer: the server's event stream, and a POST for each word.
// A name the server no longer has (410, or the stream let go for good) is {type: "gone"}.
function localLink(topic) {
  const l = listeners(), es = new EventSource(`/api/talk/${topic}/events?me=${me}`);
  let gone = false;
  const lost = () => { if (gone) return; gone = true; es.close(); l.emit({ type: "gone" }); };
  es.onmessage = (ev) => { try { l.emit(JSON.parse(ev.data)); } catch {} };
  es.onerror = () => { if (es.readyState === 2) lost(); };
  const send = (w) => fetch(`/api/talk/${topic}?me=${me}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(w), keepalive: true }).then((r) => { if (r.status === 410) lost(); }, () => {});
  return { via: "local", on: l.on, send, close: () => { gone = true; es.close(); } };
}

// The site: Supabase Realtime's broadcast over its socket (Phoenix's words: join, heartbeat, broadcast). Words said
// before the channel is joined wait for it (the last few); a dropped socket comes back after a second.
// track: this page says it is there (presence), so a server asking it something knows at once when no page is.
export function realtimeLink({ url, key, topic, track = false }) {
  const l = listeners(), T = `realtime:${topic}`;
  let s = null, ref = 0, beat = null, joined = false, closed = false;
  const waiting = [], more = new Map();       // more: other names heard on the same socket -> who hears them
  const raw = (event, payload, t = T) => { if (s?.readyState === 1) s.send(JSON.stringify({ topic: t, event, payload, ref: String(++ref) })); };
  // Each word says which page said it: this page's own presenter and phone remote are two sockets, and Realtime only
  // keeps a socket's own words from coming back to it (lib/talk.mjs leaves out the same page's the same way).
  const say = (w) => raw("broadcast", { type: "broadcast", event: "talk", payload: { ...w, me } });
  const join = (t) => raw("phx_join", { config: { broadcast: { self: false, ack: false }, presence: { key: "" }, private: false } }, `realtime:${t}`);
  const open = () => {
    s = new WebSocket(`${url.replace(/^http/, "ws")}/realtime/v1/websocket?apikey=${encodeURIComponent(key)}&vsn=1.0.0`);
    s.onopen = () => {
      raw("phx_join", { config: { broadcast: { self: false, ack: false }, presence: { key: track ? me : "", ...(track ? { enabled: true } : {}) }, private: false } });
      for (const t of more.keys()) join(t);
      beat = setInterval(() => raw("heartbeat", {}, "phoenix"), 25000);
    };
    s.onmessage = (ev) => {
      let d;
      try { d = JSON.parse(ev.data); } catch { return; }
      if (d.topic !== T) { if (d.event === "broadcast" && d.payload?.payload) more.get(String(d.topic).slice(9))?.(d.payload.payload); return; }
      if (d.event === "phx_reply" && d.payload?.status === "ok" && !joined) { joined = true; if (track) raw("presence", { type: "presence", event: "track", payload: { page: 1 } }); waiting.splice(0).forEach(say); }
      else if (d.event === "broadcast" && d.payload?.payload && d.payload.payload.me !== me) { const { me: _, ...w } = d.payload.payload; l.emit(w); }
    };
    s.onclose = () => { clearInterval(beat); joined = false; if (!closed) setTimeout(open, 1000); };
  };
  open();
  return {
    via: "realtime", on: l.on,
    send: (w) => { if (joined) say(w); else { waiting.push(w); if (waiting.length > 4) waiting.shift(); } },
    // Another name, only heard: what is said on it goes to fn. -> not any more
    also: (t, fn) => { more.set(t, fn); join(t); return () => { if (more.delete(t)) raw("phx_leave", {}, `realtime:${t}`); }; },
    close: () => { closed = true; clearInterval(beat); try { s.close(); } catch {} },
  };
}

// ---------- the phone

// A phone in a deck that is being presented elsewhere: a bar that says so, and the remote it opens. The remote shows the
// notes of the slide the talk is on, and goes on or back at a tap (at once here; the talk says where it is after).
export function phoneRemote({ deck, link, slides = () => deck().slides.filter((s) => !s.skip), title = null }) {
  let at = null, since = null, bar = null, view = null;
  const list = () => slides();
  link.on((w) => {
    if (w.type === "at" && w.slide) { at = w.slide; since ||= Date.now(); if (view) paint(); else showBar(); }
    else if (w.type === "end") { at = null; since = null; bar?.remove(); bar = null; if (view) paint(); }
  });
  link.send({ type: "hello" });

  function showBar() {
    if (bar) return;
    bar = document.createElement("div");
    bar.className = "talk-bar";
    bar.setAttribute("role", "status");
    bar.innerHTML = `<span>This deck is being presented on another screen</span><button type="button" class="btn primary">Be the remote</button>`;
    bar.querySelector("button").addEventListener("click", open);
    document.body.append(bar);
  }
  function open() {
    bar?.remove();
    bar = null;
    view = document.createElement("div");
    view.className = "talk-remote";
    view.setAttribute("role", "dialog");
    view.setAttribute("aria-label", "Remote for the talk");
    view.innerHTML = `<div class="tr-top"><span class="tr-count" aria-live="polite"></span><span class="tr-time"></span><button type="button" class="tr-close" aria-label="Stop being the remote">${icon("x", 18)}</button></div>
      <div class="tr-notes"></div><div class="tr-next"></div>
      <div class="tr-keys"><button type="button" class="tr-back" aria-label="Previous slide">${icon("left", 22)}</button><button type="button" class="tr-fwd" aria-label="Next slide">Next ${icon("right", 22)}</button></div>`;
    view.querySelector(".tr-close").addEventListener("click", () => { view.remove(); view = null; clearInterval(tick); if (at) showBar(); });
    view.querySelector(".tr-back").addEventListener("click", () => go(-1));
    view.querySelector(".tr-fwd").addEventListener("click", () => go(1));
    document.body.append(view);
    const tick = setInterval(() => { if (view && since) view.querySelector(".tr-time").textContent = clock(Date.now() - since); }, 1000);
    paint();
  }
  function go(d) {
    const l = list(), i = l.findIndex((s) => s.id === at), to = l[Math.max(0, Math.min(l.length - 1, (i < 0 ? 0 : i) + d))];
    if (!to || to.id === at) return;
    at = to.id;
    link.send({ type: "go", slide: at });
    paint();
  }
  function paint() {
    if (!view) return;
    const l = list(), i = l.findIndex((s) => s.id === at), s = l[i];
    view.querySelector(".tr-count").textContent = s ? `Slide ${i + 1} of ${l.length}` : "The talk has stopped";
    view.querySelector(".tr-notes").innerHTML = s ? (s.notes ? esc(s.notes).replace(/\n/g, "<br>") : `<span class="tr-none">No notes for this slide.</span>`) : "";
    const next = l[i + 1];
    const nextEl = view.querySelector(".tr-next");
    nextEl.textContent = next ? `Next: slide ${i + 2}` : s ? "This is the last slide" : "";
    // and by its title, once its words are read (title(slide), from the deck's page)
    if (next && title) Promise.resolve(title(next)).then((t) => { if (t && view && l[i + 1] === next && list()[i + 1]?.id === next.id) nextEl.textContent = `Next: ${t.length > 70 ? t.slice(0, 69) + "…" : t}`; }, () => {});
    view.querySelector(".tr-back").disabled = !s || i === 0;
    view.querySelector(".tr-fwd").disabled = !s || i >= l.length - 1;
  }
  return { open, get at() { return at; }, close: () => { bar?.remove(); view?.remove(); } };
}

const clock = (ms) => { const t = Math.floor(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
