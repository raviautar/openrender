// A chart drawn from a sheet (viewer/chart-from.js) says, in one quiet line over its slide, when the sheet no longer
// has the numbers it was drawn with: which chart, which sheet, what differs; with one click to draw it again from the
// sheet as it is now. The new drawing goes through the deck's own run(), so Undo takes it back. Its × says no for the
// numbers as they are now. Only the slide that is shown is asked about.
//
// chartLine({stage, id, readOnly, slide(): {id, file, hash} | null, run(ops, label), look(): Promise<look>, slideW(), shown()})
//   -> {check(force?), onOther(evt)}

import { icon, esc, toast } from "./ui.js";
import { staleCharts, redraw, chartTags, chartFrom } from "./chart-from.js";

const enc = encodeURIComponent;
const quote = (t) => `“${t.length > 48 ? t.slice(0, 47).trimEnd() + "…" : t}”`;
const getJson = (url) => fetch(url).then(async (r) => { const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || `${r.status}`); return j; });

// The sheet's shown rows in a range (GET sheet/values), as chart-from.js asks for them.
export const sheetRows = (sheet, tab, range) => getJson(`/api/artifacts/${enc(sheet)}/sheet/values?${new URLSearchParams({ range, ...(tab ? { sheet: tab } : {}) })}`).then((j) => j.rows || []);

// The line's words: {lead, it}.
export function sayBehind(c, sheetTitle) {
  const what = c.spec.title ? `The chart ${quote(c.spec.title)}` : "This slide's chart";
  return { lead: `${what} no longer matches its sheet`, it: c.now ? `${c.changes.join("; ")}.` : "its numbers can't be read from the sheet now.", sheet: sheetTitle };
}

export function chartLine({ stage, id, readOnly = false, slide, run, look, slideW = () => 1920, shown = () => {} }) {
  const line = document.createElement("div");
  line.className = "deck-from-doc chart-behind";
  line.setAttribute("role", "status");
  line.hidden = true;
  stage.append(line);
  let got = null, busy = false, asked = { file: null, at: 0 }, timer = null;
  const no = new Set();             // "file|chart|numbers now" the person said no to
  const sheets = new Set();         // the sheets the shown slide's charts are from, for onOther
  const titles = new Map();

  const keyOf = (file, c) => `${file}|${c.index}|${JSON.stringify(c.now?.series || null)}`;
  function paint() {
    const was = line.hidden ? -1 : line.offsetHeight;
    const c = got?.list[0];
    if (!c || readOnly) line.hidden = true;
    else {
      const s = sayBehind(c, titles.get(c.spec.from.sheet) || "the sheet");
      line.innerHTML = `<span class="lead">${esc(s.lead)} <a href="/a/${enc(c.spec.from.sheet)}">${esc(quote(s.sheet))}</a>:</span><span class="it">${esc(s.it)}</span>`
        + (c.now ? `<button type="button" class="text-btn" data-redraw ${busy ? "disabled" : ""}>${busy ? "Drawing it…" : "Draw it again"}</button>` : "")
        + `<button type="button" class="icon-btn deck-imported-x" aria-label="Not now" data-tip="Not now: it isn't said again for these numbers">${icon("x", 14)}</button>`;
      line.hidden = false;
    }
    if ((line.hidden ? -1 : line.offsetHeight) !== was) shown();
  }
  const textOf = (file) => fetch(`/api/artifacts/${enc(id)}/files/project/${enc(file)}`, { cache: "no-store" }).then((r) => (r.ok ? r.text() : ""));

  async function check(force = false) {
    const s = slide();
    if (readOnly || busy || !s) { if (got) { got = null; paint(); } return; }
    if (!force && asked.file === s.file && asked.hash === s.hash && Date.now() - asked.at < 4000) return;
    asked = { file: s.file, hash: s.hash, at: Date.now() };
    let text = "";
    try { text = await textOf(s.file); } catch { return; }
    const froms = chartTags(text).map((t) => chartFrom(t.spec)).filter(Boolean);
    sheets.clear();
    for (const f of froms) sheets.add(f.sheet);
    if (!froms.length) { if (got) { got = null; paint(); } return; }
    const list = (await staleCharts(text, sheetRows).catch(() => [])).filter((c) => !no.has(keyOf(s.file, c)));
    if (slide()?.file !== s.file) return;             // another slide by now: its own check paints
    for (const sid of sheets) if (!titles.has(sid)) titles.set(sid, (await getJson(`/api/artifacts/${enc(sid)}`).catch(() => null))?.title || "the sheet");
    got = list.length ? { slide: s, list } : null;
    paint();
  }

  async function again() {
    const c = got?.list[0], s = got?.slide;
    if (!c?.now || busy) return;
    busy = true;
    paint();
    try {
      const done = await run(async () => {
        const text = await textOf(s.file);
        const now = await staleCharts(text, sheetRows);
        const it = now.find((x) => x.index === c.index) || now[0];
        if (!it?.now) return [];
        return [{ op: "slide.html", slide: s.id, html: redraw(text, it.index, it.now, { ...(await look()), slideW: slideW() }) }];
      }, "Draw the chart again from its sheet");
      if (done) toast("The chart has the sheet's numbers now. Undo takes it back.", { ms: 6000 });
    } catch (e) { toast(e.message, { error: true }); }
    finally { busy = false; got = null; paint(); check(true); }
  }

  line.addEventListener("click", (e) => {
    if (e.target.closest("[data-redraw]")) { again(); return; }
    if (!e.target.closest(".deck-imported-x") || !got) return;
    no.add(keyOf(got.slide.file, got.list[0]));
    got = null;
    paint();
    check(true);
  });
  // Back on the page (from the sheet, in another tab): asked again.
  const back = () => { if (!document.hidden) check(true); };
  addEventListener("focus", back);
  document.addEventListener("visibilitychange", back);
  return {
    check,
    // A sheet a shown chart is from changed (this server's events): asked again a moment later, once.
    onOther(evt) {
      if (!sheets.has(evt.id) || !/^(changed|renamed)$/.test(evt.type)) return;
      clearTimeout(timer);
      timer = setTimeout(() => check(true), 1200);
    },
  };
}
