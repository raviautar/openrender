// OpenRender threads on an artifact page: the comments and chat messages of one artifact, kept live from
// /api/events, and whether an agent is listening. comments.js and chat.js draw them.

const enc = encodeURIComponent;

async function req(method, url, body) {
  const res = await fetch(url, {
    method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) throw new Error(data?.error || `${res.status} ${res.statusText}`);
  return data;
}

// A thread's state for the person: resolved, sent (waiting for the agent), answered, queued or open.
export function statusOf(t) {
  if (t.resolved) return "resolved";
  const agentAt = t.messages.filter((m) => m.author?.kind === "agent").map((m) => m.at).sort().pop() || "";
  if (t.sentAt && agentAt < t.sentAt) return "sent";
  if (t.queued) return "queued";
  if (t.sentAt) return "answered";
  return "open";
}

// Person messages written after the agent last saw the thread: worth sending again.
export function hasUnsent(t) {
  if (!t.sentAt) return true;
  const last = t.messages[t.messages.length - 1];
  return last?.author?.kind === "person" && last.at > t.sentAt;
}

export function createThreads(artifactId) {
  const base = `/api/artifacts/${enc(artifactId)}/comments`;
  const T = {
    id: artifactId, user: { name: "You", kind: "person" }, threads: [], listening: false, loaded: false,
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
          T.threads = j.threads || [];
          T.loaded = true;
        } catch {}
      } while (again);
      loading = null;
      notify();
    })();
    return loading;
  }

  async function agents() {
    try { T.listening = !!(await req("GET", "/api/agents")).listening; notify(); } catch {}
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

  let timer = null;
  function onEvent(evt) {
    if (evt.type === "agents") { T.listening = !!evt.listening; notify(); return; }
    if (evt.type === "comments" && evt.id === artifactId) {
      clearTimeout(timer);
      timer = setTimeout(load, 30);
    }
  }

  const tUrl = (tid) => `${base}/${enc(tid)}`;
  const api = {
    get state() { return T; },
    load, agents, onEvent,
    subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
    comments: () => T.threads.filter((t) => t.kind !== "chat"),
    chats: () => T.threads.filter((t) => t.kind === "chat"),
    thread: (tid) => T.threads.find((t) => t.id === tid) || null,
    queuedCount: () => T.threads.filter((t) => t.kind !== "chat" && t.queued && !t.resolved).length,
    create: (body) => req("POST", base, body).then(upsert),
    reply: (tid, text, queued = false) => req("POST", `${tUrl(tid)}/messages`, { text, ...(queued ? { queued: true } : {}) }).then(upsert),
    edit: (tid, mid, text) => req("PATCH", `${tUrl(tid)}/messages/${enc(mid)}`, { text }).then(upsert),
    removeMessage: (tid, mid) => req("DELETE", `${tUrl(tid)}/messages/${enc(mid)}`).then((r) => upsert(r.deleted ? { id: tid, deleted: true } : r)),
    removeThread: (tid) => req("DELETE", tUrl(tid)).then(() => upsert({ id: tid, deleted: true })),
    resolve: (tid, resolved = true) => req("PATCH", tUrl(tid), { resolved }).then(upsert),
    queue: (tid, queued = true) => req("PATCH", tUrl(tid), { queued }).then(upsert),
    send: (threads) => req("POST", `${base}/send`, threads ? { threads } : {}).then((r) => { load(); return r; }),
    sendOne: (tid) => req("POST", `${tUrl(tid)}/send`).then((r) => { load(); return r; }),
    resolveAll: () => req("POST", `${base}/resolve-all`).then((r) => { load(); return r; }),
  };
  // Whether an agent is listening changes with time too, not only with events.
  setInterval(agents, 30000);
  return api;
}

// ---------- shared bits of the comment and chat views

const AVATAR_COLORS = ["var(--accent)", "var(--purple)", "#2f8fd8", "#5b5fe0", "#8a4fd8"];
export function avatarColor(author) {
  if (author?.kind === "agent") return "var(--agent)";
  let h = 0;
  for (const ch of String(author?.name || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
export const initial = (author) => (String(author?.name || "?").trim()[0] || "?").toUpperCase();

// "now", "5m", "3h", "Dec 9"
export function shortTime(iso) {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 45) return "now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
