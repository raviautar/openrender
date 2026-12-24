// OpenRender talks: a deck presented on one screen, and the same person's phone as its notes and clicker
// (viewer/talk.js). Names only this server makes (an HMAC of who and which deck, with a secret), so a page that can't read
// the deck can't find them, and none lasts:
//   - the deck's lobby, where a presenter says a talk is on (its ticket) and a phone that comes says hello: a new name each
//     day (UTC), the pages ask again when it is over (ttl);
//   - each talk's own name, from the ticket the server gives the presenter when it starts (its time and a random part).
//     A phone of the same person trades the ticket for the name (GET ?ticket=); nobody else can, and no ticket older than a
//     day is taken. A new talk is a new name, and the pages leave the old one when the talk ends.
// Here the server passes each word on to the other pages on a name, at once, and only on a name it gave that is still on:
// a talk's ends with its "end" (the pages on it are let go), the lobby's with its day. On the site, Supabase Realtime's
// broadcast does the passing (site/lib/supabase/host.mjs), on the same names (talkNames). No dependencies.
//
//   talkNames(secret, who, {start, ticket, now}) -> {topic: the lobby's, ttl, talk?: {ticket, topic, until}}; null: a bad or old ticket
//   createTalks() -> {names(who, opts), listen(req, res, topic, me), say(topic, me, word), close()}

import crypto from "node:crypto";

export const TOPIC = /^[A-Za-z0-9_-]{16,64}$/;
export const ME = /^[A-Za-z0-9]{4,16}$/;
export const TICKET = /^([0-9a-z]{6,10})\.([A-Za-z0-9_-]{12})$/;
export const DAY = 864e5;
const PING_MS = 25000, MOST = 40;       // pages on one channel at most (a talk has two or three)

export function talkNames(secret, who, { start = false, ticket = null, now = Date.now() } = {}) {
  const name = (text) => crypto.createHmac("sha256", secret).update(`talk\0${who}\0${text}`).digest("base64url").slice(0, 32);
  const out = { topic: name(`lobby\0${Math.floor(now / DAY)}`), ttl: DAY - (now % DAY) };
  if (start) ticket = `${now.toString(36)}.${crypto.randomBytes(9).toString("base64url")}`;
  if (ticket != null) {
    const m = TICKET.exec(String(ticket)), t = m ? parseInt(m[1], 36) : NaN;
    if (!m || !(t <= now + 60000) || now - t > DAY) return null;
    out.talk = { ticket, topic: name(`one\0${ticket}`), until: t + DAY };
  }
  return out;
}

export function createTalks({ pingMs = PING_MS, now = Date.now } = {}) {
  const secret = crypto.randomBytes(32), rooms = new Map();
  // the names given that are still on: topic -> {until, talk: a talk's (its "end" ends it), not a lobby's}
  const live = new Map(), gone = new Map();   // gone: talks that ended, topic -> until (a ticket of one isn't taken again)
  const on = (topic) => { const l = live.get(topic); if (l && l.until > now()) return l; if (l) end(topic); return null; };
  function names(who, opts = {}) {
    const n = talkNames(secret, who, { ...opts, now: now() });
    if (!n) return null;
    for (const [k, l] of live) if (l.until <= now()) end(k);
    for (const [k, u] of gone) if (u <= now()) gone.delete(k);
    if (n.talk && gone.has(n.talk.topic)) return null;
    live.set(n.topic, { until: now() + n.ttl, talk: false });
    if (n.talk && !live.has(n.talk.topic)) live.set(n.talk.topic, { until: n.talk.until, talk: true });
    return n;
  }
  // a talk over: its name goes, and the pages on it are let go
  function end(topic) {
    const l = live.get(topic);
    if (l?.talk) gone.set(topic, l.until);
    live.delete(topic);
    for (const c of rooms.get(topic) || []) { try { c.res.end(); } catch {} }
    rooms.delete(topic);
  }

  function listen(req, res, topic, me) {
    if (!on(topic)) { res.writeHead(410, { "content-type": "text/plain" }); return res.end("this talk is over"); }
    const room = rooms.get(topic) || new Set();
    if (room.size >= MOST) { res.writeHead(429, { "content-type": "text/plain" }); return res.end("too many on this talk"); }
    rooms.set(topic, room);
    req.socket.setTimeout(0);
    req.socket.setNoDelay(true);
    res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-store, no-transform", connection: "keep-alive", "x-accel-buffering": "no" });
    res.flushHeaders();
    res.write("retry: 1000\n\n");
    const c = { res, me };
    room.add(c);
    const ping = setInterval(() => write(c, "event: ping\ndata: 1\n\n"), pingMs);
    const bye = () => { clearInterval(ping); room.delete(c); if (!room.size) rooms.delete(topic); };
    req.on("close", bye);
    res.on("close", bye);
    res.on("error", bye);
  }
  function write(c, msg) { try { if (c.res.writableLength > 1 << 16) c.res.destroy(); else c.res.write(msg); } catch {} }
  // false: no such name, or it is over
  function say(topic, me, word) {
    const l = on(topic);
    if (!l) return false;
    const msg = `data: ${JSON.stringify(word)}\n\n`;
    for (const c of rooms.get(topic) || []) if (c.me !== me) write(c, msg);
    if (l.talk && word.type === "end") end(topic);
    return true;
  }
  function close() { for (const room of rooms.values()) for (const c of room) { try { c.res.end(); } catch {} } rooms.clear(); live.clear(); }
  return { names, listen, say, close };
}

// A word on a talk: only what a talk says, small. {type: "talk", ticket}: on the lobby, a talk is on.
export function talkWord(v) {
  if (!v || typeof v !== "object" || !["at", "go", "hello", "end", "talk"].includes(v.type)) return null;
  const out = { type: v.type };
  if (v.type === "talk") { if (!TICKET.test(String(v.ticket))) return null; out.ticket = v.ticket; }
  if (typeof v.slide === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v.slide)) out.slide = v.slide;
  for (const k of ["i", "total", "t"]) if (Number.isFinite(v[k])) out[k] = Math.round(v[k]);
  return out;
}
