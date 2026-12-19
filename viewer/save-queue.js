// OpenRender: edits on their way to the server, kept until it has them. The sheet, whiteboard and deck pages share it.
//
// An edit is a batch {id, ops}, sent in order. When the server can't be reached, hangs or breaks (no answer, a 5xx),
// the batch stays at the head of the queue and is sent again: after 1 s, then up to every 15 s, at once when the
// browser is back online or the page is looked at again. Only a plain no (a 4xx) takes it off the queue. The same id
// goes along each time, so a batch the server did apply before its answer was lost is not applied twice
// (lib/batches.mjs).
//
// Leaving the page: leave() sends what is left in a request that outlives it, and keeps a copy in this browser's
// storage; recover() on the next visit sends what never arrived.
//
//   const q = createSaveQueue({url, client, storeKey, onSaved(answer, batches), onRefused(message, batches), onState(state)});
//   q.add(ops, meta) -> batch {id, ops, meta, done: a promise of the answer, or null when refused}
//   state: {state: "idle" | "saving" | "waiting", offline?, message?}

const MAX_TOGETHER = 200;            // batches in one request, where the page lets them go together
const KEEPALIVE_BYTES = 60 * 1024;   // a browser lets a request outlive its page up to 64 KB
const FOREVER = 2 ** 31 - 1;         // the longest a timer runs
// A request of several batches, refused: each by itself.
export function partsOf({ ops, parts }) { let i = 0; return parts.map((p) => ({ id: p.id, ops: ops.slice(i, (i += p.n)) })); }
const newId = () => "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);

