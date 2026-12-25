// OpenRender: edits on their way to the server, kept until it has them. The design, sheet, whiteboard and deck pages share it.
//
// An edit is a batch {id, ops}, sent in order, several in one request where the page lets them (together). When the
// server can't be reached, hangs or breaks (no answer, a 5xx), the request stays at the head of the queue and is sent
// again: after 1 s, then up to every 15 s, at once when the browser is back online or the page is looked at again. The
// same id goes along each time, so one the server did apply before its answer was lost is not applied twice
// (lib/batches.mjs).
//
// What takes a batch off the queue: it is saved; the server says no (a 4xx); or it fails time after time while the
// server does save other things (check()), so it is the edit that is at fault and not the server. The person is told
// of the last two, and what comes after it goes on.
//
// Leaving the page: leave() sends what is left in a request that outlives it, and keeps a copy in this browser's
// storage; recover() on the next visit sends what never arrived. While the server can't be reached the copy is kept too,
// so a browser that crashes loses nothing.
//
//   const q = createSaveQueue({url, client, storeKey, onSaved(answer, batches), onRefused(message, batches, {gaveUp, status}), onState(state)});
//   q.add(ops, meta) -> batch {id, ops, meta, done: a promise of the answer, or null when refused}
//   state: {state: "idle" | "saving" | "waiting", offline?, message?, unkept?: true when this browser can't keep a copy,
//          refused?: with idle, how many were refused since it was idle last}

const MAX_TOGETHER = 200;            // batches in one request, where the page lets them go together
const MAX_BYTES = 1024 * 1024;       // and how big it gets
const KEEPALIVE_BYTES = 60 * 1024;   // a browser lets a request outlive its page up to 64 KB
const FOREVER = 2 ** 31 - 1;         // the longest a timer runs
const LATER = [401, 408, 425, 429];  // signed out, too slow, too many at once: the edit itself is fine
// How often an edit may fail while the server saves other things, before it is given up: an answer that says what went
// wrong is the server failing on this edit; a proxy's error or no answer can be a bad connection.
const FAILS_SAID = 3, FAILS_UNSAID = 8;
// A request of several batches, refused: each by itself.
export function partsOf({ ops, parts, on }) { let i = 0; return parts.map((p) => ({ id: p.id, ops: ops.slice(i, (i += p.n)), ...(on ? { on } : {}) })); }
const newId = () => "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
const safely = async (fn, ...a) => { try { await fn(...a); } catch (e) { console.error(e); } };

