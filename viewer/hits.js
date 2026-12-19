// OpenRender search results as the pages show them (home.js, palette.js): the words with the match marked, and where
// they sit. Everything is escaped: a render's words are never markup here.

import { esc } from "./ui.js";

// Plain text and where the marks are in it ([[start, end], ...]), as HTML.
export function markText(text, marks = []) {
  const s = String(text ?? "");
  let out = "", i = 0;
  for (const [a, b] of marks || []) {
    if (!(a >= i && b > a && b <= s.length)) continue;
    out += `${esc(s.slice(i, a))}<mark>${esc(s.slice(a, b))}</mark>`;
    i = b;
  }
  return out + esc(s.slice(i));
}

const KIND = { comment: "Comment", chat: "Chat" };
export const placeOf = (h) => [KIND[h.kind], h.where].filter(Boolean).join(" · ");
export const hitHtml = (h) => `<span class="hit-text">${markText(h.text, h.marks)}</span>${placeOf(h) ? `<span class="hit-where">${esc(placeOf(h))}</span>` : ""}`;

// One question at a time: the answer to what was typed last, or null when something newer was asked meanwhile.
export function createAsker(ms = 120) {
  let n = 0, timer = null, ctl = null;
  return {
    stop() { n++; clearTimeout(timer); ctl?.abort(); },
    ask(q, limit = 50, filters = {}) {
      this.stop();
      const mine = n;
      ctl = new AbortController();
      const { signal } = ctl;
      return new Promise((resolve) => {
        timer = setTimeout(async () => {
          let r = null;
          try {
            const res = await fetch(`/api/search?${new URLSearchParams({ q, limit, ...filters })}`, { signal });
            r = res.ok ? await res.json() : { failed: true, results: [] };
          } catch { r = { failed: true, results: [] }; }
          resolve(mine === n ? r : null);
        }, ms);
      });
    },
  };
}
