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
// account that isn't the one signed in now. broken: how often the server failed on this edit before. again: what the
// server said itself, true when it is not the edit's doing, false when it is. (A failure without a word of the app's
// own is the server being down, whatever it was asked: down().)
export const isLater = (status, message, broken = 0, again = null) => !status || again === true || (LATER.includes(status) && again !== false)
  || (status === 404 && NO_RENDER.test(message || "")) || (status >= 500 && broken < MAX_BROKEN);

export const down = (status, data) => (status >= 500 && !data?.error ? true : data?.again);

// Throws, with the status, when the answer to a file's address is not the file: signed out, the hosted site may send
// that address on to its sign-in page, which is a page like any other to fetch.
export async function checkFile(res, what) {
  if (res.status === 401 || (res.redirected && new URL(res.url).pathname === "/signin")) throw Object.assign(new Error("You're signed out"), { status: 401 });
  if (res.ok) return;
  const said = res.status === 404 ? (await res.json().catch(() => null))?.error : null;
  throw Object.assign(new Error(NO_RENDER.test(said || "") ? said : `${what} (${res.status})`), { status: res.status });
}

// A request to this server. One that goes silent ends by itself, so nothing waits behind it for good; that, and a
// connection that is gone, throws without a status. An answer that is long in coming down isn't silent. limit: how long
// the server may take to start answering, in ms; 0 for as long as it takes. silent: how long it may say nothing in
// between. -> {res, text: null when it broke off}. check(res): throws when it isn't what was asked for.
const SILENT = 30000;
export async function answerFrom(url, { limit, silent = SILENT, check = null, ...o } = {}) {
  const size = typeof o.body === "string" ? new Blob([o.body]).size : o.body?.size || o.body?.byteLength || 0;
  const ctl = new AbortController();
  let t, cut = false;
  const wait = (ms) => { clearTimeout(t); t = setTimeout(() => { cut = true; ctl.abort(); }, ms); };
  try {
    if (limit !== 0) wait(limit ?? silent + size / 5);     // 5 KB a second is slow enough
    let res, text = null;
    try { res = await fetch(url, { ...o, signal: ctl.signal }); } catch (e) { throw cut || e?.name === "AbortError" ? silence() : e; }
    clearTimeout(t);
    await check?.(res);
    try {
      const from = res.body?.getReader?.(), parts = [];
      if (!from) text = await res.text();
      else {
        for (;;) {
          wait(silent);
          const { done, value } = await from.read();
          if (done) break;
          parts.push(value);
        }
        text = await new Blob(parts).text();
      }
    } catch { /* it broke off */ }
    return { res, text };
  } finally { clearTimeout(t); }
}
const silence = () => Object.assign(new Error("OpenRender didn't answer"), { status: 0 });

// Its answer read as JSON.
export async function jsonFrom(url, o) {
  const { res, text } = await answerFrom(url, o);
  let data = null, read = text != null;
  try { data = JSON.parse(text); } catch { read = false; }
  if (!res.ok) { const e = new Error(data?.error || (res.status === 413 ? "that's more than the hosted site takes at once (4 MB)" : "OpenRender couldn't do that just now")); e.status = res.status; e.data = data; throw e; }
  if (!read) throw silence();
  return data;
}

// A file's own words. what: said when the answer isn't the file (checkFile).
export async function textFrom(url, what, o = {}) {
  const { text } = await answerFrom(url, { cache: "no-store", ...o, check: (res) => checkFile(res, what) });
  if (text == null) throw silence();
  return text;
}

const held = new Set();      // what waits: one entry for each line
const wakes = new Set();
const goes = new Map();      // a line that sends itself again (holdBack) -> how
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
    : NO_RENDER.test(why) ? "Not saved yet: this render can't be opened right now (it may be in the Trash). Your changes are kept here and tried again."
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
// A line with a wait of its own (a design system's saves): it isn't saved, and why. go(): tries now. Until waitOver(line).
export function holdBack(line, why, go) {
  bind();
  held.add(line);
  if (!goes.has(line)) { goes.set(line, go); wakes.add(go); }
  say(why);
}
// That line waits no longer.
export function waitOver(line, saved = true) {
  wakes.delete(goes.get(line));
  goes.delete(line);
  if (!held.delete(line) || held.size) return;
  notice?.remove();
  notice = null;
  if (saved) toast("Saved. Your changes are all in.");
}

// once() again and again, until it answers something else than {later: why}: what was saved, or null for nothing. It gets
// a function for when the server has answered and only the person's own word is waited for: the line goes then.
export async function keepTrying(once) {
  const line = {};
  let saved = false;
  try {
    for (let tries = 1; ; tries++) {
      const out = await once(() => waitOver(line, false));
      if (!out || !("later" in out)) { saved = !!out; return out; }
      await waitABit(line, tries, out.later);
    }
  } finally { waitOver(line, saved); }
}
