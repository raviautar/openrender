// Copying a board, a slide or a page, in an artifact or from another one, without its html going through the model: the
// tools read it, and write the copy as an ordinary add. What it shows from the artifact's assets/ comes along.

import { contentHash } from "../lib/base.mjs";
import { duplicatePageOps, normalize, relinkNames } from "../viewer/canvas-ops.js";
import { duplicatePageOps as copyBoardPage, pasteOps, pageOfItem, ordered } from "../viewer/board-ops.js";
import { mapItemWords, plainRefs } from "../viewer/page-refs.js";
import { boardIn, pageIn } from "./parts.mjs";
import { kindWords } from "./kinds.mjs";

const enc = encodeURIComponent;
// A file under assets/ as a text names it: "assets/x.png", "../assets/x.png" (lib/versions.mjs reads them the same way).
const ASSET = /(^|[^\w/.-])((?:\.{1,2}\/)*assets\/)([A-Za-z0-9][\w.@%+-]{0,160})/g;
const plain = (name) => { try { return decodeURIComponent(name); } catch { return name; } };
// The same for a note's or an item's src, which is a plain name: spaces and all.
const asText = (src) => (/^assets\/[^/]+$/.test(src) ? `assets/${enc(src.slice(7))}` : src);
const asName = (src) => (/^assets\/[^/]+$/.test(src) ? `assets/${plain(src.slice(7))}` : src);
// A picture pasted in from another design goes by its hash and is found there by itself.
const BY_HASH = /^[0-9a-f]{32}\.[a-z0-9]{1,5}$/;

