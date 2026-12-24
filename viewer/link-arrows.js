// The links between a design's artboards, drawn: a thin arrow from a linked button or word to the artboard Play goes
// to from it, while that button, its artboard or the artboard it goes to is picked (not every link all the time, as
// Figma's prototype view would); ⇧K shows every link on the page until pressed again. The links are read from the
// live artboards (dc-shim.js boardLinks), again when an artboard changes; the arrows are drawn over the stage in
// screen pixels, so a zoom keeps them thin.

import { boardNamed } from "./play.js";

const NS = "http://www.w3.org/2000/svg";

export function initLinkArrows(D, on) {
  const S = D.S;
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "link-arrows");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = `<defs><marker id="oa-link-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 1 L9 5 L0 9 z"></path></marker></defs><g></g>`;
  const g = svg.querySelector("g");
  D.stage.append(svg);

  let all = false, segs = [], want = "", queued = false;
  const links = new Map();      // file -> [{path, href, x, y, w, h}] | a promise of them
  const boards = () => Object.fromEntries(S.boardsOnPage.filter(Boolean).map((it) => [it.file, S.shown.boards[it.file]]).filter(([, b]) => b));

  function read(file) {
    if (links.has(file) || !D.frameReady(file) || !D.inside?.ask) return links.get(file);
    const p = D.inside.ask(file, "boardLinks", {}, 3000).then((l) => { links.set(file, Array.isArray(l) ? l : []); later(); }, () => links.delete(file));
    links.set(file, p);
    return p;
  }
  const got = (file) => { const l = read(file); return Array.isArray(l) ? l : []; };
  const prefix = (a, b) => a.length <= b.length && a.every((v, i) => v === b[i]);

  // Which links show now: every one (⇧K), those of the element picked inside an artboard (the link itself, inside it
  // or holding it), else those from and to the artboards picked.
  function wanted() {
    const on = boards(), out = [];
    const to = (file, l) => { const t = boardNamed(l.href.replace(/^#play-/, ""), on); return t && t !== file ? t : null; };
    const add = (file, test = () => true) => { for (const l of got(file)) { const t = to(file, l); if (t && test(l, t)) out.push({ file, l, t }); } };
    const I = D.inside?.state;
    if (all) for (const f of Object.keys(on)) add(f);
    else if (I?.active && I.file && on[I.file] && I.run) add(I.file, (l) => prefix(l.path, I.run) || prefix(I.run, l.path));
    else {
      const picked = new Set((D.E?.selection() || []).filter((k) => k.startsWith("b:")).map((k) => k.slice(2)).filter((f) => on[f]));
      if (picked.size) for (const f of Object.keys(on)) add(f, (l, t) => picked.has(f) || picked.has(t));
    }
    return out;
  }

  function update() {
    queued = false;
    const list = wanted(), on = boards();
    segs = list.map(({ file, l, t }) => ({ from: on[file], l, to: on[t] }));
    want = list.map(({ file, l, t }) => `${file}|${l.path}|${t}`).join(" ");
    svg.dataset.links = want;       // (for tests: which arrows are drawn)
    draw();
  }
  function later() { if (!queued) { queued = true; requestAnimationFrame(update); } }

  // From the side of the link facing the artboard it goes to, to that artboard's near edge, in a soft curve.
  function draw() {
    g.replaceChildren();
    for (const { from, l, to } of segs) {
      const r = { x: from.x + l.x, y: from.y + l.y, w: l.w, h: l.h };
      const right = to.x + to.w / 2 >= r.x + r.w / 2;
      const sx = right ? r.x + r.w : r.x, sy = r.y + r.h / 2;
      const ex = right ? to.x : to.x + to.w, ey = Math.max(to.y + 24, Math.min(to.y + to.h - 24, sy));
      const a = D.toScreen(sx, sy), b = D.toScreen(ex, ey);
      a.x += right ? 4 : -4;      // (the dot clear of the last letter)
      const bend = Math.max(30, Math.abs(b.x - a.x) / 2) * (right ? 1 : -1);
      const p = document.createElementNS(NS, "path");
      p.setAttribute("d", `M${a.x} ${a.y} C${a.x + bend} ${a.y} ${b.x - bend} ${b.y} ${b.x} ${b.y}`);
      p.setAttribute("marker-end", "url(#oa-link-head)");
      g.append(p);
      const dot = document.createElementNS(NS, "circle");
      dot.setAttribute("cx", a.x); dot.setAttribute("cy", a.y); dot.setAttribute("r", 3);
      g.append(dot);
    }
  }

  on("render", draw);
  on("view", draw);
  on("select", later);
  on("frame", (f) => { links.delete(f); later(); });
  on("undo", () => { links.clear(); later(); });
  on("boardfile", (f) => { links.delete(f); later(); });
  D.inside?.onChange?.(later);

  return {
    toggleAll() { all = !all; later(); return all; },
    get shown() { return want; },
  };
}
