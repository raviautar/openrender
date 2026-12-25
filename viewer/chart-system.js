// A chart on a slide of a deck that is on a design system: its words, lines and series are drawn by the system's names
// (var(--tide, #0f7173)), so it follows the system as the words beside it do. The numbers' colours stand by name in its
// data-oa-chart too; PowerPoint out gives them as they are then (measure.js chartOf). Runs in Node and in the browser.
//
// systemLook(look, sy) -> the look (slide-chart.js lookOf) by those names; sy: what the server says of the system,
// {vars, kit: {colors: [{name, value}], charts: [name], had?: {a #hex a colour has or had: its name now}, before?}}. Without one, or on a deck that keeps the look it had
// (before, lib/ds.mjs earlier), the look as it is. On a dark slide the words stay light.
// inSystem(spec, look) -> the chart with its series' colours by name: the ones it was given that are the system's, or, given
// none (deck: true, it follows the deck), the system's own in their order. Off the system such a chart follows the deck again.
// toSystem(colours, look) -> colours somebody gave a chart before the deck had them by name, by name now: the system's own,
// also ones it has changed since; a grey as it is; another as the next of the system's chart colours nothing here has yet,
// the same one for the same colour, so what stood out still does.
// withValues(html, look) -> the names in it as what they are now: for a preview beside the deck, where other names hold.

const NAMED = /^var\(/;
export const byName = (name, value) => `var(--${String(name).replace(/\./g, "\\.")}, ${value})`;

export function systemLook(look, sy) {
  const kit = sy?.kit;
  if (!kit?.colors?.length || kit.before) return look;
  const vars = sy.vars || {}, v = (k, own) => (NAMED.test(own || "") ? own : `var(--${k}, ${vars[k] || own})`);
  const value = new Map(kit.colors.map((c) => [c.name, c.value]));
  return {
    ...look, ...(look.dark ? {} : { ink: v("ink", look.ink || "#152038"), muted: v("ink-2", look.muted || "#5b6886"), line: v("line", look.line || "#dbe4f3") }), font: v("font", look.font || "Public Sans, system-ui, sans-serif"),
    system: { series: (kit.charts || []).filter((n) => value.has(n)).map((n) => byName(n, value.get(n))), now: value, names: new Map([...kit.colors].reverse().map((c) => [String(c.value).toLowerCase(), c.name])), had: new Map(Object.entries(kit.had || {})) },
  };
}

export function inSystem(spec, look, palette = []) {
  const s = look?.system, own = Array.isArray(spec?.colours) && spec.colours.length;
  if (!spec) return spec;
  if (spec.deck && own && spec.colours.some((c) => NAMED.test(c))) { const { colours, ...rest } = spec; if (!s) return rest; }
  if (!s) return spec;
  if (own && !spec.deck) return { ...spec, colours: spec.colours.map((c) => (s.names.has(String(c).toLowerCase()) ? byName(s.names.get(String(c).toLowerCase()), c) : c)) };
  const n = Math.max(1, spec.type === "pie" || spec.type === "donut" ? spec.labels.length : spec.series.length);
  return s.series.length ? { ...spec, colours: [...s.series, ...palette.filter((c) => !s.names.has(c))].slice(0, Math.min(n, 16)) } : spec;
}

const greyish = (c) => { const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(c).replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3")), v = m && m.slice(1).map((x) => parseInt(x, 16)); return !!v && Math.max(...v) - Math.min(...v) <= 24; };
export const ownName = (c, s) => { const k = String(c).toLowerCase(), name = s.names.get(k) || s.had.get(k); return name && s.now.has(name) ? name : null; };
export function toSystem(colours, look) {
  const s = look?.system, to = new Map();
  if (!s) return colours;
  for (const c of colours) if (!NAMED.test(c) && ownName(c, s)) to.set(c, byName(ownName(c, s), s.now.get(ownName(c, s))));
  const left = s.series.filter((x) => !colours.includes(x) && ![...to.values()].includes(x));
  for (const c of colours) if (!NAMED.test(c) && !to.has(c) && !greyish(c) && left.length) to.set(c, left.shift());
  return colours.map((c) => to.get(c) || c);
}

export const withValues = (html, look) => (look?.system ? String(html).replace(/var\(--((?:[\w-]|\\.)+), ([^()]*(?:\([^()]*\)[^()]*)*)\)/g, (m, n, x) => look.system.now.get(n.replace(/\\/g, "")) || x) : html);
