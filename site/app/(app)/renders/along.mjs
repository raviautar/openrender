// Along the cards of Your renders with the keys, as on the laptop's home (viewer/home.js bindArrows): from the same part of
// one card to the same part of the next: the card itself, its box, its ···.
export const PARTS = [".app-open", ".app-pick", "[data-menu]"];
export const partOf = (el) => PARTS.find((p) => el?.closest?.(p)) || null;

// key, the card one is on, and where each card stands ({top, left}) -> the card to go to, or null. In a grid up and down go
// to the nearest card of the next row; one under the other, any arrow is one card on or back.
export function nextCard(key, i, at) {
  if (!at[i]) return null;
  const last = at.length - 1, grid = at.length > 1 && Math.abs(at[0].top - at[1].top) < 4;
  let to = null;
  if (key === "Home") to = 0;
  else if (key === "End") to = last;
  else if (!grid || key === "ArrowLeft" || key === "ArrowRight") to = i + (/Down|Right/.test(key) ? 1 : -1);
  else {
    // (by their places in the list: a browser's rectangle copied has no numbers of its own)
    const down = key === "ArrowDown", row = [...at.keys()].filter((k) => (down ? at[k].top > at[i].top + 4 : at[k].top < at[i].top - 4));
    const near = down ? Math.min(...row.map((k) => at[k].top)) : Math.max(...row.map((k) => at[k].top)), off = (k) => Math.abs(at[k].left - at[i].left);
    to = row.filter((k) => Math.abs(at[k].top - near) < 4).sort((a, b) => off(a) - off(b))[0] ?? null;
  }
  return to == null || to < 0 || to > last || to === i ? null : to;
}
