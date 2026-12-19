// OpenRender dashboards: what the page shows, read out for "Turn into" (lib/turn-page.mjs). Put into the page's frame only
// when the server's browser opens it for that (viewer/dash.js, ?take=). Plain data goes back, never markup: the server
// writes the doc or the slides from it.
//
//   __oaTake(busy) -> Promise<{parts: [{title: text | null, blocks}], left: [text]}>
//
// A dashboard with tabs is read tab by tab: each is pressed, and read once its data is in. The blocks are a doc's
// (viewer/doc-md.js: h1-h3, p, bullet, number, table, code, divider, image with a data: or /_blob/ src), and
//   figures {items: [{value, label, sub}]}            cards with one large number
//   drawing {tree, w, h, alt}                         an <svg>, as {t: tag, a: attributes, k: children or text}, its colours worked out
//   legend  {items: [{color, text}]}                  the colours of the drawing after it (or before)
//   shown   {text}                                    what the pickers are set to
// Buttons, fields and pickers stay behind.

(function () {
  "use strict";
  const SKIP = new Set(["SCRIPT", "STYLE", "LINK", "META", "TEMPLATE", "NOSCRIPT", "BUTTON", "INPUT", "TEXTAREA", "OPTION", "DATALIST", "VIDEO", "AUDIO", "OBJECT", "EMBED"]);
  const PAINT = ["fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "fill-opacity", "stroke-opacity", "opacity", "font-size", "font-weight", "font-style", "text-anchor", "dominant-baseline", "letter-spacing", "stop-color", "stop-opacity", "fill-rule", "mix-blend-mode"];
  const PLAIN = { fill: "rgb(0, 0, 0)", stroke: "none", "stroke-width": "1px", "stroke-dasharray": "none", "stroke-linecap": "butt", "stroke-linejoin": "miter", "fill-opacity": "1", "stroke-opacity": "1", opacity: "1", "font-style": "normal", "font-weight": "400", "text-anchor": "start", "dominant-baseline": "auto", "letter-spacing": "normal", "stop-color": "rgb(0, 0, 0)", "stop-opacity": "1", "fill-rule": "nonzero", "mix-blend-mode": "normal" };
  const GEOM = new Set(["x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "width", "height", "d", "points", "dx", "dy", "rotate", "transform", "viewBox", "preserveAspectRatio", "offset", "gradientUnits", "gradientTransform", "clipPathUnits", "maskUnits", "patternUnits", "patternTransform", "clip-path", "mask", "id", "href", "markerWidth", "markerHeight", "refX", "refY", "orient", "marker-end", "marker-start", "textLength", "pathLength"]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const st = (el) => getComputedStyle(el);
  const words = (s) => String(s || "").replace(/\s+/g, " ").trim();
  const clear = (c) => !c || c === "transparent" || /rgba\([^)]*,\s*0\)$/.test(c);

  window.__oaTake = async function (busy) {
    const root = document.getElementById("dash-root"), left = new Set();
    const settle = async () => { for (let i = 0, still = 0; i < 160 && still < 4; i++) { await wait(80); still = busy() ? 0 : still + 1; } };
    await settle();
    document.documentElement.classList.add("oa-print");
    for (const d of root.querySelectorAll("details")) d.open = true;

    const shows = (el) => {
      if (el.hidden || el.classList?.contains("oa-ui") || el.getAttribute("aria-hidden") === "true" && !el.querySelector("svg, canvas, table")) return false;
      const s = st(el);
      return s.display !== "none" && s.visibility !== "hidden" && Number(s.opacity) > 0.02;
    };
    const inline = (el) => /^(inline|contents|ruby)/.test(st(el).display);
    const isBlock = (n) => n.nodeType === 1 && !SKIP.has(n.tagName) && shows(n) && (!inline(n) || ["svg", "CANVAS", "IMG", "TABLE", "SELECT"].includes(n.tagName) || [...n.children].some(isBlock));

    // ---------- words, with what is bold, slanted or a link
    function runs(node) {
      const out = [];
      const base = Number(st(node.nodeType === 1 ? node : node.parentElement).fontWeight) || 400;
      const walk = (n, m) => {
        for (const c of n.childNodes) {
          if (c.nodeType === 3) { const t = c.data.replace(/\s+/g, " "); if (t) out.push({ text: t, ...m }); continue; }
          if (c.nodeType !== 1 || SKIP.has(c.tagName) || c.tagName === "svg" || !shows(c)) continue;
          if (c.tagName === "BR") { out.push({ text: "\n" }); continue; }
          const s = st(c), k = { ...m };
          if (Number(s.fontWeight) >= 600 && base < 600) k.b = true;
          if (s.fontStyle === "italic") k.i = true;
          if (c.tagName === "CODE") k.code = true;
          if (c.tagName === "A" && /^https?:/i.test(c.getAttribute("href") || "")) k.link = c.href;
          // two boxes beside each other are two words
          if (!inline(c) && out.length && !/\s$/.test(out.at(-1).text)) out.push({ text: " " });
          walk(c, k);
          if (!inline(c)) out.push({ text: " " });
        }
      };
      if (node.nodeType === 3) out.push({ text: node.data.replace(/\s+/g, " ") }); else walk(node, {});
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
      const go = (el) => {
        if (el.nodeType === 3) return el.data.trim() ? el.data.replace(/\s+/g, " ") : null;
        if (el.nodeType !== 1 || ++n > 20000) return null;
        const t = el.tagName;
        if (["script", "style", "foreignObject", "animate", "animateTransform", "set"].includes(t)) { if (t === "foreignObject" && words(el.textContent)) left.add("words set inside a drawing"); return null; }
        const s = st(el), a = {};
        if (s.display === "none" && !el.closest("defs")) return null;
        for (const at of el.attributes) if (GEOM.has(at.name)) a[at.name] = at.value;
        if (!["title", "desc", "defs"].includes(t)) for (const p of PAINT) {
          if (p.startsWith("stop") !== (t === "stop")) continue;
          const v = s.getPropertyValue(p);
          if (v && v !== PLAIN[p] && !(p.startsWith("stroke-") && s.stroke === "none") && !(/^(font|text|dominant|letter)/.test(p) && !["text", "tspan"].includes(t))) a[p] = v;
        }
        if (t === "text" || t === "tspan") { if (/serif/i.test(s.fontFamily) && !/sans-serif/i.test(s.fontFamily)) a["font-family"] = "serif"; }
        if (!a.transform && s.transform && s.transform !== "none" && t !== "svg") a.transform = s.transform;
        const k = [...el.childNodes].map(go).filter((x) => x != null);
        return { t, a, ...(k.length ? { k } : {}) };
      };
      return go(svg);
    }
    const altOf = (el) => words(el.getAttribute("aria-label") || el.getAttribute("alt") || el.querySelector?.("title")?.textContent || "").slice(0, 300);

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
      return { type: "legend", items: items.map(({ b, text: t }) => ({ color: clear(st(b).backgroundColor) ? st(b).borderTopColor : st(b).backgroundColor, text: t })) };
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
      const texts = [];
      const walk = (n) => { for (const c of n.childNodes) { if (c === big) { texts.push(null); continue; } if (c.nodeType === 3) { if (words(c.data)) texts.push(words(c.data)); continue; } if (c.nodeType !== 1 || SKIP.has(c.tagName) || c.tagName === "svg" || !shows(c)) continue; if (c.contains(big) || [...c.children].some(isBlock)) walk(c); else { const w = runs(c).map((r) => r.text).join(""); if (w) texts.push(w); } } };
      if (big === el) texts.push(null); else walk(el);
      const at = texts.indexOf(null), over = texts.slice(0, at), under = texts.slice(at + 1);
      const small = words(texts.filter(Boolean).join(" "));
      if (!small && big === el) return null;
      return { value: words(big.textContent), label: over.length ? over.join(" ") : under.shift() || "", sub: under.join(" ") };
    }

    // ---------- the page, block by block
    function read(el, out) {
      const push = (b) => { if (b) out.push(b); };
      const kids = (n) => { for (const c of n.childNodes) one(c); };
      const one = (n) => {
        if (n.nodeType === 3) { if (words(n.data)) push({ type: "p", inl: runs(n) }); return; }
        if (n.nodeType !== 1) return;
        const t = n.tagName;
        if (t === "SELECT") { if (shows(n) && n.selectedOptions[0]) push({ type: "shown", text: `${words(n.getAttribute("aria-label") || (n.closest("label") ? [...n.closest("label").childNodes].filter((c) => c.nodeType === 3).map((c) => c.data).join(" ") : ""))}\u0001${words(n.selectedOptions[0].textContent)}` }); left.add("the pickers and buttons"); return; }
        if (["BUTTON", "INPUT", "TEXTAREA"].includes(t) && shows(n)) { left.add("the pickers and buttons"); return; }
        if (t === "LABEL" && shows(n) && (n.getAttribute("for") || n.querySelector("select, input, textarea"))) { for (const c of n.querySelectorAll("select, input, textarea")) one(c); return; }
        if (SKIP.has(t) || !shows(n)) { if ((t === "VIDEO" || t === "AUDIO") && shows(n)) left.add("a video or a sound"); return; }
        if (n.getAttribute("role") === "tablist") return;
        if (t === "svg") {
          const b = n.getBoundingClientRect();
          if (b.width < 60 || b.height < 24) return;
          const tr = tree(n);
          if (tr && tr.k) push({ type: "drawing", tree: tr, w: Math.round(b.width), h: Math.round(b.height), alt: altOf(n) });
          return;
        }
        if (t === "CANVAS") { try { const b = n.getBoundingClientRect(); push({ type: "image", src: n.toDataURL("image/png"), alt: altOf(n), w: Math.round(b.width) }); } catch { left.add("a drawing that can't be read"); } return; }
        if (t === "IMG") { const b = n.getBoundingClientRect(); if (b.width >= 40 && b.height >= 24) push({ type: "image", src: n.getAttribute("src") || "", alt: altOf(n) }); return; }
        if (t === "IFRAME") { left.add("a page shown inside it"); return; }
        if (/^H[1-6]$/.test(t)) { const inl = runs(n); if (inl.length) push({ type: `h${Math.min(3, Number(t[1]))}`, inl: inl.map(({ b, ...r }) => r) }); return; }
        if (t === "TABLE") { table(n, push); return; }
        if (t === "UL" || t === "OL") { for (const li of n.children) if (li.tagName === "LI" && shows(li)) { if ([...li.children].some((c) => isBlock(c) && !["UL", "OL", "P", "DIV", "SPAN"].includes(c.tagName))) { kids(li); continue; } const inl = runs(li); if (inl.length) push({ type: t === "OL" ? "number" : "bullet", inl }); } return; }
        if (t === "HR") { push({ type: "divider" }); return; }
        if (t === "PRE") { if (words(n.textContent)) push({ type: "code", lang: "", text: n.textContent.trim() }); return; }
        const lg = legend(n);
        if (lg) { push(lg); return; }
        const fig = figure(n);
        if (fig) { const was = out.at(-1); if (was?.type === "figures") was.items.push(fig); else push({ type: "figures", items: [fig] }); return; }
        const inner = [...n.children].some(isBlock);
        if (!inner) { const inl = runs(n); if (inl.length) push({ type: n.tagName === "BLOCKQUOTE" ? "quote" : "p", inl }); return; }
        // a short row of words: one line
        const s = st(n);
        if (/flex|grid/.test(s.display) && !n.querySelector("svg, canvas, img, table, select, button, h1, h2, h3, ul, ol, p") && words(n.textContent).length <= 140 && n.getBoundingClientRect().height <= 2.6 * size(n) * 1.4) {
          const bits = [...n.children].filter(shows).map((c) => runs(c)).filter((r) => r.length);
          if (bits.length) push({ type: "p", inl: bits.flatMap((r, i) => (i ? [{ text: " · " }, ...r] : r)) });
          return;
        }
        // words loose between blocks belong together
        let loose = [];
        const flush = () => { if (loose.length) { const box = document.createElement("span"); const inl = loose.flatMap((c) => runs(c)); if (inl.some((r) => words(r.text))) push({ type: "p", inl }); box.remove(); loose = []; } };
        for (const c of n.childNodes) {
          if (c.nodeType === 3 || (c.nodeType === 1 && !isBlock(c) && !SKIP.has(c.tagName) && shows(c))) { if (words(c.textContent)) loose.push(c); continue; }
          flush(); one(c);
        }
        flush();
      };
      kids(el);
      return out;
    }
    function table(n, push) {
      const rows = [], nums = [];
      let head = 0;
      for (const tr of n.rows) {
        if (!shows(tr)) continue;
        const cells = [];
        for (const c of tr.cells) { cells.push(runs(c).map((r) => ({ ...r, text: r.text.replace(/\n/g, " ") }))); for (let i = 1; i < Math.min(12, c.colSpan); i++) cells.push([]); if (/right|end/.test(st(c).textAlign)) nums[cells.length - 1] = (nums[cells.length - 1] || 0) + 1; }
        if (!cells.some((c) => c.length)) continue;
        if (rows.length === head && [...tr.cells].every((c) => c.tagName === "TH")) head++;
        rows.push(cells);
      }
      if (!rows.length) return;
      const cols = Math.max(...rows.map((r) => r.length));
      for (const r of rows) while (r.length < cols) r.push([]);
      if (n.caption && words(n.caption.textContent)) push({ type: "p", inl: runs(n.caption) });
      push({ type: "table", rows: head === 1 ? rows : head ? rows.slice(head - 1) : [Array.from({ length: cols }, () => []), ...rows], right: Array.from({ length: cols }, (_, i) => (nums[i] || 0) > rows.length / 2) });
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
        for (const tab of mine) if (tab !== (was || mine[0])) left.add(`the tab “${words(tab.textContent)}”`);
      }
    } else parts.push({ title: null, blocks: read(root, []) });
    return { parts, left: [...left] };
  };
})();