export function createSaveQueue({
  url, client, storeKey = null, together = false, body = () => ({}),
  onSaved = () => {}, onRefused = () => {}, onState = () => {},
  fetch: send = (...a) => globalThis.fetch(...a), storage = null, online = () => globalThis.navigator?.onLine !== false,
  again = [],                // more statuses that mean "later", not "no" (409: the file is being written)
  timeout = (bytes, tries) => (20000 + bytes / 20) * (1 + tries), wait = (tries) => Math.min(15000, 1000 * 2 ** (tries - 1)),
}) {
  const queue = [];          // batches not yet saved; the first head.length of them are the request under way
  let head = null;           // {id, batches}: what goes next, the same each time it is tried
  let busy = false, tries = 0, timer = null, kept = false, stopped = false, typing = null;
  let state = { state: "idle" };
  const store = () => { try { return storage || globalThis.localStorage || null; } catch { return null; } };
  const slot = storeKey && `${storeKey}:${client}`;

  function setState(s) {
    const was = state;
    state = s;
    if (was.state !== s.state || was.message !== s.message || was.offline !== s.offline) onState(s, was);
  }

  function batch(id, ops, meta, more) {
    const b = { id, ops, meta, ...more };
    b.done = new Promise((r) => { b.settle = r; });
    return b;
  }
  function add(ops, meta = {}, id = newId()) {
    const b = batch(id, ops, meta);
    queue.push(b);
    if (state.state === "idle") setState({ state: "saving" });
    queueMicrotask(flush);
    return b;
  }

  function takeHead() {
    if (head) return head;
    if (!queue.length) return null;
    let n = 1;
    while (together && !queue[0].alone && n < queue.length && n < MAX_TOGETHER && !queue[n].alone) n++;
    const batches = queue.slice(0, n);
    head = { id: batches.length === 1 ? batches[0].id : newId(), batches };
    return head;
  }

  // One try -> {answer} | {refused: message} | {failed: message}
  async function attempt(h) {
    const text = JSON.stringify({ ops: h.batches.flatMap((b) => b.ops), batch: h.id, client, ...body() });
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), Math.min(FOREVER, timeout(text.length, tries)));
    try {
      const res = await send(url, { method: "POST", headers: { "content-type": "application/json" }, body: text, signal: ctl.signal });
      const j = await res.json().catch(() => null);
      if (res.ok && j) return { answer: j };
      const message = j?.error || `${res.status} ${res.statusText || ""}`.trim();
      // Signed out, too many at once, a slow request, others saving at that moment (again): the edit itself is fine, so it waits.
      if (res.ok || res.status >= 500 || j?.again || [401, 408, 425, 429, ...again].includes(res.status)) return { failed: message, said: !!j?.error };
      // Not there: it may be a render of an account that isn't the one signed in now.
      if (res.status === 404 && /^no artifact /.test(message)) return { failed: "this render can't be opened right now", said: true };
      return { refused: message };
    } catch (e) {
      return { failed: e?.name === "AbortError" ? "it did not answer in time" : e?.message || "no connection" };
    } finally { clearTimeout(t); }
  }

  async function flush() {
    if (busy || stopped) return;
    const h = takeHead();
    if (!h) { setState({ state: "idle" }); return; }
    clearTimeout(timer);
    timer = null;
    busy = true;
    const r = await attempt(h);
    busy = false;
    if (r.failed != null) {
      tries++;
      setState({ state: "waiting", offline: !online(), message: r.said ? r.failed : null });
      timer = setTimeout(flush, wait(tries));
      return;
    }
    tries = 0;
    head = null;
    if (r.refused != null && h.batches.length > 1) {
      // One of them is at fault: each goes by itself, so the others are saved.
      for (const b of h.batches) b.alone = true;
    } else if (r.refused != null && h.batches[0].parts) {
      const was = h.batches[0], list = partsOf(was).map((p) => batch(p.id, p.ops, was.meta, { alone: true }));
      queue.splice(0, 1, ...list);
      Promise.all(list.map((b) => b.done)).then((all) => was.settle(all.find(Boolean) || null));
    } else {
      queue.splice(0, h.batches.length);
      if (kept) write();
      for (const b of h.batches) b.settle(r.answer || null);
      if (r.refused != null) await onRefused(r.refused, h.batches); else await onSaved(r.answer, h.batches);
    }
    if (queue.length) setState({ state: "saving" });
    flush();
  }
  // Try now, not when the timer says.
  function kick() { if (queue.length && !busy) { tries = Math.min(tries, 1); flush(); } }

  // What is not saved yet, as requests {id, ops}: the one under way keeps its id, and says which batches it joins (parts:
  // [{id, n: how many of the ops}]), for when it is refused.
  const unit = (b) => ({ id: b.id, ops: b.ops, ...(b.parts ? { parts: b.parts } : {}) });
  function units() {
    const n = head ? head.batches.length : 0;
    return [...(n > 1 ? [{ id: head.id, ops: head.batches.flatMap((b) => b.ops), parts: head.batches.map((b) => ({ id: b.id, n: b.ops.length })) }] : []), ...queue.slice(n > 1 ? n : 0).map(unit)];
  }
  // Sent or kept under its own id, a batch goes by that id from then on: joined with others under a new one, the server
  // could not tell that it had it already.
  const ownIds = () => { for (const b of queue) b.alone = true; };
  // draft: ops for what is being typed right now, so they are not lost with a page that is closed while it's away.
  // It stays in what is kept until the next keep, also when the batches before it are saved meanwhile.
  function keep(draft = null) {
    typing = draft?.length ? { id: newId(), ops: draft } : null;
    write();
  }
  function write() {
    if (!slot) return;
    const list = [...units(), ...(typing ? [typing] : [])];
    ownIds();
    try {
      if (list.length) { store()?.setItem(slot, JSON.stringify({ at: Date.now(), batches: list })); kept = true; }
      else { store()?.removeItem(slot); kept = false; }
    } catch { /* storage full or not allowed: the queue lives as long as the page */ }
  }
  function leave() {
    const list = units();
    keep();
    if (!list.length) return;
    ownIds();
    const text = JSON.stringify({ batches: list, client, ...body() });
    if (text.length > KEEPALIVE_BYTES) return;
    try { Promise.resolve(send(url, { method: "POST", headers: { "content-type": "application/json" }, body: text, keepalive: true })).catch(() => {}); } catch {}
  }
  // Would closing the page now lose the sending of something (it is kept in this browser all the same)?
  const atRisk = () => queue.length > 0 && (state.state === "waiting" || JSON.stringify(units()).length > KEEPALIVE_BYTES);

  // What an earlier visit could not send -> {saved, refused: [message], waiting: [batch]}. The waiting ones are in the
  // queue again (the server can't be reached now either), for the page to show on top of what it read.
  async function recover() {
    const out = { saved: 0, refused: [], waiting: [] };
    const st = store();
    if (!st || !storeKey) return out;
    const keys = [];
    for (let i = 0; i < st.length; i++) if (st.key(i)?.startsWith(storeKey + ":")) keys.push(st.key(i));
    // Nothing kept: nothing to wait for. (The browser that takes a board's picture never gets an answer about the pages
    // open, and its picture came out with no items on it.)
    if (!keys.length) return out;
    const found = [], open = await openPages();
    for (const k of keys) {
      if (open.has(k)) continue;
      try { const v = JSON.parse(st.getItem(k)); if (Array.isArray(v?.batches)) found.push({ k, ...v }); } catch {}
    }
    found.sort((a, b) => a.at - b.at);
    for (const f of found) {
      const list = [...f.batches];
      while (list.length) {
        const u = list.shift();
        const r = out.waiting.length ? { failed: "" } : await attempt({ id: u.id, batches: [u] });
        if (r.answer) { if (!r.answer.repeated) out.saved++; }
        else if (r.refused != null) { if (u.parts) list.unshift(...partsOf(u)); else out.refused.push(r.refused); }
        else { const b = batch(u.id, u.ops, { recovered: true }, { alone: true, ...(u.parts ? { parts: u.parts } : {}) }); queue.push(b); out.waiting.push(b); }
      }
      try { st.removeItem(f.k); } catch {}
    }
    if (out.waiting.length) { keep(); tries = 1; setState({ state: "waiting", offline: !online(), message: null }); timer = setTimeout(flush, wait(1)); }
    return out;
  }

  return {
    slot, add, kick, leave, keep, recover, atRisk, flush,
    get size() { return queue.length; }, get state() { return state; },
    get pending() { return queue; },
    stop() { stopped = true; clearTimeout(timer); },
  };
}

