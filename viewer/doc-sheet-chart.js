// A sheet's chart in a doc. Its numbers are copied into the chart block, as the values the sheet's cells hold, with where they came
// from: "from: <sheet render>/<tab>/<chart>". Exports and readers use the copy; the doc, when open to edit, reads the
// sheet again and says when it has changed since, and Update takes the new numbers in (one Undo).
import { valueCell } from "./doc-art.js";

const enc = encodeURIComponent;

async function getJson(url, fetchFn) {
  const r = await fetchFn(url);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `the server said ${r.status}`);
  return j;
}

// "rid/sid/cid" taken apart; null when it isn't one.
export function fromOf(s) {
  const m = /^\s*([^/\s]+)\/([^/\s]+)\/([^/\s]+)\s*$/.exec(String(s ?? ""));
  return m ? { rid: m[1], sid: m[2], cid: m[3] } : null;
}

// Every chart in the sheets this person can open: [{rid, name, sid, tab, cid, title, type, range}], at most `most` sheets.
export async function sheetCharts({ fetchFn = fetch, most = 40 } = {}) {
  const list = (await getJson("/api/artifacts", fetchFn)).filter((a) => a.type === "sheet").slice(0, most);
  const out = [];
  await Promise.all(list.map(async (a) => {
    try {
      const first = await getJson(`/api/artifacts/${enc(a.id)}/sheet/values?range=A1`, fetchFn);
      for (const t of first.sheets || []) {
        const v = t.id === first.sheet?.id ? first : await getJson(`/api/artifacts/${enc(a.id)}/sheet/values?sheet=${enc(t.id)}&range=A1`, fetchFn);
        for (const c of v.charts || []) out.push({ rid: a.id, name: a.title || a.name || "Sheet", sid: t.id, tab: t.name, cid: c.id, title: c.title || "", type: c.type, range: c.range });
      }
    } catch {}
  }));
  return out.sort((x, y) => x.name.localeCompare(y.name) || x.tab.localeCompare(y.tab));
}

// The chart's numbers now, as rows of text (a number as the value its cell holds, valueCell): its range read part by part ("A1:A9,C1:C9" side by side, "Costs!B2:C9"
// on that tab), rows that are empty all the way left out. Also {title, type} as the sheet has them now.
export async function sheetChartNow(from, { fetchFn = fetch } = {}) {
  const f = typeof from === "string" ? fromOf(from) : from;
  if (!f) throw new Error("it doesn't say which sheet");
  const base = `/api/artifacts/${enc(f.rid)}/sheet/values`;
  const head = await getJson(`${base}?sheet=${enc(f.sid)}&range=A1`, fetchFn);
  const c = (head.charts || []).find((x) => x.id === f.cid);
  if (!c) throw new Error("that chart is no longer in the sheet");
  const cols = [];
  for (const part of String(c.range).split(",").map((p) => p.trim()).filter(Boolean)) {
    const m = /^(?:'((?:[^']|'')+)'|([^!]+))!(.+)$/.exec(part);
    const tab = m ? (m[1] != null ? m[1].replace(/''/g, "'") : m[2]) : f.sid;
    const v = await getJson(`${base}?sheet=${enc(tab)}&range=${enc(m ? m[3] : part)}&raw=1`, fetchFn);
    // a number is the value its cell holds, not its look (shown rounded, in brackets)
    cols.push((v.rows || []).map((row, i) => row.map((t, k) => valueCell(t, v.values?.[i]?.[k]))));
  }
  const n = Math.max(0, ...cols.map((r) => r.length));
  const rows = Array.from({ length: n }, (_, i) => cols.flatMap((r) => r[i] || Array((r[0] || []).length).fill("")))
    .filter((r) => r.some((x) => String(x ?? "").trim()));
  return { rows, title: c.title || "", type: c.type, ...(c.values ? { values: true } : {}) };
}

export const sameRows = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
