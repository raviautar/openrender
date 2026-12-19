// OpenRender versions: the ones that stand alone. Edits within a minute share a version; a restore and an undo of an
// agent's change never do, so what was there before them and after them stays in the history. Nor does the
// first version of a render that kept none (lib/versions.mjs firstVersion). No dependencies.
//
//   alone(v)               whether a version is (or a write makes) one of those
//   within(t, at, ms)      whether t is less than ms from at (a version's time), either way: a clock set back doesn't make
//                          every edit from then on part of the last version
//   marked(store, extra)   what a version made now carries: while lib/agent-changes.mjs undoes a change it sets
//                          store.versionMark to {undoOf, undid}, and every type's versions take it from here

export const alone = (v) => !!(v && (v.restoredFrom || v.undoOf || v.first));
export const within = (t, at, ms) => Math.abs(t - (Date.parse(at) || 0)) < ms;
export const marked = (store, extra = {}) => (store.versionMark ? { ...extra, ...store.versionMark } : extra);