// The pages open now, by what they keep: each holds a lock of that name while it is open, so what it keeps is its own.
async function openPages() {
  try { return new Set((await navigator.locks.query()).held.map((l) => l.name)); } catch { return new Set(); }
}

// The queue on a page: sent again when the browser is back online or the page is looked at, kept when the page goes.
// before(): puts what is still being typed in the queue. draft(): the same as ops, with the typing left open, or null.
export function bindSaveQueue(q, { before = () => {}, draft = () => null } = {}) {
  let release = null;
  const hold = () => { if (!release && q.slot) try { navigator.locks?.request(q.slot, () => new Promise((r) => { release = r; })).catch(() => {}); } catch {} };
  hold();
  addEventListener("online", () => q.kick());
  addEventListener("pageshow", (e) => { if (e.persisted) { hold(); q.keep(); q.kick(); } });
  // A phone may close a page that was put away without a word: what is unsaved is kept then too.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { const d = draft(); if (q.size || d?.length) q.keep(d); } else { q.keep(); q.kick(); }
  });
  addEventListener("pagehide", () => { try { before(); } finally { q.leave(); release?.(); release = null; } });
  addEventListener("beforeunload", (e) => { if (q.atRisk()) e.preventDefault(); });
}

// Says in a toast that edits wait, until they are saved. toast: ui.js's.
export function saveNotice(toast, q) {
  let t = null;
  const say = (s) => (s.message ? `Not saved yet: ${s.message}. Your changes are kept here and tried again.`
    : s.offline ? "You're offline. Your changes are kept here and saved when you're back."
      : "OpenRender can't be reached. Your changes are kept here and saved when it's back.");
  return (s, was) => {
    if (s.state === "waiting") {
      t?.remove();
      t = toast(say(s), { error: true, ms: FOREVER, action: /signed out/i.test(s.message || "") ? null : { label: "Try now", onClick: () => { t = null; q().kick(); } } });
    } else if (s.state === "idle") {
      if (t || was?.state === "waiting") toast("Saved. Your changes are all in.");
      t?.remove();
      t = null;
    }
  };
}