export function createSaveQueue({
  url, client, storeKey = null, together = false, body = () => ({}),
  on = () => null,           // what an edit made now is made on (viewer/sheet-follow.js); goes along with it
  amend = async () => null,  // (message, batch): a batch the server said no to, as ops it may take, or null
  onSaved = () => {}, onRefused = () => {}, onState = () => {},
  fetch: send = (...a) => globalThis.fetch(...a), storage = null, online = () => globalThis.navigator?.onLine !== false,
  openNow = openPages,       // what the pages open now keep: theirs, not left by anyone
  aside = 8000,              // how long a try that follows a failed one is left alone (beside)
  again = [],                // more statuses that mean "later", not "no" (409: the file is being written)
  timeout = (bytes, tries) => (20000 + bytes / 20) * (1 + Math.min(tries, 5)), wait = (tries) => Math.min(15000, 1000 * 2 ** (tries - 1)),
}) {
  const queue = [];          // batches not yet saved, oldest first. b.unit: the request it went out with, or goes next
  let busy = null;           // the try under way: {since, ctl}
  let tries = 0, fails = 0, refused = 0, timer = null, kept = false, unkept = false, stopped = false, typing = null, at = 0, keepTimer = null;
  let lost = false;          // the try before was given up for this one: it gets all the time it needs
  let state = { state: "idle" };
  const store = () => { try { return storage || globalThis.localStorage || null; } catch { return null; } };
  const slot = storeKey && `${storeKey}:${client}`;

  function setState(s) {
    const was = state;
    state = s;
    if (was.state !== s.state || was.message !== s.message || was.offline !== s.offline || was.unkept !== s.unkept) safely(onState, s, was);
  }

  function batch(id, ops, meta, more) {
    const b = { id, ops, meta, ...more };
    b.done = new Promise((r) => { b.settle = r; });
    return b;
  }
  function add(ops, meta = {}, id = newId()) {
    const made = on();
    const b = batch(id, ops, meta, { bytes: JSON.stringify(ops).length, ...(made ? { on: made } : {}) });
    queue.push(b);
    if (state.state === "idle") setState({ state: "saving" });
    else if (state.state === "waiting") keepSoon();
    queueMicrotask(flush);
    return b;
  }

  // ---------- requests: a unit is the batches that go in one, {id, batches, sent}. Once sent it stays as it is: the
  // server knows its id, and could not tell it had a batch that comes again in another one.

  const same = (a, b) => JSON.stringify(a.on ?? null) === JSON.stringify(b.on ?? null);
  function group() {
    const out = [];
    for (let i = 0; i < queue.length;) {
      const b = queue[i];
      if (b.unit?.sent) { out.push(b.unit); i += b.unit.batches.length; continue; }
      let n = 1, bytes = b.bytes || 0;
      if (together && !b.alone) while (n < MAX_TOGETHER && i + n < queue.length && !queue[i + n].unit?.sent && !queue[i + n].alone && same(b, queue[i + n]) && (bytes += queue[i + n].bytes || 0) < MAX_BYTES) n++;
      const batches = queue.slice(i, i + n), was = b.unit;
      const unit = was && was.batches.length === n ? was : { id: n === 1 ? b.id : newId(), batches, sent: false };
      for (const x of batches) x.unit = unit;
      out.push(unit);
      i += n;
    }
    return out;
  }
  const unitOf = ({ id, batches }) => ({
    id, ops: batches.length === 1 ? batches[0].ops : batches.flatMap((b) => b.ops), ...(batches[0].on ? { on: batches[0].on } : {}),
    ...(batches.length > 1 ? { parts: batches.map((b) => ({ id: b.id, n: b.ops.length })) } : batches[0].parts ? { parts: batches[0].parts } : {}),
  });

  // One request -> {answer} | {refused: message} | {failed: message, said?: the server's own words, later?: not the edit's doing}
  async function ask(text, ms, ctl = new AbortController()) {
    const t = setTimeout(() => ctl.abort(), Math.min(FOREVER, ms));
    try {
      // (a paste of 400,000 cells is more than the hosted site takes at once: zipped it fits)
      const { body, headers } = text.length > 1e6 ? await (await import("./zip-long.js")).zipLong(text) : { body: text };
      const res = await send(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body, signal: ctl.signal });
      const j = await res.json().catch(() => null);
      if (res.ok && j) return { answer: j };
      const message = j?.error || (res.status === 413 ? "that's more than the hosted site takes at once" : `${res.status} ${res.statusText || ""}`.trim()), later = !!j?.again || [...LATER, ...again].includes(res.status);
      if (res.status === 404 && j?.forGood) return { refused: "this render was deleted for good", status: 404 };
      // In the trash, or another person is signed in now: it may be there again later.
      if (res.status === 404 && (j?.gone || /^no artifact /.test(message))) return { failed: "this render can't be opened right now (it may be in the Trash)", said: true, later: true };
      if (res.ok || res.status >= 500 || later) return { failed: message, said: !!j?.error, later };
      return { refused: message, status: res.status };
    } catch (e) {
      return { failed: e?.name === "AbortError" ? "it didn't answer in time" : e?.message || "no connection" };
    } finally { clearTimeout(t); }
  }
  // left: a copy of it is kept, which may come again much later.
  function attempt(u, { left = kept, ctl } = {}) {
    const { id, ops, on: made, parts } = u;
    const text = JSON.stringify({ ops, batch: id, client, ...(parts ? { joined: true } : {}), ...(made ? { on: made } : {}), ...(left ? { left: true } : {}), ...body() });
    return ask(text, timeout(text.length, tries), ctl);
  }
  // Does the server save anything now? It writes as it would for an edit, and changes nothing.
  const check = async (ms = timeout(0, 0)) => !!(await ask(JSON.stringify({ batches: [], client }), ms)).answer;
  // A try after a failed one may go out on a line that is dead still, and would hold the queue for minutes once it is
  // back. So the server is asked that small question beside it: when it answers and the try doesn't, the try is lost
  // and goes again at once.
  async function beside(me) {
    const pause = () => new Promise((r) => { const t = setTimeout(r, aside); t?.unref?.(); });
    for (await pause(); busy === me && !stopped;) {
      const [there] = await Promise.all([check(aside).then((is) => { if (is && busy === me) { lost = me.soon = true; me.ctl.abort(); } return is; }), pause()]);
      if (there) return;
    }
  }

  async function flush() {
    if (busy || stopped) return;
    const [u] = group();
    if (!u) { setState({ state: "idle", refused }); refused = 0; return; }
    clearTimeout(timer);
    timer = null;
    const me = busy = { since: performance.now(), ctl: new AbortController(), soon: false };
    let r;
    try {
      if (!u.sent && (kept || keepTimer)) write();      // the copy knows it by the id it goes by
      u.sent = true;
      if (tries && !lost) beside(me);
      lost = false;
      r = await attempt(unitOf(u), { ctl: me.ctl });
      if (r.failed != null && !r.later && !me.soon && tries >= 2 && online()) {
        fails = await check() ? fails + 1 : 0;
        if (fails >= (r.said ? FAILS_SAID : FAILS_UNSAID)) r = { refused: r.said ? r.failed : `OpenRender can't take it in (${r.failed})`, gaveUp: true };
      }
    } catch (e) { console.error(e); r = { failed: e.message }; }
    if (r.failed != null || stopped) busy = null;
    if (stopped) return;
    if (r.failed != null) {
      tries++;
      write();
      setState({ state: "waiting", offline: !online(), message: r.said ? r.failed : null, unkept });
      timer = setTimeout(flush, me.soon ? 0 : wait(tries));
      return;
    }
    tries = fails = 0;
    const [b] = u.batches;
    // Still the one under way while it is amended: an edit made meanwhile would send it again as it was.
    let ops = null;
    if (r.refused != null && u.batches.length === 1 && !b.parts) await safely(async () => { ops = await amend(r.refused, b); });
    busy = null;
    if (stopped) return;
    if (r.refused != null && u.batches.length > 1) {
      // One of them is at fault: each goes by itself, so the others are saved.
      for (const x of u.batches) { x.unit = null; x.alone = true; }
    } else if (r.refused != null && b.parts) {
      const list = partsOf(b).map((p) => batch(p.id, p.ops, b.meta, { alone: true, ...(p.on ? { on: p.on } : {}) }));
      queue.splice(0, 1, ...list);
      Promise.all(list.map((x) => x.done)).then((all) => b.settle(all.find(Boolean) || null));
    } else {
      if (ops) {
        Object.assign(b, { ops, id: newId(), unit: null, bytes: JSON.stringify(ops).length });
        if (kept) write();
      } else {
        queue.splice(0, u.batches.length);
        if (kept) write();
        for (const x of u.batches) x.settle(r.answer || null);
        if (r.refused != null) refused++;
        if (r.refused != null) await safely(onRefused, r.refused, u.batches, { gaveUp: !!r.gaveUp, status: r.status || 500 }); else await safely(onSaved, r.answer, u.batches);
      }
    }
    if (queue.length) setState({ state: "saving" });
    flush();
  }
  // Try now, not when the timer says. A try that has had no answer for a while is given up for a new one. asked: the
  // person did, so they hear it when it fails again.
  function kick({ asked = false } = {}) {
    if (!queue.length) return;
    if (asked) setState({ state: "saving" });
    if (busy) { if (performance.now() - busy.since > 5000) { busy.soon = true; busy.ctl.abort(); } return; }
    tries = Math.min(tries, 1);
    flush();
  }

  // ---------- the copy in this browser

  // draft: ops for what is being typed right now, so they are not lost with a page that is closed while it's away.
  // It stays in what is kept until the next keep, also when the batches before it are saved meanwhile.
  function keep(draft = null) {
    const made = draft?.length ? on() : null;
    typing = draft?.length ? { id: newId(), ops: draft, ...(made ? { on: made } : {}) } : null;
    write();
  }
  // Waits until all of it is saved, ms at most -> is it?
  async function settled(ms = 5000) {
    let t;
    if (queue.length) { kick(); await Promise.race([Promise.all(queue.map((b) => b.done)), new Promise((r) => { t = setTimeout(r, ms); })]); clearTimeout(t); }
    return !queue.length;
  }
  const keepSoon = () => { if (slot && !keepTimer) keepTimer = setTimeout(write, 300); };
  function write() {
    clearTimeout(keepTimer);
    keepTimer = null;
    if (!slot) { unkept = queue.length > 0; return; }
    const units = group(), list = [...units.map(unitOf), ...(typing ? [typing] : [])];
    // With no way to ask (openPages) another tab can't tell this page is open, and may send what it finds here.
    if (!globalThis.navigator?.locks && !globalThis.BroadcastChannel) for (const u of units) u.sent = true;
    at = Math.max(Date.now(), at + 1);
    kept = false;
    // As many as fit, from the oldest on: what comes after one that is missing might be about it.
    for (let n = list.length; n > 0 && !kept; n = n > 1 ? Math.ceil(n / 2) : 0) {
      try { store().setItem(slot, JSON.stringify({ at, batches: list.slice(0, n) })); kept = true; unkept = n < list.length; } catch { unkept = true; }
    }
    if (!kept) { if (!list.length) unkept = false; try { store()?.removeItem(slot); } catch {} }
  }
  function leave() {
    clearTimeout(keepTimer);
    const units = group();
    keep();
    const list = [];
    let bytes = 200;
    for (const u of units) {
      const x = unitOf(u), n = JSON.stringify(x).length + 1;
      if ((bytes += n) > KEEPALIVE_BYTES) break;
      list.push(x);
      u.sent = true;
    }
    if (!list.length) return;
    try { Promise.resolve(send(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ batches: list, client, ...body() }), keepalive: true })).catch(() => {}); } catch {}
  }
  // Would closing the page now lose the sending of something (it is kept in this browser all the same)?
  const atRisk = () => queue.length > 0 && (state.state === "waiting" || queue.reduce((n, b) => n + (b.bytes || 0), 0) > KEEPALIVE_BYTES - 2000);

  // What an earlier visit could not send -> {saved, refused: [message], refusedOps: [ops], answers, waiting: [batch]}. The
  // waiting ones are in the queue again (the server can't be reached now either), for the page to show on top of what it read.
  async function recover() {
    const out = { saved: 0, refused: [], refusedOps: [], answers: [], waiting: [] };
    const st = store();
    if (!st || !storeKey) return out;
    const found = [], names = [];
    try {
      for (let i = 0; i < st.length; i++) { const k = st.key(i); if (k?.startsWith(storeKey + ":") && k !== slot) names.push(k); }
      // Nothing kept: nothing to wait for. (The browser that takes a board's picture never gets an answer about the pages open.)
      const open = names.length ? await openNow() : null;
      for (const k of names) {
        if (open.has(k)) continue;
        try { const v = JSON.parse(st.getItem(k)); if (Array.isArray(v?.batches)) found.push({ k, at: Number(v.at) || 0, batches: v.batches.filter((b) => b && Array.isArray(b.ops)) }); } catch {}
      }
    } catch { return out; }
    // What is kept from now on comes after it, whatever the clock says.
    found.sort((a, b) => a.at - b.at);
    at = found.at(-1)?.at || 0;
    // A page that took these over and was closed right then left them twice: what it made of them is the newer.
    const seen = new Set();
    for (const f of found.slice().reverse()) { f.batches = f.batches.filter((b) => !seen.has(b.id)); for (const b of f.batches) seen.add(b.id); }
    // Too big to take in: the server never heard of it, and the page has to put right what comes after it (onRefused).
    for (const f of found) {
      const list = [...f.batches];
      while (list.length) {
        const u = list.shift();
        const r = out.waiting.length ? { failed: "" } : await attempt(u, { left: true });
        if (r.answer) { if (!r.answer.repeated) { out.saved++; out.answers.push(r.answer); } }
        else if (r.refused != null && r.status !== 413) { if (u.parts) list.unshift(...partsOf(u)); else { out.refused.push(r.refused); out.refusedOps.push(u.ops); } }
        else { const b = batch(u.id, u.ops, { recovered: true }, { alone: true, bytes: JSON.stringify(u.ops).length, ...(u.on ? { on: u.on } : {}), ...(u.parts ? { parts: u.parts } : {}) }); queue.push(b); out.waiting.push(b); }
      }
    }
    if (out.waiting.length) write();
    for (const f of found) try { st.removeItem(f.k); } catch {}
    if (out.waiting.length) {
      if (unkept) write();        // there is room now
      tries = 1;
      setState({ state: "waiting", offline: !online(), message: null, unkept });
      timer = setTimeout(flush, wait(1));
    }
    return out;
  }

  return {
    slot, add, kick, settled, leave, keep, recover, atRisk, flush,
    get size() { return queue.length; }, get state() { return state; },
    get pending() { return queue; },
    stop() { stopped = true; clearTimeout(timer); clearTimeout(keepTimer); },
  };
}

