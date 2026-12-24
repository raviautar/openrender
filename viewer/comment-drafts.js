// Comment words typed and not posted yet, kept in this browser per artifact so a reload or a closed tab doesn't lose
// them: a new comment's draft, replies and edits. comments.js, doc-side.js, sheet-side.js, dash.js and ds.js use it.
//
// draftStore(artifactId) -> {get(key), set(key, value), map(prefix)}
//   set(key, null) or an empty text removes it; map(prefix) is a Map-like view (get, has, set, delete) of one kind.
// keepTyping(box, drafts, key): a text box gets back what was typed in it before, and keeps what is typed from now on.
// leftOver(now, sent): what a box holds beyond the words that were just sent from it (typed while they were on their way).

export function keepTyping(box, drafts, key) {
  if (!box || !key) return;
  if (drafts.has(key)) { box.value = drafts.get(key); box.setSelectionRange?.(box.value.length, box.value.length); }
  box.addEventListener("input", () => drafts.set(key, box.value));
}

export function leftOver(now, sent) {
  const v = String(now ?? "").trimStart();
  return v.startsWith(sent) ? v.slice(sent.length).replace(/^\s+/, "") : v.trim() === sent ? "" : String(now ?? "");
}

export function draftStore(artifactId) {
  const KEY = `oa-comment-drafts:${artifactId}`;
  const read = () => {
    try { const v = JSON.parse(localStorage.getItem(KEY) || "{}"); return v && typeof v === "object" ? v : {}; } catch { return {}; }
  };
  const empty = (v) => v == null || (typeof v === "string" ? !v.trim() : typeof v.text === "string" && !v.text.trim());
  function set(key, value) {
    const all = read();
    if (empty(value)) { if (!(key in all)) return; delete all[key]; } else all[key] = value;
    try {
      if (Object.keys(all).length) localStorage.setItem(KEY, JSON.stringify(all));
      else localStorage.removeItem(KEY);
    } catch {}
  }
  const get = (key) => read()[key] ?? null;
  return {
    get, set,
    map: (prefix) => ({
      get: (k) => get(prefix + k),
      has: (k) => get(prefix + k) != null,
      set: (k, v) => set(prefix + k, v),
      delete: (k) => set(prefix + k, null),
    }),
  };
}
