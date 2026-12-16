// OpenRender stickers: small drawings for votes and reactions on a whiteboard, each drawn for OpenRender
// on a 48 grid with a dark outline and the theme's soft colours. "me" is the person's own vote dot with their
// initial. No emoji.

const O = 'stroke="#2a2f45" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"';
const Y = "#fbd46d", OR = "#f59e5b", R = "#f07a8a", B = "#7fb0ff", P = "#a990ff", G = "#72c796", W = "#ffffff", K = "#2a2f45";

const HAND = `<path d="M15 22h-5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h5z" fill="${B}" ${O}/><path d="M15 22l6.5-9.6c1.6-2.3 5-1.3 5 1.5V20h8.6a3 3 0 0 1 3 3.5l-1.9 11.8A3 3 0 0 1 33.2 38H15z" fill="${Y}" ${O}/>`;

export const STICKERS = [
  { name: "thumbs-up", label: "Thumbs up", words: "yes like agree good approve", svg: HAND },
  { name: "thumbs-down", label: "Thumbs down", words: "no dislike disagree bad", svg: `<g transform="rotate(180 24 25)">${HAND}</g>` },
  { name: "plus-one", label: "+1", words: "plus one vote agree", svg: `<rect x="5" y="11" width="38" height="27" rx="9" fill="${P}" ${O}/><path d="M13 24.5h10M18 19.5v10M29 20l4.5-3.2V32" fill="none" stroke="${W}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>` },
  { name: "heart", label: "Heart", words: "love like favourite", svg: `<path d="M24 40S9 31.5 9 21.5a7.8 7.8 0 0 1 15-3.6 7.8 7.8 0 0 1 15 3.6C39 31.5 24 40 24 40z" fill="${R}" ${O}/><path d="M15 19.5a4 4 0 0 1 3.5-2.6" fill="none" stroke="${W}" stroke-width="2.2" stroke-linecap="round"/>` },
  { name: "star", label: "Star", words: "favourite best top", svg: `<path d="M24 6.5l5.2 10.9 11.9 1.6-8.7 8.3 2.2 11.8L24 33.4 13.4 39.1l2.2-11.8-8.7-8.3 11.9-1.6z" fill="${Y}" ${O}/>` },
  { name: "check", label: "Check", words: "done yes ok approve tick", svg: `<circle cx="24" cy="24" r="16.5" fill="${G}" ${O}/><path d="M16.5 24.5l5 5 10-11" fill="none" stroke="${W}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>` },
  { name: "cross", label: "Cross", words: "no wrong reject x", svg: `<circle cx="24" cy="24" r="16.5" fill="${R}" ${O}/><path d="M18 18l12 12M30 18L18 30" stroke="${W}" stroke-width="3.4" stroke-linecap="round"/>` },
  { name: "question", label: "Question", words: "why unclear ask unsure", svg: `<circle cx="24" cy="24" r="16.5" fill="${P}" ${O}/><path d="M19.2 19.6a5 5 0 1 1 7.3 4.3c-1.6.9-2.5 1.9-2.5 3.6v.7" fill="none" stroke="${W}" stroke-width="3.2" stroke-linecap="round"/><circle cx="24" cy="33.4" r="2" fill="${W}"/>` },
  { name: "warning", label: "Warning", words: "risk careful attention alert", svg: `<path d="M24 7.5L42 38.5H6z" fill="${Y}" ${O}/><path d="M24 18v10" stroke="${K}" stroke-width="3.2" stroke-linecap="round"/><circle cx="24" cy="33" r="2" fill="${K}"/>` },
  { name: "flag", label: "Flag", words: "milestone goal mark important", svg: `<path d="M13 8v33" stroke="${K}" stroke-width="2.6" stroke-linecap="round"/><path d="M13.5 10c6-3.5 10 3.5 16.5 0 1.6-.9 3.6-.4 3.6 1.4v13.2c-6.6 4.2-10.5-3.2-17 0l-3.1 1.4z" fill="${R}" ${O}/>` },
  { name: "fire", label: "Fire", words: "hot urgent popular", svg: `<path d="M24 41c-7.6 0-12.5-5-12.5-11.6 0-6.8 5.3-9.8 6.4-17.4 4.1 2.3 5.3 6 5.3 8.6 1.7-1.6 2.6-4 2.6-6.8 5.2 3.4 10.7 8.8 10.7 15.6C36.5 36 31.6 41 24 41z" fill="${OR}" ${O}/><path d="M24 41c-3.6 0-6-2.4-6-5.6 0-3.6 3-5.2 3.8-8.8 4.7 2.4 8.2 5.2 8.2 8.8 0 3.2-2.4 5.6-6 5.6z" fill="${Y}"/>` },
  { name: "idea", label: "Idea", words: "bulb light insight thought", svg: `<path d="M24 7.5a11.5 11.5 0 0 0-6.6 20.9c1.3.9 2.1 2.4 2.1 4V34h9v-1.6c0-1.6.8-3.1 2.1-4A11.5 11.5 0 0 0 24 7.5z" fill="${Y}" ${O}/><rect x="19.5" y="34" width="9" height="6.5" rx="2" fill="#c9cfdb" ${O}/><path d="M21 21.5l3 3 3-3M24 24.5V34" fill="none" stroke="${K}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>` },
  { name: "rocket", label: "Rocket", words: "launch ship fast go", svg: `<path d="M18.5 32.5c-2.6 1.2-4.3 4-4.3 7.3 3.3 0 6.1-1.7 7.3-4.3z" fill="${OR}" ${O}/><path d="M33.8 8.5c-8.2.6-14.6 6.6-17.3 16l7.3 7.3c9.4-2.7 15.4-9.1 16-17.3l.4-6.4z" fill="${W}" ${O}/><circle cx="29.5" cy="18.5" r="3.6" fill="${B}" ${O}/><path d="M16.6 24.5h-5.8l4.7-6.3h6.8M23.5 31.4v5.8l6.3-4.7v-6.8" fill="${R}" ${O}/>` },
  { name: "clap", label: "Clap", words: "applause well done congrats", svg: `<path d="M17 37.5c-4.5-2.6-6.4-8-4.1-12.5l4.6-9c.8-1.6 3.3-1 3.2.8l-.3 5.4 6.8-11.8c.9-1.5 3.2-.8 3 1l-.6 3.6 2.4-1.4c1.3-.7 2.9.5 2.4 2l-1 2.6c1.3-.1 2.2 1.2 1.7 2.4L29.9 33c-2.6 5-8.3 6.8-12.9 4.5z" fill="${Y}" ${O}/><path d="M36 9.5l2.2-3M39.5 14l3.4-1.4M33 7.5l.4-3.4" stroke="${K}" stroke-width="2" stroke-linecap="round"/>` },
  { name: "eyes", label: "Eyes", words: "look watching seen review", svg: `<ellipse cx="16.5" cy="24" rx="8.5" ry="12" fill="${W}" ${O}/><ellipse cx="31.5" cy="24" rx="8.5" ry="12" fill="${W}" ${O}/><circle cx="19" cy="27" r="4" fill="${K}"/><circle cx="34" cy="27" r="4" fill="${K}"/>` },
  { name: "party", label: "Party", words: "celebrate launch win confetti", svg: `<path d="M8 41l7.5-23.5 16 16z" fill="${P}" ${O}/><path d="M12.4 31.5l6 6M14.6 24.5l9 9" stroke="${W}" stroke-width="2" stroke-linecap="round"/><circle cx="30" cy="10" r="2.2" fill="${R}"/><circle cx="39" cy="19" r="2.2" fill="${B}"/><path d="M22 8.5l2.4 4M34 26l4.5-1.8M26.5 18.5c2.5-5.2 7-6.6 10-5" fill="none" stroke="${OR}" stroke-width="2.4" stroke-linecap="round"/><rect x="38" y="31" width="4" height="4" rx="1" fill="${G}" transform="rotate(20 40 33)"/>` },
  { name: "pin", label: "Pin", words: "location place here map", svg: `<path d="M24 42s-12.5-12.8-12.5-22a12.5 12.5 0 0 1 25 0c0 9.2-12.5 22-12.5 22z" fill="${R}" ${O}/><circle cx="24" cy="20" r="4.8" fill="${W}" ${O}/>` },
  { name: "target", label: "Target", words: "goal aim focus objective", svg: `<circle cx="22" cy="26" r="15" fill="${R}" ${O}/><circle cx="22" cy="26" r="9.5" fill="${W}" ${O}/><circle cx="22" cy="26" r="4" fill="${R}" ${O}/><path d="M22 26L38 10" stroke="${K}" stroke-width="2.4" stroke-linecap="round"/><path d="M34.5 7.5l.5 3.5 3.5.5 3-3-3.5-.5-.5-3.5z" fill="${Y}" ${O}/>` },
  { name: "clock", label: "Clock", words: "time later deadline wait", svg: `<circle cx="24" cy="24" r="16.5" fill="${W}" ${O}/><path d="M24 14.5V24l6.5 4" fill="none" stroke="${K}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="24" cy="24" r="1.8" fill="${R}"/>` },
  { name: "coffee", label: "Coffee", words: "break pause cup", svg: `<path d="M10 20h22v9.5a9 9 0 0 1-9 9h-4a9 9 0 0 1-9-9z" fill="${W}" ${O}/><path d="M32 23h2.5a4.5 4.5 0 0 1 0 9H31" fill="none" ${O}/><path d="M10 24h22" stroke="${OR}" stroke-width="3"/><path d="M17 8.5c-1.5 2 1.5 3.5 0 6M23 8.5c-1.5 2 1.5 3.5 0 6" fill="none" stroke="${K}" stroke-width="2" stroke-linecap="round"/>` },
  { name: "sparkle", label: "Sparkle", words: "new magic shiny nice", svg: `<path d="M20 6c1.4 8 4.6 11.2 12.6 12.6C24.6 20 21.4 23.2 20 31.2 18.6 23.2 15.4 20 7.4 18.6 15.4 17.2 18.6 14 20 6z" fill="${P}" ${O}/><path d="M35 26c.8 4.2 2.6 6 6.8 6.8-4.2.8-6 2.6-6.8 6.8-.8-4.2-2.6-6-6.8-6.8 4.2-.8 6-2.6 6.8-6.8z" fill="${Y}" ${O}/>` },
  { name: "smile", label: "Smile", words: "happy good glad", svg: `<circle cx="24" cy="24" r="16.5" fill="${Y}" ${O}/><circle cx="18.5" cy="21" r="2.1" fill="${K}"/><circle cx="29.5" cy="21" r="2.1" fill="${K}"/><path d="M17 28c3.6 4.4 10.4 4.4 14 0" fill="none" stroke="${K}" stroke-width="2.4" stroke-linecap="round"/>` },
  { name: "sad", label: "Sad", words: "unhappy bad sorry", svg: `<circle cx="24" cy="24" r="16.5" fill="${B}" ${O}/><circle cx="18.5" cy="21" r="2.1" fill="${K}"/><circle cx="29.5" cy="21" r="2.1" fill="${K}"/><path d="M17.5 32c3.4-4 9.6-4 13 0" fill="none" stroke="${K}" stroke-width="2.4" stroke-linecap="round"/>` },
];
export const STICKER_NAMES = ["me", ...STICKERS.map((s) => s.name)];
const BY_NAME = new Map(STICKERS.map((s) => [s.name, s]));

