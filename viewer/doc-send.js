// A doc's diagrams and charts drawn in this page, to send along with an export or a Turn into where the server has no
// browser to draw them (the hosted site; lib/doc-sent.mjs takes them). Drawn as for paper: light, whatever the page shows.
//
//   picturesFor(markdowns, {as: "svg" | "png"}) -> {pictures, missed}
//       svg: each diagram once, {code, svg, w, h}. png (Word): each diagram and chart, {text, png, w, h}.
//       missed: how many wouldn't draw or no longer fit in one request
//   tabTexts(base, tab)  a doc's tabs as they are saved, or one of them; base: /api/artifacts/<id>/doc
//   fetchExport(base, format, tab) -> the server's answer, with the pictures sent along where it asks for them

import { parseDoc } from "./doc-md.js";
import { needsDrawing } from "./needs-drawing.js";
import { isArt, readArt, chartPicture, svgUrl, paperOf } from "./doc-art.js";

const MOST = 60;                    // blocks, as lib/doc-sent.mjs takes
// Of all of them: a request to the hosted site and its answer hold 4.5 MB each, and an HTML file writes an SVG longer.
const ROOM = { png: 3 * 1024 * 1024, svg: 1.5 * 1024 * 1024 };
const SIDE = 6000;                  // pixels: what a canvas takes on every phone

const bytes = (v) => new TextEncoder().encode(JSON.stringify(v)).length;
async function png({ svg, w, h }) {
  const img = new Image();
  img.src = svgUrl(svg);
  await img.decode();
  const c = document.createElement("canvas"), k = Math.min(2, Math.max(1, 1400 / w), SIDE / Math.max(w, h));
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/png").split(",")[1];
}

// The colours of this doc's design system on paper (viewer/artifact.js docSystem keeps them on its style element), else ours.
export function paperNow() {
  let look = null;
  try { look = JSON.parse(document.getElementById("oa-doc-system")?.dataset.paper || "null"); } catch {}
  return paperOf(look);
}

export async function picturesFor(markdowns, { as = "svg", draw = async (code) => (await import("./doc-art-view.js")).drawLight(code), paint = png } = {}) {
  const arts = markdowns.flatMap((m) => parseDoc(m)).filter((b) => isArt(b) && (as === "png" || b.type === "diagram")), seen = new Set(), pictures = [];
  let room = ROOM[as], missed = 0;
  for (const b of arts) {
    const a = readArt(b), key = as === "png" ? b.text : a.code;
    if (b.type === "diagram" && !a.code.trim()) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const p = b.type === "chart" ? chartPicture(a, { w: Math.round((640 * (a.width || 100)) / 100), font: "Arial, Helvetica, sans-serif", theme: paperNow() }) : await draw(a.code);
      if (!p?.svg) { if (b.type === "diagram") missed++; continue; }      // a chart without numbers goes out as its table
      const one = as === "png" ? { text: b.text, png: await paint(p), w: p.w, h: p.h } : { code: a.code, svg: p.svg, w: p.w, h: p.h };
      const size = bytes(one);
      if (size > room || pictures.length >= MOST) { missed++; continue; }
      room -= size;
      pictures.push(one);
    } catch { missed++; }
  }
  return { pictures, missed };
}

async function json(url) {
  const r = await fetch(url), j = await r.json().catch(() => null);
  if (!r.ok || !j) throw new Error(j?.error || r.statusText);
  return j;
}
export async function tabTexts(base, tab = null) {
  const ids = tab ? [tab] : (await json(base)).tabs.map((t) => t.id);
  return Promise.all(ids.map((t) => json(`${base}/tabs/${encodeURIComponent(t)}`).then((r) => r.markdown)));
}

const AS = { docx: "png", html: "svg" };
// paper: "a4" or "letter", for Word and PDF.
export async function fetchExport(base, format, tab = null, { paper = null } = {}) {
  let url = `${base}/export?format=${format}${tab ? `&tab=${encodeURIComponent(tab)}` : ""}${paper && (format === "docx" || format === "pdf") ? `&paper=${paper}` : ""}`;
  if (AS[format]) {
    let pictures = [];
    // Pictures that can't be had are no reason for no file: the server says which diagrams went out as code. here: all of
    // them are drawn, so the hosted site doesn't ask its function with a browser (site/next.config.ts).
    try {
      if (needsDrawing(await json("/api/info"))) {
        const got = await picturesFor(await tabTexts(base, tab), { as: AS[format] });
        pictures = got.pictures;
        if (!got.missed) url += "&here=1";
      }
    } catch (e) { console.error(e); }
    if (pictures.length) return fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pictures }) });
  }
  return fetch(url);
}
// What to say about an export whose header lists what isn't in it (design-files.js leftOut), or null.
export const undrawnWords = (left) => (left.length ? `${left.length === 1 ? "One diagram" : `${left.length} diagrams`} couldn't be drawn, so the file has ${left.length === 1 ? "its" : "their"} code` : null);
