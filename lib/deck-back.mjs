// OpenRender: a deck's own PowerPoint, come back from someone. When a deck goes out as a .pptx (lib/slides-export.mjs),
// the file names the deck and when it went out (its custom properties) and each slide's id (its name), and the words it
// went out with are kept here, paragraph by paragraph. When the file comes back (an import, or a drop on the deck), its
// words are compared with those: what someone changed waits on the deck, slide by slide, for the person to take or leave
// (viewer/deck-back.js; taking is an ordinary edit with one Undo), and the file's comments become comments on their
// slides. Nothing on a slide changes here. What else is different in the file (a new slide, a moved picture) is said,
// not brought in.
//
//   readBack(buf)                  -> {source, by, slides: [{name, paras, comments: [{by, text, x, y}]}]}
//   openDeckBack({store, comments})
//     .sent(id, body, stamp)       after an export: the words of the file as it went out
//     .sourceOf(buf)               the deck here a file went out from, or null
//     .back(id, buf, {name})       -> {id, back: true, slides, edits, comments, by, notes, list}
//     .waiting(id)                 -> [{key, slide, by, file, at, edits: [{was, now}]}]
//     .done(id, key)               taken or left: it goes from the list
//
// <artifact>/pptx/back.json (kept by OpenRender, lib/owned.mjs, never in a version): {sent: [{stamp, at, slides: [{id, paras}]}], waiting: [...]}.

import crypto from "node:crypto";
import fs from "./files.mjs";
import path from "node:path";
import { writeAtomic } from "./atomic.mjs";
import { openZip, ZIP_LIMITS } from "./zip.mjs";
import { lcs } from "../viewer/doc-edits.js";
import { DECK_PROP } from "./pptx.mjs";

export const BACK_FILE = "pptx/back.json";
const KEEP_SENT = 12, KEEP_WAITING = 200;

const unx = (s) => String(s ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&");
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const attr = (s, k) => { const m = new RegExp(`\\b${k}="([^"]*)"`).exec(s); return m ? unx(m[1]) : null; };
const relsOf = (xml) => [...String(xml || "").matchAll(/<Relationship\b([^>]*)\/?>/g)].map((m) => ({ id: attr(m[1], "Id"), type: attr(m[1], "Type") || "", target: attr(m[1], "Target") || "" }));
const join = (dir, target) => { const parts = (target.startsWith("/") ? target.slice(1) : `${dir}/${target}`).split("/"), out = []; for (const p of parts) { if (p === "..") out.pop(); else if (p && p !== ".") out.push(p); } return out.join("/"); };
// the words of each paragraph of a part, empty ones left out (a line break is a space)
const parasOf = (xml) => [...String(xml || "").matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)].map((m) => clean(unx(m[1].replace(/<a:br\b[^>]*\/>/g, " ").match(/<a:t>[^<]*<\/a:t>|<a:t\s[^>]*>[^<]*<\/a:t>/g)?.map((t) => t.replace(/<[^>]+>/g, "")).join("") || ""))).filter(Boolean);

