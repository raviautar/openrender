// OpenRender whiteboard, more items: tables (rows of short words typed in place, the first row bold, cells
// filled, a heat map per column, + for rows and columns), videos (from Media ▸ Video, a file dropped or picked;
// kept with the artifact's assets, shown with a poster, played in place), and lists and links in the words of
// stickies, shapes and texts. wb-edit.js calls in here; everything lands as board ops (board-ops.js), so undo
// and the agent see it like any other change.

import { icon, toast, openMenu } from "./ui.js";
import { FILLS, TABLE_ROW, TABLE_COL, TABLE_MAX, tableGrid } from "./board-ops.js";
import { fillOf } from "./wb-draw.js";
import { safeHref, webHref, typedHref } from "./links.js";
import { fillRich, readRich, atMenu, pagesForAt, hasRefs, composing } from "./wb-refs.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const FILL_NAMES = Object.keys(FILLS);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const VIDEO_TYPES = { "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov", "video/ogg": "ogv", "video/x-m4v": "m4v" };

export function initBoardMore(X) {
  const { D, S, E, stage, item, setSel, renderOverlay, mark, pop, popItem, swatchPop, closePop, newId } = X;
  const M = { cell: null, edit: null };

  // ---------- tables

  const rowsOf = (it) => (Array.isArray(it.rows) && it.rows.length ? it.rows : [[""]]);
  const colsOf = (it) => Math.max(1, ...rowsOf(it).map((r) => r.length));
  const square = (rows, cols) => rows.map((r) => Array.from({ length: cols }, (_, c) => r[c] ?? ""));

  // The cell of a table under a point of the board.
  function cellAt(id, w) {
    const it = item(id);
    if (!it || it.kind !== "table") return null;
    const rows = rowsOf(it), cols = colsOf(it);
    const grid = tableGrid(it), at = (list, v) => { if (v < 0) return -1; let i = 0; for (; i < list.length && v >= list[i]; i++) v -= list[i]; return i; };
    const c = at(grid.cols, w.x - it.x), r = at(grid.rows, w.y - it.y);
    if (r < 0 || c < 0 || r >= rows.length || c >= cols) return null;
    return { id, r, c };
  }

  // A click on a table picks the cell under it (for its fill and its rows and columns); it still selects and
  // drags the table as usual.
  stage.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || M.edit || E.tool !== "select") return;
    if (e.target.closest?.("#float-bar, .pop, .wb-tplus, .handle, .wb-dot, .menu")) return;
    const w = D.toWorld(e.clientX, e.clientY);
    const ids = D.idsOnPage();
    let hit = null;
    for (let i = ids.length - 1; i >= 0 && !hit; i--) if (item(ids[i])?.kind === "table") hit = cellAt(ids[i], w);
    const was = M.cell ? `${M.cell.id}:${M.cell.r},${M.cell.c}` : "";
    M.cell = hit;
    if ((hit ? `${hit.id}:${hit.r},${hit.c}` : "") !== was) setTimeout(() => { E.barKey = null; renderOverlay(); markCell(); }, 0);
  }, true);

  // The cell picked in a table, while it is there: an agent may have taken its row away.
  function pickedIn(id) {
    const c = M.cell, it = item(id);
    return it && c?.id === id && c.r < rowsOf(it).length && c.c < colsOf(it) ? c : null;
  }
  function markCell() {
    for (const el of stage.querySelectorAll(".wb-tbl .cell-on")) el.classList.remove("cell-on");
    if (!M.cell) return;
    D.el(M.cell.id)?.querySelector(`[data-r="${M.cell.r}"][data-c="${M.cell.c}"]`)?.classList.add("cell-on");
  }

  function setTable(id, set, label) {
    return D.commit([{ op: "item.update", id, set }], { label });
  }

  // Rows or columns added or taken away; the table grows or shrinks by one row's or column's size.
  function addRow(id, at = null) {
    const it = item(id);
    if (!it) return false;
    const rows = square(rowsOf(it), colsOf(it));
    if (rows.length >= TABLE_MAX.rows) { toast(`A table has at most ${TABLE_MAX.rows} rows`); return false; }
    const grid = tableGrid(it), rh = grid.wraps ? (TABLE_ROW * grid.size) / 14 : it.h / rows.length;
    const i = at ?? rows.length;
    rows.splice(i, 0, Array(colsOf(it)).fill(""));
    return setTable(id, { rows, h: Math.round(it.h + rh), fills: shiftFills(it.fills, "r", i, 1) }, "Add row");
  }
  function addCol(id, at = null) {
    const it = item(id);
    if (!it) return false;
    const cols = colsOf(it);
    if (cols >= TABLE_MAX.cols) { toast(`A table has at most ${TABLE_MAX.cols} columns`); return false; }
    const cw = it.w / cols;
    const i = at ?? cols;
    const rows = square(rowsOf(it), cols).map((r) => { const n = r.slice(); n.splice(i, 0, ""); return n; });
    const heat = (it.heat || []).map((c) => (c >= i ? c + 1 : c));
    return setTable(id, { rows, w: Math.round(it.w + cw), ...widths(it, (list) => list.splice(i, 0, cw)), fills: shiftFills(it.fills, "c", i, 1), heat: heat.length ? heat : null }, "Add column");
  }
  function delRow(id, i) {
    const it = item(id);
    if (!it) return;
    const rows = square(rowsOf(it), colsOf(it));
    if (i >= rows.length) return;
    if (rows.length < 2) { toast("A table keeps one row at least"); return; }
    const rh = tableGrid(it).rows[i];
    rows.splice(i, 1);
    M.cell = null;
    setTable(id, { rows, h: Math.round(it.h - rh), fills: shiftFills(it.fills, "r", i, -1) }, "Delete row");
  }
  function delCol(id, i) {
    const it = item(id);
    if (!it) return;
    const cols = colsOf(it);
    if (i >= cols) return;
    if (cols < 2) { toast("A table keeps one column at least"); return; }
    const cw = tableGrid(it).cols[i];
    const rows = square(rowsOf(it), cols).map((r) => r.filter((_, c) => c !== i));
    const heat = (it.heat || []).filter((c) => c !== i).map((c) => (c > i ? c - 1 : c));
    M.cell = null;
    setTable(id, { rows, w: Math.round(it.w - cw), ...widths(it, (list) => list.splice(i, 1)), fills: shiftFills(it.fills, "c", i, -1), heat: heat.length ? heat : null }, "Delete column");
  }
  // The column widths after a column added or taken away, in a table that has its own.
  function widths(it, change) {
    const grid = tableGrid(it);
    if (!grid.wraps) return {};
    const cols = grid.cols.map((w) => Math.max(1, Math.round(w)));
    change(cols);
    return { cols };
  }
  // The fills of the cells after a row or column added (d 1) or taken away (d -1) at i.
  function shiftFills(fills, axis, i, d) {
    if (!fills) return null;
    const out = {};
    for (const [k, v] of Object.entries(fills)) {
      let [r, c] = k.split(",").map(Number);
      const n = axis === "r" ? r : c;
      if (d < 0 && n === i) continue;
      if (n >= i + (d < 0 ? 1 : 0)) { if (axis === "r") r += d; else c += d; }
      out[`${r},${c}`] = v;
    }
    return Object.keys(out).length ? out : null;
  }

  // A new table: three columns, three rows, "Column" across the top; the first cell opens for typing.
  function addTable(at = null) {
    if (D.readOnly) { toast("Read-only. Duplicate to edit."); return; }
    const view = at || { x: (stage.clientWidth / 2 - S.tx) / S.z, y: (stage.clientHeight / 2 - S.ty) / S.z };
    const cols = 3, rows = [Array(cols).fill("Column"), Array(cols).fill(""), Array(cols).fill("")];
    const w = cols * TABLE_COL, h = rows.length * TABLE_ROW;
    const id = newId();
    const it = { kind: "table", page: S.pageId, x: Math.round(view.x - w / 2), y: Math.round(view.y - h / 2), w, h, rows };
    if (!D.commit([{ op: "item.add", id, item: it }], { label: "New table" })) return;
    setSel([id]);
    editCell(id, 0, 0, true);
  }

  // Typing in a cell, in place: ↵ goes down, Tab right (a new row after the last cell), Esc leaves it as it was.
  function editCell(id, r, c, selectAll = false) {
    finishCell();
    const it = item(id);
    if (!it || it.locked || D.readOnly) return false;
    const td = D.el(id)?.querySelector(`[data-r="${r}"][data-c="${c}"]`);
    if (!td) return false;
    M.cell = { id, r, c };
    D.setEditing(id);
    E.barKey = null;
    const before = rowsOf(it)[r]?.[c] ?? "";
    td.contentEditable = "plaintext-only";
    td.spellcheck = true;
    if (hasRefs(before)) { td.replaceChildren(); fillRich(td, before, D.pageInfo); }
    X.aboveKeyboard?.(td, td, () => M.edit?.td === td);
    // "@" mentions, links or cards a page here too (wb-refs.js); its keys come first.
    const at = atMenu(td, { pages: () => pagesForAt(S.shown.pages, S.pageId), onCard: (pid) => { finishCell(); X.addPageCard?.(id, pid); } });
    td.addEventListener("keydown", (ev) => { if (at.keydown(ev)) ev.stopPropagation(); });
    M.edit = { id, r, c, td, from: typed(td), at, was: JSON.parse(JSON.stringify(it)) };
    renderOverlay();
    td.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(td);
    if (!selectAll) range.collapse(false);
    const s = getSelection();
    s.removeAllRanges();
    s.addRange(range);
    td.addEventListener("keydown", (ev) => {
      ev.stopPropagation();
      if (composing(ev)) return;
      if (ev.key === "Escape") { ev.preventDefault(); finishCell(true, false); return; }
      if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); move(0, 1); return; }
      if (ev.key === "Tab") { ev.preventDefault(); move(ev.shiftKey ? -1 : 1, 0, true); }
    });
    td.addEventListener("blur", () => { if (M.edit?.td === td) finishCell(); });
    td.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    return true;
  }
  function move(dc, dr, wrap = false) {
    const ed = M.edit;
    if (!ed) return;
    const { id } = ed;
    let { r, c } = ed;
    finishCell(false);
    const it = item(id);
    if (!it) return;
    const rows = rowsOf(it).length, cols = colsOf(it);
    if (wrap) {
      c += dc;
      if (c >= cols) { c = 0; r++; }
      if (c < 0) { c = cols - 1; r--; }
    } else r += dr;
    if (r < 0) return;
    if (r >= rows) { if (!addRow(id)) return; }
    requestAnimationFrame(() => editCell(id, r, Math.max(0, c), true));
  }
  const typed = (td) => readRich(td).replace(/\n+$/, "").replace(/\n/g, " ").slice(0, TABLE_MAX.cell);
  // The words typed in a cell, as ops. Rows or columns added or taken away meanwhile: the cell is looked up by the row
  // or the column it was in. A table that was deleted comes back with the words.
  function cellOps(ed, text) {
    if (text === ed.from) return [];
    const it = S.data.items[ed.id], old = square(rowsOf(ed.was), colsOf(ed.was));
    if (!it) { old[ed.r][ed.c] = text; return X.backWith(ed.id, ed.was, { rows: old }); }
    const rows = square(rowsOf(it), colsOf(it));
    const find = (now, was, i) => {
      if (now.length === was.length) return i;
      const line = JSON.stringify(was[i]);
      return now.map((x, k) => (JSON.stringify(x) === line ? k : -1)).filter((k) => k >= 0).sort((a, b) => Math.abs(a - i) - Math.abs(b - i))[0] ?? -1;
    };
    const across = (t) => t[0].map((_, c) => t.map((r) => r[c]));
    const r = find(rows, old, ed.r), c = find(across(rows), across(old), ed.c);
    return rows[r]?.[c] === undefined ? [] : [{ op: "table.cells", id: ed.id, cells: { [`${r},${c}`]: text } }];
  }
  // keep: false leaves the cell as it was.
  function finishCell(focusStage = true, keep = true) {
    const ed = M.edit;
    if (!ed) return;
    M.edit = null;
    ed.at?.close();
    const text = keep ? typed(ed.td) : ed.from;
    ed.td.removeAttribute("contenteditable");
    D.setEditing(null);
    const d = S.els.get(ed.id);
    if (d) d.key = null;
    const ops = cellOps(ed, text);
    if (ops.length) D.commit(ops, { label: "Edit cell" }); else D.render();
    if (!ops.length && text !== ed.from) toast("That cell was deleted while you typed", { error: true });
    if (focusStage) stage.focus({ preventScroll: true });
    renderOverlay();
    markCell();
  }

  // + at the right edge (a column) and the bottom edge (a row) of a selected table.
  function overlay(id, p, w, h) {
    const it = item(id);
    if (it?.kind !== "table" || D.readOnly || it.locked) return;
    const plus = (cls, label, x, y, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "wb-tplus " + cls;
      b.setAttribute("aria-label", label);
      b.dataset.tip = label;
      b.innerHTML = icon("plus", 13);
      b.style.left = x + "px";
      b.style.top = y + "px";
      b.addEventListener("pointerdown", (e) => e.stopPropagation());
      b.addEventListener("click", (e) => { e.stopPropagation(); fn(); });
      X.marks.append(b);
    };
    // Clear of the dots that start a connector (in the middle of each side).
    const rh = Math.min(h / rowsOf(it).length, h / 2), cw = Math.min(w / colsOf(it), w / 2);
    plus("col", "Add a column", p.x + w + 16, p.y + rh / 2, () => addCol(id));
    plus("row", "Add a row", p.x + cw / 2, p.y + h + 16, () => addRow(id));
    markCell();
  }

  // ---------- the bar: lists and links for words; header, heat map, fills, rows and columns for a table

  const B = (b, inner, label, extra = "") => `<button type="button" class="icon-btn" data-b="${b}" aria-label="${esc(label)}" data-tip="${esc(label)}"${extra}>${inner}</button>`;

  function barParts(one) {
    if (one.kind === "table") {
      const cell = pickedIn([...E.sel][0]), cellFill = cell ? one.fills?.[`${cell.r},${cell.c}`] : null;
      return [
        B("theader", icon("bold", 16), "Header row", ` aria-pressed="${one.header !== false}"`),
        B("theat", icon("heat", 16), "Heat map", ' aria-haspopup="menu"'),
        B("tfill", `<span class="swatch${cellFill ? "" : " none"}" style="background:${esc(cellFill ? fillOf(cellFill) : "transparent")}"></span>`, cell ? "Cell fill" : "Cell fill: click a cell first", ' aria-haspopup="menu"' + (cell ? "" : ' aria-disabled="true"')),
        B("trows", icon("sheet", 16), "Rows and columns", ' aria-haspopup="menu"'),
      ];
    }
    if (["sticky", "shape", "text"].includes(one.kind)) {
      return [
        B("list", icon(one.list === "number" ? "numbered" : "bullets", 16), "List", ` aria-haspopup="menu" aria-pressed="${!!one.list}"`),
        B("link", icon("link", 16), one.link ? "Link: " + one.link : "Link", ` aria-haspopup="dialog" aria-pressed="${!!one.link}"`),
      ];
    }
    return [];
  }

  function barAction(what, anchor, id, it) {
    switch (what) {
      case "list":
        pop(anchor, (el) => {
          el.classList.add("list");
          for (const [name, v, ic] of [["Bulleted list", "bullet", "bullets"], ["Numbered list", "number", "numbered"], ["No list", null, "x"]]) {
            el.append(popItem(`${icon(ic, 15)}${name}`, (it.list || null) === v, () => X.setAll({ list: v }, "List", ["sticky", "shape", "text"])));
          }
        });
        return true;
      case "link":
        pop(anchor, (el) => {
          el.classList.add("link-pop");
          el.innerHTML = `<input type="url" placeholder="https://" aria-label="Link" value="${esc(it.link || "")}" spellcheck="false">
            <button type="button" class="text-btn" data-l="save">${it.link ? "Save" : "Add"}</button>
            ${it.link ? `<button type="button" class="icon-btn" data-l="open" aria-label="Open the link" data-tip="Open">${icon("open", 15)}</button><button type="button" class="icon-btn" data-l="remove" aria-label="Remove the link" data-tip="Remove">${icon("trash", 15)}</button>` : ""}`;
          const input = el.querySelector("input");
          const save = () => {
            const typed = input.value.trim(), v = webHref(typedHref(typed));
            if (typed && !v) { toast("That isn't a web address. Paste the whole link.", { error: true }); return; }
            X.setAll({ link: v || null }, v ? "Link" : "Remove link", ["sticky", "shape", "text"]);
            closePop();
          };
          input.addEventListener("keydown", (e) => { e.stopPropagation(); if (composing(e)) return; if (e.key === "Enter") { e.preventDefault(); save(); } if (e.key === "Escape") closePop(); });
          el.addEventListener("click", (e) => {
            const l = e.target.closest("[data-l]")?.dataset.l;
            if (l === "save") save();
            if (l === "open") safeHref(it.link) && window.open(it.link, "_blank", "noopener");
            if (l === "remove") { X.setAll({ link: null }, "Remove link", ["sticky", "shape", "text"]); closePop(); }
          });
          setTimeout(() => input.focus(), 0);
        });
        return true;
      case "theader": setTable(id, { header: it.header === false ? null : false }, "Header row"); return true;
      case "theat": {
        const rows = rowsOf(it), head = it.header !== false;
        pop(anchor, (el) => {
          el.classList.add("list");
          for (let c = 0; c < colsOf(it); c++) {
            const name = (head ? rows[0][c] : "") || `Column ${c + 1}`;
            const on = (it.heat || []).includes(c);
            el.append(popItem(esc(name), on, () => {
              const cur = item(id).heat || [];
              const next = on ? cur.filter((x) => x !== c) : [...cur, c].sort((a, b) => a - b);
              setTable(id, { heat: next.length ? next : null }, "Heat map");
            }));
          }
        });
        return true;
      }
      case "tfill": {
        const cell = pickedIn(id);
        if (!cell) return true;
        const key = `${cell.r},${cell.c}`;
        swatchPop(anchor, [["None", ""], ...FILL_NAMES.map((f) => [cap(f), f])], it.fills?.[key] || "", (v) => {
          if (!pickedIn(id)) return;
          const fills = { ...(item(id).fills || {}) };
          if (v) fills[key] = v; else delete fills[key];
          setTable(id, { fills: Object.keys(fills).length ? fills : null }, "Cell fill");
        }, (v) => (v ? fillOf(v) : "transparent"));
        return true;
      }
      case "trows": {
        const c = pickedIn(id);
        openMenu(anchor, [
          { label: "Add row", icon: "plus", onSelect: () => addRow(id, c ? c.r + 1 : null) },
          { label: "Add column", icon: "plus", onSelect: () => addCol(id, c ? c.c + 1 : null) },
          "-",
          { label: "Delete row", icon: "trash", disabled: !c, onSelect: () => delRow(id, c.r) },
          { label: "Delete column", icon: "trash", disabled: !c, onSelect: () => delCol(id, c.c) },
        ]);
        return true;
      }
    }
    return false;
  }

  // ---------- videos

  async function addVideos(files, at = null) {
    const vids = [...files].filter((f) => /^video\//.test(f.type));
    if (!vids.length) return false;
    if (D.readOnly) { toast("Read-only. Duplicate to edit."); return true; }
    const view = { x: (stage.clientWidth / 2 - S.tx) / S.z, y: (stage.clientHeight / 2 - S.ty) / S.z };
    const c = at || view, page = S.pageId;      // where it was dropped, also when another page shows by the time it is in
    const ops = [], ids = [];
    let x = c.x;
    const busy = toast("Adding the video…", { ms: 120000 });
    for (const f of vids) {
      if (!VIDEO_TYPES[f.type]) { toast(`${f.name}: use an MP4, WebM or MOV file`, { error: true }); continue; }
      let src, poster = null, size = { w: 640, h: 360 };
      try { src = await D.upload(f, VIDEO_TYPES[f.type]); } catch (e) { toast(e.message, { error: true }); continue; }
      try {
        const shot = await firstFrame(f);
        size = { w: shot.w, h: shot.h };
        if (shot.blob) poster = await D.upload(new File([shot.blob], "poster.jpg", { type: "image/jpeg" }));
      } catch { /* no poster: the video shows its own first frame */ }
      const scale = Math.min(1, 480 / Math.max(size.w, size.h));
      const w = Math.round(size.w * scale), h = Math.round(size.h * scale);
      const id = newId();
      ops.push({ op: "item.add", id, item: { kind: "video", page, x: Math.round(x - (vids.length === 1 ? w / 2 : 0)), y: Math.round(c.y - h / 2), w, h, src, ...(poster ? { poster } : {}) } });
      ids.push(id);
      x += w + 24;
    }
    busy.remove();
    if (ops.length && D.commit(ops, { label: "Video" })) setSel(ids);
    return true;
  }

  // The video's size and a picture of its first moments, for the poster.
  function firstFrame(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const v = document.createElement("video");
      v.muted = true;
      v.playsInline = true;
      v.preload = "auto";
      const done = (out, err) => { URL.revokeObjectURL(url); if (err) reject(err); else resolve(out); };
      const t = setTimeout(() => done(null, new Error("the video did not load")), 15000);
      v.addEventListener("loadedmetadata", () => { v.currentTime = Math.min(0.5, (v.duration || 1) / 4); }, { once: true });
      v.addEventListener("seeked", () => {
        clearTimeout(t);
        const w = v.videoWidth || 640, h = v.videoHeight || 360;
        try {
          const cv = document.createElement("canvas");
          const k = Math.min(1, 960 / Math.max(w, h));
          cv.width = Math.round(w * k);
          cv.height = Math.round(h * k);
          cv.getContext("2d").drawImage(v, 0, 0, cv.width, cv.height);
          cv.toBlob((blob) => done({ w, h, blob }), "image/jpeg", 0.82);
        } catch { done({ w, h, blob: null }); }
      }, { once: true });
      v.addEventListener("error", () => { clearTimeout(t); done(null, new Error("not a video this browser plays")); }, { once: true });
      v.src = url;
    });
  }

  const videoInput = document.createElement("input");
  videoInput.type = "file";
  videoInput.accept = "video/mp4,video/webm,video/quicktime,video/ogg";
  videoInput.multiple = true;
  videoInput.hidden = true;
  document.body.append(videoInput);
  videoInput.addEventListener("change", () => { addVideos(videoInput.files); videoInput.value = ""; });

  // Media ▸ Picture, Video, Table.
  function media(anchor, pickImage) {
    openMenu(anchor, [
      { label: "Picture", icon: "image", onSelect: pickImage },
      { label: "Video", icon: "video", onSelect: () => videoInput.click() },
      { label: "Table", icon: "sheet", onSelect: () => addTable() },
    ]);
  }

  return {
    cellAt, editCell, finishCell, typedOps: () => (M.edit ? cellOps(M.edit, typed(M.edit.td)) : []), overlay, barParts, barAction, addVideos, addTable, media,
    get editing() { return !!M.edit; },
    deselect() { M.cell = null; },
  };
}
