// What a render can be turned into (lib/turn-into.mjs does it), and the words that ask an agent to do it instead. Plain
// JavaScript for the server, the tools and the page; the menu item is in turn-menu.js.

export const TARGETS = {
  slides: ["doc", "design"],
  doc: ["slides"],
  whiteboard: ["doc", "slides"],
  sheet: ["data"],
  data: ["doc", "slides"],
};
// a: the render, for a code render: a Markdown file is a doc in the making, other code isn't.
export const targetsOf = (type, a = null) => (type === "code" ? (a?.language === "markdown" ? ["doc"] : []) : TARGETS[type] || []);

const ONE = { design: "a design", whiteboard: "a whiteboard", doc: "a doc", slides: "slides", sheet: "a sheet", data: "a dashboard", "design-system": "a design system", code: "a code render", motion: "an animation" };
export const kindWord = (type) => ONE[type] || `a ${type}`;
// The new one's title says what it became: "Plan" made into slides is "Plan (slides)".
export const TITLE_WORD = { doc: "doc", slides: "slides", design: "design", data: "dashboard" };

// "a doc", "a doc or slides"
export const orList = (kinds) => kinds.map(kindWord).join(" or ");

// Why this can't be done, in words, or null when it can.
export function cantTurn(type, to, a = null) {
  const can = targetsOf(type, a);
  if (can.includes(to)) return null;
  if (can.length) return `${(type === "code" ? "a Markdown file" : kindWord(type)).replace(/^./, (c) => c.toUpperCase())} can be turned into ${orList(can)}, not ${to ? kindWord(to) : "nothing"}`;
  const from = Object.keys(TARGETS).map((t) => `${kindWord(t)} into ${orList(TARGETS[t])}`).join(", ") + ", a Markdown file into a doc";
  return `${kindWord(type).replace(/^./, (c) => c.toUpperCase())} can't be turned into anything yet. What can: ${from}`;
}

// The request for the agent, in the person's own voice: it goes into the chat box for them to change and send.
const HOW = {
  slides: "One point per slide, said in its heading. Few words on the slide, the rest in the speaker notes. Draw what's better seen than read.",
  doc: "Write it so someone who wasn't there can follow it: what it's about first, then the parts in an order that makes sense, in full sentences.",
  design: "One artboard per slide, laid out properly and not as a copy of the slide.",
  data: "Start with what the numbers say in one sentence, then the few figures that matter, then the charts, then the table. Read the numbers live from this sheet.",
};
const READ = {
  slides: "Read every slide and its notes first.", doc: "Read all of it first, every tab.", whiteboard: "Read every page first, arrows and sections too.",
  sheet: "Read every tab first.", data: "Read the page and its sources first.",
};
export function askWords(type, to) {
  const thing = { slides: "these slides", doc: "this doc", whiteboard: "this whiteboard", sheet: "this sheet", data: "this dashboard", code: "this file" }[type] || "this";
  const word = { slides: "slides", doc: "a doc", design: "a design", data: "a dashboard" }[to] || kindWord(to);
  return `Turn ${thing} into ${word}, as a new render. ${READ[type] || "Read all of it first."} ${HOW[to] || ""} Keep every number and name as it is, and tell me what you left out. Don't change ${type === "slides" ? "these slides" : "this one"}. Give me the link when it's done.`;
}
