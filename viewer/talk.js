// OpenRender: a talk given from one screen, and the same person's phone as its notes and clicker.
//
// Both ask the server for the deck's talk channel (GET /api/artifacts/<id>/talk): the same name for the same person
// and deck, and no one else can make it. On one's own computer the server passes the words along (lib/talk.mjs); on
// the site Supabase Realtime's broadcast does, which needs no table (site/lib/supabase/host.mjs). Words:
//   {type: "at", slide, i, total}   the talk: where it is (on every slide, and when asked)
//   {type: "hello"}                 a phone that came: where is it?
//   {type: "go", slide}             the phone: go there
//   {type: "end"}                   the talk stopped
//
//   talkLink(id) -> {via, on(fn) -> off, send(word), close()} or null when this server offers none
//   phoneRemote({id, deck, link})   on a phone in this deck: a bar when the talk is on, and the remote it opens

import { icon, esc } from "./ui.js";

const me = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");

export async function talkLink(id) {
  try {
    const r = await fetch(`/api/artifacts/${encodeURIComponent(id)}/talk`);
    if (!r.ok) return null;
    const t = await r.json();
    if (t.via === "local" && t.topic) return localLink(t.topic);
    if (t.via === "realtime" && t.topic && t.url && t.key && typeof WebSocket === "function") return realtimeLink(t);
  } catch {}
  return null;
}

function listeners() {
  const fns = new Set();
  return { on: (fn) => { fns.add(fn); return () => fns.delete(fn); }, emit: (w) => fns.forEach((fn) => { try { fn(w); } catch {} }) };
}

// One's own computer: the server's event stream, and a POST for each word.
function localLink(topic) {
  const l = listeners(), es = new EventSource(`/api/talk/${topic}/events?me=${me}`);
  es.onmessage = (ev) => { try { l.emit(JSON.parse(ev.data)); } catch {} };
  const send = (w) => fetch(`/api/talk/${topic}?me=${me}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(w), keepalive: true }).catch(() => {});
  return { via: "local", on: l.on, send, close: () => es.close() };
}

// The site: Supabase Realtime's broadcast over its socket (Phoenix's words: join, heartbeat, broadcast). Words said
// before the channel is joined wait for it (the last few); a dropped socket comes back after a second.
function realtimeLink({ url, key, topic }) {
  const l = listeners(), T = `realtime:${topic}`;
  let s = null, ref = 0, beat = null, joined = false, closed = false;
  const waiting = [];
  const raw = (event, payload, t = T) => { if (s?.readyState === 1) s.send(JSON.stringify({ topic: t, event, payload, ref: String(++ref) })); };
  // Each word says which page said it: this page's own presenter and phone remote are two sockets, and Realtime only
  // keeps a socket's own words from coming back to it (lib/talk.mjs leaves out the same page's the same way).
  const say = (w) => raw("broadcast", { type: "broadcast", event: "talk", payload: { ...w, me } });
  const open = () => {
    s = new WebSocket(`${url.replace(/^http/, "ws")}/realtime/v1/websocket?apikey=${encodeURIComponent(key)}&vsn=1.0.0`);
    s.onopen = () => {
      raw("phx_join", { config: { broadcast: { self: false, ack: false }, presence: { key: "" }, private: false } });
      beat = setInterval(() => raw("heartbeat", {}, "phoenix"), 25000);
    };
    s.onmessage = (ev) => {
      let d;
      try { d = JSON.parse(ev.data); } catch { return; }
      if (d.topic !== T) return;
      if (d.event === "phx_reply" && d.payload?.status === "ok" && !joined) { joined = true; waiting.splice(0).forEach(say); }
      else if (d.event === "broadcast" && d.payload?.payload && d.payload.payload.me !== me) { const { me: _, ...w } = d.payload.payload; l.emit(w); }
    };
    s.onclose = () => { clearInterval(beat); joined = false; if (!closed) setTimeout(open, 1000); };
  };
  open();
  return {
    via: "realtime", on: l.on,
    send: (w) => { if (joined) say(w); else { waiting.push(w); if (waiting.length > 4) waiting.shift(); } },
    close: () => { closed = true; clearInterval(beat); try { s.close(); } catch {} },
  };
}

// ---------- the phone

// A phone in a deck that is being presented elsewhere: a bar that says so, and the remote it opens. The remote shows the
// notes of the slide the talk is on, and goes on or back at a tap (at once here; the talk says where it is after).
export function phoneRemote({ deck, link, slides = () => deck().slides.filter((s) => !s.skip) }) {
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
    view.querySelector(".tr-next").textContent = next ? `Next: slide ${i + 2}` : s ? "This is the last slide" : "";
    view.querySelector(".tr-back").disabled = !s || i === 0;
    view.querySelector(".tr-fwd").disabled = !s || i >= l.length - 1;
  }
  return { open, get at() { return at; }, close: () => { bar?.remove(); view?.remove(); } };
}

const clock = (ms) => { const t = Math.floor(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
