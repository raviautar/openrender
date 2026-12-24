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
