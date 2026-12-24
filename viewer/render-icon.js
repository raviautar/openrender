// A render's own icon: one emoji, picked by the person or their agent, shown in place of its kind's mark (the browser's
// tab, the title bar, OpenRender's tabs, home, search). No DOM: the server reads it too. The words an icon can be named
// by are in emoji.js (iconFrom), which only the picker and the server load.

const PIC = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2}|[0-9#*]\ufe0f?\u20e3)/u;
const parts = (s) => (typeof Intl !== "undefined" && Intl.Segmenter ? [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(s)].length : 1);

// One emoji and nothing else, or null.
export function oneEmoji(v) {
  const s = typeof v === "string" ? v.trim() : "";
  return s && s.length <= 40 && PIC.test(s) && !/[<>&"'\s]/.test(s) && parts(s) === 1 ? s : null;
}
// The icon a render has (its artifact.json, a row of a list), whoever wrote it there; null: its kind's.
export const ownIcon = (a) => oneEmoji(a?.icon);
// It as a picture for a browser's tab or a window's icon: the emoji alone, as large as the square takes.
export const ownIconSvg = (emoji) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><text x="50" y="54" font-size="84" text-anchor="middle" dominant-baseline="central">${emoji}</text></svg>`;
export const ownIconUrl = (emoji) => `data:image/svg+xml,${encodeURIComponent(ownIconSvg(emoji))}`;