export function makeCopier({ client, agent, ToolError }) {
  const fail = (m) => { throw new ToolError(`Nothing was done: ${m}`); };
  const at = (aid, rel) => `/api/artifacts/${enc(aid)}/files/${rel.split("/").map(enc).join("/")}`;
  async function bytes(aid, rel) {
    try { return await client.call("GET", at(aid, rel), null, { raw: true }); } catch (e) { if (/^no file /.test(e.message)) return null; throw e; }
  }

  // The files under assets/ that texts name, put in `to` as they are in `from`, under another name where that one is
  // taken by something else. -> {fix(text): the text with those names, notes: what there is to say}
  async function bring(from, to, texts) {
    const names = new Set(texts.flatMap((t) => [...String(t).matchAll(ASSET)].map((m) => plain(m[3])))), renamed = new Map(), missing = [];
    for (const name of names) {
      if (name.includes("/")) continue;
      const buf = await bytes(from, `assets/${name}`);
      if (!buf) { if (!BY_HASH.test(name)) missing.push(name); continue; }
      const [, base, ext] = /^(.+?)(\.[^.]*)?$/.exec(name);
      for (let n = 1, as = name; ; as = `${base}-${++n}${ext || ""}`) {
        const there = await bytes(to, `assets/${as}`);
        if (there && !there.equals(buf)) continue;
        if (!there) await client.call("PUT", `${at(to, `assets/${as}`)}?${new URLSearchParams({ as: "agent", name: agent() || "Agent", base: contentHash(null) })}`, buf, { type: "application/octet-stream" });
        if (as !== name) renamed.set(name, as);
        break;
      }
    }
    return {
      fix: (text) => (renamed.size ? String(text).replace(ASSET, (all, pre, dir, name) => (renamed.has(plain(name)) ? pre + dir + enc(renamed.get(plain(name))) : all)) : text),
      notes: missing.length ? [`the original names ${missing.map((n) => `assets/${n}`).join(", ")}, which isn't there either`] : [],
    };
  }

  const canvasOf = async (aid) => {
    const a = await client.call("GET", `/api/artifacts/${enc(aid)}`);
    if (a.type !== "design") fail(`${aid} is ${kindWords(a.type)}, not a design`);
    const index = a.index || "project/canvas.json", dir = index.slice(0, index.lastIndexOf("/") + 1);
    return { a, dir, c: normalize(JSON.parse((await client.call("GET", at(aid, index), null, { raw: true })).toString("utf8"))) };
  };
  // Tokens the copy uses that its new place doesn't have.
  const systems = (was, is) => ((was.designSystem || null) !== (is.designSystem || null) && was.designSystem ? [`the original is drawn with the design system ${was.designSystem}, and this one isn't: its var(--name) colours and fonts may not show. use_design_system sets it`] : []);

  return {
    bring, systems,

    // A board to copy: {entry: what it keeps, html(file): the copy's text, notes}. The pictures come when html is called.
    async board(aid, copyOf, from, into) {
      if (copyOf == null || copyOf === "") fail("from goes with copy_of: the board to copy there");
      const other = from != null && from !== aid, src = other ? await canvasOf(from) : into;
      const file = boardIn(src.c, copyOf, fail), text = (await bytes(src.a.id, src.dir + file))?.toString("utf8") ?? fail(`${file} has no file to copy`);
      const { group, locked, title, x, y, page, handmade, ...entry } = src.c.boards[file], notes = other ? systems(src.a, into.a) : [];
      return {
        entry: { ...entry, ...(other ? {} : { page: pageOfItem(src.c, { page }) }) }, notes,
        async html(name) {
          const html = relinkNames(text, new Map([[file, name]]));
          if (!other) return html;
          const got = await bring(src.a.id, aid, [html]);
          notes.push(...got.notes);
          return got.fix(html);
        },
      };
    },

    // The ops that make a page as another one is: {ops, page, files: Map(board file -> its text), notes}.
    async page(aid, copyOf, from, name, into) {
      if (copyOf == null || copyOf === "") fail("from goes with copy_of: the page to copy there");
      const other = from != null && from !== aid, src = other ? await canvasOf(from) : into;
      const page = pageIn(src.c.pages, copyOf, fail), htmls = {}, notes = other ? systems(src.a, into.a) : [];
      const on = Object.keys(src.c.boards).filter((f) => pageOfItem(src.c, src.c.boards[f]) === page);
      for (const f of on) { const b = await bytes(src.a.id, src.dir + f); if (b) htmls[f] = b.toString("utf8"); else notes.push(`${f} has no file: its copy is blank`); }
      // Files in the folder that no board shows would be written over.
      const taken = (await client.call("GET", `/api/artifacts/${enc(aid)}/files`)).map((f) => String(f.path ?? f)).filter((p) => p.startsWith(into.dir)).map((p) => p.slice(into.dir.length));
      const made = duplicatePageOps(src.c, page, htmls, { taken, ...(other ? { into: into.c } : {}) });
      made.ops[0].page.name = name;
      if (other) {
        const got = await bring(src.a.id, aid, made.ops.flatMap((o) => [o.html, o.note?.src && asText(o.note.src)]).filter(Boolean));
        notes.push(...got.notes);
        for (const o of made.ops) { if (o.html) o.html = got.fix(o.html); if (o.note?.src) o.note.src = asName(got.fix(asText(o.note.src))); }
      }
      return { ...made, files: new Map(made.ops.filter((o) => o.op === "board.add" && o.html != null).map((o) => [o.file, o.html])), notes };
    },

    // The same for a whiteboard.
    async boardPage(aid, copyOf, from, name, parent) {
      if (copyOf == null || copyOf === "") fail("from goes with copy_of: the page to copy there");
      const read = async (id) => (await client.call("GET", `/api/artifacts/${enc(id)}/board`)).board;
      const b = await read(aid), other = from != null && from !== aid, src = other ? await read(from) : b, page = pageIn(src.pages, copyOf, fail);
      if (parent != null) parent = pageIn(b.pages, parent, fail);
      if (!other) {
        const made = copyBoardPage(b, page);
        Object.assign(made.ops[0].page, { name, ...(parent != null ? { parent } : {}) });
        if (parent != null) delete made.ops[0].at;
        return { ...made, notes: [] };
      }
      // A card or a mention of another page there leads nowhere here: the card stays out, the mention keeps its words.
      const pid = "pg" + contentHash(`${from}${page}${Date.now()}`), own = (it) => it.kind !== "pagecard" || it.target === page, all = ordered(src).filter((k) => pageOfItem(src, src.items[k]) === page);
      const list = all.filter((k) => own(src.items[k])).map((id) => { const item = mapItemWords(structuredClone(src.items[id]), (t) => plainRefs(t, (p) => src.pages.find((x) => x.id === p)?.name ?? null)); if (item.kind === "pagecard") item.target = pid; return { id, item }; });
      const made = pasteOps({ ...b, pages: [...b.pages, { id: pid, name }] }, list, { page: pid }), got = await bring(from, aid, list.flatMap(({ item }) => [item.src, item.poster]).filter(Boolean).map(asText));
      for (const o of made.ops) for (const k of ["src", "poster"]) if (o.item?.[k]) o.item[k] = asName(got.fix(asText(o.item[k])));
      const left = all.length - made.ids.length;
      return { ops: [{ op: "page.add", page: { id: pid, name, ...(parent != null ? { parent } : {}) } }, ...made.ops], page: pid, notes: [...(left ? [`${left} card${left === 1 ? "" : "s"} to another page stayed behind`] : []), ...got.notes] };
    },
  };
}
