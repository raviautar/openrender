// Every key a shortcut list names, as a press on this computer's keyboard (the fake pages are a Mac with a US keyboard), and
// every other press there is: for keys.test.mjs, which checks the lists against what the pages do.
import { readKey, keyList, pressed } from "../viewer/keys.js";

const SHIFTED = { 1: "!", 2: "@", 3: "#", 4: "$", 5: "%", 6: "^", 7: "&", 8: "*", 9: "(", 0: ")", "-": "_", "=": "+", "[": "{", "]": "}", "\\": "|", ";": ":", "'": '"', ",": "<", ".": ">", "/": "?", "`": "~" };
const CODES = { "-": "Minus", "=": "Equal", "[": "BracketLeft", "]": "BracketRight", "\\": "Backslash", ";": "Semicolon", "'": "Quote", ",": "Comma", ".": "Period", "/": "Slash", "`": "Backquote", " ": "Space" };
export const PLAIN = [..."abcdefghijklmnopqrstuvwxyz0123456789", ...Object.keys(CODES)];
export const NAMED = ["Enter", "Escape", "Tab", "Backspace", "Delete", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown", "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12"];

// A physical key with its modifiers: what the browser says of it. (Option types another sign on a Mac: ⌥A is å.)
export function press(base, { shift = false, alt = false, meta = false, ctrl = false } = {}) {
  let key = base, code = base;
  if (/^[a-z]$/.test(base)) { code = "Key" + base.toUpperCase(); key = alt ? "å" : shift ? base.toUpperCase() : base; }
  else if (/^\d$/.test(base)) { code = "Digit" + base; key = alt ? "¡" : shift ? SHIFTED[base] : base; }
  else if (CODES[base]) { code = CODES[base]; key = alt && base !== " " ? "–" : shift ? SHIFTED[base] || base : base; }
  return { key, code, shiftKey: shift, altKey: alt, metaKey: meta, ctrlKey: ctrl };
}
export const nameOf = (p) => [p.ctrlKey && "⌃", p.altKey && "⌥", p.shiftKey && "⇧", p.metaKey && "⌘"].filter(Boolean).join("") + (p.code || p.key);

export function* everyPress() {
  for (const base of [...PLAIN, ...NAMED]) for (let m = 0; m < 16; m++) yield press(base, { shift: !!(m & 1), alt: !!(m & 2), meta: !!(m & 4), ctrl: !!(m & 8) });
}
// The presses that are the key written as text, among all there are.
const ALL = [...everyPress()];
export function pressesOf(kind, text) {
  const k = readKey(text);
  return ALL.filter((p) => pressed(kind, p).size && is(k, p));
}
import { isKey } from "../viewer/keys.js";
const is = (k, p) => isKey(k, p);
export const rowsOf = (kind, o) => keyList(kind, o).flatMap(([group, rows]) => rows.map(([id, name, ...keys]) => ({ group, id, name, keys })));
export const listed = (kind, p) => pressed(kind, p).size > 0;
