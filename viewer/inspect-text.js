// OpenRender: two rows of the menus for words, in a design and on a slide (inspect.js), loaded after the page's first look.

import { icon } from "./ui.js";

// The sizes the text bar's − and + go through: up to a poster's, where Heading 1 is small print.
const SIZES = [8, 10, 12, 13, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 80, 96, 112, 128, 144, 160, 192, 224, 256, 320, 400, 480, 600];

// Smaller, the size itself, bigger: the menu stays open for the next press, and a run of them is one Undo.
export function sizeRow(row, size, { commit, closePop, merge }) {
  row.innerHTML = `<button type="button" class="icon-btn" data-d="-1" aria-label="Smaller">${icon("minus", 16)}</button><input type="text" inputmode="numeric" aria-label="Text size in pixels" value="${size}"><button type="button" class="icon-btn" data-d="1" aria-label="Bigger">${icon("plus", 16)}</button>`;
  const input = row.querySelector("input");
  const set = (v) => {
    if (!(v >= 1)) { input.value = size; return; }
    size = Math.min(2000, Math.round(v * 10) / 10); input.value = size;
    commit({ style: { "font-size": size + "px" } }, "Text size", { merge });
  };
  for (const b of row.querySelectorAll("button")) b.addEventListener("click", () => set((Number(b.dataset.d) > 0 ? SIZES.find((s) => s > size) : SIZES.findLast((s) => s < size)) || size));
  input.addEventListener("click", () => { if (input.selectionStart === input.selectionEnd) input.select(); });
  input.addEventListener("change", () => set(parseFloat(input.value)));
  input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); set(parseFloat(input.value)); } if (e.key === "Escape") closePop(); });
}

// On a line of a list the size, colour and alignment menus start with "All 4 lines": it picks every line (Shift-click
// has no thumb) and opens the same menu again, so a change goes to all of them. A list's own lines (li), or the bullets
// that stand under each other.

const key = (p) => p.join(".");
const isLine = (n) => n.tag === "li" || n.display === "list-item";

// ask: of inspect.js: {I, model(file), more, popItem, placePop, again(button)}
export async function allLines({ I, model, more, popItem, placePop, again }, what) {
  const el = I.pop?.el, file = I.file, me = key(I.run), m = await model(file).catch(() => null);
  const all = (I.run.length > 1 ? m?.byRun.get(key(I.run.slice(0, -1)))?.kids : m?.nodes) || [];
  let a = all.findIndex((n) => key(n.run) === me), b = a;
  if (a < 0) return;
  while (a > 0 && isLine(all[a - 1])) a--;
  while (b < all.length - 1 && isLine(all[b + 1])) b++;
  const others = all.slice(a, b + 1).filter((n) => n.src && key(n.run) !== me);
  if (!others.length || !el || I.pop?.el !== el) return;
  const row = popItem(`All ${others.length + 1} lines`, false, async () => {
    await more.pickAlso(file, others.map((n) => n.src));
    const btn = I.bar?.querySelector(`[data-b="${what}"]`);
    if (btn && I.also?.length) again(btn);
  });
  row.classList.add("all-lines");
  el.prepend(row);
  placePop();
}
