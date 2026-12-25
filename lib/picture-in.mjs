// OpenRender: pictures brought in as a design, a board each, the picture filling its board at its own shape. No
// dependencies.
//
// isPicture(name)                                  whether a file is one, by its name (its bytes say it again)
// bring(buf, {title, file}) -> {id, boards: 1, pages: 1, skipped: [], notes: [sentence], made: [id]}   a new design
// add(id, buf, {file}) -> {id, board, notes}       one more board in a design that is there (the next picture of a drop)
//
// A picture is only ever shown as a picture (an <img> on its board), so nothing in one (an SVG's script) runs. Its board
// is as big as the picture, made smaller to at most 1600 wide or high, beside the boards there are.

import { StoreError } from "./store.mjs";
import { pictureSize, pictureKind, pictureCut } from "./picture-size.mjs";
import { BOARD_FILE } from "../viewer/canvas-ops.js";

export const isPicture = (name) => /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(String(name || ""));
const MAX_BYTES = 30 << 20;
const MOST = 1600, GAP = 80;
const bare = (name) => String(name || "").split(/[\\/]/).pop().replace(/\.[a-z0-9]{2,5}$/i, "").replace(/\s+/g, " ").trim();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function openPictureIn({ store }) {
  // What the bytes are, and its size: refused in a sentence when it isn't a picture a browser shows.
  function look(buf, file) {
    if (buf.length > MAX_BYTES) throw new StoreError(413, `Can't import this picture: it is ${Math.ceil(buf.length / (1 << 20))} MB, and up to 30 MB come in`);
    const kind = pictureKind(buf);
    if (kind === "heic") throw new StoreError(400, "The file is a HEIC picture, whatever its name says, and a browser can't show one: save it as a JPEG or PNG, then bring that in");
    // (an SVG that gives no size is drawn 300 by 150, as a browser does)
    const size = pictureSize(buf) || (kind === "svg" ? { w: 300, h: 150 } : null);
    if (!kind || !size) throw new StoreError(400, "The file isn't a picture OpenRender can read: a PNG, JPEG, GIF, WebP, AVIF, BMP or SVG");
    const k = Math.min(1, MOST / Math.max(size.w, size.h));
    return { w: Math.max(1, Math.round(size.w * k)), h: Math.max(1, Math.round(size.h * k)) };
  }
  function place(id, buf, file) {
    const size = look(buf, file);
    const ext = pictureKind(buf);      // (by its bytes: an SVG named .png isn't drawn, nor a PNG named .svg)
    const stem = bare(file).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 60) || "picture";
    const { canvas } = store.readCanvas(id);
    const files = new Set(Object.keys(canvas.boards || {}));
    let board = `${stem}.dc.html`;
    for (let k = 2; files.has(board) || !BOARD_FILE.test(board); k++) board = `${stem.slice(0, 50)}-${k}.dc.html`;
    let asset = `${stem}.${ext}`;
    const there = (rel) => { try { store.readFile(id, rel); return true; } catch { return false; } };
    for (let k = 2; there(`assets/${asset}`); k++) asset = `${stem}-${k}.${ext}`;
    // Beside the boards on its page, tops in a line.
    const page = canvas.launch?.page || canvas.pages?.[0]?.id;
    const right = Object.values(canvas.boards || {}).filter((b) => !b.page || b.page === page).reduce((m, b) => Math.max(m, (b.x || 0) + (b.w || 0)), -GAP);
    const title = bare(file) || "Picture";
    store.writeFile(id, `assets/${asset}`, buf, { more: true });
    const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>${esc(title)}</title><script src="./support.js"></script>
<style>html,body{margin:0;height:100%;background:transparent}img{display:block;width:100%;height:100%;object-fit:contain}</style></head>
<body><img src="../assets/${esc(asset)}" alt="${esc(title)}"></body></html>
`;
    store.canvasOps(id, [{ op: "board.add", file: board, entry: { page, x: right + GAP, y: 0, w: size.w, h: size.h, title }, html }]);
    return board;
  }
  const halfOf = (buf) => (pictureCut(buf) ? ["The picture stops halfway: the end of its file is missing. Download or copy it again, then bring it in."] : []);
  // file: its name without the ending (the import's), name: as it was sent, ending and all.
  function bring(buf, { title = null, file = null, name = null } = {}) {
    const called = name || file;
    look(buf, called);                                 // refused before anything is made
    const a = store.create({ type: "design", title: String(title || "").replace(/\s+/g, " ").trim().slice(0, 200) || bare(called) || "Pictures" });
    try { place(a.id, buf, called); } catch (e) { try { store.unmake(a.id); } catch {} throw e; }
    return { id: a.id, boards: 1, pages: 1, skipped: [], notes: halfOf(buf), made: [a.id] };
  }
  function add(id, buf, { file = null } = {}) {
    const a = store.get(id);
    if (a.type !== "design") throw new StoreError(400, `${id} is a ${a.type}; pictures go on a design's boards`);
    return { id, board: place(id, buf, file), notes: halfOf(buf) };
  }
  return { bring, add };
}
