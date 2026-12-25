// A deck's drawn charts in another look (viewer/deck-looks.js) or in its design system's colours. Plain JavaScript, runs in
// Node and in browsers.

import { chartTags, redraw } from "./chart-from.js";
import { ownName, toSystem } from "./chart-system.js";

// A slide's drawn charts drawn again in a look (slide-chart.js lookOf: ink, muted, line, font, and slideW), each at the
// size and place it has, with the numbers it holds. A chart's words and lines are drawn into it, so a new look for the
// deck reaches them only this way: dark words on a dark slide otherwise. Their series take the look's colours from then
// on (deck), unless somebody picked their own.
export function chartsInLook(html, look) {
  let out = String(html || "");
  const tags = chartTags(out);
  for (let i = 0; i < tags.length; i++) if (tags[i].spec && !tags[i].empty && Array.isArray(tags[i].spec.series)) out = redraw(out, i, tags[i].spec.colours ? tags[i].spec : { ...tags[i].spec, deck: true }, look);
  return out;
}

// A slide's charts that don't follow the deck's design system, drawn in the colours it has now, by name, with their
// numbers, size and place: {html, n: how many}. They are the ones drawn before the deck was on it or before charts took
// its names, and ones in a colour it had and has changed since. A chart drawn by its names stays as it is, with the
// colours somebody gave it. look: chart-system.js systemLook; without a system in it there are none.
export function chartsOnSystem(html, look) {
  let out = String(html || ""), n = 0;
  const s = look?.system;
  if (s) chartTags(out).forEach((t, i) => {
    if (!t.spec || t.empty || !Array.isArray(t.spec.series) || !Array.isArray(t.spec.labels)) return;
    const own = Array.isArray(t.spec.colours) && !t.spec.deck ? t.spec.colours : [], drawn = html.slice(t.at, t.end).replace(/\sdata-oa-chart\s*=\s*("[^"]*"|'[^']*')/, "");
    const byNames = /var\(--/.test(drawn), olds = own.filter((c) => !s.names.has(String(c).toLowerCase()) && ownName(c, s));
    if (byNames && !olds.length) return;
    const { colours, ...rest } = t.spec;
    out = redraw(out, i, own.length ? { ...rest, colours: byNames ? own.map((c) => (olds.includes(c) ? toSystem([c], look)[0] : c)) : toSystem(own, look) } : { ...rest, deck: true }, look);
    n++;
  });
  return { html: out, n };
}
