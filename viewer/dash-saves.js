// The dashboard page's own saves when somebody else saved in between (the server answers 409): the person's change is
// made again on what is there now, and their words are never dropped without asking. A test runs it against the
// server: post(path, body), read() and ask(...) come from the page.

import { plain } from "./dash-html.js";

// Writes built from the documents: build(docs) -> [{op, path, data}] makes the person's one change on whatever docs
// hold. Each write says what it was built on, and is built again on a fresh read when that changed.
// Resolves to {r: the server's answer, docs: what it was built on}.
export async function saveOn({ post, read, docs, build, tries = 5 }) {
  for (let k = 1; ; k++) {
    const writes = build(docs).map((w) => (docs.bases && w.op !== "update" ? { ...w, base: docs.bases[w.path] ?? "none" } : w));
    try { return { r: await post("write", { writes }), docs }; } catch (e) {
      if (e.status !== 409 || !e.data?.changed || k >= tries) throw e;
      docs = await read();
    }
  }
}

// The pencil's edits ([{n, old, inner, at}]) on the page text they were made on. The server puts them on the page as
// it is now; for words it can't tell apart, the person says whose stay, and for an element that is gone they get
// their words back (copy). Resolves to {r: the server's answer, or null when nothing was left to save, kept: the
// person's words that didn't go in}.
export async function savePencil({ post, ask, copy, page, edits }) {
  let list = edits, whole = false;
  const kept = [];
  while (list.length) {
    try { return { r: await post("pencil", { file: "index.html", edits: list, ...(whole ? { page } : {}) }), kept }; } catch (e) {
      if (e.status !== 409) throw e;
      if (!whole) { whole = true; continue; }
      if (!e.data?.lost?.length) throw Object.assign(e, { words: list.map((x) => plain(x.inner)) });
      for (const l of e.data.lost) {
        if (l.now != null && await ask({ title: "These words changed while you were editing them", body: `The page now says: “${l.now}”. You wrote: “${l.mine}”.`, confirm: "Use mine" })) {
          list = list.map((x) => (x.n === l.n ? { ...x, over: l.hash } : x));
          continue;
        }
        list = list.filter((x) => x.n !== l.n);
        kept.push(l.mine);
        if (l.now == null && await ask({ title: "The words you were editing are no longer on the page", body: `You wrote: “${l.mine}”.`, confirm: "Copy my words" })) await copy(l.mine);
      }
    }
  }
  return { r: null, kept };
}
