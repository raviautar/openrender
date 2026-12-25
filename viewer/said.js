// What this page last told its server of where he is: what he has selected (artifact.js tellSelected) and the slide in
// view (slides.js where) or a design's page and boards (design-where.js), with when. On the hosted site an agent's instance may not be the one told, so it asks the page
// (site/lib/supabase/ask-page.mjs) and the page answers from here (artifact.js listenSigns).
export const said = { selected: null, viewing: null };

export function hereNow(t = Date.now()) {
  const s = said.selected, v = said.viewing;
  return {
    ...(s ? { selected: { items: s.items, ago: t - s.at } } : {}),
    ...(v?.page ? { viewing: { page: v.page, boards: v.boards, shown: v.shown, ago: t - v.at, movedAgo: t - v.moved } } : v ? { viewing: { slide: v.slide, ago: t - v.at, ...(v.did ? { did: v.did, didAgo: t - v.didAt } : {}) } } : {}),
  };
}

// A sign said on the render's channel (site/lib/supabase/host.mjs sendSigns), as the page takes it: the channel is
// public and its name is its lock, so only the states the site sends, rebuilt, never passed on as they came. -> event or null
const SIGN_STATES = new Set(["reading", "did", "asked", "done"]);
export function signFrom(e, id) {
  if (e?.type !== "agent" || e.id !== id || !SIGN_STATES.has(e.state)) return null;
  return { type: "agent", id, state: e.state, ...(typeof e.where === "string" ? { where: e.where.slice(0, 80) } : {}), agent: { name: String(e.agent?.name || "Agent").slice(0, 60), kind: "agent" } };
}
// A question of an agent's server, as the page answers it: one with a question id the site makes.
export const askedHere = (e) => e?.type === "where" && typeof e.q === "string" && /^[a-z0-9]{1,16}$/.test(e.q);

// Words picked in a text, for that list: whole when short, else how they begin and end, on one line. The server keeps 200
// characters of each (lib/http.mjs).
export function wordsPicked(words, max = 110) {
  const w = String(words || "").replace(/\s+/g, " ").trim(), a = Math.round(max * 0.6);
  return w.length <= max ? `“${w}”` : `“${w.slice(0, a).trimEnd()} … ${w.slice(w.length - (max - a)).trimStart()}”`;
}
