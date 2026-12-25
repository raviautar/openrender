// Find in a design (⌘F): its titles and notes, its artboards by name and their words, on every page. Loaded with the
// first search or once the page is quiet (viewer/later.js); find.js is the bar itself.

import { boardWords } from "./board-source.js";

// Every page: this one first, then the others in order; on each, top to bottom, then left to right.
export async function findInDesign(q, D) {
  const needle = q.toLowerCase();
  const c = D.canvas, pages = c.pages, many = pages.length > 1;
  const here = D.pageId;
  // Switch to the page a match is on before showing it.
  const onPage = (pid) => { if (D.pageId !== pid) { D.inside?.exit(); D.go(pid); } };
  const perPage = new Map(pages.map((p) => [p.id, []]));
  for (const [nid, n] of Object.entries(c.notes)) {
    if (!n || !n.text || !String(n.text).toLowerCase().includes(needle)) continue;
    const pid = D.pageOf(n);
    perPage.get(pid)?.push({ label: n.text, y: n.y, x: n.x, page: pid, go: () => {
      onPage(pid);
      D.inside?.exit();
      D.E.select(["n:" + nid]);
      const b = D.E.boundsOf("n:" + nid);
      // Readable (60% at least), but never bigger than the view: a wide title note shows whole.
      const st = document.getElementById("stage"), vw = st?.clientWidth || innerWidth, vh = st?.clientHeight || innerHeight;
      if (b) window.openRender.centerOn(b.x + b.w / 2, b.y + b.h / 2, Math.min(Math.max(D.z, 0.6), (vw - 80) / b.w, (vh - 200) / b.h));
    } });
  }
  const boards = pages.flatMap((p) => D.boardsFor(p.id).map((x) => ({ ...x, page: p.id })));
  const texts = await Promise.all(boards.map(async ({ file }) => {
    try { const r = await fetch(D.boardUrl(file)); return r.ok ? await r.text() : ""; } catch { return ""; }
  }));
  boards.forEach(({ file, b, page }, i) => {
    // The board's own name: found, it is selected and shown.
    const name = b.title || file.replace(/\.dc\.html$/, "");
    if (name.toLowerCase().includes(needle)) {
      perPage.get(page)?.push({ label: name, file, y: b.y, x: b.x, page, name: true, go: () => {
        onPage(page);
        D.inside?.exit();
        D.showBoard(file);
        D.E.select(["b:" + file]);
      } });
    }
    if (!texts[i]) return;
    for (const w of boardWords(texts[i])) {
      if (!w.words.toLowerCase().includes(needle)) continue;
      perPage.get(page)?.push({ label: `${b.title || file}: ${w.words}`, file, y: b.y, x: b.x, page, go: async () => {
        onPage(page);
        D.E.select([]);
        D.showBoard(file);
        await D.inside.selectSrc(file, w.src);
      } });
    }
  });
  const nameOf = (pid) => pages.find((p) => p.id === pid)?.name || "";
  const order = [here, ...pages.map((p) => p.id).filter((id) => id !== here)];
  const all = order.flatMap((pid) => (perPage.get(pid) || [])
    .sort((a, b) => (Math.abs(a.y - b.y) > 200 ? a.y - b.y : a.x - b.x))
    .map((h) => ({ ...h, pageName: many ? nameOf(pid) : null })));
  // A board named so first, on whichever page: on forty boards, "Desk" is most likely the board called Desk, not
  // the words "the library desk" on a board two pages before it.
  return [...all.filter((h) => h.name), ...all.filter((h) => !h.name)];
}