// What a PowerPoint file says, slide by slide in its order. only: "source", nothing but the mark that names its deck.
export function readBack(buf, limits = {}, only = null) {
  const files = new Map(openZip(buf, { ...ZIP_LIMITS, ...limits }).map((f) => [f.name.replace(/^\//, ""), f]));
  const text = (n) => (files.has(n) ? files.get(n).read().toString("utf8") : "");
  const m = new RegExp(`name="${DECK_PROP}"[^>]*>\\s*<vt:lpwstr>([^<]*)</vt:lpwstr>`).exec(text("docProps/custom.xml"));
  if (only === "source") return { source: m ? clean(unx(m[1])) : null };
  const by = clean(unx(/<cp:lastModifiedBy>([^<]*)<\/cp:lastModifiedBy>/.exec(text("docProps/core.xml"))?.[1] || ""));
  const order = (() => {
    const rels = new Map(relsOf(text("ppt/_rels/presentation.xml.rels")).map((r) => [r.id, join("ppt", r.target)]));
    return [...text("ppt/presentation.xml").matchAll(/<p:sldId\b([^>]*)\/?>/g)].map((x) => rels.get(attr(x[1], "r:id"))).filter(Boolean);
  })();
  const authors = new Map();
  for (const x of text("ppt/commentAuthors.xml").matchAll(/<p:cmAuthor\b([^>]*)\/?>/g)) authors.set(attr(x[1], "id"), attr(x[1], "name"));
  for (const x of text("ppt/authors.xml").matchAll(/<p188:author\b([^>]*)\/?>/g)) authors.set(attr(x[1], "id"), attr(x[1], "name"));
  const slides = order.map((part) => {
    const xml = text(part), dir = part.replace(/\/[^/]+$/, ""), rels = relsOf(text(`${dir}/_rels/${part.split("/").pop()}.rels`));
    const comments = [];
    for (const r of rels.filter((r) => /\/comments$/.test(r.type))) {
      const c = text(join(dir, r.target));
      // PowerPoint's comments as they were (p:cm), and its newer ones (p188:cm, with their replies left out)
      for (const x of c.matchAll(/<p:cm\b([^>]*)>([\s\S]*?)<\/p:cm>/g)) {
        const pos = /<p:pos\b([^>]*)\/?>/.exec(x[2]);
        comments.push({ by: authors.get(attr(x[1], "authorId")) || "", text: clean(unx(/<p:text>([\s\S]*?)<\/p:text>/.exec(x[2])?.[1] || "")), x: pos ? Number(attr(pos[1], "x")) : null, y: pos ? Number(attr(pos[1], "y")) : null });
      }
      for (const x of c.matchAll(/<p188:cm\b([^>]*)>([\s\S]*?)<\/p188:cm>/g)) {
        const body = x[2].replace(/<p188:replyLst>[\s\S]*?<\/p188:replyLst>/g, ""), txt = /<p188:txBody>([\s\S]*?)<\/p188:txBody>/.exec(body)?.[1] || "";
        comments.push({ by: authors.get(attr(x[1], "authorId")) || "", text: parasOf(txt).join("\n"), x: null, y: null });
      }
    }
    return { name: clean(unx(/<p:cSld\b([^>]*)>/.exec(xml)?.[1]?.match(/\bname="([^"]*)"/)?.[1] || "")), paras: parasOf(xml), comments: comments.filter((c) => c.text) };
  });
  return { source: m ? clean(unx(m[1])) : null, by: by && !/^openrender$/i.test(by) ? by : "", slides };
}

// The paragraphs one side changed: [{was, now}], a word changed in one is that paragraph, one put in {was: "", now, after},
// one taken out {was, now: ""}.
export function parasChanged(a, b) {
  const pairs = lcs(a, b), out = [];
  let i = 0, j = 0;
  const gap = (i2, j2) => {
    const gone = a.slice(i, i2), come = b.slice(j, j2), n = Math.min(gone.length, come.length);
    for (let k = 0; k < n; k++) out.push({ was: gone[k], now: come[k] });
    for (let k = n; k < gone.length; k++) out.push({ was: gone[k], now: "" });
    for (let k = n; k < come.length; k++) out.push({ was: "", now: come[k], after: j + k > 0 ? b[j + k - 1] : "" });
  };
  for (const [pi, pj] of pairs) { gap(pi, pj); i = pi + 1; j = pj + 1; }
  gap(a.length, b.length);
  return out;
}

// limits: what a file come back may unpack to (lib/zip.mjs), less on the hosted site.
export function openDeckBack({ store, comments = null, limits = {} }) {
  const file = (id) => path.join(store.rootOf(id), BACK_FILE);
  const read = (id) => { try { const j = JSON.parse(fs.readFileSync(file(id), "utf8")); return { sent: Array.isArray(j.sent) ? j.sent : [], waiting: Array.isArray(j.waiting) ? j.waiting : [] }; } catch { return { sent: [], waiting: [] }; } };
  const write = (id, j) => { fs.mkdirSync(path.dirname(file(id)), { recursive: true }); writeAtomic(file(id), JSON.stringify({ v: 1, sent: j.sent.slice(-KEEP_SENT), waiting: j.waiting.slice(-KEEP_WAITING) }) + "\n"); };

  // After an export: what the file says, slide by slide, kept with its stamp.
  function sent(id, body, stamp) {
    const r = readBack(body), j = read(id);
    j.sent = j.sent.filter((s) => s.stamp !== stamp).concat({ stamp, at: new Date().toISOString(), slides: r.slides.map((s) => ({ id: s.name, paras: s.paras })) });
    write(id, j);
  }

  function sourceOf(buf) {
    let s = null;
    try { s = readBack(buf, limits, "source").source; } catch { return null; }
    const id = s?.split(" ")[0];
    try { const a = id && store.get(id); return a && a.type === "slides" && !a.readOnly ? id : null; } catch { return null; }
  }

  // name: the file's name, said with what waits.
  function back(id, buf, { name = "" } = {}) {
    const r = readBack(buf, limits), stamp = r.source?.split(" ")[1] || "", j = read(id);
    const out = j.sent.find((s) => s.stamp === stamp);
    const { deck } = store.readDeck(id), slides = deck.slides;
    const where = (sid) => slides.findIndex((s) => s.id === sid);
    const by = r.by || "Someone", notes = [], list = [];
    let edits = 0;
    if (!out) notes.push("The words it went out with aren't kept here any more, so what changed in its words can't be told: only its comments came in.");
    const matched = new Set();
    if (out) r.slides.forEach((rs, i) => {
      const was = out.slides.find((s) => s.id && s.id === rs.name) || (!rs.name ? out.slides[i] : null);
      if (!was) { notes.push(`The file has a slide more (its slide ${i + 1}: "${(rs.paras[0] || "").slice(0, 60)}"): add it by hand if it should be here.`); return; }
      matched.add(was.id);
      const ch = parasChanged(was.paras, rs.paras);
      if (!ch.length) return;
      const n = where(was.id);
      if (n < 0) { notes.push(`Words changed on a slide that isn't in the deck any more ("${(was.paras[0] || "").slice(0, 60)}").`); return; }
      // the same file again: what waits stays as it is (its key too); a newer one of hers takes its place
      const same = (w) => w.slide === was.id && w.by === by && w.file === name;
      if (!j.waiting.some((w) => same(w) && JSON.stringify(w.edits) === JSON.stringify(ch))) {
        j.waiting = j.waiting.filter((w) => !same(w));
        j.waiting.push({ key: crypto.randomBytes(6).toString("hex"), slide: was.id, by, file: name, at: new Date().toISOString(), edits: ch });
      }
      edits += ch.length;
      list.push({ slide: n + 1, edits: ch });
    });
    if (out) for (const s of out.slides) if (s.id && !matched.has(s.id) && where(s.id) >= 0) notes.push(`Slide ${where(s.id) + 1} isn't in the file: it was taken out there, and stays here.`);
    if (list.length) write(id, j);
    // its comments, on their slides, unless one says the same already
    let made = 0;
    if (comments) {
      const had = new Set((comments.list(id).threads || []).flatMap((t) => t.messages.map((m) => clean(m.text))));
      r.slides.forEach((rs, i) => {
        const sid = rs.name && where(rs.name) >= 0 ? rs.name : out?.slides[i]?.id && where(out.slides[i].id) >= 0 ? out.slides[i].id : slides[i]?.id;
        const s = slides.find((x) => x.id === sid);
        if (!s) return;
        for (const c of rs.comments) {
          const text = `${c.by || by} (in PowerPoint): ${c.text}`.slice(0, 4000);
          if (had.has(clean(text)) || had.has(clean(c.text))) continue;
          // PowerPoint's own spot is in its points; on the slide it's in the slide's pixels, kept on it
          const x = Number.isFinite(c.x) ? Math.min(Math.max(40, c.x), 1880) : 960, y = Number.isFinite(c.y) ? Math.min(Math.max(40, c.y), 1040) : 540;
          comments.create(id, { text, anchor: { x, y, board: s.file }, page: s.id });
          had.add(clean(text));
          made++;
        }
      });
    }
    return { id, back: true, slides: list.length, edits, comments: made, by: r.by ? [r.by] : [], notes, list, made: [], skipped: [] };
  }

  // What still waits: one whose words are on its slide already (taken in another way, by an agent or by hand) goes, and
  // so does one whose slide is gone.
  function waiting(id) {
    const j = read(id);
    if (!j.waiting.length) return [];
    let deck = null;
    try { deck = store.readDeck(id).deck; } catch { return j.waiting; }
    const words = (file) => { try { return clean(unx(fs.readFileSync(store.readFile(id, `project/${file}`).file, "utf8").replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " "))); } catch { return null; } };
    const has = (w, t) => !t || ` ${w} `.includes(` ${clean(t)} `);
    const left = j.waiting.filter((w) => {
      const s = deck.slides.find((x) => x.id === w.slide), t = s && words(s.file);
      if (t == null) return false;
      return !w.edits.every((e) => (e.now ? has(t, e.now) && !(e.was && has(t, e.was)) : !has(t, e.was)));
    });
    if (left.length !== j.waiting.length) { j.waiting = left; write(id, j); }
    return left;
  }
  function done(id, key) {
    const j = read(id), n = j.waiting.length;
    j.waiting = j.waiting.filter((w) => w.key !== key);
    if (j.waiting.length !== n) write(id, j);
    return { waiting: j.waiting };
  }
  return { sent, sourceOf, back, waiting, done };
}
