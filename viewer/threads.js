// OpenRender threads on an artifact page: the comments and chat messages of one artifact, kept live from
// /api/events. comments.js and chat.js draw them.

import { draftStore } from "./comment-drafts.js";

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

// A thread's state for the person: resolved, answered (the agent spoke last) or open.
export function statusOf(t) {
  if (t.resolved) return "resolved";
  return t.messages[t.messages.length - 1]?.author?.kind === "agent" ? "answered" : "open";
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
      do {
        again = false;
        try {
          const j = await req("GET", base);
          T.user = j.user || T.user;
          setMe(T.user);
          T.threads = PLAIN ? [] : j.threads || [];
          T.loaded = true;
          wentOn();
        } catch {}
      } while (again);
      loading = null;
      notify();
    })();
    return loading;
  }

  // A thread the server sent back: in place at once, before its event arrives.
  function upsert(t) {
    if (!t?.id) return t;
    if (t.deleted) T.threads = T.threads.filter((x) => x.id !== t.id);
    else {
      const i = T.threads.findIndex((x) => x.id === t.id);
      if (i >= 0) T.threads[i] = t; else T.threads.push(t);
    }
    notify();
    return t;
  }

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
      const t = T.threads.find((x) => x.messages.some((m) => m.id === mid));
      if (!t) continue;
      let body = {};
      try { body = JSON.parse(words)[1] || {}; } catch {}
      const key = t.messages[0].id !== mid ? `reply:${t.id}` : t.kind === "chat" ? "chat" : "new", d = drafts.get(key);
      const at = d?.anchor || {}, same = Object.keys(at).every((k) => k === "inside" || k === "element" || JSON.stringify(at[k]) === JSON.stringify(body.anchor?.[k]));
      if (d && same && String(d.text ?? d).trim() === body.text) drafts.set(key, null);
      if (t.resolved || t.messages.at(-1).id !== mid || (t.kind === "chat" && chats.some((c) => c !== t && c.createdAt > t.createdAt))) forget(words);
    }
  }
  async function post(url, body) {
    const words = asWords(url, body), mid = mine.get(words) ?? stored()[words] ?? newId();
    remember(words, mid);
    let t;
    try { t = await req("POST", url, { ...body, mid }); } catch (e) {
      if (e.status && e.status < 500) forget(words); else load();
      throw e;
    }
    forget(words);
    return upsert(t);
  }

  let timer = null;
  function onEvent(evt) {
    if (evt.type === "comments" && evt.id === artifactId) {
      clearTimeout(timer);
      timer = setTimeout(load, 30);
    }
  }

  const tUrl = (tid) => `${base}/${enc(tid)}`;
  const api = {
    get state() { return T; },
    load, onEvent,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    comments: () => T.threads.filter((t) => t.kind !== "chat"),
    chats: () => T.threads.filter((t) => t.kind === "chat"),
    thread: (tid) => T.threads.find((t) => t.id === tid) || null,
    create: (body) => post(base, body),
    reply: (tid, text) => post(`${tUrl(tid)}/messages`, { text }),
    edit: (tid, mid, text) => req("PATCH", `${tUrl(tid)}/messages/${enc(mid)}`, { text }).then(upsert),
    removeMessage: (tid, mid) => req("DELETE", `${tUrl(tid)}/messages/${enc(mid)}`).then((r) => upsert(r.deleted ? { id: tid, deleted: true } : r)),
    removeThread: (tid) => req("DELETE", tUrl(tid)).then(() => upsert({ id: tid, deleted: true })),
    resolve: (tid, resolved = true) => req("PATCH", tUrl(tid), { resolved }).then(upsert),
    moveAnchor: (tid, anchor) => req("PATCH", tUrl(tid), { anchor }).then(upsert),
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
