// OpenRender threads on an artifact page: the comments and chat messages of one artifact, kept live from
// /api/events. comments.js and chat.js draw them.

import { draftStore } from "./comment-drafts.js";
import { toast } from "./ui.js";

const enc = encodeURIComponent;
const newId = () => "m" + Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join("");

// A comment that can't reach the server says so within half a minute (the words stay in the box), instead of
// leaving its send arrow waiting for good.
const WAIT_MS = 30000;

async function req(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined,
      ...(typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(WAIT_MS) } : {}),
    });
  } catch (e) {
    if (e?.name === "TimeoutError" || e?.name === "AbortError") throw new Error("Couldn't reach OpenRender. Your words are kept. Try again.");
    throw new Error(navigator.onLine === false ? "You're offline. Your words are kept. Try again when you're back." : "Couldn't reach OpenRender. Your words are kept. Try again.");
  }
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) throw Object.assign(new Error(data?.error || "OpenRender couldn't do that just now. Try again."), { status: res.status });
  return data;
}

// A thread's state for the person: resolved; asks (it waits for him: the agent opened it, or its last words end in a
// question to him, and he has said nothing since); answered (he asked, the agent answered last); open (his words are
// the last: it waits for the agent). Kept in step with lib/comments.mjs stateOf, which says it to the agent.
export const asksQuestion = (text) => /\?[\s"'”’»)\]*_]*$/.test(String(text || ""));
export function statusOf(t) {
  if (t.resolved) return "resolved";
  const ms = t.messages || [], last = ms[ms.length - 1];
  if (last?.author?.kind !== "agent") return "open";
  const his = ms.some((m) => m.author?.kind !== "agent");
  return !his || asksQuestion(last.text) ? "asks" : "answered";
}

// ?plain: the page as anybody may see it, for the picture that goes with a link to it: no comments, no suggestions.
export const PLAIN = new URLSearchParams(globalThis.location?.search || "").has("plain");

export function createThreads(artifactId) {
  const base = `/api/artifacts/${enc(artifactId)}/comments`;
  const T = {
    id: artifactId, user: { name: "You", kind: "person" }, threads: [], loaded: false,
  };
  const subs = new Set();
  const notify = () => { for (const fn of subs) { try { fn(T); } catch (e) { console.error(e); } } };

  let loading = null, again = false;
  async function load() {
    if (loading) { again = true; return loading; }
    loading = (async () => {
      let ok = false;
      do {
        again = false;
        try {
          const j = await req("GET", base);
          T.user = j.user || T.user;
          setMe(T.user);
          server = PLAIN ? [] : j.threads || [];
          seen.clear();
          show();
          T.loaded = true;
          wentOn();
          if (waiting().length) setTimeout(flush, 0);      // it answered: what waits can go
          ok = true;
        } catch { ok = false; }
      } while (again);
      loading = null;
      notify();
      return ok;
    })();
    return loading;
  }

  // The threads as the server last said, and as shown: with what waits for a connection (below) among them.
  let server = [];
  // A thread the server sent back: in place at once, before its event arrives.
  function upsert(t) {
    if (!t?.id) return t;
    if (t.deleted) server = server.filter((x) => x.id !== t.id);
    else {
      const i = server.findIndex((x) => x.id === t.id);
      if (i >= 0) server[i] = t; else server.push(t);
    }
    show();
    notify();
    return T.threads.find((x) => x.id === t.id) || t;
  }

  // ---------- what waits for a connection
  // A comment, a reply or a chat message posted with no connection (no answer at all; a server that answers with an
  // error is said as before) waits in this browser and is shown at once, marked waiting. It goes by itself, in the order
  // written: when the browser is online again, when the comments are read again, every 20 s, and when the page is
  // opened again, closed meanwhile or not. It keeps the id it was given (mid), so sent by two tabs, or sent again after
  // an answer that was lost, it is there once. A waiting thread's id is "w" and that id; a reply to it waits behind it.
  const OUT = `oa-outbox:${artifactId}`, AGAIN_MS = 20000;
  const waiting = () => { try { const v = JSON.parse(localStorage.getItem(OUT)); return Array.isArray(v) ? v.filter((e) => e && typeof e.mid === "string") : []; } catch { return []; } };
  const setWaiting = (list) => { try { if (list.length) localStorage.setItem(OUT, JSON.stringify(list)); else localStorage.removeItem(OUT); } catch {} };
  const isWaiting = (tid) => typeof tid === "string" && tid.startsWith("w");
  // The thread a reply goes to: a waiting one's own id once it got there.
  const realId = (tid) => (isWaiting(tid) ? server.find((t) => t.messages[0]?.id === tid.slice(1))?.id || tid : tid);
  // A comment that waited here, as last shown: another tab of this render may send it (one outbox), and until this tab
  // reads the server's list again it is still shown here, so a reply can be written on it.
  const seen = new Map();
  function show() {
    const list = server.map((t) => ({ ...t })), out = waiting(), msg = (e) => ({ id: e.mid, author: T.user, text: e.body.text, at: e.at, waiting: true });
    for (const e of out) {
      if (e.tid || list.some((t) => t.messages[0]?.id === e.mid)) continue;          // there already: its answer was lost
      const t = { id: "w" + e.mid, kind: e.body.kind === "chat" ? "chat" : "comment", anchor: e.body.anchor ?? (e.body.kind === "chat" ? null : { x: 0, y: 0 }), page: e.body.page ?? null, createdAt: e.at, resolved: false, waiting: true, messages: [msg(e)] };
      seen.set(t.id, t);
      list.push({ ...t });
    }
    for (const [id, t] of seen) if (!list.some((x) => x.id === id || x.messages[0]?.id === id.slice(1))) list.push({ ...t });
    for (const e of out) {
      if (!e.tid) continue;
      const t = list.find((x) => x.id === realId(e.tid) || x.id === e.tid);
      if (t && !t.messages.some((x) => x.id === e.mid)) t.messages = [...t.messages, msg(e)];
    }
    T.threads = list;
  }
  let retry = null;
  function wait(entry, what) {
    const first = !waiting().length;
    if (!waiting().some((e) => e.mid === entry.mid)) setWaiting([...waiting(), entry]);
    show();
    notify();
    // Said once: what is written after it shows "Waiting for the connection" where it is.
    if (first) toast(`No connection. Your ${what} waits here and goes by itself when you're back.`, { ms: 6000 });
    later();
    return T.threads.find((t) => t.id === (entry.tid ? realId(entry.tid) : "w" + entry.mid) || t.id === entry.tid) || null;
  }
  function later() { clearTimeout(retry); if (waiting().length) retry = setTimeout(flush, AGAIN_MS); }
  let flushing = null;
  function flush() {
    if (flushing) return flushing;
    flushing = (async () => {
      let sent = 0;
      for (;;) {
        const e = waiting()[0];
        if (!e) break;
        const tid = e.tid ? realId(e.tid) : null;
        // A reply to a comment that waited and isn't waiting here any more: another tab of this render sent it (its
        // replies go to the comment that tab made), or it went and was deleted since. Only the server's own list says
        // which; until it can be read the reply waits. (One refused, or taken back while waiting, took its replies along.)
        if (tid && isWaiting(tid)) {
          let j;
          try { j = await req("GET", base); } catch (er) { if (!er.status || er.status >= 500) break; }
          if (j) { server = PLAIN ? [] : j.threads || []; seen.clear(); }
          if (!isWaiting(realId(e.tid))) continue;
          drop(e.mid);
          toast(`Your reply “${String(e.body.text).slice(0, 60)}” couldn't go: the comment it answers was deleted.`, { error: true, ms: 30000, action: { label: "Copy your words", onClick: () => { navigator.clipboard?.writeText(e.body.text).catch(() => {}); } } });
          continue;
        }
        try {
          const t = await req("POST", tid ? `${tUrl(tid)}/messages` : base, { ...e.body, mid: e.mid });
          setWaiting(waiting().filter((x) => x.mid !== e.mid));        // (its replies waiting behind it go next)
          if (e.words) forget(e.words);       // there: the same words again are new ones
          if (t?.id) { const i = server.findIndex((x) => x.id === t.id); if (i >= 0) server[i] = t; else server.push(t); }
          sent++;
        } catch (er) {
          if (er.status && er.status < 500) {
            drop(e.mid);
            toast(`Your ${e.tid ? "reply" : "comment"} “${String(e.body.text).slice(0, 60)}” couldn't go: ${er.message}`, { error: true, ms: 10000, action: { label: "Copy your words", onClick: () => { navigator.clipboard?.writeText(e.body.text).catch(() => {}); } } });
            continue;
          }
          break;           // still no connection, or the server is unwell: later
        }
      }
      show();
      notify();
      if (sent) toast(sent === 1 ? "Sent what you wrote without a connection" : `Sent the ${sent} things you wrote without a connection`);
    })().finally(() => { flushing = null; later(); });
    return flushing;
  }
  function drop(mid) {
    seen.delete("w" + mid);
    const list = waiting();
    // A waiting comment taken back takes the replies waiting on it along.
    setWaiting(list.filter((e) => e.mid !== mid && e.tid !== "w" + mid));
  }
  if (typeof addEventListener === "function") addEventListener("online", () => { if (waiting().length) flush(); });

  // A message on its way, or that may have got there although no answer came, keeps its id, so the same words sent once
  // more are there once (lib/comments.mjs). Kept in this browser: the page may be closed or read again in between.
  const KEY = `oa-unanswered:${artifactId}`, mine = new Map();      // what was sent, as text -> the id it went with
  const stored = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return v && typeof v === "object" ? v : {}; } catch { return {}; } };
  const keep = (list) => { try { if (list.length) localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(list.slice(-20)))); else localStorage.removeItem(KEY); } catch {} };
  const others = (words) => Object.entries(stored()).filter(([k]) => k !== words);
  const remember = (words, mid) => { mine.set(words, mid); keep([...others(words), [words, mid]]); };
  const forget = (words) => { mine.delete(words); if (Object.hasOwn(stored(), words)) keep(others(words)); };
  // What the page adds to a place by itself, a moment after it was clicked, is not what was written.
  const asWords = (url, body) => JSON.stringify([url, body.anchor ? { ...body, anchor: { ...body.anchor, inside: undefined, element: undefined } } : body]);
  // Those that are there: their words are no draft any more. With the talk gone on after it, the same words are new ones.
  function wentOn() {
    const chats = api.chats(), drafts = draftStore(artifactId);
    for (const [words, mid] of new Map([...Object.entries(stored()), ...mine])) {
      const t = server.find((x) => x.messages.some((m) => m.id === mid));
      if (!t) continue;
      let body = {};
      try { body = JSON.parse(words)[1] || {}; } catch {}
      const key = t.messages[0].id !== mid ? `reply:${t.id}` : t.kind === "chat" ? "chat" : "new", d = drafts.get(key);
      const at = d?.anchor || {}, same = Object.keys(at).every((k) => k === "inside" || k === "element" || JSON.stringify(at[k]) === JSON.stringify(body.anchor?.[k]));
      if (d && same && String(d.text ?? d).trim() === body.text) drafts.set(key, null);
      if (t.resolved || t.messages.at(-1).id !== mid || (t.kind === "chat" && chats.some((c) => c !== t && c.createdAt > t.createdAt))) forget(words);
    }
  }
  // tid: the thread a reply goes to (null: a new thread).
  async function post(url, body, tid = null) {
    const words = asWords(url, body), mid = mine.get(words) ?? stored()[words] ?? newId();
    const what = tid ? "reply" : body.kind === "chat" ? "message" : "comment";
    const entry = { mid, body, words, at: new Date().toISOString(), ...(tid ? { tid } : {}) };
    // Behind what waits already, or a reply to a thread still waiting: it waits too, so all go in the order written.
    remember(words, mid);
    // A reply to a comment that waited, which another tab sent meanwhile: the server's list says where it went.
    if (isWaiting(realId(tid)) && !waiting().some((e) => "w" + e.mid === tid) && navigator.onLine !== false) {
      await load();
      if (!isWaiting(realId(tid))) url = `${tUrl(realId(tid))}/messages`;
    }
    if (waiting().length || isWaiting(realId(tid))) { const t = wait(entry, what); flush(); return t; }
    let t;
    try { t = await req("POST", url, { ...body, mid }); } catch (e) {
      if (!e.status) return wait(entry, what);       // no answer at all: no connection (the same words again are this one)
      if (e.status < 500) forget(words); else load();
      throw e;
    }
    forget(words);
    return upsert(t);
  }
  // A waiting message changed or taken back before it went.
  function changeWaiting(mid, set) {
    const list = waiting(), e = list.find((x) => x.mid === mid);
    if (!e) return null;
    Object.assign(e.body, set);
    setWaiting(list);
    show();
    notify();
    return T.threads.find((t) => t.messages.some((m) => m.id === mid)) || null;
  }
  const notYet = () => Promise.reject(new Error("This comment hasn't gone out yet: it can be resolved once it has."));

  let timer = null;
  function onEvent(evt) {
    if (evt.type === "comments" && evt.id === artifactId) {
      clearTimeout(timer);
      timer = setTimeout(load, 30);
    }
  }

  const tUrl = (tid) => `${base}/${enc(tid)}`;
  // A reply on its way, by thread: Resolve (or Reopen) goes after it, or the reply, arriving second, would open the
  // thread again on the server (a reply reopens a resolved thread).
  const sending = new Map();
  const after = (tid, p) => { const key = realId(tid); sending.set(key, p); const done = () => { if (sending.get(key) === p) sending.delete(key); }; p.then(done, done); return p; };
  const once = (tid) => (sending.get(realId(tid)) || Promise.resolve()).catch(() => {});
  const api = {
    get state() { return T; },
    load, onEvent,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    comments: () => T.threads.filter((t) => t.kind !== "chat"),
    chats: () => T.threads.filter((t) => t.kind === "chat"),
    // (A waiting thread's id still finds it once it went.)
    thread: (tid) => T.threads.find((t) => t.id === tid) || T.threads.find((t) => t.id === realId(tid)) || null,
    create: (body) => post(base, body),
    reply: (tid, text) => after(tid, post(`${tUrl(realId(tid))}/messages`, { text }, tid)),
    // How many wait for a connection; flush(): send them now (they also go by themselves).
    waitingCount: () => waiting().length,
    flush,
    edit: (tid, mid, text) => (waiting().some((e) => e.mid === mid) ? Promise.resolve(changeWaiting(mid, { text })) : req("PATCH", `${tUrl(realId(tid))}/messages/${enc(mid)}`, { text }).then(upsert)),
    removeMessage: (tid, mid) => {
      if (waiting().some((e) => e.mid === mid)) { drop(mid); show(); notify(); return Promise.resolve(T.threads.find((t) => t.id === tid) || { id: tid, deleted: true }); }
      return req("DELETE", `${tUrl(realId(tid))}/messages/${enc(mid)}`).then((r) => upsert(r.deleted ? { id: tid, deleted: true } : r));
    },
    removeThread: (tid) => {
      if (isWaiting(realId(tid))) { drop(tid.slice(1)); show(); notify(); return Promise.resolve(); }
      return req("DELETE", tUrl(realId(tid))).then(() => upsert({ id: realId(tid), deleted: true }));
    },
    resolve: (tid, resolved = true) => (isWaiting(realId(tid)) ? notYet() : once(tid).then(() => req("PATCH", tUrl(realId(tid)), { resolved })).then(upsert)),
    moveAnchor: (tid, anchor) => (isWaiting(realId(tid)) ? Promise.resolve(changeWaiting(tid.slice(1), { anchor })) : req("PATCH", tUrl(realId(tid)), { anchor }).then(upsert)),
    resolveAll: () => req("POST", `${base}/resolve-all`).then((r) => { load(); return r; }),
  };
  return api;
}

