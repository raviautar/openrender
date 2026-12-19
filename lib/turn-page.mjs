// A dashboard's page as a doc or slides (lib/turn-into.mjs). A dashboard is a program, so what it says is read off the
// page once its data is in: the server's own browser opens it, and viewer/dash-take.js in its frame answers with the
// words, figures, tables and drawings it shows, as plain data.
//
//   openPageTake({browser, origin, hold}) -> {take(id, {params, w}) -> {parts, left}}     waits for the browser
//   pageParts(taken, {title, to, svgFile(svg) -> src, picture(src) -> src | null}) -> {title, blocks, left}
//
// The frame's answer is a stranger's word: every block is checked and cut here, and a drawing is written anew from the
// tags and attributes allowed below.

import fs from "./files.mjs";
import os from "node:os";
import path from "node:path";
import { StoreError } from "./store.mjs";
import { capture } from "./cdp.mjs";
import { launchArgs, logBrowserFailure, sweep } from "./thumbs.mjs";

export function openPageTake({ browser, origin, hold = async () => [] }) {
  const BASE = path.join(os.tmpdir(), "openrender-export");
  let running = 0;
  async function take(id, { params = {}, w = 900 } = {}) {
    if (!browser) throw new StoreError(501, "reading a dashboard's page needs Chrome or Chromium on this computer");
    if (running >= 2) throw new StoreError(429, "other dashboards are being read; try again in a moment");
    running++;
    const held = await hold();
    fs.mkdirSync(BASE, { recursive: true });
    const dir = fs.mkdtempSync(path.join(BASE, "t-")), profile = path.join(dir, "profile");
    try {
      const url = `${origin()}/a/${encodeURIComponent(id)}?embed=1&take=${encodeURIComponent(JSON.stringify(params || {}).slice(0, 4000))}`;
      const args = ["--headless", "--disable-gpu", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
        "--disable-background-networking", "--disable-sync", "--use-mock-keychain", "--disable-features=IsolateSandboxedIframes", `--user-data-dir=${profile}`];
      const html = String(await capture(browser, launchArgs(args, held), { url, width: w, height: 1000, budget: 12000, kind: "dom", until: "document.getElementById('oa-taken')", timeout: 60000 }));
      const m = /<script type="application\/json" id="oa-taken">([\s\S]*?)<\/script>/.exec(html);
      const got = m ? JSON.parse(m[1]) : null;
      if (!got?.page) throw Object.assign(new Error(got?.error || "the page didn't answer"), { said: "" });
      return got.page;
    } catch (e) {
      logBrowserFailure("reading a dashboard", e.said || "", e.message);
      throw e instanceof StoreError ? e : new StoreError(500, "the dashboard could not be read; try again");
    } finally {
      running--;
      sweep([profile]).then(() => fs.rm(dir, { recursive: true, force: true }, () => {}));
    }
  }
  return { take };
}

