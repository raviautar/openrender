// OpenRender: pictures into a design. Dropped, pasted or picked (the toolbar's Picture button, a phone's photos too), a
// picture goes into the artboard it lands on, or beside the artboards as a picture of the design itself (a note of kind
// "image", notes.js). The file is kept with the design as assets/<its hash>.<type>; adding it is one step to undo.
//
// What a file is comes from its first bytes, never its name. PNG, JPEG, GIF, WebP, SVG and AVIF go in as they are; a photo a
// browser can show but OpenRender doesn't keep (HEIC in Safari), and one that is too big, is made into a JPEG that fits.

import { icon, toast } from "./ui.js";
import { serverInfo } from "./server-info.js";
import { insertAt, topParent } from "./board-edits.js";
import { randomId } from "./canvas-ops.js";
import { keepAside } from "./file-parts.js";
import { isPictureFile } from "./import-kinds.js";
import { clearSpot } from "./clear-spot.js";

export const ACCEPT = "image/png,image/jpeg,image/gif,image/webp,image/svg+xml,image/avif,.png,.jpg,.jpeg,.gif,.webp,.svg,.avif";
const MAX = 20 << 20, MAX_HOSTED = 4 << 20;     // the hosted site takes requests of 4.5 MB at most
const MAX_AT_ONCE = 20;
const KINDS = "PNG, JPEG, GIF, WebP, SVG or AVIF";

// "png", "jpg", "gif", "webp", "avif", "svg", or null. bytes: a Uint8Array, the start of the file is enough.
export function pictureType(bytes) {
  const at = (i, t) => [...t].every((c, k) => bytes[i + k] === c.charCodeAt(0));
  if (bytes[0] === 0x89 && at(1, "PNG")) return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (at(0, "GIF8")) return "gif";
  if (at(0, "RIFF") && at(8, "WEBP")) return "webp";
  if (at(4, "ftypavif") || at(4, "ftypavis")) return "avif";
  const t = new TextDecoder().decode(bytes.subarray(0, 4096)).replace(/^\uFEFF/, "");
  return /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*<svg[\s>]/i.test(t) ? "svg" : null;
}

// A name a person gave says what is in the picture; one a camera or a screenshot tool gave doesn't.
export function altFrom(name) {
  const t = String(name || "").replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return !t || /^(image|img|dsc|dscn|pxl|photo|picture|screenshot|screen shot|capture|untitled|unnamed|download|bildschirmfoto)\b[\s\d.:()apm]*/i.test(t) || /^[0-9a-f\s]{16,}$/i.test(t) || !/\p{L}{2}/u.test(t) ? "" : t.slice(0, 120);
}

// The size a picture is shown at: its own, inside w x h.
export function fitInto(size, w, h) {
  const k = Math.min(1, w / size.w, h / size.h);
  return { w: Math.max(8, Math.round(size.w * k)), h: Math.max(8, Math.round(size.h * k)) };
}

// Whether a paste is of a picture: Word, Excel and Keynote put one beside the words that were copied, and the words win.
export function pastedPictures(data) {
  const files = [...(data?.files || [])].filter((f) => /^image\//.test(f.type));
  if (!files.length) return [];
  const html = data.getData("text/html") || "", plain = (data.getData("text/plain") || "").trim();
  const body = html.replace(/<!--[\s\S]*?-->/g, "").replace(/^[\s\S]*<body[^>]*>|<\/body>[\s\S]*$/gi, "");
  return (html && !/^\s*(<meta[^>]*>\s*)*<img\b[^>]*>\s*$/i.test(body)) || (plain && !html) ? [] : files;
}

// The file at assets/..., as an address for an artboard and for the design page.
const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
export const pictureHtml = (src, alt, at) => `<img src="../${esc(src)}" alt="${esc(alt)}" style="position: absolute; left: ${at.left}px; top: ${at.top}px; width: ${at.w}px; height: ${at.h}px; margin: 0; object-fit: cover">`;

const sizeOf = (blob) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(blob), im = new Image();
  im.onload = () => { resolve({ w: im.naturalWidth || 300, h: im.naturalHeight || 300, im, done: () => URL.revokeObjectURL(url) }); };
  im.onerror = () => { URL.revokeObjectURL(url); reject(new Error("unreadable")); };
  im.src = url;
});
async function asJpeg(img, max) {
  for (const side of [3000, 2000, 1200]) {
    const k = Math.min(1, side / Math.max(img.w, img.h)), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.w * k)); c.height = Math.max(1, Math.round(img.h * k));
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);      // a JPEG has no see-through
    g.drawImage(img.im, 0, 0, c.width, c.height);
    const b = await new Promise((resolve) => c.toBlob(resolve, "image/jpeg", 0.88));
    if (b && b.size <= max) return b;
  }
  return null;
}