// ---------- shared bits of the comment and chat views

const AVATAR_COLORS = ["var(--accent)", "var(--purple)", "#2f8fd8", "#5b5fe0", "#8a4fd8"];
export function avatarColor(author) {
  if (author?.kind === "agent") return "var(--agent)";
  author = shown(author);
  let h = 0;
  for (const ch of String(author?.name || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
export const initial = (author) => (String(author?.name || "?").trim()[0] || "?").toUpperCase();

// The person on this page ({name, avatar?}: the signed-in account, or the server's configured user), from the
// comments read. Their own messages and versions show their photo, else the first letter of their name.
let ME = null;
export function setMe(u) { ME = u && typeof u.name === "string" ? { name: u.name, avatar: photoUrl(u.avatar) } : null; }
export const me = () => ME;
const photoUrl = (v) => (typeof v === "string" && /^https:\/\/[^\s"'<>]+$/.test(v) ? v : null);
// An author as shown: the person on this page when it is them, by name or by "You" (what a person was called
// before the server knew their name; one person writes on a server, so it is them).
// A name is the person's own when it matches, or is a whole email address whose name part matches (an email sign-up
// was called by the whole address before it was called by its name part).
export const sameName = (a, b) => a === b || (typeof a === "string" && a.includes("@") && a.split("@")[0] === b);
export function shown(author) {
  if (!author || author.kind === "agent" || !ME) return author;
  if (!sameName(author.name, ME.name) && author.name !== "You" && author.name) return author;
  return { ...author, name: ME.name, avatar: photoUrl(author.avatar) || ME.avatar };
}
// What goes inside an avatar circle: the person's photo, else the first letter of their name. A photo that won't
// load falls back to the letter, and isn't tried again on this page.
const broken = new Set();
export function face(author) {
  const a = shown(author);
  const letter = initial(a).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const src = a?.kind !== "agent" ? photoUrl(a?.avatar) : null;
  if (!src || broken.has(src)) return letter;
  return `<img class="av-img" src="${src.replace(/&/g, "&amp;")}" alt="" referrerpolicy="no-referrer" draggable="false" data-letter="${letter}">`;
}
if (typeof document !== "undefined") {
  document.addEventListener("error", (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.classList.contains("av-img")) return;
    broken.add(img.getAttribute("src"));
    img.replaceWith(document.createTextNode(img.dataset.letter || "?"));
  }, true);
}

// "now", "5m", "3h", "Dec 9"
export function shortTime(iso) {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 45) return "now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  // Older than this year: the year too, so last December doesn't read as this one.
  const d = new Date(t);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
}
