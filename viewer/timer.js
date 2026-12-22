// OpenRender shared timer, on a whiteboard: the clock button in the page bar opens a small card with play and
// pause, the time left, + and − a minute (or ↺ to start over once it has run), and a bar along the bottom for
// what is left. The server keeps the timer (lib/timer.mjs), so every open page shows the same countdown, and a
// reload or a second window picks it up where it is. While it runs, the clock button stays blue.

import { icon, toast } from "./ui.js";

const MINUTE = 60000;

export function initTimer(A, { readOnly = false } = {}) {
  const T = { t: null, skew: 0, card: null, tick: null, busy: false };
  const right = document.querySelector(".subbar .right");
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "timer-btn";
  btn.className = "icon-btn";
  btn.setAttribute("aria-label", "Timer");
  btn.setAttribute("aria-haspopup", "dialog");
  btn.setAttribute("aria-expanded", "false");
  btn.dataset.tip = "Timer";
  btn.dataset.tipPos = "left";
  btn.innerHTML = `${icon("clock", 16)}<span class="t-left" hidden></span>`;
  const leftLabel = btn.querySelector(".t-left");
  right.insertBefore(btn, document.querySelector("#comments-split"));
  btn.addEventListener("click", (e) => { e.stopPropagation(); if (T.card) close(); else open(); });

  const now = () => Date.now() + T.skew;
  const left = () => {
    const t = T.t;
    if (!t) return 5 * MINUTE;
    return t.running ? Math.max(0, t.endsAt - now()) : t.remaining;
  };

  async function load() {
    try {
      const r = await fetch(`/api/artifacts/${encodeURIComponent(A.id)}/timer`);
      if (r.ok) take(await r.json());
    } catch {}
  }

  function take(j) {
    if (!j?.timer) return;
    T.skew = (j.now || Date.now()) - Date.now();
    const was = T.t;
    T.t = j.timer;
    if (was?.running && !T.t.running && T.t.remaining === 0) ding();
    sync();
  }

  async function act(action, ms) {
    if (readOnly) { toast("Read-only. Duplicate to edit."); return; }
    if (T.busy) return;
    T.busy = true;
    try {
      const r = await fetch(`/api/artifacts/${encodeURIComponent(A.id)}/timer`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(ms != null ? { action, ms } : { action }),
      });
      const j = await r.json().catch(() => null);
      if (r.ok) take(j); else toast(j?.error || "The timer didn't answer. Try again.", { error: true });
    } catch (e) { toast(e.message, { error: true }); }
    finally { T.busy = false; }
  }

  // ---------- drawing it

  const fmt = (ms) => {
    const s = Math.ceil(ms / 1000);
    return [String(Math.floor(s / 60)).padStart(2, "0"), String(s % 60).padStart(2, "0")];
  };

  // Running or paused part way, the time left shows on the button itself, so it can be seen with the card closed.
  function label() {
    const t = T.t, shown = !!t && (t.running || (t.remaining > 0 && t.remaining !== t.duration));
    leftLabel.hidden = !shown;
    btn.classList.toggle("with-time", shown);
    if (shown) leftLabel.textContent = fmt(left()).join(":");
  }

  function sync() {
    const t = T.t, running = !!t?.running;
    btn.classList.toggle("running", running);
    btn.dataset.tip = running ? `Timer: ${fmt(left()).join(":")} left` : "Timer";
    label();
    clearInterval(T.tick);
    T.tick = null;
    if (running) T.tick = setInterval(() => {
      if (left() <= 0) { T.t = { ...T.t, running: false, remaining: 0, endsAt: null }; ding(); sync(); return; }
      paint();
      label();
      btn.dataset.tip = `Timer: ${fmt(left()).join(":")} left`;
    }, 250);
    if (T.card) build();
  }

  function open() {
    if (T.card) return;
    const el = document.createElement("div");
    el.className = "timer-card";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-label", "Timer");
    document.body.append(el);
    T.card = el;
    btn.setAttribute("aria-expanded", "true");
    el.addEventListener("click", (e) => {
      const b = e.target.closest("[data-t]");
      if (!b) return;
      const a = b.dataset.t;
      if (a === "play") act(T.t?.running ? "pause" : "start");
      else if (a === "plus") act("add", MINUTE);
      else if (a === "minus") act("add", -MINUTE);
      else if (a === "reset") act("reset");
    });
    build();
    place();
    el.querySelector("[data-t='play']")?.focus({ preventScroll: true });
    if (!T.t) load();
  }

  function close() {
    T.card?.remove();
    T.card = null;
    btn.setAttribute("aria-expanded", "false");
  }

  function build() {
    const el = T.card;
    if (!el) return;
    const t = T.t || { duration: 5 * MINUTE, remaining: 5 * MINUTE, running: false };
    const running = !!t.running;
    // Once it has run (paused part way, or run out), ↺ starts over; before that, + and − set the time.
    const started = !running && t.remaining !== t.duration;
    el.classList.toggle("running", running);
    el.classList.toggle("paused", started);
    const ro = readOnly ? ' aria-disabled="true"' : "";
    el.innerHTML = `<button type="button" class="t-play" data-t="play" aria-label="${running ? "Pause" : "Start"}"${ro}>${icon(running ? "pause" : "play", 18)}</button>
      <div class="t-time" aria-live="off"><span class="mm"></span><span class="colon">:</span><span class="ss"></span></div>
      ${started
        ? `<button type="button" class="t-side t-reset" data-t="reset" aria-label="Reset" data-tip="Reset to ${fmt(t.duration).join(":")}"${ro}>${icon("reset", 16)}</button>`
        : `<div class="t-side t-steps"><button type="button" data-t="plus" aria-label="A minute more"${ro}>${icon("plus", 14)}</button><button type="button" data-t="minus" aria-label="A minute less"${ro}>${icon("minus", 14)}</button></div>`}
      <div class="t-bar"><span></span></div>`;
    paint();
  }

  function paint() {
    const el = T.card;
    if (!el) return;
    const t = T.t || { duration: 5 * MINUTE };
    const ms = left();
    const [m, s] = fmt(ms);
    el.querySelector(".mm").textContent = m;
    el.querySelector(".ss").textContent = s;
    const frac = t.duration ? Math.max(0, Math.min(1, ms / t.duration)) : 0;
    el.querySelector(".t-bar span").style.width = `${frac * 100}%`;
  }

  function place() {
    const el = T.card;
    if (!el) return;
    const r = (btn.offsetParent ? btn : document.querySelector("#more-btn") || btn).getBoundingClientRect();      // a phone has it under ···
    const w = el.offsetWidth;
    // Not over the side panel when it is open: then it sits just left of it.
    const side = document.querySelector("#side-panel:not([hidden])");
    const sr = side?.getBoundingClientRect();
    const maxRight = sr && sr.width ? sr.left - 8 : innerWidth - 8;
    el.style.left = Math.max(8, Math.min(maxRight - w, r.right - w + 40)) + "px";
    el.style.top = r.bottom + 8 + "px";
  }

  // Time's up: the button and the card flash for a moment.
  function ding() {
    btn.classList.remove("done");
    void btn.offsetWidth;
    btn.classList.add("done");
    T.card?.classList.add("done");
    setTimeout(() => { btn.classList.remove("done"); T.card?.classList.remove("done"); }, 2400);
  }

  document.addEventListener("pointerdown", (e) => {
    if (T.card && !T.card.contains(e.target) && !btn.contains(e.target)) close();
  }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && T.card) { e.stopPropagation(); close(); } }, true);
  window.addEventListener("resize", place);

  load();

  return {
    onEvent(evt) { if (evt.type === "timer" && evt.id === A.id) take(evt); },
    load, open, close,
    get state() { return T.t; },
  };
}
