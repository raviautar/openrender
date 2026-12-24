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
// more(answer): the hosted site reads the newest renders that may hold the words first and says how many it didn't get
// to (unread); asked again it goes on from there, since what it read stays read. So while unread goes down the same
// words are asked again, and each fuller answer comes to more(), until all is read or nothing more was got.
export const MORE_ROUNDS = 30;
export function createAsker(ms = 120) {
  let n = 0, timer = null, ctl = null;
  return {
    stop() { n++; clearTimeout(timer); ctl?.abort(); },
    ask(q, limit = 50, filters = {}, more = null) {
      this.stop();
      const mine = n;
      ctl = new AbortController();
      const { signal } = ctl;
      const get = async () => {
        try {
          const res = await fetch(`/api/search?${new URLSearchParams({ q, limit, tz: new Date().getTimezoneOffset(), ...filters })}`, { signal });   // tz: the hosted site's days are UTC's, "yesterday" is this clock's
          return res.ok ? await res.json() : { failed: true, results: [] };
        } catch { return { failed: true, results: [] }; }
      };
      return new Promise((resolve) => {
        timer = setTimeout(async () => {
          let last = await get();
          resolve(mine === n ? last : null);
          for (let i = 0; more && mine === n && last.unread > 0 && i < MORE_ROUNDS; i++) {
            const next = await get();
            if (mine !== n || next.failed || !((next.unread || 0) < last.unread)) break;
            more((last = next));
          }
          if (more && mine === n && last.unread > 0) more({ ...last, stuck: true });
        }, ms);
      });
    },
  };
}
