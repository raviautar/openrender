// OpenRender: a design as a PowerPoint file, one slide per artboard, made with the slides' own parts: measure and dress
// (lib/slides-export.mjs), pptx (lib/pptx.mjs). No dependencies.
//
// A file has one slide size: the size most of the artboards have, with its longer side as long as a slide's. An artboard of
// another size is fitted into it, in the middle, on its own background.
//
// fonts: "current" keeps the artboards' fonts by name, "basic" uses fonts every computer has, "pictures" makes each slide one
// picture. An artboard PowerPoint can't take apart (it isn't drawn by OpenRender's shim, or is too layered) goes as a picture
// too. The design's notes go in the speaker notes of the artboard they are nearest to.
//
// run() -> {body, type, name, left}; left: what doesn't come along as it is, as in lib/design-out.mjs.

import { StoreError } from "./store.mjs";
import { pptx } from "./pptx.mjs";
import { few } from "./slides-export.mjs";
import { diskName } from "./design-out.mjs";

const LONG = 1920, SHORT = 160;    // a slide's longer side in its pixels, and the least the other may be
const MAX_SLIDES = 120;
const EVERYWHERE = new Set(["arial", "georgia", "courier new", "times new roman", "verdana", "tahoma", "trebuchet ms", "system-ui", "sans-serif", "serif", "monospace"]);

// Everything of a measured item, k times as big and moved.
export function scaled(it, k, dx, dy) {
  const n = { ...it, x: it.x * k + dx, y: it.y * k + dy, w: it.w * k, h: it.h * k };
  if (it.size) n.size = it.size * k;
  if (it.radius) n.radius = it.radius * k;
  if (it.line) n.line = { ...it.line, w: it.line.w * k };
  if (it.shadow) n.shadow = { ...it.shadow, dx: it.shadow.dx * k, dy: it.shadow.dy * k, blur: it.shadow.blur * k };
  if (it.pad) n.pad = it.pad.map((v) => v * k);
  const paras = (list) => list.map((p) => ({ ...p, runs: p.runs.map((r) => ({ ...r, size: r.size * k, spacing: (r.spacing || 0) * k })) }));
  if (it.paras) n.paras = paras(it.paras);
  if (it.rows) n.rows = it.rows.map((r) => ({ ...r, h: r.h * k, cells: r.cells.map((c) => ({ ...c, w: c.w * k, h: c.h * k, paras: paras(c.paras), pad: c.pad.map((v) => v * k), border: c.border ? { ...c.border, w: c.border.w * k } : c.border })) }));
  return n;
}

// The slide size for artboards of these sizes: {w, h, of(board) -> {k, dx, dy}}.
export function slideSize(sizes) {
  const count = new Map();
  for (const s of sizes) { const key = `${Math.round(s.w)}x${Math.round(s.h)}`; count.set(key, (count.get(key) || 0) + 1); }
  const [key] = [...count].reduce((a, b) => (b[1] > a[1] ? b : a));
  const [bw, bh] = key.split("x").map(Number), k = LONG / Math.max(bw, bh);
  const w = Math.round(Math.max(SHORT, bw * k)), h = Math.round(Math.max(SHORT, bh * k));
  return { w, h, of: (b) => { const z = Math.min(w / b.w, h / b.h); return { k: z, dx: (w - b.w * z) / 2, dy: (h - b.h * z) / 2 }; } };
}

// The words on the design beside the artboards, with the artboard each is nearest to: file -> text.
export function notesFor(d, files) {
  const out = new Map();
  const boards = files.map((f) => ({ f, b: d.boards[f] }));
  const all = d.canvas.notes || {};
  const order = [...new Set([...(d.canvas.noteOrder || []), ...Object.keys(all)])];
  const list = order.map((k) => all[k]).filter((n) => n && typeof n.text === "string" && n.text.trim()).sort((a, b) => (Math.abs(a.y - b.y) > 40 ? a.y - b.y : a.x - b.x));
  for (const n of list) {
    let best = null, near = Infinity;
    const w = Number(n.w) || 200, h = Number(n.h) || 60;
    for (const { f, b } of boards) {
      if (d.pageOf(b) !== d.pageOf(n)) continue;
      const dist = Math.hypot(Math.max(b.x - (n.x + w), 0, n.x - (b.x + b.w)), Math.max(b.y - (n.y + h), 0, n.y - (b.y + b.h)));
      if (dist < near) { near = dist; best = f; }
    }
    if (best) out.set(best, [...(out.get(best) || []), n.text.trim()]);
  }
  return new Map([...out].map(([f, l]) => [f, l.join("\n\n")]));
}

