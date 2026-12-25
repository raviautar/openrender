// OpenRender: the colours a render shows, as words a person would search for ("the plum one", "that teal deck"). Read
// from its own files (styles in its pages and slides, a board's sticky fills, a design system's tokens), never from what
// it says in words. Greys, white and black are left out: every render has them, and nobody remembers one by them.
//
//   colourWords(files, {max?}) -> "Purple, plum, violet · Teal, turquoise" | ""      (search.mjs passagesOf)
//   familyOf(colour) -> "purple" | ... | null                                       (a hex, rgb() or a fill's name)

// Each family with the words people use for it, the first one first. A word may be in two (plum is purple and magenta).
export const FAMILIES = {
  red: ["Red", "crimson", "scarlet", "maroon", "burgundy", "cherry"],
  coral: ["Coral", "salmon", "peach", "red"],
  orange: ["Orange", "amber", "tangerine", "rust"],
  yellow: ["Yellow", "mustard", "gold", "lemon", "amber"],
  green: ["Green", "forest", "olive", "lime", "mint", "emerald", "sage"],
  teal: ["Teal", "turquoise", "cyan", "aqua"],
  blue: ["Blue", "navy", "sky", "cobalt", "azure", "indigo"],
  purple: ["Purple", "violet", "plum", "lavender", "lilac", "indigo"],
  magenta: ["Magenta", "fuchsia", "plum", "purple"],
  pink: ["Pink", "rose", "blush"],
  brown: ["Brown", "chocolate", "tan", "beige"],
};

// Names a board or a sticky gives its fill (viewer/board-ops.js and the design canvas), and CSS's own common ones.
const NAMED = {
  red: "red", crimson: "red", maroon: "red", coral: "coral", salmon: "coral", tomato: "coral", orange: "orange",
  yellow: "yellow", gold: "yellow", green: "green", lime: "green", olive: "green", teal: "teal", cyan: "teal",
  turquoise: "teal", aqua: "teal", blue: "blue", navy: "blue", purple: "purple", violet: "purple", indigo: "purple",
  lavender: "purple", plum: "purple", magenta: "magenta", fuchsia: "magenta", pink: "pink", hotpink: "pink", brown: "brown",
  chocolate: "brown", tan: "brown",
};

function rgbOf(c) {
  c = String(c).trim().toLowerCase();
  let m = /^#([0-9a-f]{3,8})$/.exec(c);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h.slice(0, 3)].map((x) => x + x).join("");
    else if (h.length === 8) h = h.slice(0, 6);
    else if (h.length !== 6) return null;
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  }
  m = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/.exec(c);
  return m ? m.slice(1, 4).map((x) => Math.min(255, Number(x))) : null;
}

export function familyOf(colour) {
  const name = String(colour || "").trim().toLowerCase();
  if (Object.hasOwn(NAMED, name)) return NAMED[name];
  const rgb = rgbOf(name);
  if (!rgb) return null;
  const [r, g, b] = rgb.map((x) => x / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), l = (hi + lo) / 2, d = hi - lo;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (s < 0.2 || l > 0.94 || l < 0.1) return null;          // a grey, near white or near black
  let h = d === 0 ? 0 : hi === r ? ((g - b) / d) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 40 && l < 0.4 && s < 0.75) return "brown";
  if (h < 15 || h >= 345) return l > 0.6 ? (h >= 345 ? "pink" : "coral") : "red";
  if (h < 22) return l > 0.55 ? "coral" : "red";
  if (h < 42) return "orange";
  if (h < 68) return "yellow";
  if (h < 165) return "green";
  if (h < 195) return "teal";
  if (h < 255) return "blue";
  if (h < 290) return "purple";
  if (h < 325) return "magenta";
  return "pink";
}

const COLOURS = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]{5,40}\)|"(?:fill|color|colour|background)"\s*:\s*"([a-z]{3,12})"/g;
const FILES = /\.(html?|css|svg|json)$/i;
// (a deck's theme.css: every deck starts with the same one, and its blue isn't what anyone remembers a deck by)
const SKIP = /(^|\/)(comments|chat|versions|tweaks|activity)\.json$|(^|\/)history\/|(^|\/)theme\.css$/;

// The families a render's files show, the most used first, at most four; and the words for them.
export function colourWords(files, { max = 1 << 20, families = 4 } = {}) {
  const n = new Map();
  let read = 0;
  for (const rel of files.list?.() || []) {
    if (!FILES.test(rel) || SKIP.test(rel) || read > max) continue;
    const text = files.read(rel, 512 * 1024);
    if (typeof text !== "string") continue;
    read += text.length;
    for (const m of text.matchAll(COLOURS)) {
      const f = familyOf(m[1] || m[0]);
      if (f) n.set(f, (n.get(f) || 0) + 1);
    }
  }
  return [...n.entries()].sort((a, b) => b[1] - a[1]).slice(0, families).map(([f]) => FAMILIES[f].join(", ")).join(" · ");
}
