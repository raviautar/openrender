// OpenRender versions: the ones that stand alone. Edits within a minute share a version; a restore and an undo of an
// agent's change never do, nor does a dashboard made again from its sheet, so what was there before them and after them stays in the history. Nor does the
// first version of a render that kept none (lib/versions.mjs firstVersion), nor a version someone gave a name. No dependencies.
//
//   alone(v)               whether a version is (or a write makes) one of those
//   within(t, at, ms)      whether t is less than ms from at (a version's time), either way: a clock set back doesn't make
//                          every edit from then on part of the last version
//   marked(store, extra)   what a version made now carries: while lib/agent-changes.mjs undoes a change it sets
//                          store.versionMark to {undoOf, undid}, and every type's versions take it from here
//   named(index, vid, name, no)   gives a version a name ("sent to Anna"), or takes it off (""), and answers it; no(status,
//                          words) throws what is wrong. A named version stands alone and stays when a history is thinned
//   thin(index, max)       takes versions out of a full history (oldest first) until max are left, and answers them. Not
//                          the oldest: of those over an hour old the one that is missed least, being close to the ones
//                          around it for its age. With 300 and steady work all day, the last hour
//                          keeps every minute, yesterday two an hour, last month two a day, and how it began stays. Taken last: what a person
//                          had before an agent wrote, and what was there before and after a restore, an undo or a draft's
//                          Save. Who wrote in one taken out is named in the next, which holds what they wrote.

export const alone = (v) => !!(v && (v.restoredFrom || v.undoOf || v.remade || v.first || v.name));
export const within = (t, at, ms) => Math.abs(t - (Date.parse(at) || 0)) < ms;
export const marked = (store, extra = {}) => (store.versionMark ? { ...extra, ...store.versionMark } : extra);

export function named(index, vid, name, no) {
  name = String(name ?? "").replace(/\s+/g, " ").trim();
  if (name.length > 80) no(400, "a version's name is at most 80 characters");
  const v = index.find((x) => x.id === vid);
  if (!v) no(404, `no version ${vid}`);
  if (name) v.name = name; else delete v.name;
  return v;
}

const HOUR = 3600 * 1000;
const byPerson = (v) => (v.authors?.length ? v.authors : [v.author]).some((a) => a && a.kind !== "agent");
export function thin(index, max, now = Date.now()) {
  const gone = [], at = (i) => Date.parse(index[i].at) || 0, own = (v) => alone(v) || !!v.draft;
  while (index.length > max && index.length > 2) {
    let best = null;
    for (const old of [true, false]) {
      for (let i = 1; i < index.length - 1; i++) {
        if (index[i].name) continue;           // a version someone named stays
        const age = Math.max(1, now - at(i));
        if (old && age < HOUR) continue;
        const tells = own(index[i]) || own(index[i + 1]) || (byPerson(index[i]) && !byPerson(index[i + 1]));
        const loss = (Math.abs(at(i + 1) - at(i - 1)) / age) * (tells ? 10 : 1);
        if (!best || loss < best.loss) best = { i, loss };
      }
      if (best) break;       // all within the hour: then one of those
    }
    if (!best) break;        // only named ones left to take: they all stay
    const old = now - at(best.i) > 24 * HOUR, [v] = index.splice(best.i, 1), next = index[best.i];
    gone.push(v);
    const seen = new Set(), all = [...(v.authors?.length ? v.authors : [v.author]), ...(next.authors?.length ? next.authors : [next.author])];
    next.authors = all.filter((a) => a && !seen.has(`${a.kind} ${a.name}`) && seen.add(`${a.kind} ${a.name}`));
    // a doc's texts that were saved, for a page that asks whether its own was: not for longer than a day
    if (!old) for (const [tab, list] of Object.entries(v.saved || {})) (next.saved ||= {})[tab] = [...list, ...(next.saved[tab] || [])].slice(-200);
    if (v.agentSeq) next.agentSeq = Math.max(next.agentSeq || 0, v.agentSeq);
  }
  return gone;
}
