// What this page last told its server of where he is: what he has selected (artifact.js tellSelected) and the slide in
// view (slides.js where), with when. On the hosted site an agent's instance may not be the one told, so it asks the page
// (site/lib/supabase/ask-page.mjs) and the page answers from here (artifact.js listenSigns).
export const said = { selected: null, viewing: null };

export function hereNow(t = Date.now()) {
  const s = said.selected, v = said.viewing;
  return {
    ...(s ? { selected: { items: s.items, ago: t - s.at } } : {}),
    ...(v ? { viewing: { slide: v.slide, ago: t - v.at, ...(v.did ? { did: v.did, didAgo: t - v.didAt } : {}) } } : {}),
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
