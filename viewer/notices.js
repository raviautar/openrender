// A notice from the computer when an agent is done with a render or answered on it while the person looks elsewhere.
// Off until they turn it on (Details in the ··· menu, "Notify me when my agent is done"); the browser asks for its
// permission then, and never before. In a browser's tab and in a render installed as an app alike. No service worker:
// notices come while a page of OpenRender is open, in front or not.
//
//   createWork({now}) -> {sign(evt) -> bool, due(), take()}    which renders an agent worked on and is done with
//   newsOf(work, {changes, now}, {threads}) -> {title, body, chat} | null    what there is to say of one
//   initNotices({A, hosted})  -> {item(): the row, sign(evt): the hosted site's signs}    on a render's page; A null: home
//
// On the computer one page of the browser hears every render's events for all of them (it keeps a lock, and a stream
// that stays while it is hidden: ui.js lets go of a hidden page's own). On the hosted site each page hears its own
// render's signs.

const ON = "oa-notices", QUIET_MS = 45000, ANSWER_MS = 1500, DONE_MS = 1200, BUSY_MS = 10 * 60000;
const enc = encodeURIComponent, nameOf = (a) => String(a?.name || "Your agent").trim().slice(0, 40) || "Your agent";
const clip = (s, n) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; };

// ---------- when there may be something to say, without a page

export function createWork({ now = () => Date.now() } = {}) {
  const at = new Map();       // render id -> {since, last, asked, done, talk}
  const get = (id) => { let w = at.get(id); if (!w) at.set(id, (w = { id, since: now(), last: now(), asked: false, done: null, talk: null })); return w; };
  const dueAt = (w) => Math.min(w.talk != null ? w.talk + ANSWER_MS : Infinity, w.done != null ? w.done + DONE_MS : w.last + (w.asked ? BUSY_MS : QUIET_MS));
  return {
    // evt: an event as /api/events gives it. Whether it was about an agent's work.
    sign(evt) {
      if (!evt?.id) return false;
      if (evt.type === "deleted") { at.delete(evt.id); return false; }
      if (evt.type === "comments") {
        if (!["file", "moved"].includes(evt.change)) get(evt.id).talk = now();
        return true;
      }
      if (evt.type !== "agent" || evt.state === "undone") return false;
      const w = get(evt.id);
      w.last = now();
      if (evt.state === "done") { if (w.done == null) w.done = now(); w.asked = false; } else { w.done = null; if (evt.state === "asked") w.asked = true; }
      return true;
    },
    due() { const all = [...at.values()].map((w) => dueAt(w) - now()); return all.length ? Math.max(0, Math.min(...all)) : null; },
    // The ones to look at now. A comment is looked at soon and the work goes on; the rest is over.
    take() {
      const t = now(), out = [];
      for (const w of [...at.values()]) {
        if (dueAt(w) > t) continue;
        const over = (w.done != null && w.done + DONE_MS <= t) || w.last + (w.asked ? BUSY_MS : QUIET_MS) <= t;
        out.push({ id: w.id, since: w.since, over });
        if (over) at.delete(w.id); else { w.talk = null; }
      }
      return out;
    },
  };
}

// told: when this browser last said something of it. list: GET .../agent; talk: GET .../comments.
export function newsOf({ since, over }, title, list, talk, { told = 0, now = Date.now() } = {}) {
  const ahead = Date.parse(list?.now) - now || 0, from = Math.max(since - 3000, told) + ahead, name = `“${clip(title, 60)}”`;
  const words = (talk?.threads || []).flatMap((t) => (t.messages || []).map((m) => ({ ...m, chat: t.kind === "chat", thread: t.id }))).filter((m) => m.author?.kind === "agent" && Date.parse(m.at) > from).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  if (words[0]) return { title: `${nameOf(words[0].author)} answered on ${name}`, body: clip(words[0].text, 180), chat: words[0].chat, thread: words[0].thread };
  if (!over) return null;
  const did = (list?.changes || []).filter((c) => c.agent?.kind === "agent" && !c.undone && Date.parse(c.at) > from);
  if (!did[0]) return null;
  return { title: `${nameOf(did[0].agent)} is done with ${name}`, body: clip(did[0].summary, 180) };
}

// ---------- on a page

const can = () => typeof Notification === "function" && globalThis.isSecureContext && !!navigator.locks && !matchMedia("(hover: none) and (pointer: coarse)").matches;
const kept = () => { try { return localStorage.getItem(ON) === "on"; } catch { return false; } };
const isOn = () => can() && kept() && Notification.permission === "granted";
const front = () => document.visibilityState === "visible" && document.hasFocus();

