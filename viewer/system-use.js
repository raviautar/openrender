// The design system the open design or deck uses, for what picks a colour, a text style or a font there: the system's
// own come first, by name, and what is picked is written by that name (var(--tide), the class h1), so a change of the
// system reaches it. kit is what the server says of it (lib/ds.mjs kitOf, with /system):
//   {title, colors: [{name, value}], styles: [{name, size, weight, css}], fonts: [{name, first}], olds: {old name: name}}
import { esc } from "./ui.js";

let kit = null;
const listeners = new Set();
export const systemUsed = () => kit;
export const onSystem = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export function setSystemUsed(sy) {
  const k = sy?.designSystem && sy.kit ? { title: sy.title || "Design system", ...sy.kit } : null;
  if (JSON.stringify(k) === JSON.stringify(kit)) return;
  kit = k;
  for (const fn of listeners) fn(kit);
}

const varOf = (name) => `var(--${String(name).replace(/\./g, "\\.")})`;
// The colour of the system a name stands for ("tide", "--tide", a name it had), or null.
export function systemColour(name) {
  const n = String(name || "").trim().replace(/^--/, "").replace(/\\\./g, ".");
  return kit?.colors.find((c) => c.name === n) || kit?.colors.find((c) => c.name === kit.olds?.[n]) || null;
}
export const colourCss = (c) => varOf(c.name);

// The system's colours over the others in a colour picker; now: the name the element's colour comes from.
export function swatchesHtml(now) {
  if (!kit?.colors.length) return "";
  const is = systemColour(now)?.name;
  return `<div class="sw-system"><p class="pop-note">${esc(kit.title)}</p><div class="sw-grid">${kit.colors.map((c) => `<button type="button" class="sw" data-c="${esc(colourCss(c))}" style="background:${esc(c.value)}" aria-label="${esc(c.name)}" data-tip="${esc(c.name)}" aria-checked="${is === c.name}" role="menuitemradio"></button>`).join("")}</div></div>`;
}

// ---------- type styles: a class of the system's stylesheet

// The one an element has: its class, while nothing else sets its size.
export function styleOn(info) {
  const has = String(info?.attrs?.class || "").split(/\s+/);
  return kit?.styles.find((s) => has.includes(s.name) && !/(^|;)\s*font(-size)?\s*:/.test(info?.style || "")) || null;
}
// A class attribute without them.
export function withoutOwn(cls) {
  const names = new Set([...(kit?.styles || []).map((x) => x.name), ...Object.keys(kit?.olds || {})]);
  return String(cls || "").split(/\s+/).filter((c) => c && !names.has(c)).join(" ");
}
const FONT_PROPS = ["font", "font-size", "font-weight", "line-height", "letter-spacing", "font-family", "font-style", "text-transform"];
// The change that puts it on an element: its class in place of another of the system's (without: a class the deck has for
// text), and the element's own values gone.
export function stylePatch(info, s, without = (cls) => cls) {
  return { attrs: { class: `${without(withoutOwn(info?.attrs?.class)) || ""} ${s.name}`.trim() }, style: Object.fromEntries(FONT_PROPS.map((p) => [p, null])) };
}
// A rule of the page itself can win over the class: then the style's values stand on the element.
export const styleWins = (info, s) => Math.abs((parseFloat(info?.cs?.["font-size"]) || 0) - s.size) < 0.6 || !s.size;
export const styleValues = (s) => ({ style: { ...s.css } });

// ---------- its fonts, by the family's name in the system: var(--font-display)

export const fontCss = (f) => varOf(`font-${f.name}`);
export const fontOn = (info) => { const m = /(?:^|;)\s*font-family\s*:\s*var\(--font-([\w.\\-]+)\)/.exec(info?.style || ""); return m ? kit?.fonts.find((f) => f.name === m[1].replace(/\\/g, "")) || null : null; };