export function openDesignPptx({ out, slides, exporter, origin }) {
  async function run(id, { board = null, page = null, fonts = null } = {}) {
    if (!slides.available) throw new StoreError(501, "Export needs Google Chrome or Chromium on the computer that runs OpenRender");
    const d = out.open(id), files = out.picked(d, { board, page });
    if (!files.length) throw new StoreError(400, page ? "this page has no artboards to put on slides" : "the design has no artboards to put on slides");
    if (files.length > MAX_SLIDES) throw new StoreError(400, `at most ${MAX_SLIDES} artboards in one PowerPoint; export a page at a time`);
    const kind = fonts === "basic" || fonts === "pictures" ? fonts : "current";
    const size = (f) => ({ w: Math.max(1, Math.round(d.boards[f].w)), h: Math.max(1, Math.round(d.boards[f].h)) });
    const fit = slideSize(files.map(size)), notes = notesFor(d, files), nameOf = (f) => d.boards[f].title || f.replace(/\.dc\.html$/, "");
    const got = kind === "pictures" || d.dir !== "project/" ? {} : await slides.measure(id, files.map((f) => ({ file: f, ...size(f) })));
    const asPicture = [], faces = new Set();
    let bgs = {};
    try { bgs = out.backgrounds(id); } catch {}
    const list = await few(files, async (f) => {
      const s = size(f), at = fit.of(s), m = got[f];
      const url = `${origin()}/a/${encodeURIComponent(id)}/files/${(d.dir + f).split("/").map(encodeURIComponent).join("/")}`;
      let items, bg = bgs[f] || "#ffffff";
      if (m && await slides.dress(url, s.w, s.h, m)) {
        bg = m.bg || bg;
        items = m.items;
        for (const it of items) for (const p of it.kind === "table" ? it.rows.flatMap((r) => r.cells.flatMap((c) => c.paras)) : it.paras || []) for (const r of p.runs) if (r.font) faces.add(r.font);
      } else {
        if (kind !== "pictures") asPicture.push(nameOf(f));
        items = [{ kind: "pic", x: 0, y: 0, ...s, data: (await exporter.board(id, f)).png, alt: nameOf(f) }];
      }
      return { w: fit.w, h: fit.h, bg, notes: notes.get(f) || "", items: items.map((it) => scaled(it, at.k, at.dx, at.dy)) };
    });
    const left = [];
    if (asPicture.length) left.push({ what: "Text you can edit", why: "these artboards went over as pictures, because PowerPoint can't draw them the same", boards: asPicture });
    const rare = [...faces].filter((f) => !EVERYWHERE.has(f.toLowerCase()));
    if (kind === "current" && rare.length) left.push({ what: `The font${rare.length > 1 ? "s" : ""} ${rare.slice(0, 6).join(", ")}${rare.length > 6 ? " and more" : ""}`, why: "PowerPoint shows them only on a computer that has them; Basic fonts looks the same everywhere", boards: [] });
    left.push({ what: "Links, motion and anything you can press", why: "a slide shows each artboard as it stands still", boards: [] });
    const title = board ? nameOf(board) : page && d.pages.length > 1 ? `${d.a.title} - ${d.pages.find((p) => p.id === page).name}` : d.a.title;
    const body = pptx({ title, w: fit.w, h: fit.h, slides: list, fonts: kind === "basic" ? "basic" : "current" });
    return { body, type: "application/vnd.openxmlformats-officedocument.presentationml.presentation", name: `${diskName(title)}${kind === "pictures" ? " (pictures)" : kind === "basic" ? " (basic fonts)" : ""}.pptx`, left };
  }
  return { run };
}
