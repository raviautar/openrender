// For the keys-*.test.mjs: every press there is on a keyboard (the fake pages are a Mac with a US one), which of them a
// type's shortcut list names, and the two checks of a list against its page: what is listed does something, and what
// does something is listed.
import assert from "node:assert/strict";
import { readKey, isKey, keyList, pressed } from "../viewer/keys.js";

const SHIFTED = { 1: "!", 2: "@", 3: "#", 4: "$", 5: "%", 6: "^", 7: "&", 8: "*", 9: "(", 0: ")", "-": "_", "=": "+", "[": "{", "]": "}", "\\": "|", ";": ":", "'": '"', ",": "<", ".": ">", "/": "?", "`": "~" };
const CODES = { "-": "Minus", "=": "Equal", "[": "BracketLeft", "]": "BracketRight", "\\": "Backslash", ";": "Semicolon", "'": "Quote", ",": "Comma", ".": "Period", "/": "Slash", "`": "Backquote", " ": "Space" };
// what Option types with a sign on a US Mac, alone and with Shift
const OPTION = { "-": "–—", "=": "≠±", "[": "“”", "]": "‘’", "\\": "«»", ";": "…Ú", "'": "æÆ", ",": "≤¯", ".": "≥˘", "/": "÷¿" };
const PLAIN = [..."abcdefghijklmnopqrstuvwxyz0123456789", ...Object.keys(CODES)];
const NAMED = ["Enter", "Escape", "Tab", "Backspace", "Delete", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown", ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`)];

// A key with its modifiers, as the browser tells it. (Option types another sign on a Mac: ⌥A is å.)
export function press(base, { shift = false, alt = false, meta = false, ctrl = false } = {}) {
  let key = base, code = base;
  if (/^[a-z]$/.test(base)) { code = "Key" + base.toUpperCase(); key = alt ? "å" : shift ? base.toUpperCase() : base; }
  else if (/^\d$/.test(base)) { code = "Digit" + base; key = alt ? "¡" : shift ? SHIFTED[base] : base; }
  else if (CODES[base]) { code = CODES[base]; key = alt && base !== " " ? OPTION[base]?.[+shift] ?? "Dead" : shift ? SHIFTED[base] || base : base; }
  return { key, code, shiftKey: shift, altKey: alt, metaKey: meta, ctrlKey: ctrl };
}
export const nameOf = (p) => [p.ctrlKey && "⌃", p.altKey && "⌥", p.shiftKey && "⇧", p.metaKey && "⌘"].filter(Boolean).join("") + (p.code || p.key);
export const everyPress = () => [...PLAIN, ...NAMED].flatMap((base) => Array.from({ length: 16 }, (_, m) => press(base, { shift: !!(m & 1), alt: !!(m & 2), meta: !!(m & 4), ctrl: !!(m & 8) })));
const ALL = everyPress();
// The presses that are a key of the list: one, or all of a run (1–9, the arrows, ⌫).
export const pressesOf = (text) => ALL.filter((p) => isKey(readKey(text), p));
export const rowsOf = (kind, o) => keyList(kind, o).flatMap(([group, rows]) => rows.map(([id, name, ...keys]) => ({ group, id, name, keys })));
export const isListed = (kind, p) => pressed(kind, p).size > 0;

// page: {
//   contexts: {name: set()}       what can be selected when a key is pressed, made before each one
//   press(p) -> event, state()    the key given to the page; the page as words, to see that it changed
//   fresh?()                      the page as it was at the start, after a key that did something
//   skip?(p, context, row?)       a press not to try there (a letter on a text selected is typing)
// }
// loose: a page that takes a listed key with other modifiers held too; only a key it doesn't list at all counts.
// Returns {silent: what is listed and does nothing, unlisted: what does something and isn't listed}.
export async function checkKeys(kind, page, { rest = async () => {}, loose = false } = {}) {
  const near = new Set(loose ? rowsOf(kind).flatMap((r) => r.keys.flatMap(pressesOf)).map((p) => p.code) : []);
  const unlisted = new Set(), silent = [];
  for (const [c, set] of Object.entries(page.contexts)) {
    await set();
    for (const p of ALL) {
      if (isListed(kind, p) || near.has(p.code) || page.skip?.(p, c)) continue;
      const was = page.state(), e = page.press(p);
      if (e.defaultPrevented || page.state() !== was) { unlisted.add(`${nameOf(p)} (${c})`); await rest(); await page.fresh?.(); await set(); }
    }
  }
  for (const row of rowsOf(kind)) for (const text of row.keys) for (const p of pressesOf(text)) {
    let did = false;
    for (const [c, set] of Object.entries(page.contexts)) {
      if (page.skip?.(p, c, row)) continue;
      await set();
      const was = page.state(), e = page.press(p);
      await rest();
      did = e.defaultPrevented || page.state() !== was;
      if (did) { await page.fresh?.(row); break; }
    }
    if (!did) silent.push(`${row.id} ${text}${pressesOf(text).length > 1 ? ` (${nameOf(p)})` : ""}`);
  }
  return { silent: [...new Set(silent)], unlisted: [...unlisted] };
}
export function same(got, want, what) { assert.deepEqual([...got].sort(), [...want].sort(), what); }
