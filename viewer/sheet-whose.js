// OpenRender sheet page: whose rows a total or a chart counts. SUBTOTAL, AGGREGATE and charts go by the filters and the order
// everyone sees, so a number is the same for all. Where someone sees other rows (a filter just for them, a view, a group
// they closed) and a total or a chart says something else than their rows would, it says so there, with a way to filter
// for everyone.
//
// createWhose(X) -> {update(): after the rows or the numbers changed, place(): with every drawing, chart(ch, d) -> {words, act?} | null}

import { parseRange, colName } from "./sheet-formula.js";
import { chartData } from "./sheet-chart.js";
import { formatValue } from "./sheet-format.js";
import { esc, openMenu } from "./ui.js";

export function createWhose(X) {
  const { G, grid } = X, host = document.createElement("div");
  host.className = "sx-tbtns";
  grid.over.append(host);
  let list = [];
  const own = (sid) => G.model.sheets[sid]?.mine || null;
  const theirs = () => (X.mine.view() ? "this view's" : "yours");

  function update() {
    const any = !G.viewing && Object.values(G.model.sheets).some((S) => Object.keys(S.mine?.tables || {}).length || Object.keys(S.mine?.folds || {}).length);
    list = any ? G.engine.apart(own) : [];
  }
  const here = () => list.filter((x) => x.sid === G.sid);
  function says(x) {
    const { text } = formatValue(x.v, G.engine.fmtOf(x.sid, x.r, x.c), G.model.book.locale);
    return `Counts everyone's rows, not ${theirs()}. With ${theirs()} it is ${text}`;
  }
  // what there is to do about it, where the filter is on this tab
  const acts = (on) => (on.includes(G.sid)
    ? [...(G.readOnly || !Object.keys(own(G.sid).tables || {}).length ? [] : [{ label: "Filter for everyone", icon: "globe", onSelect: X.mine.showAll }]), { label: "See what everyone sees", icon: "eye", onSelect: X.mine.leave }]
    : on.map((sid) => ({ label: `Open “${X.sheetName(sid)}”, where your filter is`, icon: "filter", onSelect: () => X.switchSheet(sid) })));

  function place() {
    const now = G.viewing ? [] : here();
    if (host.childElementCount !== now.length) host.innerHTML = now.map(() => '<button type="button" class="sx-apart" aria-haspopup="menu"></button>').join("");
    now.forEach((x, i) => {
      const b = host.children[i], tip = says(x), box = grid.boxOf({ r1: x.r, c1: x.c, r2: x.r, c2: x.c });
      if (b.dataset.tip !== tip) { b.dataset.tip = tip; b.setAttribute("aria-label", tip); }
      b._x = x;
      // in the cell, left of its number; a cell too narrow for the words has a mark
      const words = box.w - 14 - 7.5 * String(G.engine.show(x.sid, x.r, x.c).text).length > 56 ? "everyone's" : "•";
      if (b.textContent !== words) b.textContent = words;
      b.hidden = box.y < 22 || box.x + box.w < 60 || !box.w || !box.h || (G.editing && G.editing.r === x.r && G.editing.c === x.c);
      b.style.transform = `translate(${box.x + 3}px, ${box.y + (box.h - 16) / 2}px)`;
    });
  }
  host.addEventListener("pointerdown", (e) => e.stopPropagation());
  host.addEventListener("click", (e) => {
    const b = e.target.closest(".sx-apart");
    if (b?._x) openMenu(b, [{ head: says(b._x) }, ...acts(b._x.on)]);
  });

  // A chart draws everyone's rows, in the sheet's order. d: what it draws
  function chart(ch, d) {
    const of = [...new Set(d.series.map((s) => s.vec?.sid).filter(Boolean))].filter((sid) => Object.keys(own(sid)?.tables || {}).length);
    if (G.viewing || !of.length) return null;
    const what = (x) => JSON.stringify([x.labels, x.series.map((s) => s.values)]);
    const mine = chartData(G.engine, G.sid, ch, G.hiddenRows, G.sheet(), G.model.sheets, true);
    const act = of.includes(G.sid) && !G.readOnly;
    if (what(mine) !== what(d)) return { words: `Everyone's rows, not ${theirs()}`, act: act && "Filter for everyone" };
    const sorted = of.some((sid) => (G.model.sheets[sid].tables || []).some((t) => {
      const g = own(sid).tables[t.id]?.sort?.length && parseRange(t.range);
      return g && d.series.some((s) => s.vec.sid === sid && s.vec.k >= g.c1 && s.vec.k <= g.c2 && s.vec.at.filter((r) => r > g.r1 && r <= g.r2).length > 1);
    }));
    return sorted ? { words: `In the sheet's order, not ${theirs()}`, act: act && "Sort for everyone" } : null;
  }
  const noteHtml = (n) => (n ? `<span>${esc(n.words)}</span>${n.act ? `<button type="button" data-c="${n.do || "everyone"}">${esc(n.act)}</button>` : ""}` : "");

  return { update, place, chart, noteHtml, list: here, cell: (x) => colName(x.c) + (x.r + 1) };
}
