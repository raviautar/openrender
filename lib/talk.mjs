// OpenRender talks: a deck presented on one screen, and the same person's phone as its notes and clicker
// (viewer/talk.js). Each deck has a channel whose name only this server makes (an HMAC of the deck's id, with a secret it
// draws when it starts), so a page that can't read the deck can't find it; the server passes each word on to the
// other pages on it, at once. On the site, Supabase Realtime's broadcast does this instead (site/lib/supabase/host.mjs).
// No dependencies.
//
//   topicOf(key)                    the channel's name for a deck (key: its id)
//   listen(req, res, topic, me)     Server-Sent Events: the words the others say on it
//   say(topic, me, word)            a word to all on it but me

import crypto from "node:crypto";

export const TOPIC = /^[A-Za-z0-9_-]{16,64}$/;
export const ME = /^[A-Za-z0-9]{4,16}$/;
const PING_MS = 25000, MOST = 40;       // pages on one channel at most (a talk has two or three)

export function createTalks({ pingMs = PING_MS } = {}) {
  const secret = crypto.randomBytes(32), rooms = new Map();
  const topicOf = (key) => crypto.createHmac("sha256", secret).update(`talk\0${key}`).digest("base64url").slice(0, 32);

  function listen(req, res, topic, me) {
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
  function say(topic, me, word) {
    const msg = `data: ${JSON.stringify(word)}\n\n`;
    for (const c of rooms.get(topic) || []) if (c.me !== me) write(c, msg);
  }
  function close() { for (const room of rooms.values()) for (const c of room) { try { c.res.end(); } catch {} } rooms.clear(); }
  return { topicOf, listen, say, close };
}

// A word on a talk: only what a talk says, small.
export function talkWord(v) {
  if (!v || typeof v !== "object" || !["at", "go", "hello", "end"].includes(v.type)) return null;
  const out = { type: v.type };
  if (typeof v.slide === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v.slide)) out.slide = v.slide;
  for (const k of ["i", "total", "t"]) if (Number.isFinite(v[k])) out[k] = Math.round(v[k]);
  return out;
}
