// OpenRender dashboards: what the page shows, read out for "Turn into" (lib/turn-page.mjs). Put into the page's frame only
// when the server's browser opens it for that (viewer/dash.js, ?take=). Plain data goes back, never markup: the server
// writes the doc or the slides from it.
//
//   __oaTake(busy) -> Promise<{parts: [{title: text | null, blocks}], left: [text]}>
//
// A dashboard with tabs is read tab by tab: each is pressed, and read once its data is in. The blocks are a doc's
// (viewer/doc-md.js: h1-h3, p, bullet, number, table, code, divider, image with a data: or /_blob/ src), and
//   figures {items: [{value, label, sub}]}            cards with one large number; sub has a line per line of the card
//   set     {cards: [[block]]}                        equal cards beside each other (or one card with a number and its words)
//   pairs   {rows: [[name, value]]}                   a list of names with a short value each
//   end     {level}                                   the card or section that a heading of this level stood over ends here
//   name    {text}                                    what a section of figures without a heading calls itself
//   drawing {tree, w, h, alt}                         an <svg>, as {t: tag, a: attributes, k: children or text}, its colours worked out;
//                                                     bars made of plain boxes are one too
//   legend  {items: [{color, text}]}                  the colours of the drawing after it (or before), as rgb() or rgba()
//   shown   {text}                                    what the pickers are set to
// A table can have foot: how many of its last rows are its <tfoot>, and note: its last row is one line over all columns.
// Buttons, fields and pickers stay behind.