const ME_COLORS = ["#3d6df2", "#7b61ff", "#2f8fd8", "#5b5fe0", "#8a4fd8"];
export function meColor(name) {
  let h = 0;
  for (const ch of String(name || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return ME_COLORS[h % ME_COLORS.length];
}

// The sticker as an <svg>. A "me" sticker shows the initial it was placed with.
export function stickerSvg(name, initial = "?", author = "") {
  if (name === "me") {
    const ch = String(initial || "?").slice(0, 2).replace(/[&<>"']/g, "");
    return `<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="17" fill="${meColor(author || ch)}" stroke="#fff" stroke-width="3"/><text x="24" y="30.5" text-anchor="middle" font-family="Public Sans, system-ui, sans-serif" font-weight="700" font-size="18" fill="#fff">${ch}</text></svg>`;
  }
  const s = BY_NAME.get(name);
  return `<svg viewBox="0 0 48 48" aria-hidden="true">${s ? s.svg : `<circle cx="24" cy="24" r="15" fill="#dfe2e8" ${O}/>`}</svg>`;
}

export function stickerLabel(name) {
  return name === "me" ? "Me" : BY_NAME.get(name)?.label || name;
}

export function searchStickers(q) {
  q = String(q || "").trim().toLowerCase();
  const all = [{ name: "me", label: "Me", words: "me vote dot my face initial" }, ...STICKERS];
  if (!q) return all;
  return all.filter((s) => `${s.name} ${s.label} ${s.words}`.toLowerCase().includes(q));
}
