// Rehearsing a talk in the presenter window: the time on each slide while you run through it, the total against how long
// the talk should be, and each run kept in this browser, so the next run shows where the last one ran over. Off until
// asked for (the presenter window's Rehearse button). What a slide should take: what its notes say ("[About 1 minute 15
// seconds]", "(2 min)"), else the talk's length shared out over the slides without such a word.
//
// Pure parts (aimOf, plan, fmt, overBy, keep/lastRun) run in Node too; rehearsal(...) is the running clock.

export const KEY = (id) => `oa-rehearse-${id}`;

// What a slide's notes say it takes, at their very start: "[About 1 minute 15 seconds]", "(2 min)", "About 90 seconds." -> ms, else
// null. A time further on in the notes is part of what is said, not an aim.
const SPAN = String.raw`(?:about|around|roughly|ca\.?|~)?\s*(?:(\d+(?:\.\d+)?)\s*(?:minutes?|mins?|m)\b)?\s*(?:and\s*)?(?:(\d+)\s*(?:seconds?|secs?|s)\b)?`;
const BRACKETED = new RegExp(String.raw`^\s*[\[(]\s*` + SPAN + String.raw`\s*[\])]`, "i"), SAID = new RegExp(String.raw`^\s*(?=about|around|roughly)` + SPAN + String.raw`\s*(?:[.:\n]|$)`, "i");
export function aimOf(notes) {
  const m = BRACKETED.exec(String(notes || "")) || SAID.exec(String(notes || ""));
  if (!m || (m[1] == null && m[2] == null)) return null;
  const sec = Number(m[1] || 0) * 60 + Number(m[2] || 0);
  return sec > 0 && sec < 3 * 3600 ? Math.round(sec * 1000) : null;
}

// Each slide's aim: its notes' word, else what is left of the talk's length (ms, or null) shared out. -> {aims: {id: ms|null}, total}
export function plan(slides, length = null) {
  const said = slides.map((s) => aimOf(s.notes));
  const known = said.reduce((t, x) => t + (x || 0), 0), open = said.filter((x) => x == null).length;
  const total = length ?? (known && !open ? known : null);
  const each = total != null && open ? Math.max(0, total - known) / open : null;
  return { aims: Object.fromEntries(slides.map((s, i) => [s.id, said[i] ?? (each != null ? Math.round(each) : null)])), total };
}

// 75000 -> "1:15"; 3725000 -> "1:02:05"
export function fmt(ms) {
  const s = Math.max(0, Math.round((ms || 0) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${m}:${String(ss).padStart(2, "0")}`;
}
// "20 s over", "1:05 over", "on time" (within 10% or 5 s), "40 s left"
export function overBy(spent, aim) {
  if (aim == null) return "";
  const d = spent - aim, slack = Math.max(5000, aim * 0.1);
  if (Math.abs(d) <= slack && d <= slack) return d > 0 ? "on time" : "";
  const say = (x) => (x < 60000 ? `${Math.round(x / 1000)} s` : fmt(x));
  return d > 0 ? `${say(d)} over` : "";
}

// The runs kept for a deck: newest first, at most 5. store: localStorage, or a stand-in.
export function lastRuns(store, id) { try { const v = JSON.parse(store.getItem(KEY(id)) || "null"); return Array.isArray(v?.runs) ? v.runs : []; } catch { return []; } }
export function keep(store, id, run) {
  const runs = lastRuns(store, id).filter((r) => r.at !== run.at);
  try { store.setItem(KEY(id), JSON.stringify({ runs: [run, ...runs].slice(0, 5), length: run.length ?? null })); } catch {}
}
export function savedLength(store, id) { try { return JSON.parse(store.getItem(KEY(id)) || "null")?.length ?? null; } catch { return null; } }

// The slides where a run went over: [{id, n, spent, aim, over}] by how far over, most first.
export function overruns(run, aims, order) {
  return order.map((id, i) => ({ id, n: i + 1, spent: run.slides[id] || 0, aim: aims[id] })).filter((x) => x.aim != null && x.spent - x.aim > Math.max(5000, x.aim * 0.1))
    .map((x) => ({ ...x, over: x.spent - x.aim })).sort((a, b) => b.over - a.over);
}

// The clock of one run: time goes to the slide that is shown. now(): ms. -> {at(id), spent(id), total(), run(), stop()}
export function rehearsal({ now = () => Date.now(), length = null } = {}) {
  const run = { at: now(), length, slides: {} };
  let cur = null, since = null, stopped = false;
  const settle = () => { if (cur != null && since != null && !stopped) { run.slides[cur] = (run.slides[cur] || 0) + (now() - since); since = now(); } };
  return {
    at(id) { settle(); cur = id; since = now(); },
    spent: (id) => (run.slides[id] || 0) + (id === cur && since != null && !stopped ? now() - since : 0),
    total: () => Object.keys(run.slides).reduce((t, k) => t + run.slides[k], 0) + (cur != null && since != null && !stopped ? now() - since : 0),
    run: () => { settle(); return { ...run, total: Object.values(run.slides).reduce((t, x) => t + x, 0), slides: { ...run.slides } }; },
    setLength(ms) { run.length = ms; },
    stop() { settle(); stopped = true; },
  };
}
