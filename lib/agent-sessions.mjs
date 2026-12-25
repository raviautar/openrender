// OpenRender: when each agent session (the x-openrender-session a request names) was at work, and under which name, so an
// agent's earlier chat or a second connection counts as it (its work is its own), while two chats of the same name at
// work at the same time stay two: what one did, the other hasn't seen. Kept while the server runs. No dependencies.
//
//   touch(session, name)   a request of this session, now
//   earlier(other, me)     other is the same agent as me (same name) and its last request came before my first (or in the same ms)

//   openSessions()         one app's own (lib/http.mjs createApp): on the hosted site each person has an app, and one
//                          person's many sessions mustn't push another's out of a map they share
//   touch, earlier         a shared one, for code that runs without an app

const MAX = 2000;      // sessions kept; the ones longest quiet go

const norm = (n) => (typeof n === "string" && n.trim() ? n.trim().toLowerCase() : null);

export function openSessions({ max = MAX } = {}) {
  const seen = new Map();      // session -> {name, first, last}
  return {
    touch(session, name, t = Date.now()) {
      if (!session) return;
      const was = seen.get(session), n = norm(name);
      seen.delete(session);
      seen.set(session, { name: n || was?.name || null, first: was?.first ?? t, last: t });
      while (seen.size > max) seen.delete(seen.keys().next().value);
    },
    earlier(other, me) {
      if (!other || !me || other === me) return false;
      const a = seen.get(other), b = seen.get(me);
      return !!(a && b && a.name && a.name === b.name && a.last <= b.first);
    },
  };
}

const shared = openSessions();
export const touch = shared.touch, earlier = shared.earlier;