(function () {
  "use strict";
  const SKIP = new Set(["SCRIPT", "STYLE", "LINK", "META", "TEMPLATE", "NOSCRIPT", "BUTTON", "INPUT", "TEXTAREA", "OPTION", "DATALIST", "VIDEO", "AUDIO", "OBJECT", "EMBED"]);
  const PAINT = ["fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "fill-opacity", "stroke-opacity", "opacity", "font-size", "font-weight", "font-style", "text-anchor", "dominant-baseline", "letter-spacing", "stop-color", "stop-opacity", "fill-rule", "mix-blend-mode",
    "paint-order", "stroke-dashoffset", "stroke-miterlimit", "vector-effect", "clip-rule", "visibility", "word-spacing", "writing-mode", "text-decoration-line", "alignment-baseline", "baseline-shift"];
  const PLAIN = { fill: "rgb(0, 0, 0)", stroke: "none", "stroke-width": "1px", "stroke-dasharray": "none", "stroke-linecap": "butt", "stroke-linejoin": "miter", "fill-opacity": "1", "stroke-opacity": "1", opacity: "1", "font-style": "normal", "font-weight": "400", "text-anchor": "start", "dominant-baseline": "auto", "letter-spacing": "normal", "stop-color": "rgb(0, 0, 0)", "stop-opacity": "1", "fill-rule": "nonzero", "mix-blend-mode": "normal",
    "paint-order": "normal", "stroke-dashoffset": "0px", "stroke-miterlimit": "4", "vector-effect": "none", "clip-rule": "nonzero", visibility: "visible", "word-spacing": "0px", "writing-mode": "horizontal-tb", "text-decoration-line": "none", "alignment-baseline": "auto", "baseline-shift": "0px" };
  // What an element doesn't hand on to what is in it.
  const OWN = new Set(["opacity", "stop-color", "stop-opacity", "mix-blend-mode", "vector-effect", "text-decoration-line", "alignment-baseline", "baseline-shift"]);
  const TEXT = /^(font|text|dominant|letter|word|writing|alignment|baseline)/;
  // Sizes a stylesheet may set on a shape that has no such attribute.
  const SIZED = { rect: ["x", "y", "width", "height", "rx", "ry"], circle: ["cx", "cy", "r"], ellipse: ["cx", "cy", "rx", "ry"] };
  const GEOM = new Set(["x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "width", "height", "d", "points", "dx", "dy", "rotate", "transform", "viewBox", "preserveAspectRatio", "offset", "gradientUnits", "gradientTransform", "clipPathUnits", "maskUnits", "patternUnits", "patternTransform", "clip-path", "mask", "id", "href", "markerWidth", "markerHeight", "refX", "refY", "orient", "marker-end", "marker-start", "textLength", "pathLength"]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const st = (el) => getComputedStyle(el);
  const words = (s) => String(s || "").replace(/\s+/g, " ").trim();
  // A raised number (a note's mark, a power) as raised digits, so it is no digit of the number before it: 12³, not 123.
  const UP = { ...Object.fromEntries([..."⁰¹²³⁴⁵⁶⁷⁸⁹"].map((c, i) => [i, c])), "+": "⁺", "-": "⁻", "−": "⁻", "(": "⁽", ")": "⁾" };
  const raise = (t) => t.replace(/[\d+−()-]/g, (c) => UP[c]);
  const isRaised = (n) => n.nodeType === 1 && (n.tagName === "SUP" || st(n).verticalAlign === "super") && /^[\s,+−()-]*\d[\d\s,+−()-]*$/.test(n.textContent);
  const plain = (n, up = false) => (n.nodeType === 3 ? (up ? raise(n.data) : n.data) : n.nodeType === 1 ? [...n.childNodes].map((c) => plain(c, up || isRaised(n))).join("") : "");
  const clear = (c) => !c || c === "transparent" || /rgba\([^)]*,\s*0\)$|\/\s*0%?\)$/.test(c);
  // Any colour a page can compute (color-mix() gives color(srgb ...), and there's oklch, lab and the rest) as rgb() or
  // rgba(): painted on one dot and read back. k: how much of it shows.
  let dot = null;
  function rgb(c, k = 1) {
    if (!c || (k === 1 && /^rgba?\(|^#/.test(c)) || /^(none|url\(|context-)/.test(c)) return c;
    dot ||= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
    if (!dot) return c;
    dot.fillStyle = "#123456"; dot.fillStyle = c;
    if (dot.fillStyle === "#123456") return c;
    dot.clearRect(0, 0, 1, 1); dot.globalAlpha = k; dot.fillRect(0, 0, 1, 1); dot.globalAlpha = 1;
    const [r, g, b, a] = dot.getImageData(0, 0, 1, 1).data;
    return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Math.round(a / 2.55) / 100})`;
  }

  window.__oaTake = async function (busy) {
    const root = document.getElementById("dash-root"), left = new Set();
    const settle = async () => { for (let i = 0, still = 0; i < 160 && still < 4; i++) { await wait(80); still = busy() ? 0 : still + 1; } };
    await settle();
    document.documentElement.classList.add("oa-print");
    for (const d of root.querySelectorAll("details")) d.open = true;

    const inSight = (el) => {
      if (el.hidden || el.classList?.contains("oa-ui")) return false;
      const s = st(el);
      return s.display !== "none" && s.visibility !== "hidden" && Number(s.opacity) > 0.02;
    };
    const shows = (el) => inSight(el) && (el.getAttribute("aria-hidden") !== "true" || !!el.querySelector("svg, canvas, table") || isArrow(el));
    // An arrow that is there for the eye only, beside a number: it says whether that went up or down. Not one that folds,
    // sorts or links, and not one the page says in words for who can't see it (a box of one dot).
    const ARROW = /^[▲▼△▽↑↓↗↘⬆⬇]\ufe0f?$/, PRESSED = "a, button, summary, label, th, [role=button], [role=combobox]";
    // The nearest box around a mark that says more than the mark does.
    const around = (el, said) => { let p = el.parentElement; while (p && p !== root && !words(said(p))) p = p.parentElement; return p; };
    function isArrow(el) {
      if (!ARROW.test(words(el.textContent)) || el.closest(PRESSED)) return false;
      const p = around(el, (x) => (words(x.textContent) === words(el.textContent) ? "" : x.textContent)), t = words(p?.textContent);
      return /\d/.test(t) && t.length <= 80 && ![...p.querySelectorAll("*")].some((x) => words(x.textContent) && (({ width, height }) => width <= 1 && height <= 1)(x.getBoundingClientRect()));
    }
    // A small drawing right before a percentage that has no sign or word for it: its direction can't be read.
    function unsaid(svg) {
      const b = svg.getBoundingClientRect(), bare = (n) => (n.nodeType === 3 ? n.data : n.tagName === "svg" ? "" : [...n.childNodes].map(bare).join(""));
      if (!inSight(svg) || b.width > 32 || b.height > 32 || svg.closest(`${PRESSED}, table`)) return false;
      const t = words(bare(around(svg, bare) || svg));
      return /^\d[\d.,]*\s?%/.test(t) && t.length <= 80 && !/\b(up|down|more|less|higher|lower)\b/i.test(t);
    }
    const inline = (el) => /^(inline|contents|ruby)/.test(st(el).display);
    const isBlock = (n) => n.nodeType === 1 && !SKIP.has(n.tagName) && shows(n) && (!inline(n) || ["svg", "CANVAS", "IMG", "TABLE", "SELECT"].includes(n.tagName) || [...n.children].some(isBlock));

    // ---------- words, with what is bold, slanted or a link
    function runs(node) {
      const out = [];
      const base = Number(st(node.nodeType === 1 ? node : node.parentElement).fontWeight) || 400;
      const walk = (n, m, up) => {
        for (const c of n.childNodes) {
          if (c.nodeType === 3) { const t = c.data.replace(/\s+/g, " "); if (t) out.push({ text: up ? raise(t) : t, ...m }); continue; }
          if (c.nodeType !== 1 || SKIP.has(c.tagName) || c.tagName === "svg" || !shows(c)) continue;
          if (c.tagName === "BR") { out.push({ text: "\n" }); continue; }
          const s = st(c), k = { ...m };
          if (Number(s.fontWeight) >= 600 && base < 600) k.b = true;
          if (s.fontStyle === "italic") k.i = true;
          if (c.tagName === "CODE") k.code = true;
          if (c.tagName === "A" && /^https?:/i.test(c.getAttribute("href") || "")) k.link = c.href;
          // two boxes beside each other are two words
          if (!inline(c) && out.length && !/\s$/.test(out.at(-1).text)) out.push({ text: " " });
          walk(c, k, up || isRaised(c));
          if (!inline(c)) out.push({ text: " " });
        }
      };
      if (node.nodeType === 3) out.push({ text: node.data.replace(/\s+/g, " ") }); else walk(node, {}, isRaised(node));
      const tidy = [];
      for (const r of out) {
        const was = tidy.at(-1);
        let t = r.text;
        if (!was || /\s$/.test(was.text)) t = t.replace(/^ +/, "");
        if (!t) continue;
        if (was && ["b", "i", "code", "link"].every((k) => was[k] === r[k])) was.text += t; else tidy.push({ ...r, text: t });
      }
      if (tidy.length) tidy.at(-1).text = tidy.at(-1).text.trimEnd();
      return tidy.filter((r) => r.text);
    }

    // ---------- drawings
    function tree(svg) {
      let n = 0;
      // given: what the elements around it hand on, so one that has the plain value inside one that hasn't says so
      const go = (el, given) => {
        if (el.nodeType === 3) return el.data.trim() ? cased(el.data.replace(/\s+/g, " "), st(el.parentElement).textTransform) : null;
        if (el.nodeType !== 1 || ++n > 20000) return null;
        const t = el.tagName;
        if (["script", "style", "foreignObject", "animate", "animateTransform", "set"].includes(t)) { if (t === "foreignObject" && words(el.textContent)) left.add("words set inside a drawing"); return null; }
        const s = st(el), a = {};
        if (s.display === "none" && !el.closest("defs")) return null;
        for (const at of el.attributes) if (GEOM.has(at.name)) a[at.name] = at.value;
        const on = { ...given };
        if (!["title", "desc", "defs"].includes(t)) for (const p of PAINT) {
          if (p.startsWith("stop") !== (t === "stop")) continue;
          const v = s.getPropertyValue(p);
          if (!v || v === (on[p] ?? PLAIN[p]) || (p.startsWith("stroke-") && s.stroke === "none") || (TEXT.test(p) && !["text", "tspan"].includes(t))) continue;
          a[p === "text-decoration-line" ? "text-decoration" : p] = /^(fill|stroke|stop-color)$/.test(p) ? rgb(v) : v;
          if (!OWN.has(p)) on[p] = v;
        }
        for (const p of SIZED[t] || []) if (a[p] == null) { const v = s.getPropertyValue(p); if (/^[\d.]+(px|%)$/.test(v) && parseFloat(v)) a[p] = v; }
        if (t === "text" || t === "tspan") { if (/serif/i.test(s.fontFamily) && !/sans-serif/i.test(s.fontFamily)) a["font-family"] = "serif"; }
        if (!a.transform && s.transform && s.transform !== "none" && t !== "svg") {
          // about the point the stylesheet turns it round
          const [x, y] = s.transformOrigin.split(" ").map(parseFloat), b = /^(fill|stroke|content|border)-box$/.test(s.transformBox) ? el.getBBox() : { x: 0, y: 0 }, ox = x + b.x, oy = y + b.y;
          a.transform = ox || oy ? `translate(${ox} ${oy}) ${s.transform} translate(${-ox} ${-oy})` : s.transform;
        }
        const k = [...el.childNodes].map((c) => go(c, on)).filter((x) => x != null);
        return { t, a, ...(k.length ? { k } : {}) };
      };
      return go(svg, {});
    }
    const cased = (text, how) => (how === "uppercase" ? text.toUpperCase() : how === "lowercase" ? text.toLowerCase() : how === "capitalize" ? text.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()) : text);
    // What the drawing says of itself (dash.describe), else its label; a long one ends where a sentence does.
    const cut300 = (s) => (s.length <= 300 ? s : s.slice(0, 300).match(/^.*[.!?](?=\s)/)?.[0] || s.slice(0, 300));
    const altOf = (el) => cut300(words(el.closest("[data-oa-says]")?.getAttribute("data-oa-says") || el.getAttribute("aria-label") || el.getAttribute("alt") || el.querySelector?.("title")?.textContent || ""));

    // small coloured squares with words beside them
    function legend(el) {
      const box = [...el.querySelectorAll("*")].filter((x) => !words(x.textContent) && !x.children.length && !["svg", "path", "IMG"].includes(x.tagName) && (({ width, height }) => width >= 5 && width <= 22 && height >= 2 && height <= 22)(x.getBoundingClientRect()) && (!clear(st(x).backgroundColor) || !clear(st(x).borderTopColor) && parseFloat(st(x).borderTopWidth) > 1));
      const text = words(el.textContent);
      if (!box.length || text.length > 400 || el.querySelector("table, h1, h2, svg[width]")) return null;
      const items = box.map((b) => {
        let p = b.parentElement;
        while (p !== el && !words(p.textContent)) p = p.parentElement;
        if (p === el && box.length > 1) { let s = "", n = b; while ((n = n.nextSibling) && !box.includes(n)) s += n.textContent; return { b, text: words(s) }; }
        return { b, text: words(p.textContent) };
      }).filter((x) => x.text);
      if (items.length !== box.length || words(items.map((x) => x.text).join(" ")).replace(/\s/g, "").length < text.replace(/\s/g, "").length * 0.9) return null;
      return { type: "legend", items: items.map(({ b, text: t }) => ({ color: rgb(clear(st(b).backgroundColor) ? st(b).borderTopColor : st(b).backgroundColor, Number(st(b).opacity) || 1), text: t })) };
    }

    // a card with one large number
    const size = (el) => parseFloat(st(el).fontSize) || 14;
    function bigs(el) {
      const all = [...el.querySelectorAll("*"), el].filter((x) => {
        if (/^H[1-6]$/.test(x.tagName) || x.closest("h1, h2, svg, table") || !shows(x)) return false;
        const t = words(x.textContent);
        return t && t.length <= 26 && /\d/.test(t) && size(x) >= 20 && [...x.childNodes].some((c) => c.nodeType === 3 && words(c.data));
      });
      return all.filter((x) => !all.some((y) => y !== x && y.contains(x)));
    }
    function figure(el) {
      const t = words(el.textContent);
      if (!t || t.length > 260 || el.querySelector("h1, h2, table, ul, ol, canvas") || [...el.querySelectorAll("svg")].some((s) => s.getBoundingClientRect().height > 90)) return null;
      const b = bigs(el);
      if (b.length !== 1) return null;
      let big = b[0];
      // the words beside it on its line: "42 km"
      const line = big.parentElement && big !== el && inline(big) ? big.parentElement : big;
      if (line !== el && words(line.textContent).length <= 30) big = line;
      const ls = linesOf(el, big), at = ls.findIndex((l) => l.big), over = ls.slice(0, at).map((l) => l.text), under = ls.slice(at + 1).map((l) => l.text);
      if (!over.length && !under.length && big === el && !deep) return null;
      // More than a few short lines is a card to read, not a figure with a caption.
      const label = over.length ? over.join(" · ") : under.shift() || "";
      if (under.length > 3 || under.join(" ").length > 140) return null;
      const empty = (x) => !x.firstElementChild && !words(x.textContent) && !clear(st(x).backgroundColor) && boxOf(x).width > 24 && boxOf(x).height >= 3;
      if ([...el.querySelectorAll("svg")].some((s) => boxOf(s).width >= 60 && boxOf(s).height >= 24) || [...el.querySelectorAll("div, span, i, b")].some((x) => shows(x) && empty(x))) left.add("the small drawings in the figure cards");
      return { value: words(plain(big)), label, sub: under.join("\n") };
    }
    // A card's words line by line, as they stand on the page: what is beside each other is one line. big: its number.
    function linesOf(el, big) {
      const out = [], seen = document.createRange();
      let cur = "", first = null, last = null;
      const put = (text, r, name) => {
        const was = out.at(-1), same = was && !was.big && Math.min(was.r.bottom, r.bottom) - Math.max(was.r.top, r.top) > 0.6 * Math.min(was.r.height, r.height) && r.left >= was.r.right - 2;
        if (same) { was.text += (was.name ? ": " : " ") + text; was.r = r; was.name = name; } else out.push({ text, r, name });
      };
      const flush = () => { if (words(cur)) { seen.setStartBefore(first); seen.setEndAfter(last); put(words(cur), seen.getBoundingClientRect()); } cur = ""; first = null; };
      const add = (n, t) => { first ||= n; last = n; cur += t; };
      const walk = (n) => {
        for (const c of n.childNodes) {
          if (c === big) { flush(); out.push({ big: true }); continue; }
          if (c.nodeType === 3) { if (words(c.data)) add(c, c.data); else if (cur) cur += " "; continue; }
          if (c.nodeType !== 1 || SKIP.has(c.tagName) || c.tagName === "svg" || !shows(c)) continue;
          if (c.tagName === "BR") { flush(); continue; }
          if (c.contains(big) || (isBlock(c) && [...c.children].some(isBlock))) { flush(); walk(c); flush(); continue; }
          const t = runs(c).map((r) => r.text).join("");
          if (!isBlock(c)) { if (t) add(c, (/^\s/.test(c.textContent) ? " " : "") + t + (/\s$/.test(c.textContent) ? " " : "")); continue; }
          flush();
          for (const [i, l] of t.split("\n").entries()) if (words(l)) { if (i) out.push({ text: words(l), r: c.getBoundingClientRect() }); else put(words(l), c.getBoundingClientRect(), c.tagName === "DT"); }
        }
      };
      if (big === el) out.push({ big: true }); else { walk(el); flush(); }
      return out;
    }

    // ---------- cards
    let deep = 0, boxed = 0;       // in how many cards of a row, and in how many boxes, what is read now stands
    const boxOf = (el) => el.getBoundingClientRect();
    function ground(el) { for (let p = el; p; p = p.parentElement) if (!clear(st(p).backgroundColor)) return st(p).backgroundColor; return "rgb(255, 255, 255)"; }
    // a box to the eye: room inside it, and a line around it, a shadow or a ground of its own
    function cardLook(n) {
      const s = st(n);
      if (n === root || parseFloat(s.paddingLeft) < 8 || parseFloat(s.paddingTop) < 6) return false;
      if (["Top", "Right", "Bottom", "Left"].every((k) => parseFloat(s[`border${k}Width`]) > 0 && s[`border${k}Style`] !== "none" && !clear(s[`border${k}Color`]))) return true;
      return s.boxShadow !== "none" || (!clear(s.backgroundColor) && !!n.parentElement && s.backgroundColor !== ground(n.parentElement));
    }
    // The boxes of a row of equal ones: beside each other, as wide as each other, with nothing loose between them.
    function rowOf(n) {
      if (["TABLE", "PRE"].includes(n.tagName) || [...n.childNodes].some((c) => c.nodeType === 3 && words(c.data))) return null;
      const cs = [...n.children].filter((c) => !SKIP.has(c.tagName) && shows(c) && (words(c.textContent) || c.matches("svg, canvas, img") || c.querySelector("svg, canvas, img")));
      if (cs.length < 2 || cs.length > 12 || cs.some((c) => /^(H[1-6]|P|DT|DD|LABEL|SELECT|TR)$/.test(c.tagName) || !isBlock(c))) return null;
      const rs = cs.map(boxOf), wide = Math.max(...rs.map((r) => r.width));
      if (wide < 110 || Math.min(...rs.map((r) => r.width)) < wide * 0.88 || Math.abs(rs[0].top - rs[1].top) > 8 || rs[1].left < rs[0].right - 2) return null;
      return cs;
    }
    const readCard = (c) => { if (pickers(c)) { const out = []; setTo(c, (b) => out.push(b)); return out; } const box = cardLook(c) ? 1 : 0; deep++; boxed += box; try { return c.matches("svg, canvas, img") || ![...c.children].some(isBlock) ? readOne(c, []) : read(c, []); } finally { deep--; boxed -= box; } };

    // ---------- pickers
    // The label and buttons of a filter stay behind together: a group (or a box named for it) of buttons and fields, and
    // few words that end no sentence. A name outside its group is one when the group has it as its own.
    const FIELD = "button, select, input:not([type=hidden]), textarea";
    const looseIn = (n) => { const out = [], w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); for (let t; (t = w.nextNode()); ) if (words(t.data) && !t.parentElement.closest("button, select, textarea, option, label, script, style") && shows(t.parentElement)) out.push(t); return out; };
    function pickers(n) {
      const role = n.getAttribute("role") || "", kind = typeof n.className === "string" ? n.className : "";
      if (!/^(group|radiogroup|toolbar|search)$/.test(role) && n.tagName !== "FIELDSET" && !/(^|[\s_-])(filters?|pickers?|controls)([\s_-]|$)/i.test(kind)) return false;
      const fields = [...n.querySelectorAll(FIELD)].filter(shows), said = looseIn(n).map((t) => words(t.data));
      return fields.length > 0 && said.length <= fields.length && said.every((t) => t.length <= 40 && !/[.!?]$/.test(t))
        && !n.querySelector("h1, h2, h3, h4, table, canvas, img, ul, ol, dl") && !bigs(n).length && ![...n.querySelectorAll("svg")].some((s) => boxOf(s).width >= 60);
    }
    function namesPicker(n) {
      const t = words(n.textContent), group = n.nextElementSibling;
      if (!t || t.length > 40 || /^H[1-6]$/.test(n.tagName) || n.querySelector(FIELD)) return false;
      if (n.id && [...root.querySelectorAll("[aria-labelledby]")].some((x) => x.getAttribute("aria-labelledby").split(/\s+/).includes(n.id) && (x.matches(FIELD) || pickers(x)))) return true;
      return !!group && words(group.getAttribute("aria-label")).toLowerCase() === t.replace(/:$/, "").toLowerCase() && (group.matches(FIELD) || pickers(group));
    }
    // What it is set to is said (shown), under its own name or the words before it: a select, a date, and of several
    // buttons or radios with a name the one that is pressed or checked.
    const DATE = /^(date|month|week|datetime-local)$/, GROUP = "[role=group], [role=radiogroup], [role=toolbar], fieldset";
    const after = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const sayDate = (x, push, name = nameOf(x)) => { if (x.tagName === "INPUT" && DATE.test(x.type) && x.value && shows(x)) push({ type: "shown", text: `${name}\u0001${x.value}` }); };
    function setTo(n, push) {
      left.add("the pickers and buttons");
      const before = (x) => looseIn(n).filter((t) => after(t, x)).at(-1), bare = (t) => words(t?.data).replace(/:$/, "");
      // (not the name of another field in between)
      const mine = (x) => { const t = before(x); return t && ![...n.querySelectorAll(FIELD)].some((f) => f !== x && after(t, f) && after(f, x)) ? bare(t) : ""; };
      const sets = new Map();
      for (const x of n.querySelectorAll("select, input, button, [role=radio]")) {
        if (x.tagName === "SELECT") { if (shows(x) && x.selectedOptions[0]) push({ type: "shown", text: `${nameOf(x) || bare(before(x))}\u0001${words(x.selectedOptions[0].textContent)}` }); continue; }
        sayDate(x, push, nameOf(x) || mine(x));
        const radio = x.tagName === "INPUT" && x.type === "radio";
        if (!shows(x) || (x.tagName === "INPUT" && !radio)) continue;
        const g = x.closest(GROUP), box = g && n.contains(g) ? g : n, k = radio ? x.name || x.getAttribute("name") : "";
        if (!sets.has(box)) sets.set(box, new Map());
        const of = sets.get(box);
        if (!of.has(k)) of.set(k, { box, first: x, all: 0, on: [] });
        of.get(k).all++;
        if (radio ? x.checked : x.getAttribute("aria-pressed") === "true" || (x.getAttribute("role") === "radio" && x.getAttribute("aria-checked") === "true")) of.get(k).on.push(x);
      }
      for (const { box, first, all, on } of [...sets.values()].flatMap((m) => [...m.values()])) {
        if (all < 2 || on.length !== 1) continue;
        const name = mine(first) || words(box.getAttribute("aria-label") || (box.getAttribute("aria-labelledby") || "").split(/\s+/).map((id) => (id && document.getElementById(id)?.textContent) || "").join(" ")).replace(/:$/, "");
        const x = on[0], v = words(runs(labelOf(x) || x).map((r) => r.text).join("")) || words(x.getAttribute("aria-label"));
        if (name && v) push({ type: "shown", text: `${name}\u0001${v}` });
      }
    }
    const labelOf = (x) => x.closest("label") || (x.id && [...root.querySelectorAll("label")].find((l) => l.getAttribute("for") === x.id)) || null;
    const nameOf = (x) => words(x.getAttribute("aria-label") || [...(labelOf(x)?.childNodes || [])].filter((c) => c.nodeType === 3 || !c.contains(x)).map((c) => c.textContent).join(" ")).replace(/:$/, "");

    // ---------- the page, block by block
    const read = (el, out) => readIn(el, out, false), readOne = (el, out) => readIn(el, out, true);
    function readIn(el, out, whole) {
      const push = (b) => { if (b) out.push(b); };
      // words loose between blocks belong together
      const kids = (n) => {
        let loose = [];
        const flush = () => { if (loose.length) { const inl = loose.flatMap((c) => runs(c)); if (inl.some((r) => words(r.text))) push({ type: "p", inl }); loose = []; } };
        for (const c of n.childNodes) {
          if (c.nodeType === 3 || (c.nodeType === 1 && !isBlock(c) && !SKIP.has(c.tagName) && shows(c))) { if (words(c.textContent) && !(c.nodeType === 1 && namesPicker(c))) loose.push(c); continue; }
          flush(); one(c);
        }
        flush();
      };
      // Equal cards beside each other are one set. Nothing is said when a box holds only pickers.
      const cards = (n) => {
        const cs = rowOf(n);
        if (!cs) return false;
        const figs = cs.map(figure);
        if (figs.every(Boolean)) { addFigures(figs); return true; }
        const got = cs.map(readCard);
        if (got.some((bs) => !bs.some((b) => b.type !== "shown"))) return false;
        push({ type: "set", cards: got });
        return true;
      };
      // A row of figures in a section with no heading, only a name for who can't see it.
      const named = (n, from) => {
        const said = words(n.getAttribute("aria-label")), mine = out.slice(from);
        if (!/[a-z\u00c0-\uffff]/i.test(said) || said.length > 60 || !(["SECTION", "ARTICLE"].includes(n.tagName) || /^(region|group)$/.test(n.getAttribute("role") || ""))) return;
        if (!mine.some((b) => b.type === "figures") || out.some((b) => /^h[2-6]$/.test(b.type))) return;
        out.splice(from, 0, { type: "name", text: said }); push({ type: "end", level: 2 });
      };
      const addFigures = (items) => { const was = out.at(-1); if (was?.type === "figures") was.items.push(...items); else push({ type: "figures", items }); };
      const one = (n) => {
        if (n.nodeType === 3) { if (words(n.data)) push({ type: "p", inl: runs(n) }); return; }
        if (n.nodeType !== 1) return;
        const t = n.tagName;
        if (t === "SELECT") { if (shows(n) && n.selectedOptions[0]) push({ type: "shown", text: `${nameOf(n)}\u0001${words(n.selectedOptions[0].textContent)}` }); left.add("the pickers and buttons"); return; }
        if (["BUTTON", "INPUT", "TEXTAREA"].includes(t) && shows(n)) { sayDate(n, push); left.add("the pickers and buttons"); return; }
        if (t === "LABEL" && shows(n) && (n.getAttribute("for") || n.querySelector("select, input, textarea"))) { for (const c of n.querySelectorAll("select, input, textarea")) one(c); return; }
        if (SKIP.has(t) || !shows(n)) { if ((t === "VIDEO" || t === "AUDIO") && shows(n)) left.add("a video or a sound"); return; }
        if (n.getAttribute("role") === "tablist" || namesPicker(n)) return;
        if (pickers(n)) { setTo(n, push); return; }
        if (t === "svg") {
          const b = n.getBoundingClientRect();
          if (b.width < 60 || b.height < 24) return;
          const tr = tree(n);
          if (tr && tr.k) push({ type: "drawing", tree: tr, w: Math.round(b.width), h: Math.round(b.height), alt: altOf(n) });
          return;
        }
        if (t === "CANVAS") { try { const b = n.getBoundingClientRect(); push({ type: "image", src: n.toDataURL("image/png"), alt: altOf(n), w: Math.round(b.width), h: Math.round(b.height) }); } catch { left.add("a drawing that can't be read"); } return; }
        if (t === "IMG") { const b = n.getBoundingClientRect(); if (b.width >= 40 && b.height >= 24) push({ type: "image", src: n.getAttribute("src") || "", alt: altOf(n) }); return; }
        if (t === "IFRAME") { left.add("a page shown inside it"); return; }
        if (/^H[1-6]$/.test(t)) { const inl = runs(n); if (inl.length) push({ type: `h${Math.min(3, Number(t[1]))}`, inl: inl.map(({ b, ...r }) => r) }); return; }
        if (t === "TABLE") { table(n, push); return; }
        if (/^(UL|OL|DL)$/.test(t) && n.querySelector("svg, canvas, h2, h3, h4, dt, div") && cards(n)) return;
        if (t === "DL") { names(n, push, addFigures); return; }
        if (t === "UL" || t === "OL") { for (const li of n.children) if (li.tagName === "LI" && shows(li)) { if ([...li.children].some((c) => isBlock(c) && !["UL", "OL", "P", "DIV", "SPAN"].includes(c.tagName))) { kids(li); continue; } const inl = runs(li); if (inl.length) push({ type: t === "OL" ? "number" : "bullet", inl }); } return; }
        if (t === "HR") { push({ type: "divider" }); return; }
        if (t === "PRE") { if (words(n.textContent)) push({ type: "code", lang: "", text: n.textContent.trim() }); return; }
        const lg = legend(n);
        if (lg) { push(lg); return; }
        const from = out.length, bs = bars(n);
        if (bs) { push(bs); return; }
        if (cards(n)) { named(n, from); return; }
        const fig = figure(n);
        if (fig) { addFigures([fig]); return; }
        // one card with a number and more to say about it stays one card
        if (!boxed && bigs(n).length === 1 && cardLook(n) && !n.querySelector("h1, table, canvas, img, select, input") && ![...n.querySelectorAll("svg")].some((s) => boxOf(s).height > 90) && ![...n.querySelectorAll("*")].some((x) => shows(x) && cardLook(x))) { push({ type: "set", cards: [readCard(n)] }); return; }
        const inner = [...n.children].some(isBlock);
        if (!inner) { const inl = runs(n); if (inl.length) push({ type: n.tagName === "BLOCKQUOTE" ? "quote" : "p", inl }); return; }
        // a short row of words: one line
        const s = st(n);
        if (/flex|grid/.test(s.display) && !n.querySelector("svg, canvas, img, table, select, button, h1, h2, h3, ul, ol, p") && words(n.textContent).length <= 140 && n.getBoundingClientRect().height <= 2.6 * size(n) * 1.4) {
          const bits = [...n.children].filter(shows).map((c) => runs(c)).filter((r) => r.length);
          if (bits.length) push({ type: "p", inl: bits.flatMap((r, i) => (i ? [{ text: ARROW.test(bits[i - 1].map((x) => x.text).join("")) ? " " : " · " }, ...r] : r)) });
          return;
        }
        kids(n);
        named(n, from);
        const mine = out.slice(from), tops = mine.filter((b) => /^h\d$/.test(b.type)).map((b) => Number(b.type[1]));
        // A heading belongs to what it stands over in its own card or section, and to nothing after that. (One in a head of
        // its own, over what comes after it, goes on.)
        if (tops.length) {
          const level = Math.min(...tops), at = mine.findIndex((b) => b.type === `h${level}`);
          if (cardLook(n) || mine.slice(at + 1).some((b) => !/^(h\d|p|end|shown|name)$/.test(b.type))) push({ type: "end", level });
        }
      };
      if (whole) one(el); else kids(el);
      return out;
    }
    // Names with what each is: figures when that is a large number, a short list of both when it's a few words, else points.
    function names(n, push, addFigures) {
      const rows = [];
      for (const c of n.querySelectorAll("dt, dd")) {
        if (!shows(c) || c.closest("dl") !== n) continue;
        if (c.tagName === "DT") rows.push({ name: runs(c), does: [], big: false }); else if (rows.length) { rows.at(-1).does.push(runs(c)); rows.at(-1).big ||= bigs(c).length === 1; }
      }
      const say = (inl) => words(inl.map((r) => r.text).join(""));
      const all = rows.map((r) => ({ ...r, value: r.does.map(say).filter(Boolean).join(", ") })).filter((r) => say(r.name) || r.value);
      if (!all.length) return;
      if (all.every((r) => r.big && r.value.length <= 30)) addFigures(all.map((r) => ({ value: r.value, label: say(r.name), sub: "" })));
      else if (all.every((r) => r.value.length <= 40 && say(r.name).length <= 60)) push({ type: "pairs", rows: all.map((r) => [say(r.name), r.value]) });
      else for (const r of all) push({ type: "bullet", inl: [{ text: `${say(r.name).replace(/:$/, "")}: `, b: true }, ...r.does.flatMap((d, i) => (i ? [{ text: " " }, ...d] : d))] });
    }
    // Bars made of plain boxes: the empty boxes with a colour that are alike and not of one length.
    const drawn = new Set();
    function barsIn(el) {
      const by = new Map(), got = [];
      for (const x of el.querySelectorAll("div, span, i, b, li")) {
        if (x.firstElementChild || words(x.textContent) || x.closest("svg, table, .oa-ui") || !shows(x) || clear(st(x).backgroundColor)) continue;
        const r = boxOf(x), k = `${x.tagName} ${x.className} ${x.parentElement.tagName} ${x.parentElement.className}`;
        if (r.width >= 2 && r.height >= 2) { if (!by.has(k)) by.set(k, []); by.get(k).push({ x, r }); }
      }
      const uneven = (ns) => Math.max(...ns) > 1.2 * Math.min(...ns) && Math.max(...ns) > 24;
      for (const bs of by.values()) if (bs.length >= 3 && (uneven(bs.map((b) => b.r.width)) || uneven(bs.map((b) => b.r.height)))) got.push(...bs);
      return got;
    }
    // They are drawn anew, with the words among them where they stood.
    function bars(n) {
      if (n === root || n.childElementCount < 2 || words(n.textContent).length > 900 || n.querySelector("svg, canvas, table, img, h1, h2, h3, h4, select, input, button")) return null;
      const at = boxOf(n), bs = barsIn(n);
      if (!bs.length || bigs(n).length || at.width < 120 || at.height < 40 || [...n.children].some((c) => bs.every((b) => c.contains(b.x)))) return null;
      const said = [], seen = document.createRange(), texts = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
      for (let t; (t = texts.nextNode()); ) {
        if (!words(t.data) || SKIP.has(t.parentElement.tagName) || !shows(t.parentElement)) continue;
        seen.selectNodeContents(t);
        const r = seen.getBoundingClientRect();
        if (r.width) said.push({ t, r, s: st(t.parentElement), size: size(t.parentElement) });
      }
      // (as large as what is in it, not as the box around it)
      const all = [...bs, ...said].map((b) => b.r), x0 = Math.min(...all.map((r) => r.left)), y0 = Math.min(...all.map((r) => r.top)), W = Math.max(...all.map((r) => r.right)) - x0, H = Math.max(...all.map((r) => r.bottom)) - y0;
      const px = (v) => String(Math.round(v * 10) / 10);
      const k = [
        ...bs.map(({ x, r }) => ({ t: "rect", a: { x: px(r.left - x0), y: px(r.top - y0), width: px(r.width), height: px(r.height), rx: px(Math.min(parseFloat(st(x).borderTopLeftRadius) || 0, r.width / 2, r.height / 2)), fill: rgb(st(x).backgroundColor, Number(st(x).opacity) || 1) } })),
        ...said.map(({ t, r, s, size: z }) => ({ t: "text", a: { x: px(r.left - x0), y: px(r.top - y0 + Math.min(r.height, z * 1.4) / 2 + z * 0.35), fill: rgb(s.color), "font-size": s.fontSize, "font-weight": s.fontWeight }, k: [words(t.data)] })),
      ];
      for (const b of bs) drawn.add(b.x);
      return { type: "drawing", tree: { t: "svg", a: { viewBox: `0 0 ${px(W)} ${px(H)}` }, k }, w: Math.round(W), h: Math.round(H), alt: altOf(n) || said.map((x) => words(x.t.data)).join(" ").slice(0, 200) };
    }
    // What stays behind and was not met on the way: bars that could not be drawn, a button or a field among words.
    function behind(el) {
      if ([...el.querySelectorAll("button, select, input, textarea")].some((x) => shows(x) && x.type !== "hidden" && boxOf(x).width > 1 && x.getAttribute("role") !== "tab" && !x.closest(".oa-ui"))) left.add("the pickers and buttons");
      if (barsIn(el).some((b) => !drawn.has(b.x))) left.add("bars drawn with plain boxes");
      if ([...el.querySelectorAll("svg")].some(unsaid)) left.add("the small drawings beside some percentages, which may say whether they went up or down");
    }
    // A cell over several rows or columns has its words in the first and leaves the others empty, so every value stays under
    // its own name. Names in more than one row are one a column: "2025 Plan".
    function table(n, push) {
      const rows = [], nums = [], names = [];
      let held = [], part = null, cols = 0, foot = 0, note = false;      // held: how many rows more a cell of an earlier one takes in this column
      for (const tr of n.rows) {
        // (A row taken out of the page takes no place under a cell that goes on, and no cell goes on into the next part.)
        if (st(tr).display === "none") continue;
        if (tr.parentElement !== part) { part = tr.parentElement; held = []; }
        const cells = [], spans = [], own = [...tr.cells], top = part.tagName === "THEAD";
        const free = () => { while (held[cells.length] > 0) { held[cells.length]--; cells.push([]); } };
        for (const c of own) {
          free();
          const at = cells.length, wide = Math.min(40, c.colSpan), inl = runs(c).map((r) => ({ ...r, text: r.text.replace(/\n/g, " ") }));
          for (let i = 0; i < wide; i++) { held[cells.length] = c.rowSpan ? c.rowSpan - 1 : Infinity; cells.push(i ? [] : inl); }
          spans.push({ at, wide, inl });
          if (/right|end/.test(st(c).textAlign)) nums[cells.length - 1] = (nums[cells.length - 1] || 0) + 1;
        }
        free();
        for (let i = cells.length; i < held.length; i++) if (held[i] > 0) held[i]--;
        if (!shows(tr) || !cells.some((c) => c.length)) continue;
        cols = Math.max(cols, spans.at(-1).at + 1);
        const line = own.length === 1 && own[0].colSpan > 1;
        // Names: the rows at the top with nothing but <th>, in the table's head when it has one. A group's own row is none.
        if (!rows.length && own.some((c) => c.tagName === "TH") && own.every((c) => c.tagName === "TH" || (top && !words(c.textContent))) && (top || !names.length || (!names[0].top && !line))) { names.push({ cells, spans, top }); continue; }
        rows.push(cells);
        if (part.tagName === "TFOOT") foot++;
        note = line;
      }
      if (!rows.length && !names.length) return;
      if ([...n.querySelectorAll("td *")].filter((x) => !x.firstElementChild && !words(x.textContent) && !clear(st(x).backgroundColor) && boxOf(x).width >= 2 && boxOf(x).height >= 2).length >= 2) left.add("the small bars in the tables");
      if (n.querySelector("td svg, td canvas")) left.add("the small drawings in the tables");
      const count = rows.length + names.length;
      if (!rows.length && !names[0].top) rows.push(...names.splice(1).map((r) => r.cells));
      if (n.caption && words(n.caption.textContent)) push({ type: "p", inl: runs(n.caption) });
      // A title over all columns stands above the table.
      while (names.length > 1 && cols > 1 && names[0].spans.length === 1 && names[0].spans[0].wide >= cols) push({ type: "p", inl: names.shift().spans[0].inl });
      const nameAt = (i) => {
        const over = names.map((r) => r.spans.find((x) => x.at <= i && i < x.at + x.wide)).filter(Boolean), said = new Set(), out = [];
        if (over.at(-1)?.at !== i) return [];
        for (const { inl } of over) { const t = words(inl.map((r) => r.text).join("")).toLowerCase(); if (t && !said.has(t)) { said.add(t); out.push(...(out.length ? [{ text: " " }] : []), ...inl); } }
        return out;
      };
      const all = [names.length > 1 ? Array.from({ length: cols }, (_, i) => nameAt(i)) : names[0]?.cells || [], ...rows];
      push({ type: "table", rows: all.map((r) => Array.from({ length: cols }, (_, i) => r[i] || [])), right: Array.from({ length: cols }, (_, i) => (nums[i] || 0) > count / 2), ...(foot ? { foot } : {}), ...(note ? { note } : {}) });
    }

    // ---------- the whole page: each tab, or a Visual short's chapters, or all of it
    const parts = [];
    const tabs = [...root.querySelectorAll('[role="tab"]')].filter((x) => shows(x) && !x.closest(".oa-ui"));
    const bar = tabs[0]?.closest('[role="tablist"]') || tabs[0]?.parentElement;
    const mine = tabs.filter((x) => bar?.contains(x));
    const short = root.querySelector(".vs-ch");
    if (short) {
      const caps = [...root.querySelectorAll(".vs-cap")];
      root.querySelectorAll(".vs-ch").forEach((ch, i) => {
        ch.style.setProperty("opacity", "1", "important"); ch.style.setProperty("visibility", "visible", "important");
        const blocks = read(ch, []);
        if (!blocks.some((b) => /^h[12]$/.test(b.type)) && ch.dataset.label) blocks.unshift({ type: "h2", inl: [{ text: ch.dataset.label }] });
        const say = words(caps[i]?.textContent);
        if (say && !(i === 0 && blocks.some((b) => b.inl && words(b.inl.map((r) => r.text).join("")) === say.replace(/\.$/, "")))) blocks.push({ type: "p", inl: [{ text: say }] });
        parts.push({ title: null, blocks });
      });
      left.add("its playing: chapters follow each other here as they are when they end");
      parts.splice(0, parts.length, { title: null, blocks: parts.flatMap((p) => p.blocks) });
    } else if (mine.length > 1) {
      const panelOf = (tab) => (tab.getAttribute("aria-controls") && document.getElementById(tab.getAttribute("aria-controls"))) || [...root.querySelectorAll('[role="tabpanel"]')].find((p) => shows(p)) || null;
      const was = mine.find((x) => x.getAttribute("aria-selected") === "true");
      const panels = new Set();
      const got = [];
      for (const tab of mine) {
        tab.click(); await settle();
        const p = panelOf(tab);
        if (p) panels.add(p);
        got.push({ title: words(tab.textContent), p, blocks: p && shows(p) ? read(p, []) : null });
        if (p && shows(p)) behind(p);
      }
      (was || mine[0]).click(); await settle();
      if (got.every((g) => g.blocks)) {
        const hid = [...panels].map((p) => [p, p.hidden]);
        for (const p of panels) p.hidden = true;
        const common = read(root, []);
        for (const [p, h] of hid) p.hidden = h;
        if (common.length) parts.push({ title: null, blocks: common });
        for (const g of got) parts.push({ title: g.title, blocks: g.blocks });
      } else {
        parts.push({ title: null, blocks: read(root, []) });
        behind(root);
        for (const tab of mine) if (tab !== (was || mine[0])) left.add(`the tab “${words(tab.textContent)}”`);
      }
    } else { parts.push({ title: null, blocks: read(root, []) }); behind(root); }
    return { parts, left: [...left] };
  };
})();
