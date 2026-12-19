// OpenRender motion: the canvas an animation is drawn on, with what it loads: pictures, videos, fonts and its own code.
// It runs inside the sandboxed frame (motion-frame.js) and in the file that plays by itself (motion-player.js), nowhere
// else: an SVG's markup and a code element's text are untrusted, and here they have no origin and no network.
//
//   const stage = createStage({canvas, data, onLoaded, ask})
//     data: {motion, vars: {name: value}, fonts: [{name, weight?, style?, file}], files: {src: Blob | data: address}}
//     ask(src): a file it needs and doesn't have; give(src, file) brings it, null says there is none
//   stage.set({motion?, vars?, fonts?})   stage.size(k)   canvas pixels to one frame pixel
//   stage.draw(t, {playing?, skip?})      draws it now with what is there -> the boxes
//   stage.exact(t, {...})                 waits for every picture and the right frame of every video first
//   stage.picture(t, {w, h, captions?})   -> a canvas of its own with that frame
//   stage.problems()                      {id: what went wrong}

import { layoutOf, momentAt, spanOf, resolve, THEME_DEFAULT, isNum } from "./motion-time.js";
import { drawFrame } from "./motion-draw.js";

const GENERIC = /^(system-ui|sans-serif|serif|monospace|ui-monospace|ui-sans-serif|ui-serif|ui-rounded|cursive|fantasy)$/;
const after = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);

