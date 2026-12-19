// OpenRender: an edit the server didn't take because nobody is signed in, or because nobody answered, stays first in
// its line. It is sent again after 1 s, then up to every 15 s, at once when the browser is back online or the person
// comes back to the tab; what comes after it waits behind it. One message says so, until everything is in, and leaving
// the page meanwhile asks first. An edit the server refuses for what it says is the caller's to handle.

import { toast } from "./ui.js";

const LATER = [401, 408, 425, 429, 502, 503, 504];
const MAX_BROKEN = 5;        // a server that keeps failing on the same edit (a 500 of its own) is asked this often
const FOREVER = 2 ** 31 - 1; // the longest a timer runs
const NO_RENDER = /^no artifact /;

// Is that answer "later", not "no"? status: none when there was no answer. A render that isn't there may be one of an
// account that isn't the one signed in now. broken: how often the server failed on this edit before.
export const isLater = (status, message, broken = 0) => !status || LATER.includes(status)
  || (status === 404 && NO_RENDER.test(message || "")) || (status >= 500 && broken < MAX_BROKEN);

// Throws, with the status, when the answer to a file's address is not the file: signed out, the hosted site may send
// that address on to its sign-in page, which is a page like any other to fetch.
export async function checkFile(res, what) {
  if (res.status === 401 || (res.redirected && new URL(res.url).pathname === "/signin")) throw Object.assign(new Error("You're signed out"), { status: 401 });
  if (res.ok) return;
  const said = res.status === 404 ? (await res.json().catch(() => null))?.error : null;
  throw Object.assign(new Error(NO_RENDER.test(said || "") ? said : `${what} (${res.status})`), { status: res.status });
}

// A request to this server, its answer read as JSON. One that stays without a whole answer ends by itself, so nothing
// waits behind it for good; that, and a connection that is gone, throws without a status. limit: in ms, 0 for none.
export async function jsonFrom(url, { limit, ...o } = {}) {
  const size = typeof o.body === "string" ? o.body.length : o.body?.size || o.body?.byteLength || 0;
  const ms = limit ?? 30000 + size / 20;     // 20 KB a second is slow enough
  const none = () => Object.assign(new Error("OpenRender didn't answer"), { status: 0 });
  let res, data = null, read = true;
  try { res = await fetch(url, { ...o, ...(ms && AbortSignal.timeout ? { signal: AbortSignal.timeout(Math.round(ms)) } : {}) }); } catch (e) { throw e?.name === "TimeoutError" || e?.name === "AbortError" ? none() : e; }
  try { data = await res.json(); } catch { read = false; }
  if (!res.ok) { const e = new Error(data?.error || `${res.status} ${res.statusText}`); e.status = res.status; e.data = data; throw e; }
  if (!read) throw none();
  return data;
}

const held = new Set();      // what waits: one entry for each line
const wakes = new Set();
let notice = null, said = null, bound = false;

function bind() {
  if (bound) return;
  bound = true;
  const wake = () => { for (const go of [...wakes]) go(); };
  globalThis.addEventListener?.("online", wake);
  globalThis.document?.addEventListener?.("visibilitychange", () => { if (document.visibilityState === "visible") wake(); });
  globalThis.addEventListener?.("beforeunload", (e) => { if (held.size) e.preventDefault(); });
}

function say(why) {
  const text = !why ? "OpenRender can't be reached. Your changes are kept here and saved when it's back."
    : NO_RENDER.test(why) ? "Not saved yet: this render can't be opened right now. Your changes are kept here and tried again."
      : `Not saved yet: ${String(why).replace(/\.$/, "")}. Your changes are kept here and tried again.`;
  if (notice?.isConnected && said === text) return;
  notice?.remove();
  said = text;
  notice = toast(text, { error: true, ms: FOREVER, action: /signed out/i.test(text) ? null : { label: "Try now", onClick: () => { for (const go of [...wakes]) go(); } } });
}

// Wait before the next try (tries: how many there were). line: what is being sent, the same object each time. why: what
// the server said, or null when it didn't answer.
export function waitABit(line, tries, why = null) {
  bind();
  held.add(line);
  say(why);
  return new Promise((next) => {
    const go = () => { clearTimeout(t); wakes.delete(go); next(); };
    const t = setTimeout(go, Math.min(15000, 1000 * 2 ** (tries - 1)));
    wakes.add(go);
  });
}
// That line waits no longer.
export function waitOver(line, saved = true) {
  if (!held.delete(line) || held.size) return;
  notice?.remove();
  notice = null;
  if (saved) toast("Saved. Your changes are all in.");
}

// once() again and again, until it answers something else than {later: why}: what was saved, or null for nothing.
export async function keepTrying(once) {
  const line = {};
  let out = null;
  try {
    for (let tries = 1; ; tries++) {
      out = await once();
      if (!out || !("later" in out)) return out;
      await waitABit(line, tries, out.later);
    }
  } finally { waitOver(line, !!out); }
}