// The pages open now, by what they keep: each holds a lock of that name while it is open, so what it keeps is its own.
// Where there are no locks (an old browser, a page not over https) each one open is asked, and answers.
const ASKING = "oa-open-pages";
async function openPages() {
  try { if (navigator.locks) return new Set((await navigator.locks.query()).held.map((l) => l.name)); } catch { return new Set(); }
  const out = new Set();
  try {
    const ch = new BroadcastChannel(ASKING);
    ch.onmessage = (e) => { if (typeof e.data?.open === "string") out.add(e.data.open); };
    ch.postMessage({ who: true });
    await new Promise((r) => setTimeout(r, 200));
    ch.close();
  } catch {}
  return out;
}
function sayOpen(slot) {
  try {
    const ch = new BroadcastChannel(ASKING);
    ch.onmessage = (e) => { if (e.data?.who) ch.postMessage({ open: slot }); };
    ch.unref?.();
    return () => ch.close();
  } catch { return null; }
}

// The queue on a page: sent again when the browser is back online or the page is looked at, kept when the page goes.
// before(): puts what is still being typed in the queue. draft(): the same as ops, with the typing left open, or null.
export function bindSaveQueue(q, { before = () => {}, draft = () => null } = {}) {
  let release = null;
  const hold = () => {
    if (release || !q.slot) return;
    if (!navigator.locks) { release = sayOpen(q.slot); return; }
    try { navigator.locks.request(q.slot, () => new Promise((r) => { release = r; })).catch(() => {}); } catch {}
  };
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
  const say = (s) => {
    const stay = s.unkept ? " This browser can't keep a copy, so leave this page open." : "";
    return (s.message ? `Not saved yet: ${s.message.replace(/\.$/, "")}. Your changes are kept here and tried again.`
      : s.offline ? "You're offline. Your changes are kept here and saved when you're back."
        : "OpenRender can't be reached. Your changes are kept here and saved when it's back.") + stay;
  };
  return (s, was) => {
    if (s.state === "waiting") {
      t?.remove();
      t = toast(say(s), { error: true, ms: FOREVER, action: /signed out/i.test(s.message || "") ? null : { label: "Try now", onClick: () => { t = null; q().kick({ asked: true }); } } });
    } else if (s.state === "idle") {
      if ((t || was?.state === "waiting") && !s.refused) toast("Saved. Your changes are all in.");
      t?.remove();
      t = null;
    }
  };
}