// The same numbers every time, from a name.
export function seeded(name) {
  let h = 2166136261;
  for (const ch of String(name)) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// An element's code as a function of the frame's time. What tells the time or differs from run to run isn't there. The code
// is in a block of its own, so it may call a variable of its own top, self or w, with const, let or var.
const HIDDEN = ["Date", "performance", "requestAnimationFrame", "setTimeout", "setInterval", "queueMicrotask", "crypto", "fetch", "document", "window", "self", "globalThis", "parent", "top", "frames", "postMessage", "localStorage", "Worker", "Image", "Function"];
export function compileCode(code) {
  const fn = new Function("ctx", "t", "p", "w", "h", "random", "color", "params", "Math", ...HIDDEN, `"use strict";\n{\n${code}\n}`);
  return (ctx, o, math) => fn(ctx, o.t, o.p, o.w, o.h, o.random, o.color, o.params, math);
}
// What is wrong with how it is written, or null. It is read, never run: the server asks this too.
export function codeFault(code) { try { compileCode(code); return null; } catch (e) { return `${e.name}: ${e.message}`; } }

export function createStage({ canvas, data = {}, onLoaded = () => {}, ask = () => {}, make = () => document.createElement("canvas") }) {
  const S = { m: data.motion || null, vars: {}, L: null, k: 1, files: new Map(), pics: new Map(), videos: new Map(), codes: new Map(), problems: new Map(), asked: new Set(), colours: new Map(), fonts: new Map(), waiting: new Set(), boxes: [] };
  const ctx = canvas.getContext("2d");
  const urlOf = (f) => (typeof f === "string" ? f : URL.createObjectURL(f));
  const pend = (p) => { S.waiting.add(p); p.finally(() => { S.waiting.delete(p); onLoaded(); }); return p; };

  function set({ motion, vars, fonts } = {}) {
    if (motion) { S.m = motion; S.L = layoutOf(motion); S.problems.clear(); }
    if (vars) { S.given = vars; }
    S.vars = { ...THEME_DEFAULT, mono: "ui-monospace, Menlo, monospace", ...(S.given || {}), ...(S.m?.theme || {}) };
    for (const [k, v] of Object.entries(S.vars)) if (/var\(/.test(v)) S.vars[k] = resolve(v, S.vars);
    S.colours.clear();
    for (const f of [...(fonts || []), ...(S.m?.fonts || []).map((x) => ({ ...x, style: x.italic ? "italic" : "normal", file: S.files.get(x.src), src: x.src }))]) loadFont(f);
    if (S.m) for (const [src, want] of wanted()) if (!S.files.has(src)) need(src, want);
  }
  // Every file the animation names.
  function* wanted() {
    for (const list of [S.m.under, ...S.m.scenes.map((s) => s.elements), S.m.over]) for (const e of list || []) if (e.src) yield [e.src, e.type];
    for (const f of S.m.fonts || []) yield [f.src, "font"];
  }
  function need(src) { if (!S.asked.has(src)) { S.asked.add(src); ask(src); } }
  function give(src, file) {
    S.files.set(src, file);
    for (const [k, v] of S.pics) if (v.src === src) S.pics.delete(k);
    for (const [k, v] of S.videos) if (v.src === src) { v.el.removeAttribute("src"); S.videos.delete(k); }
    for (const f of S.m?.fonts || []) if (f.src === src && file) loadFont({ ...f, style: f.italic ? "italic" : "normal", file }, true);
    onLoaded();
  }
  function loadFont(f, again = false) {
    const key = `${f.name}|${f.weight || ""}|${f.style || ""}`;
    if (!f.file || (S.fonts.has(key) && !again)) return;
    S.fonts.set(key, true);
    const made = async () => { const face = new FontFace(f.name, typeof f.file === "string" ? `url("${f.file}")` : await f.file.arrayBuffer(), { ...(f.weight ? { weight: String(f.weight) } : {}), ...(f.style ? { style: f.style } : {}) }); document.fonts.add(await face.load()); };
    pend(made().then(() => { S.problems.delete(`font ${f.name}`); }, () => { S.problems.set(`font ${f.name}`, "this font couldn't be read"); }));
  }

  const picture = (key, src, open) => {
    let p = S.pics.get(key);
    if (!p) {
      const img = new Image();
      p = { src, img, ok: false, w: 1, h: 1 };
      S.pics.set(key, p);
      pend(new Promise((r) => { img.onload = () => { p.ok = true; p.w = img.naturalWidth || 300; p.h = img.naturalHeight || 300; r(); }; img.onerror = () => { p.bad = true; r(); }; img.src = open(); }));
    }
    return p.ok ? { img: p.img, w: p.w, h: p.h } : null;
  };
  // An SVG as a picture: its scripts never run, and nothing in it is fetched.
  function svgOf(e) {
    let s = resolve(e.svg, S.vars).replace(/^[\s\S]*?(?=<svg[\s>])/i, "");
    const open = /^<svg\b[^>]*>/i.exec(s)?.[0] || "<svg>", box = /viewBox\s*=\s*["']\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.e]+)[\s,]+([\d.e]+)/i.exec(open), side = (n) => Number(new RegExp(`\\s${n}\\s*=\\s*["']\\s*([\\d.]+)(?:px)?\\s*["']`, "i").exec(open)?.[1]) || 0;
    const w = box ? Number(box[1]) : side("width") || 300, h = box ? Number(box[2]) : side("height") || 300;
    let tag = open.replace(/\s(?:width|height)\s*=\s*(?:"[^"]*"|'[^']*')/gi, "").replace(/^<svg/i, `<svg width="${w}" height="${h}"`);
    if (!/\sxmlns\s*=/i.test(tag)) tag = tag.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
    if (!box) tag = tag.replace(/^<svg/i, `<svg viewBox="0 0 ${w} ${h}"`);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent((tag + s.slice(open.length)).toWellFormed?.() ?? tag + s.slice(open.length))}`;
  }
  function videoOf(e) {
    let v = S.videos.get(e.id);
    if (v && v.src !== e.src) { v.el.pause(); S.videos.delete(e.id); v = null; }
    if (!v) {
      const el = document.createElement("video");
      el.muted = true; el.playsInline = true; el.preload = "auto"; el.loop = false;
      el.autoplay = true;                           // an iPhone loads nothing of a video that isn't asked to play; it stands still again at once
      v = { src: e.src, el, ok: false };
      S.videos.set(e.id, v);
      pend(new Promise((r) => { el.onloadeddata = () => { el.autoplay = false; el.pause(); v.ok = true; r(); }; el.onerror = () => { S.problems.set(e.id, "this browser can't play that video"); r(); }; setTimeout(r, 15000); el.src = urlOf(S.files.get(e.src)); }));
    }
    return v;
  }
  const timeIn = (v, sec, e) => { const d = v.el.duration; return e.repeat && isNum(d) && d > 0 ? (((e.start ?? 0) + Math.max(0, sec - (e.start ?? 0))) % d) : Math.min(sec, isNum(d) ? Math.max(0, d - 0.03) : sec); };

  const pool = [];
  function resFor(k, w, h) {
    return {
      colour(c) { let v = S.colours.get(c); if (v === undefined) { v = resolve(c, S.vars); if (S.colours.size > 2000) S.colours.clear(); S.colours.set(c, v); } return v; },
      font(name) { const v = S.vars[name] && /^(heading|body|mono)$/.test(name) ? S.vars[name] : resolve(name, S.vars); return (/,/.test(v) ? v : GENERIC.test(v) ? v : `"${v.replace(/["\\]/g, "")}"`) + ", system-ui, sans-serif"; },
      image(e) {
        if (e.type === "svg") { const key = `svg|${e.id}|${e.svg.length}|${resolve(e.svg, S.vars)}`; for (const x of S.pics.keys()) if (x !== key && x.startsWith(`svg|${e.id}|`)) S.pics.delete(x); return picture(key, null, () => urlOf(svgOf(e))); }
        const f = S.files.get(e.src);
        if (f === undefined) need(e.src);
        return f ? picture(`img|${e.src}`, e.src, () => urlOf(f)) : null;
      },
      video(e, sec) {
        if (S.files.get(e.src) === undefined) need(e.src);
        if (!S.files.get(e.src)) return null;
        const v = videoOf(e);
        v.want = timeIn(v, sec, e);
        v.seen = true;
        return v.ok ? { img: v.el, w: v.el.videoWidth || 16, h: v.el.videoHeight || 9 } : null;
      },
      code(e, s, t, p, cw, ch) {
        let c = S.codes.get(e.id);
        if (!c || c.code !== e.code) { c = { code: e.code, canvas: make(), fn: null }; try { c.fn = compileCode(e.code); } catch (err) { S.problems.set(e.id, `${err.name}: ${err.message}`); } S.codes.set(e.id, c); }
        if (!c.fn || !(cw > 0 && ch > 0)) return null;
        const W = Math.max(1, Math.round(cw * k)), H = Math.max(1, Math.round(ch * k));
        if (c.canvas.width !== W || c.canvas.height !== H) { c.canvas.width = W; c.canvas.height = H; }
        const x = c.canvas.getContext("2d"), random = seeded(e.id), math = Object.create(Math, { random: { value: random } });
        x.reset?.();
        x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.clearRect(0, 0, W, H); x.setTransform(W / cw, 0, 0, H / ch, 0, 0);
        x.save();
        try { c.fn(x, { t, p, w: cw, h: ch, random, color: (n) => this.colour(/^[a-z][\w-]*$/i.test(n) && Object.hasOwn(S.vars, n) ? `var(--${n})` : n), params: s.params || {} }, math); S.problems.delete(e.id); } catch (err) { S.problems.set(e.id, `${err?.name || "Error"}: ${String(err?.message ?? err).slice(0, 300)}`); }
        x.restore();
        return c.canvas;
      },
      layer() {
        const c = pool.find((x) => !x.used && x.canvas.width === w && x.canvas.height === h) || (() => { const cv = make(); cv.width = w; cv.height = h; const n = cv.getContext("2d"); pool.push(n); if (pool.length > 12) { const i = pool.findIndex((x) => !x.used && x !== n); if (i >= 0) pool.splice(i, 1); } return n; })();
        c.used = true;
        c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = "source-over"; if ("filter" in c) c.filter = "none"; c.clearRect(0, 0, w, h);
        return c;
      },
      free(c) { c.used = false; },
    };
  }
  function size(k) { S.k = k; const [W, H] = S.m.size, w = Math.max(2, Math.round(W * k)), h = Math.max(2, Math.round(H * k)); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } }
  function paint(to, k, t, o) { return drawFrame(to, S.m, t, { k, ky: to.canvas.height / S.m.size[1], res: resFor(k, to.canvas.width, to.canvas.height), layout: S.L, ...o }); }

  function draw(t, { playing = false, skip = null, captions = true } = {}) {
    if (!S.m) return [];
    for (const v of S.videos.values()) v.seen = false;
    S.boxes = paint(ctx, S.k, t, { skip, captions });
    for (const v of S.videos.values()) {
      if (!v.ok) continue;
      if (!v.seen || !playing) { if (!v.el.paused) v.el.pause(); if (v.seen && Math.abs(v.el.currentTime - v.want) > 0.02) v.el.currentTime = v.want; }
      else if (v.el.paused) { v.el.currentTime = v.want; v.el.play().catch(() => {}); }
      else if (Math.abs(v.el.currentTime - v.want) > 0.25) v.el.currentTime = v.want;
    }
    return S.boxes;
  }
  const settled = async () => { for (let i = 0; i < 50 && S.waiting.size; i++) await after(Promise.all([...S.waiting]), 20000); };
  // One at a time: two frames share each video, and one asked for while another waits would turn it to its own time.
  let line = Promise.resolve();
  const inTurn = (fn) => { const p = line.then(fn); line = p.catch(() => {}); return p; };
  // Draws once to see what is needed, then again with all of it there.
  async function exactOn(to, k, t, o) {
    await settled();
    for (const v of S.videos.values()) v.seen = false;
    let boxes = paint(to, k, t, o);
    const videos = () => [...S.videos.values()].filter((v) => v.seen);
    if (S.waiting.size) { await settled(); boxes = paint(to, k, t, o); }
    if (videos().length) {
      await Promise.all(videos().map(async (v) => {
        v.el.pause();
        const want = v.want + 0.5 / 60;
        if (Math.abs(v.el.currentTime - want) < 0.001) return;
        await after(new Promise((r) => { v.el.onseeked = r; v.el.currentTime = want; }), 4000);
        v.el.onseeked = null;
      }));
      boxes = paint(to, k, t, o);
    }
    return boxes;
  }
  const exact = async (t, o = {}) => inTurn(async () => (S.boxes = await exactOn(ctx, S.k, t, { captions: true, ...o })));
  const aside = make();
  const picture1 = (t, { w, h = null, captions = true } = {}) => inTurn(async () => {
    const [W, H] = S.m.size, cw = Math.max(2, Math.round(w)), ch = Math.max(2, Math.round(h ?? (cw * H) / W));
    if (aside.width !== cw || aside.height !== ch) { aside.width = cw; aside.height = ch; }
    await exactOn(aside.getContext("2d"), cw / W, t, { captions });
    return aside;
  });

  for (const [src, f] of Object.entries(data.files || {})) S.files.set(src, f);
  set({ vars: data.vars, fonts: data.fonts, motion: data.motion });
  return { set, size, give, draw, exact, picture: picture1, settled, problems: () => Object.fromEntries(S.problems), get motion() { return S.m; }, get layout() { return S.L; }, get boxes() { return S.boxes; }, spanOf, momentAt };
}