// ---------- drawings

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const TAGS = new Set(["svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan", "textPath", "title", "desc", "defs", "linearGradient", "radialGradient", "stop", "clipPath", "mask", "pattern", "marker", "symbol", "use"]);
const ATTRS = new Set(["x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "width", "height", "d", "points", "dx", "dy", "rotate", "transform", "viewBox", "preserveAspectRatio", "overflow", "offset", "gradientUnits", "gradientTransform", "clipPathUnits", "maskUnits", "patternUnits", "patternTransform", "clip-path", "mask", "id", "href", "markerWidth", "markerHeight", "refX", "refY", "orient", "marker-end", "marker-start", "textLength", "pathLength",
  "fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "fill-opacity", "stroke-opacity", "opacity", "font-size", "font-weight", "font-style", "font-family", "text-anchor", "dominant-baseline", "letter-spacing", "stop-color", "stop-opacity", "fill-rule", "mix-blend-mode"]);
const FONT = "Public Sans, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif";

// own: before every id, as two drawings on one slide may use the same ones.
export function svgOf(b, own, legend = null) {
  let n = 0;
  const go = (x) => {
    if (typeof x === "string") return esc(x);
    if (!x || typeof x !== "object" || !TAGS.has(x.t) || ++n > 25000) return "";
    let a = "";
    for (const [k, v0] of Object.entries(x.a || {})) {
      if (!ATTRS.has(k)) continue;
      let v = String(v0).slice(0, 200000);
      if (k === "id") v = own + v;
      else if (k === "href") { if (!/^#/.test(v)) continue; v = `#${own}${v.slice(1)}`; }
      else if (/url\(/i.test(v)) { const m = /^url\(\s*["']?[^"')#]*#([^"')]+)["']?\s*\)/.exec(v); if (!m) continue; v = `url(#${own}${m[1]})`; }
      a += ` ${k}="${esc(v)}"`;
    }
    return `<${x.t}${a}>${(x.k || []).map(go).join("")}</${x.t}>`;
  };
  const w = Math.max(1, Math.min(8000, Number(b.w) || 600)), h = Math.max(1, Math.min(8000, Number(b.h) || 300));
  // the colours' names over the drawing, as they stood on the page
  let keys = "", top = 0;
  if (legend?.length) {
    let x = 0, y = 12;
    for (const it of legend) {
      const text = String(it.text).slice(0, 60), wide = 20 + text.length * 6.7 + 16;
      if (x && x + wide > w) { x = 0; y += 20; }
      keys += `<rect x="${x}" y="${y - 10}" width="11" height="11" rx="3" fill="${esc(/^(rgba?\([\d., %/]+\)|#[0-9a-f]{3,8})$/i.test(it.color) ? it.color : "#8a96b0")}"></rect><text x="${x + 17}" y="${y}" font-size="12.5" fill="#5b6886">${esc(text)}</text>`;
      x += wide;
    }
    top = y + 14;
  }
  const a = b.tree?.a || {};
  const inner = go({ ...b.tree, t: "svg", a: { ...a, x: "0", y: String(top), overflow: "visible", width: String(w), height: String(h), viewBox: a.viewBox || `0 0 ${w} ${h}` } });
  const alt = String(b.alt || "").slice(0, 300);
  return { w, h: h + top, alt, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 0 ${w + 18} ${h + top}" width="${w + 18}" height="${h + top}" font-family="${FONT}">${keys}${inner}</svg>` };
}

// ---------- the page's blocks as a doc's, or a deck's

const txt = (inl) => (inl || []).map((r) => r.text).join("").replace(/\s+/g, " ").trim();
const clean = (inl) => (Array.isArray(inl) ? inl : []).slice(0, 400).map((r) => ({
  text: String(r?.text ?? "").slice(0, 20000), ...(r?.b ? { b: true } : {}), ...(r?.i ? { i: true } : {}), ...(r?.code ? { code: true } : {}), ...(/^https?:\/\//i.test(r?.link || "") ? { link: String(r.link).slice(0, 2000) } : {}),
})).filter((r) => r.text);

export function pageParts(page, { title, to, svgFile, picture }) {
  const left = (Array.isArray(page.left) ? page.left : []).slice(0, 40).map((t) => String(t).slice(0, 200)), out = [];
  const MOST = to === "slides" ? 24 : 300;
  let nth = 0;

  const turned = (blocks) => {
    const got = [];
    const push = (b) => got.push({ indent: 0, ...b });
    const bs = (Array.isArray(blocks) ? blocks : []).slice(0, 4000);
    // A legend belongs to the drawing after it, or else to the one before.
    const used = new Set();
    bs.forEach((b, i) => {
      if (b?.type !== "legend" || !Array.isArray(b.items)) return;
      let j = [i + 1, i + 2, i + 3].find((k, x) => bs[k]?.type === "drawing" && !bs.slice(i + 1, k).some((y) => /^h[1-3]$/.test(y?.type)));
      if (j == null) j = [i - 1, i - 2].find((k) => bs[k]?.type === "drawing" && !bs[k].keys);
      if (j == null) return;
      bs[j] = { ...bs[j], keys: b.items.filter(Boolean).slice(0, 24) };
      used.add(i);
    });
    let near = "", pickers = [];
    const flush = () => { if (pickers.length) { push({ type: "p", inl: [{ text: pickers.join(", "), i: true }] }); pickers = []; } };
    bs.forEach((b, i) => {
      if (!b || typeof b !== "object" || used.has(i)) return;
      if (b.type === "shown") {
        const [name, v] = String(b.text).split("\u0001");
        if (v && !/^all\b/i.test(v)) pickers.push(name && !v.toLowerCase().includes(name.toLowerCase()) ? `${name}: ${v}` : v);
        return;
      }
      flush();
      if (/^h[1-3]$/.test(b.type)) { const inl = clean(b.inl); if (txt(inl)) { near = txt(inl); push({ type: b.type, inl }); } return; }
      if (["p", "bullet", "number", "quote"].includes(b.type)) { const inl = clean(b.inl); if (txt(inl)) push({ type: b.type, inl }); return; }
      if (b.type === "divider") { push({ type: "divider" }); return; }
      if (b.type === "code") { push({ type: "code", lang: "", text: String(b.text || "").slice(0, 100000) }); return; }
      if (b.type === "figures") {
        const items = (Array.isArray(b.items) ? b.items : []).filter(Boolean).slice(0, 24).map((x) => ({ value: String(x.value || "").slice(0, 60), label: String(x.label || "").slice(0, 120), sub: String(x.sub || "").slice(0, 300) })).filter((x) => x.value);
        if (!items.length) return;
        if (to === "slides") push({ type: "figures", items });
        else for (const x of items) push({ type: "bullet", inl: [{ text: x.label ? `${x.label.replace(/:$/, "")}: ` : "" }, { text: x.value, b: true }, { text: x.sub ? ` (${x.sub.replace(/\.$/, "")})` : "" }].filter((r) => r.text) });
        return;
      }
      if (b.type === "legend") {
        const items = (Array.isArray(b.items) ? b.items : []).filter(Boolean).slice(0, 24);
        push({ type: "p", inl: [{ text: items.map((x) => String(x.text)).join(" · ") }] });
        return;
      }
      if (b.type === "drawing") { drawing(b); return; }
      if (b.type === "image") {
        const src = picture(String(b.src || ""));
        if (src) push({ type: "image", src, alt: String(b.alt || near).slice(0, 300) }); else left.push(`a picture${b.alt ? ` (${String(b.alt).slice(0, 80)})` : ""}`);
        return;
      }
      if (b.type === "table") {
        let rows = (Array.isArray(b.rows) ? b.rows : []).map((r) => (Array.isArray(r) ? r : []).slice(0, 40).map((c) => clean(c)));
        if (!rows.length) return;
        const all = rows.length - 1;
        rows = rows.slice(0, MOST + 1);
        push({ type: "table", rows, ...(Array.isArray(b.right) && b.right.some(Boolean) ? { aligns: rows[0].map((_, j) => (b.right[j] ? "right" : null)) } : {}) });
        if (all > MOST) { push({ type: "p", inl: [{ text: `The first ${MOST} of ${all.toLocaleString("en-US")} rows.`, i: true }] }); left.push(`${(all - MOST).toLocaleString("en-US")} more rows${near ? ` of “${near.slice(0, 80)}”` : ""}`); }
      }
    });
    flush();
    function drawing(b) {
      const d = svgOf(b, `d${++nth}-`, b.keys);
      const alt = d.alt || near || "Chart";
      push(to === "slides" ? { type: "svg", svg: d.svg, w: d.w, h: d.h, alt } : { type: "image", src: svgFile(d.svg), alt });
    }
    return got;
  };

  const parts = (page.parts || []).slice(0, 40).map((p) => ({ title: p.title ? String(p.title).slice(0, 120) : null, blocks: turned(p.blocks) }));
  const tabs = parts.filter((p) => p.title);
  const heads = parts.filter((p) => !p.title).flatMap((p) => p.blocks);
  const lone = heads.findIndex((b) => /^h[12]$/.test(b.type));
  let name = title;
  // the page's own title, when it is one and not a part's
  if (lone === 0 && (tabs.length || heads.filter((b) => b.type === heads[0].type).length === 1)) { name = txt(heads[0].inl); out.push({ ...heads[0], type: "h1" }, ...heads.slice(1)); }
  else out.push({ type: "h1", indent: 0, inl: [{ text: title }] }, ...heads.map((b) => (b.type === "h1" ? { ...b, type: "h2" } : b)));
  // Tabs: a heading each, what is in them a level down. A tab's own first heading that says the same is left out.
  for (const p of tabs) {
    const same = (b) => { const a = txt(b.inl).toLowerCase(), t = p.title.toLowerCase(); return a && (t.includes(a) || a.includes(t)); };
    const first = p.blocks[0], alone = /^h[12]$/.test(first?.type || "") && p.blocks.filter((b) => b.type === first.type).length === 1;
    const own = alone || (/^h[1-3]$/.test(first?.type || "") && same(first));
    out.push({ type: "h2", indent: 0, inl: [{ text: own && !same(first) ? `${p.title}: ${txt(first.inl)}` : p.title }] });
    const bs = own ? p.blocks.slice(1) : p.blocks;
    out.push(...bs.map((b) => (/^h[12]$/.test(b.type) ? { ...b, type: "h3" } : b)));
  }
  // A doc has its own title over the text: one that says the same again is left out.
  if (to === "doc" && name.trim().toLowerCase() === title.replace(/ \([a-z]+\)$/, "").trim().toLowerCase()) out.shift();
  return { title: name, blocks: out, left: [...new Set(left)] };
}
