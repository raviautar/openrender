// What a card's picture is made of, apart from React so the tests run it in Node: the cover's picture as an <img>, and
// the marks the laptop's home draws on a whiteboard's or design's boxes (viewer/home.js thumb and written).

// A cover's picture: /thumbs/<hash of what it shows>-<w>x<h>.jpg (lib/thumbs.mjs), sent only to its owner.
const PICTURE = /^\/thumbs\/[0-9a-f]{16}-\d{1,5}x\d{1,5}\.jpg$/;

// The <img> for a cover whose picture is taken, or null while it isn't (the card shows the live board until then). Its
// width and height are the board's, so the card keeps its place before the picture comes. The picture is at most 480
// wide (lib/thumbs.mjs THUMB_W) and is drawn at most 300 wide (previews.css .app-prev-cover); no larger one is taken.
export function coverPicture(t) {
  if (!t || typeof t !== "object" || typeof t.url !== "string" || !PICTURE.test(t.url)) return null;
  const w = Math.round(Number(t.w)), h = Math.round(Number(t.h));
  if (!(w > 0 && h > 0)) return null;
  return { src: t.url, width: w, height: h, alt: "", loading: "lazy", decoding: "async", draggable: false };
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

// The words on a sticky or a box, too small to read on a card, as lines of ink: at most five, the last one shorter.
export function writtenLines(b) {
  const n = Math.min(5, Math.floor(Number(b?.lines) || 0));
  const x = num(b?.x), y = num(b?.y), w = num(b?.w), h = num(b?.h);
  if (!(n > 0) || x == null || y == null || !(w > 0) || !(h > 0)) return [];
  const step = Math.min(h * 0.14, (h * 0.72) / n), t = step * 0.45, top = y + h * 0.16;
  return Array.from({ length: n }, (_, i) => ({ x: x + w * 0.12, y: top + i * step, w: w * (i === n - 1 && n > 1 ? 0.45 : 0.72), h: t }));
}

// A line drawn through points of its own (a connector with bends): its path, when it is plainly one.
export function linePath(b) {
  return b?.kind === "line" && typeof b.d === "string" && /^[ML\d.\s-]+$/.test(b.d) ? b.d : null;
}

// Where a sticker sits: its box, when its box is plain numbers.
export function stickerBox(b) {
  const x = num(b?.x), y = num(b?.y), w = num(b?.w), h = num(b?.h);
  return b?.kind === "sticker" && typeof b.name === "string" && x != null && y != null && w > 0 && h > 0 ? { x, y, w, h } : null;
}
