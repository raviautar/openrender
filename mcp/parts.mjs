// The parts of an artifact as an agent names them (a board by its file, its name or its title; a page, a tab or a sheet by
// its id or its name; a slide by its id, its file or its number), found the same way by every tool. A name that isn't there
// is refused with the ones that are.

import { nearest } from "./args.mjs";

const lower = (v) => String(v).trim().toLowerCase();
export const listed = (xs, n = 20) => (xs.length ? xs.slice(0, n).join(", ") + (xs.length > n ? ` and ${xs.length - n} more` : "") : "none");

// "p1 (Flow)"; a board by its name, as its file only adds the ending.
const said = ([a, ...more]) => (more.length && a === `${more[0]}.dc.html` ? said(more) : more.length ? `${a} (${more.join(", ")})` : a);

// One of all. names(x): what it goes by, the surest first. fail(message) throws.
export function pick(want, all, what, fail, names = (x) => [x.id, x.name]) {
  const w = lower(want), exact = all.find((x) => names(x)[0] === want);
  if (exact) return exact;
  const most = Math.max(0, ...all.map((x) => names(x).length));
  for (let k = 0; k < most; k++) {
    const same = all.filter((x) => names(x)[k] != null && lower(names(x)[k]) === w);
    if (same.length === 1) return same[0];
    if (same.length) return fail(`there are ${same.length} ${what}s called ${JSON.stringify(want)}; give the id: ${listed(same.map((x) => names(x)[0]))}`);
  }
  const near = nearest(want, all.flatMap((x) => names(x).filter(Boolean).map(String)));
  return fail(`no ${what} ${JSON.stringify(want)}${near ? `; did you mean ${near}?` : "."} There ${all.length === 1 ? "is" : "are"} ${listed(all.map((x) => said(names(x).filter(Boolean))))}.`);
}

// A design's board, by its file: c is the canvas.
export const boardIn = (c, want, fail) => pick(want, Object.entries(c.boards).map(([file, b]) => ({ file, title: b.title })), "board", fail,
  (b) => { const name = b.file.replace(/\.dc\.html$/i, ""); return [b.file, name, b.title === name ? null : b.title]; }).file;
export const pageIn = (pages, want, fail) => pick(want, pages, "page", fail).id;
export const slideIn = (slides, want, fail) => {
  const s = /^\d+$/.test(String(want)) && !slides.some((x) => x.id === String(want)) ? slides[Number(want) - 1] : null;
  return s || pick(want, slides, "slide", fail, (x) => [x.id, x.file]);
};