// D: the design page's api (design.js). boardAt(w): the artboard at a point that takes things, or null (edit.js).
export function initPictures(D, { boardAt, select, boxes = () => [] }) {
  const label = (n) => (n === 1 ? "Add picture" : `Add ${n} pictures`);

  // A file made ready and stored: {src, w, h, alt}. Throws a plain message.
  async function store(file) {
    const name = file.name ? `“${file.name.length > 40 ? file.name.slice(0, 38) + "…" : file.name}”` : "That";
    const max = (await serverInfo()).hosted ? MAX_HOSTED : MAX;
    let type = pictureType(new Uint8Array(await file.slice(0, 4096).arrayBuffer())), blob = file, img;
    try { img = await sizeOf(type ? new Blob([file], { type: type === "svg" ? "image/svg+xml" : `image/${type === "jpg" ? "jpeg" : type}` }) : file); } catch {
      throw new Error(type ? `${name} is damaged: it can't be read as a picture` : `${name} isn't a picture OpenRender can show: use ${KINDS}`);
    }
    try {
      if (!type || file.size > max) {
        if (type === "svg" || type === "gif") throw new Error(`${name} is ${Math.ceil(file.size / (1 << 20))} MB; a picture can be at most ${max >> 20} MB`);
        blob = await asJpeg(img, max);
        if (!blob) throw new Error(`${name} is too big; a picture can be at most ${max >> 20} MB`);
        type = "jpg";
      }
      const buf = await blob.arrayBuffer();
      const hash = crypto.subtle ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("") : `picture-${randomId(12)}`;
      const src = `assets/${hash}.${type}`;
      const res = await fetch(`/api/artifacts/${encodeURIComponent(D.id)}/files/${src}`, { method: "PUT", body: buf, headers: { "content-type": "application/octet-stream" } });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "it couldn't be saved, so try again");
      return { src, w: img.w, h: img.h, alt: altFrom(file.name) };
    } finally { img.done(); }
  }
  // All of them, with what went wrong said once.
  async function storeAll(files) {
    files = [...files];
    const busy = toast(files.length === 1 ? "Adding the picture…" : `Adding ${files.length} pictures…`, { ms: 120000 });
    const out = [], bad = [];
    for (const f of files.slice(0, MAX_AT_ONCE)) { try { out.push(await store(f)); } catch (e) { bad.push(e.message); } }
    busy.remove();
    if (files.length > MAX_AT_ONCE) bad.push(`at most ${MAX_AT_ONCE} pictures at once`);
    if (bad.length) toast(`Couldn't add it: ${bad[0]}${bad.length > 1 ? ` (and ${bad.length - 1} more)` : ""}`, { error: true, ms: 7000 });
    return out;
  }

  const middle = () => { const r = D.stage.getBoundingClientRect(); return D.toWorld(r.left + r.width / 2, r.top + r.height / 2); };
  // (toScreen: from the stage's corner)
  const inSight = (b) => { const r = D.stage.getBoundingClientRect(), p = D.toScreen(b.x, b.y); return p.x < r.width && p.y < r.height && p.x + b.w * D.z > 0 && p.y + b.h * D.z > 0; };
  // The artboard it goes into: the one being edited inside, the one under the point, the one selected, or with nothing
  // selected the only one in view (a phone).
  function target(at) {
    if (D.inside?.active) return D.inside.state.file;
    if (at) return boardAt(at);
    const sel = D.E.selection(), [one, more] = sel.length ? [] : D.S.boardsOnPage.filter((i) => inSight(i.b));
    if (one && !more) return one.b.locked ? null : one.file;
    return sel.length === 1 && sel[0].startsWith("b:") && !D.canvas.boards[sel[0].slice(2)]?.locked ? sel[0].slice(2) : null;
  }

  // at: the point on the design it was dropped on, its middle there; else the middle of the artboard, or of the view.
  async function add(files, at = null) {
    if (D.readOnly) { toast("Read-only. Duplicate to edit."); return; }
    const file = target(at), page = D.pageId;
    // One picture let go on a picture in an artboard takes its place, as Replace picture and as on a deck.
    const on = file && at && files.length === 1 && D.canvas.boards[file];
    if (on && D.inside?.ask) {
      const run = await D.inside.ask(file, "hit", { x: at.x - on.x, y: at.y - on.y }).catch(() => null);
      const info = run && (await D.inside.ask(file, "info", { path: run }).catch(() => null));
      if (info?.tag === "img" && (await D.inside.take(file, run))) return void replace(files, null);
    }
    const pics = await storeAll(files);
    if (!pics.length) return;
    const b = file && D.canvas.boards[file];
    if (b) {
      const list = pics.map((p, i) => {
        const s = fitInto(p, b.w * 0.8, b.h * 0.6), c = at ? { x: at.x - b.x, y: at.y - b.y } : { x: b.w / 2, y: b.h / 2 };
        const clamp = (v, max) => Math.round(Math.max(0, Math.min(Math.max(0, max), v)));
        return pictureHtml(p.src, p.alt, { left: clamp(c.x - s.w / 2 + i * 24, b.w - s.w), top: clamp(c.y - s.h / 2 + i * 24, b.h - s.h), ...s });
      });
      const res = await D.inside.commitEdits(file, (text) => insertAt(text, topParent(text), list.join("\n")), label(pics.length));
      // What else was selected on the design (another picture, a note) is let go: the new picture in this artboard is
      // what Delete, the arrows and the bar are about now.
      const was = D.E.selection();
      if (res && D.pageId === page && was.some((k) => k !== "b:" + file)) D.E.select(["b:" + file]);
      // Said when it may not be seen: nothing inside it was selected, or the artboard is out of sight.
      if (res && (!D.inside.active || !inSight(b))) toast(pics.length === 1 ? `Added to ${b.title || "the artboard"}` : `${pics.length} pictures added to ${b.title || "the artboard"}`, { action: { label: "Undo", onClick: () => D.undo() } });
      return;
    }
    // On the design between the artboards: the clear spot nearest where it was let go (else the middle of the view), on
    // no artboard or note; with no room in view, beside what is there, and the view moves only as far as needed.
    const r = D.stage.getBoundingClientRect(), most = Math.min(800, Math.max(200, (r.width * 0.6) / D.z));
    const tl = D.toWorld(r.left + 16, r.top + 16), br = D.toWorld(r.right - 16, r.bottom - 16), view = { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y };
    const taken = boxes(), placed = [];
    let near = at || middle();
    const ops = pics.map((p) => {
      const s = fitInto(p, most, most), spot = clearSpot(taken, s.w, s.h, near, { view: { ...view, w: Math.max(view.w, s.w), h: Math.max(view.h, s.h) } });
      const note = { kind: "image", page, x: spot.x, y: spot.y, ...s, src: p.src, ...(p.alt ? { alt: p.alt } : {}) };
      taken.push({ x: spot.x, y: spot.y, ...s });
      placed.push({ x: spot.x, y: spot.y, ...s });
      near = { x: spot.x + s.w + 24 + s.w / 2, y: spot.y + s.h / 2 };
      return { op: "note.add", id: "n" + randomId(), note };
    });
    await D.commit(ops, { label: label(pics.length) });
    // Out of sight: the view goes as far as it takes to show them.
    const u = placed.reduce((a, b) => (a ? { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), r: Math.max(a.r, b.x + b.w), b: Math.max(a.b, b.y + b.h) } : { x: b.x, y: b.y, r: b.x + b.w, b: b.y + b.h }), null);
    if (u && D.pageId === page && (u.x < view.x || u.y < view.y || u.r > view.x + view.w || u.b > view.y + view.h)) {
      const v = D.S, dx = u.x < view.x ? view.x - u.x : u.r > view.x + view.w ? view.x + view.w - u.r : 0, dy = u.y < view.y ? view.y - u.y : u.b > view.y + view.h ? view.y + view.h - u.b : 0;
      D.setView(v.z, v.tx + dx * v.z, v.ty + dy * v.z);
    }
    if (D.pageId === page) select(ops.map((o) => "n:" + o.id));
  }

  // Another picture in the place of one: a picture of the design (id), or the one selected inside an artboard.
  async function replace(files, id) {
    // (which one: what is selected now, not when the file is in)
    const st = D.inside?.state, there = D.inside?.active && st?.src ? { file: st.file, src: st.src, tag: st.info?.tag || "img" } : null;
    if (!id && !there) return add([files[0]]);
    const [p] = await storeAll(files.slice(0, 1));
    if (!p) return;
    if (id) {
      const n = D.canvas.notes[id];
      if (!n) return;
      // As wide as it was, as high as the new one needs.
      await D.commit([{ op: "note.update", id, set: { src: p.src, alt: p.alt || null, h: Math.max(8, Math.round((n.w * p.h) / p.w)) } }], { label: "Replace picture" });
      return;
    }
    const attrs = { src: `../${p.src}`, srcset: null, ...(p.alt ? { alt: p.alt } : {}) };
    const same = D.inside.active && D.inside.state.file === there.file && D.inside.state.src === there.src;
    await D.inside.commitEdits(there.file, () => ({ edits: [{ path: there.src, tag: there.tag, attrs }], ...(same ? { select: there.src } : {}) }), "Replace picture");
  }

  function pick(then, { many = true } = {}) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ACCEPT;
    input.multiple = many;
    input.hidden = true;
    input.addEventListener("change", () => { const f = [...input.files]; input.remove(); if (f.length) then(f); });
    input.addEventListener("cancel", () => input.remove());
    document.body.append(input);      // Safari opens the picker only for an input on the page
    input.click();
  }

  // ---------- dropped

  const holds = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  let mark = null;
  const unmark = () => { mark?.remove(); mark = null; };
  // Where it would go: the artboard's outline, or the whole view.
  function showMark(e) {
    const w = D.toWorld(e.clientX, e.clientY), file = boardAt(w), r = D.stage.getBoundingClientRect();
    const b = file && D.canvas.boards[file];
    if (!mark) { mark = document.createElement("div"); mark.className = "drop-mark"; document.body.append(mark); }
    const p = b ? D.toScreen(b.x, b.y) : { x: 0, y: 0 };
    const box = b ? { x: r.left + p.x, y: r.top + p.y, w: b.w * D.z, h: b.h * D.z } : { x: r.left + 6, y: r.top + 6, w: r.width - 12, h: r.height - 12 };
    Object.assign(mark.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });
  }
  const old = () => document.body.classList.contains("vh-viewing");      // an old version over the design: hands off it
  const onStage = (e) => !old() && D.stage.contains(e.target);
  document.addEventListener("dragover", (e) => {
    if (e.defaultPrevented || !holds(e)) return;
    e.preventDefault();                 // a file dropped beside the design must not replace the page
    const fine = !old() && !D.readOnly && !document.querySelector("dialog[open]");      // (over the bars too: see drop)
    e.dataTransfer.dropEffect = fine ? "copy" : "none";
    if (fine && onStage(e)) showMark(e); else unmark();
  });
  document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) unmark(); });
  document.addEventListener("dragend", unmark);
  document.addEventListener("drop", (e) => {
    unmark();
    if (e.defaultPrevented || !holds(e)) return;
    e.preventDefault();
    if (old() || !e.dataTransfer.files.length || document.querySelector("dialog[open]")) return;
    // Over the bars: as if let go in the middle (the artboard selected, else the view). What isn't a picture is never
    // thrown away: a Word file, a workbook or a deck becomes a render of its own, and one that can't come in says why.
    const files = [...e.dataTransfer.files], isPic = (f) => /^image\//.test(f.type) || isPictureFile(f);
    const pics = files.filter(isPic);
    if (pics.length) add(pics, onStage(e) ? D.toWorld(e.clientX, e.clientY) : null);
    (async () => { for (const f of files.filter((f) => !isPic(f))) await keepAside(f); })();
  });

  // ---------- pasted

  // True when the paste was a picture's. Inside an artboard it goes into that artboard.
  function paste(e) {
    const files = D.readOnly ? [] : pastedPictures(e.clipboardData);
    if (!files.length) return false;
    e.preventDefault();
    e.stopImmediatePropagation();
    taken = true;
    setTimeout(() => { taken = false; });
    add(files);
    return true;
  }
  document.addEventListener("paste", (e) => {
    if (e.target.closest?.("input, textarea, select, [contenteditable], dialog") || D.play?.file || old()) return;
    paste(e);
  }, true);

  let taken = false;
  return {
    add, paste,
    // Whether the paste just now was a picture's (edit.js, pasteKey).
    took: () => { const t = taken; taken = false; return t; },
    pick: (at = null) => pick((f) => add(f, at)),
    replaceNote: (id) => pick((f) => replace(f, id), { many: false }),
    replaceSelected: () => pick((f) => replace(f, null), { many: false }),
    button() {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "icon-btn add-picture";
      b.setAttribute("aria-label", "Picture");
      b.dataset.tip = "Picture";
      b.dataset.tipPos = "top";
      b.innerHTML = icon("image", 17);
      b.addEventListener("click", () => pick((f) => add(f)));
      return b;
    },
  };
}

// What is copied on the design takes the system clipboard too, so a picture copied before it isn't what ⌘V puts down.
export function claimClipboard(text) {
  let took = false;
  const on = (e) => { e.clipboardData.setData("text/plain", text); e.preventDefault(); e.stopImmediatePropagation(); took = true; };
  document.addEventListener("copy", on, true);
  try { document.execCommand("copy"); } catch {}
  document.removeEventListener("copy", on, true);
  if (!took) try { navigator.clipboard?.writeText(text).catch(() => {}); } catch {}
}
