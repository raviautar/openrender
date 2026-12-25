// What this agent last read, by artifact and path: the base its next write carries (lib/base.mjs), so a write over
// something the user changed since is refused instead of losing their work. One way for every tool that replaces
// something whole: a doc's tab, a file, a board, a slide and its notes, a theme, a design system's files.
//
//   a read   prints the base and notes it here
//   a write  carries the base it is given, else the one noted here. With neither (a reconnect, or the hosted site,
//            where every request is on its own), it goes through only when there is nothing there to lose; else it is
//            refused, and the refusal says how to read it and write again.

import { AsyncLocalStorage } from "node:async_hooks";

const MAX = 5000;

// Agents that work side by side (a main one and its helpers) share one connection, so what is noted here may be what
// another of them read. A base nobody can be sure of doesn't count, and the write has to bring its own:
//   a file read twice with different words in it, with no write of this connection's between
//   a read that came in while the write was already on its way (calls sent side by side)
export function makeSeen() {
  const map = new Map();      // key -> {hash, at, unsure}
  // (a dashboard's page is files/index.html to get_dashboard and edit_dashboard, project/files/index.html to the file tools)
  const key = (aid, path) => `${aid}\0${String(path).replace(/^(\.?\/)*project\/+(?=files\/)/, "")}`;
  const calls = new AsyncLocalStorage();
  let clock = 0;
  const put = (k, v) => { v.t = Date.now(); map.delete(k); map.set(k, v); if (map.size > MAX) map.delete(map.keys().next().value); };
  return {
    // When this connection last read or wrote it (ms), or null.
    when: (aid, path) => map.get(key(aid, path))?.t ?? null,
    // Each tool call runs in one of these, so get knows what was read before the call began.
    call: (fn) => calls.run({ at: ++clock }, fn),
    get(aid, path) {
      const v = map.get(key(aid, path)), now = calls.getStore();
      return !v || v.unsure || (now && v.at > now.at && v.by !== now) ? null : v.hash;
    },
    note(aid, path, hash) {
      const k = key(aid, path), was = map.get(k), by = calls.getStore();
      if (hash == null) map.delete(k);
      else if (was?.hash !== String(hash)) put(k, { hash: String(hash), at: ++clock, by, unsure: !!was });
      return hash;
    },
    // After a write of its own: what is there now is what this connection put there.
    wrote(aid, path, hash) {
      if (hash != null) put(key(aid, path), { hash: String(hash), at: ++clock, by: calls.getStore(), unsure: false });
      return hash;
    },
    // After a change made on the latest text without reading it (edit_doc, a file's generated part): the base only moves
    // on when that text was the one read.
    advance(aid, path, before, after) {
      const was = map.get(key(aid, path));
      if (before != null && was?.hash === String(before) && !was.unsure) this.wrote(aid, path, after);
    },
  };
}

// How many versions a render keeps (list_versions lists them), and when the newest was last written: {count, last}. (One
// asked before a server knew ?count sends the list itself.)
export async function versionsBrief(client, aid) {
  try { const r = await client.call("GET", `/api/artifacts/${encodeURIComponent(aid)}/versions?count=1`); return Array.isArray(r) ? { count: r.length, last: r[0]?.at || null } : r; } catch { return { count: 0, last: null }; }
}
export const versionCount = async (client, aid) => (await versionsBrief(client, aid)).count;

// Said once to every chat (mcp/server.mjs), and here with each base on the hosted site, where the opposite holds: mcp/tools.mjs.
export const MEANT = "Your last read's when left out.";
export const baseArg = (what, read) => ({ type: "string", description: `From ${read}. ${MEANT}` });

// One agent is one by its name: its earlier chats and second connections are it too (the server says which: mine on a
// change); two chats of one name at work at the same time are two.
export const sameAgent = (a, b) => typeof a === "string" && typeof b === "string" && a.trim().toLowerCase() === b.trim().toLowerCase();

// Who changed the render since this connection read it (since: ms, from seen.when): {own: only this agent did, by:
// "the user", "Codex", "the user and Codex"}. Without a time it can't tell, and says nobody (by: null).
export async function whoChanged(client, aid, since, me) {
  if (since == null) return { own: false, by: null };
  const list = await client.call("GET", `/api/artifacts/${encodeURIComponent(aid)}/versions`).catch(() => null);
  const after = (Array.isArray(list) ? list : []).filter((v) => Date.parse(v.at) >= since - 1000);
  const authors = after.flatMap((v) => (Array.isArray(v.authors) && v.authors.length ? v.authors : [v.author])).filter(Boolean);
  if (!authors.length) return { own: false, by: null };
  const others = authors.filter((a) => !(a.kind === "agent" && sameAgent(a.name, me)));
  const names = [...new Set(others.map((a) => (a.kind === "person" ? "the user" : a.name || "another agent")))];
  if (!others.length) {
    // Only its name: its own when the server says each such change was this chat's or one done before it began (mine);
    // another chat of the name at work meanwhile is another agent. A change keeps taking writes a while, so a few minutes
    // before the read count too. Can't tell: not its own.
    const ch = await client.call("GET", `/api/artifacts/${encodeURIComponent(aid)}/agent`).catch(() => null);
    const near = Array.isArray(ch?.changes) ? ch.changes.filter((c) => sameAgent(c.agent?.name, me) && Date.parse(c.at) >= since - 5 * 60 * 1000) : null;
    if (!near || near.some((c) => c.mine !== true)) return { own: false, by: `another chat named ${me}` };
  }
  return { own: !others.length, by: names.length ? names.join(" and ") : null };
}

// The server refused a write because what it replaces changed since the base.
export const isStale = (e) => /changed since (it was|they were) read/.test(String(e?.message));

// What the agent is told. how: how to read it, e.g. `Read it with get_doc`; alt: another way to make the change.
export const staleText = (what, how, tool, alt = "") => `Nothing was written: ${what} changed since you read it, and your version would undo that change. ${how}, redo your change on what it says now, and call ${tool} again with the new base.${alt ? ` ${alt}` : ""}`;
// It isn't there any more: reading it again finds nothing, so that is no way out. Forgotten here first (seen.note null).
export const goneText = (what, tool, alt = "") => `Nothing was written: ${what} was taken out since you read it, maybe by the user. If it should be there again, call ${tool} again without a base.${alt ? ` ${alt}` : ""}`;
export const unreadText = (what, how, tool, alt = "") => `Nothing was written: there is already something in ${what}, and it isn't clear which state of it you worked from (this connection hasn't read it, has read it in two states, or reconnected since), so work in it could be lost. If you just read it, call ${tool} again with the base that read printed. Else: ${how}, make your change on what it says, and call ${tool} again with the base it prints.${alt ? ` ${alt}` : ""}`;
