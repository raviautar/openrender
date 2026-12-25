// OpenRender: where everything on a slide or an artboard sits, for the PowerPoint export (lib/slides-export.mjs,
// lib/design-pptx.mjs, written by lib/pptx.mjs). The board shim (dc-shim.js) loads this only for ?measure.
//
//   __OPENRENDER_MEASURE()        -> {w, h, bg, items, layers, rtl?}
//     items, back to front, in the page's pixels:
//       {kind: "text", paras: [{runs}], align, rtl?, lineHeight, size, bullet, pad, valign}
//       {kind: "shape", geom, fill, grad?, line, radius, shadow?}   geom "poly": points, in shares of its box; "line": dash?,
//                                                   and lineW and ends ("start", "end", "both") when it has arrowheads
//       {kind: "pic", src, radius, fit, alt?}       a picture file PowerPoint reads
//       {kind: "pic", shot: n}                      anything PowerPoint can't draw itself, as it looks: a drawing, a canvas, a
//                                                   video, a form field, a blurred or masked box, words with a gradient in
//                                                   them. The server takes it from a picture of the page with only layer n on it
//       {kind: "table", rows}
//       {kind: "chart", chart, alt, fontPx}         a chart of ours PowerPoint has (data-oa-chart): it goes with its numbers
//     a text that is a column of paragraphs (a list) has column: true, and each paragraph its own bullet, start,
//     indent (from the box's left), before (room above it), align, lineHeight, size and style; a run in capitals by
//     its style keeps its words and has caps: true.
//     chartsAsPictures: the names of charts that go as pictures, as no PowerPoint chart of their kind is made.
//     every one has x, y, w, h, and opacity and rotate when it has them; own, the same number on a box and the words in it;
//     href on a thing, or on a run of words, inside a link.
//   __OPENRENDER_MEASURE(layer)   shows only the things of that layer, on nothing, for that picture.
//
// Two things are in one layer only when they don't overlap, so each can be cut out of it alone.
(function () {
  "use strict";
  var SKIP = { HELMET: 1, SCRIPT: 1, STYLE: 1, LINK: 1, META: 1, TEMPLATE: 1, NOSCRIPT: 1, TITLE: 1, BASE: 1, HEAD: 1 };
  var REPLACED = { IMG: 1, SVG: 1, CANVAS: 1, VIDEO: 1, IFRAME: 1, INPUT: 1, TEXTAREA: 1, SELECT: 1, OBJECT: 1, EMBED: 1, PROGRESS: 1, METER: 1, AUDIO: 1, TABLE: 1 };
  var FIELDS = { INPUT: 1, TEXTAREA: 1, SELECT: 1, OBJECT: 1, EMBED: 1, PROGRESS: 1, METER: 1, AUDIO: 1, CANVAS: 1, IFRAME: 1, SVG: 1 };
  function px(v) { return parseFloat(v) || 0; }
  function css(el, pseudo) { return getComputedStyle(el, pseudo || null); }
  function seen(c) { return c && c !== "transparent" && !/^rgba\(.*,\s*0\)$/.test(c) ? c : null; }
  function kids(el) { var out = []; for (var c = el.firstElementChild; c; c = c.nextElementSibling) if (!SKIP[c.tagName.toUpperCase()]) out.push(c); return out; }
  function box(r) { return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }; }
  function rectOf(el) {
    var r = el.getBoundingClientRect();
    if (!r.width && !r.height && css(el).display === "contents") {
      var u = null;
      kids(el).forEach(function (k) { var q = rectOf(k); if (q.w || q.h) u = u ? join(u, q) : q; });
      if (u) return u;
    }
    return box(r);
  }
  function join(a, b) { var x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x: x, y: y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; }
  function meet(a, b) { var x = Math.max(a.x, b.x), y = Math.max(a.y, b.y); return { x: x, y: y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) }; }
  function cut(a, b) { return a.w - b.w > 1 || a.h - b.h > 1; }

  // ---------- words

  function fontOf(cs) { return (cs.fontFamily || "").split(",")[0].replace(/["']/g, "").trim(); }
  function cased(cs, t) {
    if (cs.textTransform === "uppercase") return t.toUpperCase();
    if (cs.textTransform === "lowercase") return t.toLowerCase();
    if (cs.textTransform === "capitalize") return t.replace(/(^|[\s\-(])(\S)/g, function (m, a, b) { return a + b.toUpperCase(); });
    return t;
  }
  function decoOf(el) {
    // A line under or through words is drawn by the element that has it, and shows under its children's words too.
    var u = false, s = false;
    for (var a = el; a && a !== document.documentElement; a = a.parentElement) {
      var cs = css(a), d = cs.textDecorationLine || "";
      u = u || /underline/.test(d); s = s || /line-through/.test(d);
      if (!/^inline$|^contents$/.test(cs.display)) break;
    }
    return { u: u, s: s };
  }
  function runStyle(el, text) {
    var cs = css(el), d = decoOf(el);
    // Capitals that come from the style go as PowerPoint's own (caps), so the words stay as they were written.
    var caps = cs.textTransform === "uppercase";
    // the colour of the inline element it is in (tinted above), and words raised or lowered (sup, sub, or set at a
    // line's top in a smaller size)
    var mark = null, base = 0;
    for (var a = el; a && a.nodeType === 1; a = a.parentElement) { var acs = css(a); if (acs.display !== "inline") break; if (!mark && tinted(acs)) mark = acs.backgroundColor;
      if (!base) { var va = acs.verticalAlign, up = a.parentElement && px(acs.fontSize) < px(css(a.parentElement).fontSize) * 0.85; base = va === "super" || up && /^(top|text-top)$/.test(va) ? 30 : va === "sub" || up && /^(bottom|text-bottom)$/.test(va) ? -25 : 0; } }
    return { text: caps ? text : cased(cs, text), ...(caps ? { caps: true } : {}), ...(mark ? { mark: mark } : {}), ...(base ? { base: base } : {}), font: fontOf(cs), family: cs.fontFamily, size: px(cs.fontSize), bold: (parseInt(cs.fontWeight, 10) || 400) >= 600, italic: cs.fontStyle === "italic",
      ...hrefOf(el), underline: d.u, strike: d.s, color: cs.webkitTextFillColor || cs.color, spacing: cs.letterSpacing === "normal" ? 0 : px(cs.letterSpacing) };
  }
  function hrefOf(el) { var a = el.closest("a[href]"), h = a && a.getAttribute("href"); return h && /^(https?:|mailto:|tel:|#slide-)/i.test(h) ? { href: h } : {}; }
  // The room an inline element keeps beside its words (margin, padding and border, left and right).
  function sideRoom(cs) { return { l: px(cs.marginLeft) + px(cs.paddingLeft) + px(cs.borderLeftWidth), r: px(cs.marginRight) + px(cs.paddingRight) + px(cs.borderRightWidth) }; }
  // Room of half a letter or more beside an inline element (links in a row spaced with margins): it is a box of its
  // own where it stands, as one run its words would run into the next ("MenuVisitOrder").
  function apart(cs) { var g = sideRoom(cs), f = px(cs.fontSize) || 16; return g.l >= f / 2 || g.r >= f / 2; }
  // Inline words on a colour of their own and nothing else drawn (code, a highlighter mark): they stay in their line,
  // the colour as PowerPoint's highlight.
  function tinted(cs) { return cs.display === "inline" && !!seen(cs.backgroundColor) && cs.backgroundImage === "none" && cs.position === "static" && !px(cs.borderTopWidth) && !px(cs.borderBottomWidth) && !px(cs.borderLeftWidth) && !px(cs.borderRightWidth) && (cs.boxShadow === "none" || !cs.boxShadow) && !apart(cs); }
  // Inside a line: only words and breaks, nothing with a box of its own to draw.
  function inlineOnly(el) {
    for (var c = el.firstElementChild; c; c = c.nextElementSibling) {
      if (c.tagName === "BR" || SKIP[c.tagName.toUpperCase()]) continue;
      if (REPLACED[c.tagName.toUpperCase()]) return false;
      var cs = css(c);
      if (cs.display === "none") continue;
      if (cs.display !== "inline" && cs.display !== "contents") return false;
      if (tinted(cs)) { if (!inlineOnly(c)) return false; continue; }
      if (cs.position !== "static" || seen(cs.backgroundColor) || cs.backgroundImage !== "none" || px(cs.borderTopWidth) || px(cs.borderBottomWidth) || apart(cs)) return false;
      if (!inlineOnly(c)) return false;
    }
    return true;
  }
  function pre(cs) { return /pre|break-spaces/.test(cs.whiteSpace); }
  function paragraphs(nodes, el) {
    var paras = [{ runs: [] }], last = function () { return paras[paras.length - 1]; };
    var put = function (node) {
      if (node.nodeType === 3) {
        var p = node.parentElement, keep = pre(css(p)), lines = keep ? node.nodeValue.replace(/\r/g, "").split("\n") : [node.nodeValue.replace(/[ \t\r\n\f]+/g, " ")];
        lines.forEach(function (t, i) {
          if (i) paras.push({ runs: [], pre: true });
          if (keep) last().pre = true;
          var before = last().runs[last().runs.length - 1];
          if (!keep && (!before || / $/.test(before.text))) t = t.replace(/^ /, "");     // one space between words, none at a line's start
          if (t) last().runs.push(runStyle(p, t));
        });
      } else if (node.nodeType === 1 && !SKIP[node.tagName.toUpperCase()]) {
        if (node.tagName === "BR") paras.push({ runs: [] });
        else { var cs = css(node); if (cs.display !== "none" && cs.visibility !== "hidden") {
          // a few pixels kept beside an inline element: a space there, as the eye reads it
          var g = node === el ? { l: 0, r: 0 } : sideRoom(cs), gap = function () { var b = last().runs[last().runs.length - 1]; if (b && !/ $/.test(b.text)) b.text += " "; };
          if (g.l >= 2) gap();
          for (var c = node.firstChild; c; c = c.nextSibling) put(c);
          if (g.r >= 2) gap();
        } }
      }
    };
    nodes.forEach(put);
    paras.forEach(function (p) {
      var r = p.runs[p.runs.length - 1];
      if (r && !p.pre) r.text = r.text.replace(/ $/, "");
      p.runs = p.runs.filter(function (x) { return x.text; });
      delete p.pre;
    });
    while (paras.length > 1 && !last().runs.length) paras.pop();
    var ecs = css(el), rtl = ecs.direction === "rtl", a = ecs.textAlign;
    if (a === "start" || a === "-webkit-auto" || a === "auto" || a === "-webkit-match-parent") a = rtl ? "right" : "left";
    else if (a === "end") a = rtl ? "left" : "right";
    else a = a.replace("-webkit-", "");
    var lh = ecs.lineHeight === "normal" ? 1.2 : px(ecs.lineHeight) / (px(ecs.fontSize) || 16);
    var out = { paras: paras, align: a, lineHeight: Math.round(lh * 100) / 100, size: px(ecs.fontSize) };
    if (rtl) out.rtl = true;
    return out;
  }

  // ---------- boxes

  function pseudoPaints(el) {
    return ["::before", "::after"].some(function (p) {
      var cs = css(el, p);
      if (!cs || !cs.content || cs.content === "none" || cs.content === "normal" || cs.display === "none" || parseFloat(cs.opacity) === 0) return false;
      return !/^(""|'')$/.test(cs.content) || !!seen(cs.backgroundColor) || cs.backgroundImage !== "none" || px(cs.borderTopWidth) > 0 || px(cs.borderLeftWidth) > 0 || cs.boxShadow !== "none";
    });
  }
  // "linear-gradient(135deg, rgb(1, 2, 3) 0%, rgba(4, 5, 6, 0.5) 100%)" as {angle, stops}; null for any other background.
  function gradient(v) {
    var m = /^linear-gradient\((.*)\)$/.exec(v);
    if (!m || /\)\s*,\s*(linear|radial|conic|repeating|url)/.test(v)) return null;
    var parts = m[1].split(/,(?![^(]*\))/).map(function (x) { return x.trim(); });
    var dir = { "to top": 0, "to right": 90, "to bottom": 180, "to left": 270, "to top right": 45, "to right top": 45, "to bottom right": 135, "to right bottom": 135, "to bottom left": 225, "to left bottom": 225, "to top left": 315, "to left top": 315 };
    var angle = 180;
    if (/deg$/.test(parts[0])) angle = px(parts.shift());
    else if (parts[0] in dir) angle = dir[parts.shift()];
    else if (/^to |turn$|rad$/.test(parts[0])) return null;
    var stops = [];
    for (var i = 0; i < parts.length; i++) {
      var s = /^(rgba?\([^)]*\)|#[0-9a-f]+)(?:\s+(-?[\d.]+)%)?$/i.exec(parts[i]);
      if (!s) return null;
      stops.push({ color: s[1], at: s[2] == null ? null : Math.max(0, Math.min(100, Number(s[2]))) });
    }
    if (stops.length < 2) return null;
    if (stops[0].at == null) stops[0].at = 0;
    if (stops[stops.length - 1].at == null) stops[stops.length - 1].at = 100;
    for (i = 1; i < stops.length - 1; i++) if (stops[i].at == null) {
      var j = i;
      while (stops[j].at == null) j++;
      var step = (stops[j].at - stops[i - 1].at) / (j - i + 1);
      for (var k = i; k < j; k++) stops[k].at = stops[i - 1].at + step * (k - i + 1);
    }
    return { angle: ((angle % 360) + 360) % 360, stops: stops };
  }
  function shadows(v) {
    if (!v || v === "none") return [];
    return v.split(/,(?![^(]*\))/).map(function (s) {
      var c = /rgba?\([^)]*\)|#[0-9a-f]+/i.exec(s), n = s.replace(/rgba?\([^)]*\)/, "").match(/-?[\d.]+px/g) || [];
      return { color: c ? c[0] : "rgb(0, 0, 0)", dx: px(n[0]), dy: px(n[1]), blur: px(n[2]), spread: px(n[3]), inset: /inset/.test(s) };
    }).filter(function (s) { return seen(s.color); });
  }
  // How an element's own box goes over: {none}, {shape fields}, {sides} (a line per side), or {shot}.
  function boxOf(el, cs, r) {
    var fill = seen(cs.backgroundColor), img = cs.backgroundImage, grad = img !== "none" ? gradient(img) : null, kind = el.getAttribute("data-oa-shape");
    var side = ["Top", "Right", "Bottom", "Left"].map(function (s) { var st = cs["border" + s + "Style"], w = st === "none" || st === "hidden" ? 0 : px(cs["border" + s + "Width"]), c = cs["border" + s + "Color"]; return { w: seen(c) ? w : 0, color: c, dash: st }; });
    var same = side.every(function (s) { return s.w === side[0].w && (!s.w || (s.color === side[0].color && s.dash === side[0].dash)); });
    var any = side.some(function (s) { return s.w > 0; });
    var rad = [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius].map(function (v) { return /%/.test(v) ? Math.min(r.w, r.h) * px(v) / 100 : px(v); });
    var round = rad.some(function (v) { return v > 0; }), even = rad.every(function (v) { return Math.abs(v - rad[0]) < 0.5; });
    var sh = shadows(cs.boxShadow);
    var ring = sh.filter(function (s) { return !s.inset && !s.dx && !s.dy && !s.blur && s.spread > 0; })[0];     // a ring drawn as a shadow: a border
    var soft = sh.filter(function (s) { return s !== ring && !s.inset; }).sort(function (a, b) { return b.blur - a.blur; })[0];
    if (!fill && img === "none" && !any && !sh.length && !kind && !pseudoPaints(el)) return { none: true };
    if ((img !== "none" && !grad) || (grad && (cs.backgroundClip !== "border-box" && cs.backgroundClip !== "padding-box" || cs.backgroundSize !== "auto" && cs.backgroundSize !== "auto auto")) || sh.some(function (s) { return s.inset; })
      || (round && !even) || (round && !same) || side.some(function (s) { return s.w && /double|groove|ridge|inset|outset/.test(s.dash); })
      || (cs.backdropFilter && cs.backdropFilter !== "none") || (soft && !fill && !grad) || pseudoPaints(el)) {
      var m = { l: 0, t: 0, r: 0, b: 0 };
      sh.forEach(function (s) { if (s.inset) return; var e = s.blur * 1.5 + s.spread; m.l = Math.max(m.l, e - s.dx); m.r = Math.max(m.r, e + s.dx); m.t = Math.max(m.t, e - s.dy); m.b = Math.max(m.b, e + s.dy); });
      return { shot: true, room: m };
    }
    var out = { kind: "shape", geom: kind === "rounded" ? "roundRect" : kind || (rad[0] >= Math.min(r.w, r.h) / 2 - 0.5 && rad[0] > 0 && Math.abs(r.w - r.h) < 1 ? "ellipse" : round ? "roundRect" : "rect"), fill: fill, line: null, radius: rad[0] };
    if (rad[0] > 0 && /%/.test(cs.borderTopLeftRadius) && px(cs.borderTopLeftRadius) >= 50) out.geom = kind === "rounded" ? "roundRect" : kind || "ellipse";
    if (grad) out.grad = grad;
    if (soft) out.shadow = { color: soft.color, dx: soft.dx, dy: soft.dy, blur: soft.blur };
    if (ring && !any) out.line = { w: ring.spread, color: ring.color, dash: "solid", outside: true };
    if (any && same) out.line = { w: side[0].w, color: side[0].color, dash: side[0].dash };
    if (any && !same) out.sides = side;
    return out;
  }

  // The chart an <svg> of ours draws (data-oa-chart, viewer/sheet-chart.js), when PowerPoint has the kind: its numbers.
  var CHARTS = { bar: 1, column: 1, stacked: 1, line: 1, area: 1, pie: 1, donut: 1, radar: 1, scatter: 1 };
  function chartOf(el) {
    var raw = el.getAttribute("data-oa-chart"), c;
    if (!raw || raw.length > 200000) return null;
    try { c = JSON.parse(raw); } catch (e) { return null; }
    if (!c || !CHARTS[c.type] || !Array.isArray(c.labels) || !Array.isArray(c.series) || !c.series.length) return null;
    if (!c.series.every(function (s) { return s && Array.isArray(s.values) && s.values.every(function (v) { return v == null || typeof v === "number" && isFinite(v); }); })) return null;
    // (a line over bars that are each other's shares: not made as a PowerPoint chart)
    if (c.stacked === "percent" && c.series.some(function (s) { return s.line && !s.hidden; })) return null;
    // A chart that follows the deck (deck: its colours from the deck's accent, chart-draw.js deckColours): those colours,
    // so PowerPoint draws it as the slide does.
    if (c.deck && !(Array.isArray(c.colours) && c.colours.length)) {
      var acc = String(getComputedStyle(document.documentElement).getPropertyValue("--accent") || "").trim().toLowerCase();
      if (/^#[0-9a-f]{6}$/.test(acc)) c.colours = [acc].concat(CHART_PALETTE.slice(1).filter(function (x) { return x !== acc; }));
    }
    // Colours by a design system's name (var(--tide, #0f7173), chart-system.js): as they are now.
    if (Array.isArray(c.colours)) c.colours = c.colours.map(function (x) {
      var m = /^var\(\s*--((?:[\w-]|\\.)+)\s*(?:,\s*([^)]*))?\)$/.exec(String(x));
      if (!m) return x;
      var ink = document.createElement("canvas").getContext("2d"), now = String(getComputedStyle(document.documentElement).getPropertyValue("--" + m[1].replace(/\\/g, "")) || "").trim();
      ink.fillStyle = "#010203"; ink.fillStyle = now || m[2] || "#010203";
      return /^#[0-9a-f]{6}$/i.test(ink.fillStyle) ? ink.fillStyle : m[2] || x;
    });
    return c;
  }
  // chart-draw.js PALETTE (test/slides-habits.test.mjs checks they are the same)
  var CHART_PALETTE = ["#3d6df2", "#f08c3a", "#1fa67a", "#9b5de5", "#e5484d", "#14a3b8", "#c99a12", "#7c8aa5",
    "#5a9bd0", "#a5520e", "#7ba428", "#d16ba5", "#8f2438", "#0b6e68", "#8a6a4a", "#5b4a9c"];

  // Words, or a whole element, that PowerPoint would not show as they are here.
  function odd(cs) {
    return /text/.test(cs.webkitBackgroundClip || cs.backgroundClip || "") || (cs.textShadow && cs.textShadow !== "none") || px(cs.webkitTextStrokeWidth) > 0 || (cs.writingMode && cs.writingMode !== "horizontal-tb");
  }
  // A box cut to an outline of straight lines (the theme's diamond and arrows, a shape of PowerPoint's): its corners, in shares.
  function corners(el, cs) {
    var m = /^polygon\((?:(?:nonzero|evenodd),\s*)?(.*)\)$/.exec(cs.clipPath || ""), w = el.offsetWidth, h = el.offsetHeight;
    if (!m || !w || !h || (el.tagName !== "DIV" && el.tagName !== "P")) return null;
    var one = function (s, all) { var p = /(-?[\d.]+)%/.exec(s), x = /(?:^|\s|\()([+-]?)\s*(-?[\d.]+)px/.exec(s); return (p ? parseFloat(p[1]) / 100 : 0) + (x ? (x[1] === "-" ? -1 : 1) * parseFloat(x[2]) / all : 0); };
    var pts = m[1].split(/,(?![^(]*\))/).map(function (q) { var t = q.trim().match(/calc\([^)]*\)|\S+/g) || []; return t.length === 2 ? [one(t[0], w), one(t[1], h)] : null; });
    return pts.length > 2 && pts.length <= 200 && pts.every(Boolean) ? pts : null;
  }
  function strange(cs, cut) {
    if ((cs.filter && cs.filter !== "none") || (!cut && cs.clipPath && cs.clipPath !== "none") || (cs.mixBlendMode && cs.mixBlendMode !== "normal") || (cs.maskImage && cs.maskImage !== "none") || (cs.webkitMaskImage && cs.webkitMaskImage !== "none")) return true;
    return false;
  }
  // A transform: null (none, or only moved), {rotate} in degrees, or {odd} (grown, skewed, in space).
  function turn(cs) {
    var t = cs.transform;
    var extra = cs.rotate && cs.rotate !== "none" ? px(cs.rotate) : 0;
    if (cs.scale && cs.scale !== "none" && cs.scale !== "1") return { odd: true };
    if (!t || t === "none") return extra ? { rotate: extra } : null;
    var m = /^matrix\(([^)]+)\)$/.exec(t);
    if (!m) return { odd: true };
    var v = m[1].split(",").map(parseFloat), s = Math.hypot(v[0], v[1]);
    if (Math.abs(s - 1) > 0.01 || Math.abs(Math.hypot(v[2], v[3]) - 1) > 0.01 || Math.abs(v[0] * v[2] + v[1] * v[3]) > 0.01 || v[0] * v[3] - v[1] * v[2] < 0) return { odd: true };
    var a = Math.round((Math.atan2(v[1], v[0]) * 180 / Math.PI + extra) * 10) / 10;
    return a ? { rotate: a } : null;
  }

  function measure() {
    var items = [], shots = [], n = 0, asPictures = [], groups = [];
    var de = document.documentElement, W = de.clientWidth, H = de.clientHeight, page = { x: 0, y: 0, w: W, h: H };
    var order = function (el) {
      var z = 0, pos = 0;
      for (var a = el; a && a !== document.body; a = a.parentElement) { var cs = css(a); if (cs.position !== "static" || cs.zIndex !== "auto") { pos = 1; if (cs.zIndex !== "auto") z = parseInt(cs.zIndex, 10) || 0; } }
      return [z, pos];
    };
    var see = function (el) { var op = 1; for (var a = el; a && a !== de; a = a.parentElement) op *= parseFloat(css(a).opacity); return op; };
    // clip: the part of the page that shows here (what overflow: hidden leaves).
    var add = function (el, it, r, clip) {
      var vis = meet(r, clip);
      if (vis.w < 0.5 || vis.h < 0.5) { if (!(it.kind === "shape" && (r.w < 0.5 || r.h < 0.5) && r.x < clip.x + clip.w && r.y < clip.y + clip.h && r.x + r.w > clip.x && r.y + r.h > clip.y)) return null; }
      var o = order(el);
      it.x = r.x; it.y = r.y; it.w = r.w; it.h = r.h; it.z = o[0]; it.pos = o[1]; it.n = n++;
      if (it.shot === undefined) {
        var op = see(el);
        if (op < 1) it.opacity = Math.round(op * 100) / 100;
        if (it.kind === "shape" && cut(r, vis)) { it.x = vis.x; it.y = vis.y; it.w = vis.w; it.h = vis.h; }
      } else { it.x = vis.x; it.y = vis.y; it.w = vis.w; it.h = vis.h; }
      if (it.kind !== "text" && it.kind !== "table") { var l = hrefOf(el); if (l.href) it.href = l.href; }
      // a deck's master or layout shape (a logo, a band): PowerPoint out keeps it there once (lib/pptx.mjs)
      var dm = el.closest ? el.closest("[data-oa-master]") : null;
      if (dm) it.master = dm.getAttribute("data-oa-master");
      // what was grouped on the slide (data-oa-group, viewer/board-edits.js groupMany) is one group in PowerPoint too
      var dg = el.closest ? el.closest("[data-oa-group]") : null;
      if (dg) { var gi = groups.indexOf(dg); if (gi < 0) gi = groups.push(dg) - 1; it.group = gi + 1; }
      items.push(it);
      return it;
    };
    // whole: the element with all that is in it; else its own box alone.
    var shoot = function (el, whole, clip, room) {
      var r = rectOf(el);
      if (whole && el.tagName.toUpperCase() !== "IFRAME") {
        var ks = el.getElementsByTagName("*");
        if (ks.length < 400) for (var i = 0; i < ks.length; i++) { if (ks[i].ownerSVGElement) continue; var q = ks[i].getBoundingClientRect(); if (q.width && q.height) r = join(r, box(q)); }
        if (css(el).filter !== "none") room = { l: 40, t: 40, r: 40, b: 40 };
      }
      if (room) r = { x: r.x - room.l, y: r.y - room.t, w: r.w + room.l + room.r, h: r.h + room.t + room.b };
      r = { x: Math.floor(r.x), y: Math.floor(r.y), w: Math.ceil(r.x + r.w) - Math.floor(r.x), h: Math.ceil(r.y + r.h) - Math.floor(r.y) };
      var it = add(el, { kind: "pic", shot: 0, alt: el.getAttribute("aria-label") || el.getAttribute("alt") || (el.tagName.toLowerCase() === "svg" && el.querySelector("title") ? el.querySelector("title").textContent : "") || "" }, r, clip);
      if (it) shots.push({ it: it, el: el, whole: whole });
    };
    var rotated = function (el, it, t) {
      if (!t || !t.rotate || it.shot !== undefined) return it;
      // Its own size, about the same middle, then turned.
      var cx = it.x + it.w / 2, cy = it.y + it.h / 2, w = el.offsetWidth || it.w, h = el.offsetHeight || it.h;
      it.x = cx - w / 2; it.y = cy - h / 2; it.w = w; it.h = h; it.rotate = t.rotate;
      return it;
    };
    // The bullet or the number of a list's item, on the words it stands before.
    var marked = function (el, cs, it) {
      if (cs.display !== "list-item" || cs.listStyleType === "none") return;
      it.bullet = cs.listStyleType;
      if (cs.listStyleType === "decimal" && el.tagName === "LI") it.start = [].filter.call(el.parentElement.children, function (x) { return x.tagName === "LI"; }).indexOf(el) + (el.parentElement.start || 1);
      else if (cs.listStyleType === "decimal") { var num = 0; for (var e = el; e; e = e.previousElementSibling) { var ecs = css(e); if (ecs.display !== "list-item") continue; var set = /list-item (-?\d+)/.exec(ecs.counterSet || ""); if (set) { num += parseInt(set[1], 10); break; } num++; } it.start = num; }
    };
    var words = function (el, nodes, r, clip, cs, t, whole, first) {
      var p = paragraphs(nodes, el);
      if (!p.paras.some(function (q) { return q.runs.length; })) return;
      var it = { kind: "text", paras: p.paras, align: p.align, lineHeight: p.lineHeight, size: p.size, bullet: null, pad: [0, 0, 0, 0], valign: "start" };
      if (p.rtl) it.rtl = true;
      // the text style it is written in, so the deck brought back has it too
      var styled = el.closest("[class*='t-']"), style = styled && /(?:^|\s)(t-[a-z0-9]+)(?:\s|$)/.exec(styled.getAttribute("class") || "");
      if (style) it.style = style[1];
      // a heading's level, for the slide's title in PowerPoint (the outline and a screen reader read it)
      var hd = el.closest("h1, h2, h3, h4, h5, h6");
      if (hd) it.head = +hd.tagName.charAt(1);
      if (whole) {
        it.pad = ["Top", "Right", "Bottom", "Left"].map(function (s) { return px(cs["padding" + s]) + px(cs["border" + s + "Width"]); });
        marked(el, cs, it);
        if (/flex|grid/.test(cs.display)) { it.valign = /row/.test(cs.flexDirection) || /grid/.test(cs.display) ? cs.alignItems : cs.justifyContent; if (/center/.test(/row/.test(cs.flexDirection) ? cs.justifyContent : cs.alignItems)) it.align = "center"; }
        else if (cs.display === "table-cell") it.valign = cs.verticalAlign === "middle" ? "center" : cs.verticalAlign === "bottom" ? "end" : "start";
      }
      else if (first) marked(el, cs, it);
      var got = add(el, it, r, clip);
      if (got) { rotated(el, got, t); if (whole && el === owner) got.own = owns; }
    };
    var owner = null, owns = 0;
    // Paragraphs one under another in a box of no look of its own (a list, a body of text): one text box with a
    // paragraph each, its own bullet, indent, size and the room above it, as PowerPoint keeps a list. False when they
    // are not that simple. run: some of its kids only, bullets one after another (a slide's own list).
    var column = function (el, cs, clip, run) {
      if (!run && (!/^(block|flow-root|list-item)$/.test(cs.display) || cs.columnCount !== "auto" && cs.columnCount !== "1")) return false;
      if (!run) for (var n0 = el.firstChild; n0; n0 = n0.nextSibling) if (n0.nodeType === 3 && /\S/.test(n0.nodeValue)) return false;
      var ks = run || kids(el).filter(function (k) { return css(k).display !== "none"; });
      if (ks.length < 2) return false;
      var rows = [], rtl = null;
      for (var i = 0; i < ks.length; i++) {
        var k = ks[i], kc = css(k), kr = rectOf(k);
        if (!/^(block|list-item)$/.test(kc.display) || kc.position !== "static" || kc.float !== "none" || kc.visibility !== "visible" || parseFloat(kc.opacity) < 1) return false;
        if (!/\S/.test(k.textContent) || !inlineOnly(k) || REPLACED[k.tagName.toUpperCase()] || !boxOf(k, kc, kr).none || turn(kc) || strange(kc) || odd(kc) || cut(kr, meet(kr, clip))) return false;
        if (kc.direction === "rtl") return false;      // (a right-to-left list stays a box a line, as before)
        rtl = false;
        var prev = rows[rows.length - 1];
        // one under the other, wrapping at the same edge
        if (prev && (kr.y < prev.r.y + prev.r.h - 1 || Math.abs((rtl ? kr.x : kr.x + kr.w) - (rtl ? prev.r.x : prev.r.x + prev.r.w)) > 2)) return false;
        rows.push({ el: k, cs: kc, r: kr });
      }
      var x0 = Math.min.apply(null, rows.map(function (q) { return q.r.x; })), right = Math.max.apply(null, rows.map(function (q) { return q.r.x + q.r.w; }));
      var paras = [], first = null;
      rows.forEach(function (q, j) {
        var p = paragraphs([].slice.call(q.el.childNodes), q.el), m = {};
        marked(q.el, q.cs, m);
        var styled = q.el.closest("[class*='t-']"), st = styled && /(?:^|\s)(t-[a-z0-9]+)(?:\s|$)/.exec(styled.getAttribute("class") || "");
        p.paras.forEach(function (pp, n) {
          pp.align = p.align; pp.lineHeight = p.lineHeight; pp.size = p.size;
          pp.indent = rtl ? right - (q.r.x + q.r.w) : q.r.x - x0;
          if (st) pp.style = st[1];
          if (!n) { if (m.bullet) { pp.bullet = m.bullet; if (m.start != null) pp.start = m.start; } if (j) pp.before = Math.max(0, q.r.y - (rows[j - 1].r.y + rows[j - 1].r.h)); }
          paras.push(pp);
        });
        if (!first) first = { p: p, st: st };
      });
      var last = rows[rows.length - 1].r, box0 = { x: x0, y: rows[0].r.y, w: right - x0, h: last.y + last.h - rows[0].r.y }, it = { kind: "text", paras: paras, column: true, align: first.p.align, lineHeight: first.p.lineHeight, size: first.p.size, bullet: null, pad: [0, 0, 0, 0], valign: "start" };
      if (rtl) it.rtl = true;
      if (first.st) it.style = first.st[1];
      add(run ? run[0] : el, it, box0, clip);
      return true;
    };
    // c and the bulleted paragraphs right after it, up to the first that is not one (or has no words)
    var bullets = function (c) {
      var run = [];
      for (var e = c; e; e = e.nextSibling) {
        if (e.nodeType === 8 || e.nodeType === 3 && !/\S/.test(e.nodeValue)) continue;
        var ec = e.nodeType === 1 && css(e);
        if (!ec || ec.display !== "list-item" || ec.listStyleType === "none" || !/\S/.test(e.textContent)) break;
        run.push(e);
      }
      return run;
    };
    var flows = function (c) { return !!c && (c.nodeType === 3 || c.nodeType === 1 && !SKIP[c.tagName.toUpperCase()] && /^inline$/.test(css(c).display) && !(c.tagName.toUpperCase() in REPLACED) && c.tagName !== "BR" && inlineOnly(c) && !strange(css(c)) && !apart(css(c)) && (tinted(css(c)) || boxOf(c, css(c), rectOf(c)).none)); };
    var walk = function (el, clip) {
      var ecs = css(el), runs = /^(block|list-item)$/.test(ecs.display), first = true;
      for (var c = el.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3 || runs && /\S/.test(c.textContent) && flows(c)) {
          // Words beside boxes of their own (an icon, a badge, the list inside an item): placed where they are, with the
          // styled words that go on in their line.
          if (!/\S/.test(c.textContent) || ecs.visibility === "hidden") continue;
          var rg = document.createRange(), run = [c];
          while (runs && flows(c.nextSibling)) run.push(c = c.nextSibling);
          rg.setStartBefore(run[0]); rg.setEndAfter(c);
          var rr = rg.getBoundingClientRect();
          // (An item's words have the item's width, as those of an item without a list in it.)
          if (rr.width && rr.height) { var wr = box(rr), er = rectOf(el); if (first && ecs.display === "list-item" && ecs.direction !== "rtl") wr.w = Math.max(wr.w, er.x + er.w - wr.x); words(el, run, wr, clip, ecs, null, false, first); }
          first = false;
          continue;
        }
        if (c.nodeType !== 1 || SKIP[c.tagName.toUpperCase()]) continue;
        first = false;
        // bullets one under another in a box with more in it (a title above them): one list all the same
        var run = !turn(ecs) && ecs.visibility !== "hidden" && bullets(c);
        if (run && run.length > 1 && column(el, ecs, clip, run)) { c = run[run.length - 1]; continue; }
        one(c, clip);
      }
    };
    var one = function (c, clip) {
      var cs = css(c), T = c.tagName.toUpperCase();
      if (cs.display === "none" || parseFloat(cs.opacity) === 0) return;
      var r = rectOf(c), hid = cs.visibility === "hidden";
      if (cs.display === "contents") return walk(c, clip);
      if (T === "BR") return;
      var kind = c.getAttribute("data-oa-shape"), wide = parseFloat(cs.getPropertyValue("--line")), pts = corners(c, cs), flat = pts && kind !== null ? boxOf(c, cs, r) : null;
      if (pts && !(flat && flat.kind === "shape" && !flat.line && !flat.sides && !flat.shadow)) pts = null;
      var t = turn(cs);
      // A chart of ours that PowerPoint draws itself: it goes as a chart with its numbers. Any other, a picture.
      var spec = !hid && T === "SVG" && !t && !strange(cs, null) && see(c) >= 1 && !cut(r, meet(r, clip)) && chartOf(c);
      if (spec) {
        // its words as big as the drawing has them
        var vb = c.viewBox && c.viewBox.baseVal, tx = c.querySelector("text"), fpx = tx && parseFloat(tx.getAttribute("font-size")) * (vb && vb.width ? r.w / vb.width : 1);
        add(c, { kind: "chart", chart: spec, alt: c.getAttribute("aria-label") || "", fontPx: fpx > 0 ? Math.round(fpx * 10) / 10 : null }, r, clip);
        return;
      }
      if (!hid && c.hasAttribute("data-oa-chart")) asPictures.push(c.getAttribute("aria-label") || "Chart");
      if (!hid && (strange(cs, pts) || (T in FIELDS) || odd(cs))) { if (r.w || r.h) shoot(c, true, clip); return; }
      // A line with a head, or of dashes: a line there too.
      if (!hid && !(t && t.odd) && (kind === "arrow" && pts && wide > 0 && flat.fill || kind === "line" && /dashed|dotted/.test(cs.borderTopStyle) && px(cs.borderTopWidth) && !seen(cs.backgroundColor))) {
        var ln = kind === "arrow" ? { kind: "shape", geom: "line", fill: flat.fill, lineW: wide, ends: c.getAttribute("data-oa-ends") || "end" } : { kind: "shape", geom: "line", fill: cs.borderTopColor, dash: cs.borderTopStyle };
        ln = add(c, ln, r, page);
        if (ln) { rotated(c, ln, t); if (!t) { ln.x = r.x; ln.y = r.y; ln.w = r.w; ln.h = r.h; } if (ln.dash) ln.h = px(cs.borderTopWidth); }
        return;
      }
      if (t && (t.odd || kids(c).length && !inlineOnly(c))) { if (!hid) shoot(c, true, clip); return; }
      var inner = clip;
      if (/hidden|clip|auto|scroll/.test(cs.overflowX + cs.overflowY) && cs.display !== "inline") inner = meet(clip, r);
      if (T === "IMG" || T === "VIDEO") {
        if (hid || !r.w || !r.h) return;
        var src = T === "IMG" ? c.currentSrc || c.src : c.poster;
        var known = (/^data:image\/(png|jpe?g|gif);base64,/i.test(src) && src.length < 300000) || (/\.(png|jpe?g|gif)([?#].*)?$/i.test(src) && new URL(src, location.href).host === location.host);
        var b = boxOf(c, cs, r), plain = b.none || (b.kind === "shape" && !b.line && !b.sides && !b.shadow);
        if (!known || !plain || see(c) < 1 || cut(r, meet(r, clip)) || /none|scale-down/.test(cs.objectFit) || !/^50% 50%$/.test(cs.objectPosition) || (T === "IMG" && !c.naturalWidth)) { if (T !== "IMG" || c.naturalWidth) shoot(c, true, clip, b.room); return; }
        var q = r;
        if (cs.objectFit === "contain" && c.naturalWidth) { var k = Math.min(r.w / c.naturalWidth, r.h / c.naturalHeight), w = c.naturalWidth * k, h = c.naturalHeight * k; q = { x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w: w, h: h }; }
        if (b.kind === "shape" && b.fill) add(c, b, r, clip);
        rotated(c, add(c, { kind: "pic", src: src, radius: b.kind ? b.radius : px(cs.borderTopLeftRadius), fit: cs.objectFit, alt: c.getAttribute("alt") || "" }, q, clip) || {}, t);
        return;
      }
      var plainTable = T === "TABLE" && !c.querySelector("caption") && !cut(r, meet(r, clip)) && [].every.call(c.querySelectorAll("td, th"), function (d) { return d.rowSpan < 2 && inlineOnly(d) && !pseudoPaints(d); });
      if (plainTable) {
        var rows = [];
        for (var i = 0; i < c.rows.length; i++) {
          var tr = c.rows[i], cells = [];
          for (var j = 0; j < tr.cells.length; j++) {
            var td = tr.cells[j], tcs = css(td), tr2 = rectOf(td), p = paragraphs([td], td);
            cells.push({ w: tr2.w, h: tr2.h, fill: seen(tcs.backgroundColor) || seen(css(tr).backgroundColor) || seen(css(tr.parentElement).backgroundColor), paras: p.paras, align: p.align, rtl: p.rtl, valign: tcs.verticalAlign,
              pad: [px(tcs.paddingTop), px(tcs.paddingRight), px(tcs.paddingBottom), px(tcs.paddingLeft)],
              border: px(tcs.borderBottomWidth) && tcs.borderBottomStyle !== "none" ? { w: px(tcs.borderBottomWidth), color: tcs.borderBottomColor } : px(css(tr).borderBottomWidth) ? { w: px(css(tr).borderBottomWidth), color: css(tr).borderBottomColor } : null, span: td.colSpan || 1 });
          }
          rows.push({ h: rectOf(tr).h, cells: cells });
        }
        if (!hid) { var tb = boxOf(c, cs, r); if (tb.shot) shoot(c, false, clip, tb.room); else if (!tb.none && !tb.sides) add(c, tb, r, clip); add(c, { kind: "table", rows: rows, rtl: cs.direction === "rtl" || undefined }, r, clip); }
        return;
      }
      if (!hid && (r.w || r.h)) {
        var bx = boxOf(c, cs, r);
        if (bx.shot) {
          // A leaf with words of its own and something drawn round them: the two stay together.
          if (pseudoPaints(c) && /\S/.test(c.textContent) && inlineOnly(c)) { shoot(c, true, clip, bx.room); return; }
          shoot(c, false, clip, bx.room);
        } else if (!bx.none) {
          var sides = bx.sides; delete bx.sides;
          if (pts) { bx.geom = "poly"; bx.points = pts; bx.named = kind; }
          if (bx.fill || bx.grad || bx.line || !sides) { var s1 = add(c, bx, r, clip); if (s1 && !sides) { owner = c; s1.own = ++owns; } if (s1) rotated(c, s1, t); if (s1 && s1.line && !s1.line.outside) { var lw = s1.line.w / 2; s1.x += lw; s1.y += lw; s1.w = Math.max(0, s1.w - 2 * lw); s1.h = Math.max(0, s1.h - 2 * lw); } else if (s1 && s1.line) { var ow = s1.line.w / 2; s1.x -= ow; s1.y -= ow; s1.w += 2 * ow; s1.h += 2 * ow; } }
          if (sides) sides.forEach(function (sd, k) {
            if (!sd.w) return;
            var q = k === 0 ? { x: r.x, y: r.y, w: r.w, h: sd.w } : k === 1 ? { x: r.x + r.w - sd.w, y: r.y, w: sd.w, h: r.h } : k === 2 ? { x: r.x, y: r.y + r.h - sd.w, w: r.w, h: sd.w } : { x: r.x, y: r.y, w: sd.w, h: r.h };
            add(c, { kind: "shape", geom: "rect", fill: sd.color, line: null, radius: 0 }, q, clip);
          });
        }
      }
      if (T === "HR") return;
      if (!hid && /\S/.test(c.textContent) && inlineOnly(c)) { words(c, [].slice.call(c.childNodes), r, inner, cs, t, true); return; }
      if (!hid && !t && column(c, cs, inner)) return;
      walk(c, inner);
    };

    // The page's own background: a colour is the slide's; anything else is a picture behind it all.
    var bcs = css(document.body), hcs = css(de), bg = seen(bcs.backgroundColor) && hcs.backgroundImage === "none" && !seen(hcs.backgroundColor) ? bcs.backgroundColor : seen(hcs.backgroundColor) || seen(bcs.backgroundColor) || null;
    // One gradient over the whole page is a shape; the rest is a picture.
    var bgrad = hcs.backgroundImage === "none" && !seen(hcs.backgroundColor) && !pseudoPaints(document.body) && bcs.backgroundSize === "auto" && de.scrollHeight <= H + 1 ? gradient(bcs.backgroundImage) : null;
    if (bgrad) items.push({ kind: "shape", geom: "rect", fill: null, grad: bgrad, line: null, radius: 0, x: 0, y: 0, w: W, h: H, z: -1e9, pos: 0, n: -1 });
    else if (bcs.backgroundImage !== "none" || hcs.backgroundImage !== "none" || pseudoPaints(document.body)) { var b0 = { kind: "pic", shot: 0, x: 0, y: 0, w: W, h: H, z: -1e9, pos: 0, n: -1, alt: "" }; items.push(b0); shots.push({ it: b0, page: true }); }
    walk(document.body, page);

    items.sort(function (a, b) { return a.z - b.z || a.pos - b.pos || a.n - b.n; });
    // A picture wholly on another one (icons on a glass card), with nothing else between them, is part of it.
    var touch = function (a, b) { var m = meet(a, b); return m.w > 0.5 && m.h > 0.5; };
    var byItem = function (it) { for (var i = 0; i < shots.length; i++) if (shots[i].it === it) return shots[i]; return null; };
    for (var i = 0; i < items.length; i++) {
      var top = items[i];
      if (top.shot === undefined) continue;
      for (var j = i - 1; j >= 0; j--) {
        var under = items[j];
        if (!touch(under, top)) continue;
        if (under.shot === undefined || cut(top, meet(top, under))) break;
        var into = byItem(under), gone = byItem(top);
        if (into.page || gone.page) break;
        into.more = (into.more || []).concat({ el: gone.el, whole: gone.whole }, gone.more || []);
        shots.splice(shots.indexOf(gone), 1); items.splice(i, 1); i--;
        break;
      }
    }
    // Layers: a picture joins the first one where it touches nothing.
    var layers = [];
    shots.forEach(function (s) {
      var a = s.it, i = 0;
      for (; i < layers.length; i++) if (layers[i].every(function (o) { var m = meet({ x: a.x - 1, y: a.y - 1, w: a.w + 2, h: a.h + 2 }, o.it); return !m.w || !m.h; })) break;
      (layers[i] = layers[i] || []).push(s);
      a.shot = i;
    });
    measure.layers = layers;
    // the colours the slide calls by name
    var names = {}, root = css(document.documentElement);
    ["ink", "ink-2", "soft", "paper", "accent", "accent-2", "accent-3", "accent-4", "accent-5", "accent-6", "link"].forEach(function (n) { var v = root.getPropertyValue("--" + n).trim(); if (/^#[0-9a-f]{6}$/i.test(v)) names[n] = v; });
    var out = { w: W, h: H, bg: bg, items: items, layers: layers.length, colours: names };
    if (asPictures.length) out.chartsAsPictures = asPictures;
    return out;
  }

  // Words drawn by ::before and ::after keep their colour where the element's own words are hidden.
  function keepPseudo(el) {
    ["before", "after"].forEach(function (p) { el.style.setProperty("--oa-" + p, css(el, "::" + p).webkitTextFillColor || css(el, "::" + p).color); });
  }
  function only(i) {
    var mine = measure.layers[i] || [], st = document.createElement("style"), page = mine.some(function (s) { return s.page; });
    var all = document.querySelectorAll("*"), hidden = [];
    for (var k = 0; k < all.length; k++) if (css(all[k]).visibility === "hidden") hidden.push(all[k]);
    hidden.forEach(function (e) { e.setAttribute("data-oa-hid", ""); });
    mine.forEach(function (s) { [s].concat(s.more || []).forEach(function (x) { if (!x.el || x.el.getAttribute("data-oa-shot") === "all") return; if (!x.whole) keepPseudo(x.el); x.el.setAttribute("data-oa-shot", x.whole ? "all" : "box"); }); });
    st.textContent = "*,*::before,*::after{transition:none!important}body *{visibility:hidden!important}" + (page ? "body{color:transparent!important;-webkit-text-fill-color:transparent!important}" : "html,body{background:transparent!important}body{visibility:hidden!important}")
      + "[data-oa-shot]{visibility:visible!important}[data-oa-shot=all] *:not([data-oa-hid]){visibility:visible!important}"
      + "[data-oa-shot=box]{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important}"
      + "[data-oa-shot=box]::before{color:var(--oa-before)!important;-webkit-text-fill-color:var(--oa-before)!important}[data-oa-shot=box]::after{color:var(--oa-after)!important;-webkit-text-fill-color:var(--oa-after)!important}";
    document.head.appendChild(st);
    return { w: innerWidth, h: innerHeight };
  }

  window.__OPENRENDER_MEASURE = function (layer) {
    // What moves in is measured, and pictured, where it comes to rest; what never stops, as it starts.
    (document.getAnimations ? document.getAnimations() : []).forEach(function (a) { try { a.finish(); } catch (e) { try { a.pause(); a.currentTime = 0; } catch (e2) {} } });
    var m = measure();
    return layer == null ? m : only(layer);
  };
})();