export function initNotices({ A = null, hosted = false, toast = () => {}, open = () => {} } = {}) {
  const work = createWork(), told = new Map(), channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("oa-notices") : null;
  channel?.unref?.();      // in node (the tests of home) an open one keeps the process from ending; a browser's has no unref
  let timer = null, es = null, going = null;

  const again = () => { clearTimeout(timer); const d = work.due(); if (d != null) timer = setTimeout(look, d + 30); };
  async function look() {
    for (const w of work.take()) tell(w).catch(() => {});
    again();
  }
  async function tell(w) {
    if (!isOn()) return;
    const get = (p) => fetch(`/api/artifacts/${enc(w.id)}${p}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null), () => null);
    const [a, list, talk] = await Promise.all([A?.id === w.id ? A : get(""), get("/agent"), get("/comments")]);
    if (!a) return;
    const n = newsOf(w, a.title, list, talk, { told: told.get(w.id) || 0 });
    if (!n) return;
    told.set(w.id, Date.now());       // said, or seen by whoever has it in front: either way it isn't news again
    const note = { id: w.id, ...n };
    if (hosted) { if (!front()) show(note); return; }
    // Somebody is looking at it: the page says it itself. Else a page that has it shows the notice, so a click finds it.
    const held = (await navigator.locks.query()).held.map((l) => l.name);
    if (held.includes(`oa-front:${w.id}`)) return;
    if (A?.id !== w.id && channel && held.includes(`oa-page:${w.id}`)) channel.postMessage(note);
    else show(note);
  }
  function show(note) {
    const n = new Notification(note.title, { body: note.body || "", tag: `openrender-${note.id}`, icon: `/viewer/icons/${A?.id === note.id ? A.type : "design"}-192.png` });
    n.onclick = () => { n.close(); window.focus(); if (A?.id === note.id) open(note); else window.open(`/a/${enc(note.id)}${note.chat ? "#chat" : note.thread ? `#comment-${enc(note.thread)}` : ""}`, "_blank"); };
  }
  if (channel) channel.onmessage = (e) => { if (isOn() && A && e.data?.id === A.id && !front()) show(e.data); };

  // Held for as long as this page has the render open, and while it is the one in front.
  let letGo = null;
  const looking = () => {
    if (!A || !isOn()) { letGo?.(); letGo = null; return; }
    if (front() && !letGo) { const p = new Promise((r) => { letGo = r; }); navigator.locks.request(`oa-front:${A.id}`, { mode: "shared" }, () => p).catch(() => {}); }
    else if (!front() && letGo) { letGo(); letGo = null; }
  };
  function start() {
    if (going || !isOn()) return;
    const stop = new AbortController(), forever = new Promise((_, no) => stop.signal.addEventListener("abort", () => no(new Error("off"))));
    going = stop;
    forever.catch(() => {});
    looking();
    if (hosted) return;
    if (A) navigator.locks.request(`oa-page:${A.id}`, { mode: "shared", signal: stop.signal }, () => forever).catch(() => {});
    navigator.locks.request(ON, { signal: stop.signal }, () => {
      es = new EventSource("/api/events");
      es.onmessage = (m) => { try { if (work.sign(JSON.parse(m.data))) again(); } catch {} };
      return forever;
    }).catch(() => {});
  }
  function stop() { going?.abort(); going = null; es?.close(); es = null; clearTimeout(timer); looking(); }

  if (can()) {
    start();
    for (const t of ["focus", "blur"]) addEventListener(t, looking);
    document.addEventListener("visibilitychange", looking);
    addEventListener("storage", (e) => { if (e.key === ON) (isOn() ? start() : stop()); });       // turned on or off in another window
    addEventListener("pagehide", stop);
    addEventListener("pageshow", (e) => { if (e.persisted) start(); });
  }

  async function toggle() {
    if (isOn()) { try { localStorage.removeItem(ON); } catch {} stop(); toast("No more notices from OpenRender in this browser"); return; }
    const answer = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (answer !== "granted") {
      if (answer === "denied") toast("This browser blocks notices from OpenRender. Allow them in the site settings beside the address, then turn this on again.", { ms: 9000 });
      return;
    }
    try { localStorage.setItem(ON, "on"); } catch {}
    start();
    toast(hosted ? "On: when your agent is done with this render or answers while you're elsewhere, this computer says so" : "On: when your agent is done with a render or answers while you're elsewhere, this computer says so. An OpenRender page has to be open.", { ms: 7000 });
  }
  return {
    item: () => (can() ? [{ label: "Notify me when my agent is done", icon: "bell", desc: hosted ? "With this render, or when it answers, while this page is open behind something else" : "With any render, or when it answers, while a page of OpenRender is open behind something else", checked: isOn(), onSelect: toggle }] : []),
    sign(evt) { if (hosted && isOn() && work.sign(evt)) again(); },
  };
}
