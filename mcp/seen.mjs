// What this agent last read, by artifact and path: the base its next write carries (lib/base.mjs), so a write over
// something the user changed since is refused instead of losing their work. One way for every tool that replaces
// something whole: a doc's tab, a file, a board, a slide and its notes, a theme, a design system's files.
//
//   a read   prints the base and notes it here
//   a write  carries the base it is given, else the one noted here. With neither (a reconnect, or the hosted site,
//            where every request is on its own), it goes through only when there is nothing there to lose; else it is
//            refused, and the refusal says how to read it and write again.

const MAX = 5000;

export function makeSeen() {
  const map = new Map();
  const key = (aid, path) => `${aid}\0${path}`;
  return {
    get: (aid, path) => map.get(key(aid, path)) ?? null,
    note(aid, path, hash) {
      const k = key(aid, path);
      map.delete(k);
      if (hash != null) map.set(k, String(hash));
      if (map.size > MAX) map.delete(map.keys().next().value);
      return hash;
    },
    // After a change made on the latest text without reading it (edit_doc, a file's generated part): the base only moves
    // on when that text was the one read.
    advance(aid, path, before, after) {
      if (before != null && map.get(key(aid, path)) === String(before)) this.note(aid, path, after);
    },
  };
}

export const baseArg = (what, read) => ({ type: "string", description: `The base ${read} printed with ${what}: what you made your change from. The write is refused when the user changed it since. Left out, it is the one from your last read in this session.` });

// The server refused a write because what it replaces changed since the base.
export const isStale = (e) => /changed since (it was|they were) read/.test(String(e?.message));

// What the agent is told. how: how to read it, e.g. `Read it with get_doc`; alt: another way to make the change.
export const staleText = (what, how, tool, alt = "") => `Nothing was written: ${what} changed since you read it, and your version would undo that change. ${how}, redo your change on what it says now, and call ${tool} again with the new base.${alt ? ` ${alt}` : ""}`;
export const unreadText = (what, how, tool, alt = "") => `Nothing was written: there is already something in ${what}, and this connection hasn't read it (or it reconnected since), so the user's work could be lost. ${how}, make your change on what it says, and call ${tool} again with the base it prints.${alt ? ` ${alt}` : ""}`;
