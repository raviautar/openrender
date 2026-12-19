// The dashboard page's own saves when somebody else saved in between (the server answers 409): the person's change is
// made again on what is there now, and their words are never dropped without asking. A test runs it against the
// server: post(path, body), read() and ask(...) come from the page.

import { plain, pencilEdits, PencilError, AROUND } from "./dash-html.js";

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

// What the person's page holds, as stored text. text and nodes: as it was drawn (preparePage's nodes, by number). now:
// that text with their own saved edits in it. outers, nums: an edited element's text and the numbers in it now. moves:
// [{at, by}], how much longer each edit made the page, at a place in text.
export const pageView = (text, nodes) => ({ text, nodes, now: text, outers: new Map(), nums: new Map(), moves: [] });

// The person's edits ([{n, inner}]) as savePencil takes them, each with where it stands in what the page holds, and the
// view once they are saved: {list, view}. One after another, as the server puts them in.
export function placeEdits(view, edits) {
  const v = { ...view, outers: new Map(view.outers), nums: new Map(view.nums), moves: [...view.moves] };
  const list = [];
  for (const { n, inner } of edits) {
    const node = v.nodes[n];
    if (!node) continue;
    const old = v.outers.get(n) ?? v.text.slice(node.start, node.end);
    const at = v.moves.reduce((k, m) => (m.at < node.start ? k + m.by : k), node.start);
    const e = { n, old, inner, at, around: [v.now.slice(Math.max(0, at - AROUND), at), v.now.slice(at + old.length, at + old.length + AROUND)], ...(v.nums.has(n) ? { nums: v.nums.get(n) } : {}) };
    list.push(e);
    try {
      const r = pencilEdits(v.now, [e]), o = r.outers[0];
      v.now = r.text;
      v.outers.set(n, o.outer);
      v.nums.set(n, o.nums);
      v.moves.push({ at: node.start, by: o.outer.length - old.length });
    } catch (err) { if (!(err instanceof PencilError)) throw err; }   // the server refuses it too, and says why
  }
  return { list, view: v };
}

// A source's new file, when it was opened for editing as was (the source then) with base. Somebody changed the source
// meanwhile: the person says whether theirs goes over it. Resolves to the server's answer, or null: theirs waits.
export async function saveFile({ post, read, ask, id, title, was, base, source }) {
  for (;;) {
    try { return await post("write", { writes: [{ op: "update", path: `datasets/${id}`, data: { ...(base === "none" ? { title } : {}), source }, ...(base ? { base } : {}) }] }); } catch (e) {
      if (e.status !== 409 || !e.data?.changed) throw e;
      const docs = await read(), now = docs.datasets?.[id];
      if (now && now.source?.url === source.url && now.source.name === source.name) return { seq: docs.seq };     // it was saved, only its answer was lost
      base = docs.bases?.[`datasets/${id}`] ?? "none";
      if (now && JSON.stringify(now.source) === JSON.stringify(was)) continue;
      const ok = await ask(now
        ? { title: "This file changed while you were editing it", body: `${now.updated?.by || "Someone"} put ${now.source?.name ? `“${now.source.name}”` : "another source"} in its place. Saving puts yours over it; Version history keeps the dashboard as it is now.`, confirm: "Save mine" }
        : { title: "This source was removed while you were editing it", body: "Saving brings it back with your file.", confirm: "Save mine" });
      if (!ok) return null;
      was = now?.source;
    }
  }
}
