// The Trash at a few hundred: a name to find and kinds to show, worked out on the page (the whole Trash is there
// already). Plain JavaScript, so the tests run it in Node, as Your renders' filter.mjs.

import { kindLabel, kindsOf, toggleType } from "../renders/filter.mjs";

export { kindsOf, kindLabel };
export const toggleKind = toggleType;

// Case and accents aside, as Your renders' name filter.
const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// The kinds picked that are still in the Trash: one whose last render went hides nothing.
export const kindsOn = (types, items) => types.filter((t) => items.some((r) => r.type === t));

// The renders to show: every word typed in the name (or the kind's name: "doc", "slides"), and one of the kinds picked
// ([]: all).
export function filterTrash(items, { q = "", types = [] } = {}) {
  const on = kindsOn(types, items), words = fold(q).split(/\s+/).filter(Boolean);
  return items.filter((r) => (!on.length || on.includes(r.type)) && words.every((w) => fold(`${r.title || ""} ${kindLabel(r.type)}`).includes(w)));
}

// What an empty list says when the filter left everything out: "Nothing in the Trash matches “rye”", "No sheets or
// slides in the Trash match “rye”".
const MANY = { design: "designs", doc: "docs", whiteboard: "whiteboards", slides: "slides", sheet: "sheets", data: "dashboards", "design-system": "design systems" };
export function nothingLine(items, { q = "", types = [] } = {}) {
  const on = kindsOf(items).filter((k) => kindsOn(types, items).includes(k)).map((k) => MANY[k] || kindLabel(k).toLowerCase());
  const word = q.trim() && `“${q.trim()}”`;
  if (!on.length) return word ? `Nothing in the Trash matches ${word}` : "Nothing in the Trash";
  const kinds = on.length > 1 ? `${on.slice(0, -1).join(", ")} or ${on.at(-1)}` : on[0];
  return word ? `No ${kinds} in the Trash match ${word}` : `No ${kinds} in the Trash`;
}
