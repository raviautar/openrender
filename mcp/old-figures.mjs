// What export_artifact tells an agent when a deck's or a doc's figures from a sheet no longer match it: the words the page
// asks with before a file goes out (viewer/old-figures.js), as a line of the answer. The agent is told, never asked, and
// nothing in the render changes: the file has the figures as they were.
import { staleCharts } from "../viewer/chart-from.js";
import { staleFigures, sayFigure, valuesGot } from "../viewer/sheet-figures.js";
import { sheetChartNow, fromOf, sameRows } from "../viewer/doc-sheet-chart.js";
import { parseDoc } from "../viewer/doc-md.js";
import { readChart, writeArt } from "../viewer/doc-art.js";
import { oldWords, oldTold, quote } from "../viewer/old-figures.js";

const enc = encodeURIComponent;
const base = (id) => `/api/artifacts/${enc(id)}`;
const HOW = "Tell the user: its page takes the sheet's numbers in with one press (Undo takes them back), then export again.";

async function titleOf(call, id) { try { return (await call("GET", base(id))).title || null; } catch { return null; } }

// The deck's slides read as the page reads them (viewer/chart-line.js sayDeck).
async function deckOld(call, a) {
  const d = await call("GET", `${base(a.id)}/deck`), deck = [];
  const get = async (sheet, tab, range, at = null) => valuesGot(await call("GET", `${base(sheet)}/sheet/values?${new URLSearchParams({ range, raw: "1", ...(tab ? { sheet: tab } : {}), ...(at ? { since: `${at.run}:${at.seq}` } : {}) })}`));
  for (const [i, s] of (d.deck?.slides || []).entries()) {
    let text = "";
    try { text = (await call("GET", `${base(a.id)}/files/project/${enc(s.file)}`, null, { raw: true })).toString("utf8"); } catch {}
    if (!/data-oa-(chart|from)/.test(text)) continue;
    const list = await staleCharts(text, get).catch(() => []), numbers = await staleFigures(text, get).catch(() => []);
    if (list.length || numbers.length) deck.push({ n: i + 1, list, numbers });
  }
  if (!deck.length) return null;
  const charts = deck.reduce((t, x) => t + x.list.length, 0), nums = deck.reduce((t, x) => t + x.numbers.length, 0);
  const sids = new Set(deck.flatMap((x) => [...x.list.map((c) => c.spec.from.sheet), ...x.numbers.map((f) => f.from.sheet)]));
  const where = deck.length === 1 ? `slide ${deck[0].n}` : deck.length <= 4 ? `slides ${deck.slice(0, -1).map((x) => x.n).join(", ")} and ${deck.at(-1).n}` : `${deck.length} slides`;
  const said = deck.flatMap((x) => [...x.list.map((c) => `slide ${x.n}: ${c.spec.title ? `the chart ${quote(c.spec.title)}` : "its chart"}`), ...x.numbers.map((f) => `slide ${x.n}: ${sayFigure(f)}`)]);
  return { ...oldWords({ numbers: nums, charts, where: `on ${where}`, sheets: sids.size, said }), sheet: sids.size === 1 ? await titleOf(call, [...sids][0]) : null };
}

// The doc's charts from a sheet, every tab (viewer/doc-art-panel.js beforeOut).
async function docOld(call, a) {
  const fetchFn = async (url) => { try { return { ok: true, json: async () => await call("GET", url) }; } catch (e) { return { ok: false, status: e.status || 500, json: async () => ({ error: e.message }) }; } };
  const old = [];
  for (const t of (await call("GET", `${base(a.id)}/doc`)).tabs || []) {
    let md = "";
    try { md = (await call("GET", `${base(a.id)}/doc/tabs/${enc(t.id)}`)).markdown || ""; } catch {}
    for (const b of parseDoc(md).filter((x) => x.type === "chart")) {
      const c = readChart(b.text);
      if (!c.from) continue;
      let now;
      try { now = await sheetChartNow(c.from, { fetchFn }); } catch { continue; }
      if (!sameRows(readChart(writeArt("chart", { ...c, rows: now.rows })).rows, c.rows)) old.push(c);
    }
  }
  if (!old.length) return null;
  const rids = [...new Set(old.map((c) => fromOf(c.from)?.rid).filter(Boolean))];
  const said = old.map((c) => (c.title ? `the chart ${quote(c.title)}` : "a chart"));
  return { ...oldWords({ charts: old.length, where: "in this doc", sheets: rids.length, said }), sheet: rids.length === 1 ? await titleOf(call, rids[0]) : null };
}

// The lines for the answer: [] when every figure matches its sheet, or when it couldn't be read.
export async function oldFigures(call, a) {
  try {
    const w = a.type === "slides" ? await deckOld(call, a) : a.type === "doc" ? await docOld(call, a) : null;
    return w ? oldTold(w, HOW) : [];
  } catch { return []; }
}
