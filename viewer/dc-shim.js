// OpenRender board shim. Our own code, written from the board file format; it stands in for the
// runtime a board loads as "./support.js". The server answers every support.js request with this file, after a
// line that sets the design's tweaks (window.__OPENRENDER_TWEAKS).
//
// A board file is plain HTML:
//   <x-dc> <helmet> head things: font links, styles </helmet> the screen, in HTML and CSS </x-dc>
//   <script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":390,"height":844}}'>
//     class Component extends DCLogic { renderVals() { return {}; } }
//   </script>
//
// What the shim does:
//   1. <x-dc> takes no box of its own, so the screen lays out as if it sat in <body>.
//   2. The <helmet> contents move into <head>.
//   3. The x-dc script runs against a small DCLogic base class, and its values are read.
//      Boards whose renderVals() returns values are not filled in yet: the shim says so in the console.
//   4. A click on a link to another board (".dc.html") is passed to the viewer, which opens that board,
//      so a board can be walked as a prototype. Other links do nothing.
//   5. The shim tells the viewer when the board is drawn (fonts included), and its background colour.
//   6. The design's tweaks set CSS custom properties (--name) and data-name attributes on <html>.
//   7. The viewer can look inside the board and change it live (inspect.js): it asks, by message, for the element
//      at a point, the tree of elements, an element's styles, and sends changes to show at once. Elements are named
//      by their path among element children from <body> (helmet, script, style, link, meta, template, noscript,
//      title and base not counted), as viewer/board-source.js names them in the file.
//   8. Slides (viewer/slide-layouts.js) load it too. ?present (presenting) and ?measure (exporting) hide the empty
//      placeholders; the player asks for the elements two slides share and moves them (Magic move); ?measure posts
//      where every text, shape, picture and table sits, with its font and colours, for the PowerPoint export.
//   9. On a design, a board that takes the pointer (being edited, or played in place) passes a right press (on a Mac,
//      a Ctrl+press too) and its contextmenu to the viewer, which pans with it or opens its menu (edit.js). The viewer
//      turns this on with a "pan" message, so a board played full window or a slide keeps its own right-click.
//  10. A board played full window passes Escape, ← →, Page Up and Down and N to the viewer (after a "keys" message),
//      so the screens can be walked from the keyboard after a click inside one.
(function () {
  "use strict";
  var style = document.createElement("style");
  style.textContent = "x-dc{display:contents}helmet{display:none}[data-oa-editing]{outline:none;cursor:text}" +
    // A layout's empty picture says how to fill it (not when presenting or exporting).
    "html:not(.oa-present) body.slide div[data-oa-image]:empty::before{content:\"Double-click to add a picture\";font-size:28px}" +
    // A bare <aside> or <aside class="notes"> on a slide is speaker notes (as in reveal.js), never shown on the slide.
    "body.slide aside:not([class]),body.slide aside.notes{display:none!important}";
  (document.head || document.documentElement).appendChild(style);
  var QUERY = location.search || "";
  if (/[?&](present|measure)\b/.test(QUERY)) document.documentElement.classList.add("oa-present");

  function post(msg) {
    try { parent.postMessage(Object.assign({ source: "oa-board", board: boardName() }, msg), "*"); } catch (e) {}
  }

  function boardName() {
    var parts = location.pathname.split("/");
    return decodeURIComponent(parts[parts.length - 1] || "");
  }

  // A script of the board that throws is told to the page (viewer/broken.js shows it): each message once, 20 at most, so a
  // loop of them is one. run: this load of the board, so the page knows an old error from a new one.
  var RUN = Math.random().toString(36).slice(2), told = {}, tells = 0;
  function tellError(message, line) {
    message = String(message || "An error without a message").slice(0, 500);
    if (/^ResizeObserver loop/.test(message) || told[message + "|" + line] || tells >= 20) return;
    told[message + "|" + line] = 1; tells++;
    post({ type: "error", run: RUN, message: message, line: line || 0 });
  }
  window.addEventListener("error", function (e) {
    if (e.target && e.target.tagName) return;        // a picture or a file that did not load
    var own = String(e.filename || "").split(/[?#]/)[0] === location.href.split(/[?#]/)[0];
    tellError(e.message === "Script error." ? "A script from another site stopped with an error" : String(e.message || "").replace(/^Uncaught (Error: )?/, ""), own ? e.lineno : 0);
  });
  window.addEventListener("unhandledrejection", function (e) { tellError(e.reason && e.reason.message ? e.reason.message : e.reason, 0); });

  // ---------- tweaks

  function setTweaks(t) {
    if (!t) return;
    var root = document.documentElement, k;
    for (k in t.vars || {}) {
      if (t.vars[k] == null || t.vars[k] === "") root.style.removeProperty("--" + k);
      else root.style.setProperty("--" + k, String(t.vars[k]));
    }
    for (k in t.attrs || {}) {
      if (t.attrs[k] == null) root.removeAttribute("data-" + k);
      else root.setAttribute("data-" + k, String(t.attrs[k]));
    }
    // A deck on a design system with a display or heading face: its titles in that face. :where() so any font the
    // deck itself gives a title still wins; decks made before have no such rule in their theme.css, so it is here.
    var head = root.style.getPropertyValue("--font-heading"), st = document.querySelector("style[data-oa-heading]");
    if (head && !st) {
      st = document.createElement("style");
      st.setAttribute("data-oa-heading", "");
      st.textContent = ":where(.t-display, .t-h1, .t-h2, .t-h3) { font-family: var(--font-heading); }";
      var h = document.head || root;
      h.insertBefore(st, h.firstChild);
    } else if (!head && st) st.remove();
  }
  try { setTweaks(window.__OPENRENDER_TWEAKS); } catch (e) {}

  // The design system's tokens.css, swapped in place when the system changes (or another is picked): the new sheet
  // loads first and the old one goes after, so nothing flashes and the board's scripts keep running.
  function setSystem(href) {
    var head = document.head || document.documentElement;
    var old = [].slice.call(document.querySelectorAll("link[data-oa-ds]"));
    if (!href) { old.forEach(function (l) { l.remove(); }); return; }
    var l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = href;
    l.setAttribute("data-oa-ds", "");
    var done = function () { old.forEach(function (o) { if (o !== l) o.remove(); }); requestAnimationFrame(function () { post({ type: "bg", bg: background() }); }); };
    l.onload = done;
    l.onerror = done;
    if (old.length) old[0].after(l); else head.insertBefore(l, head.firstChild);
  }

  function DCLogic(props) {
    this.props = props || {};
    this.state = {};
  }
  DCLogic.prototype.renderVals = function () { return {}; };
  DCLogic.prototype.setState = function (patch) { Object.assign(this.state, patch || {}); };
  window.DCLogic = DCLogic;

  function runScripts() {
    var blocks = document.querySelectorAll('script[type="text/x-dc"]');
    for (var i = 0; i < blocks.length; i++) {
      var el = blocks[i], props = {};
      try { props = JSON.parse(el.getAttribute("data-props") || "{}"); } catch (e) {}
      try {
        // The block declares a class named Component; hand it back to us.
        var Component = new Function("DCLogic", el.textContent + "\n;return typeof Component === 'function' ? Component : null;")(DCLogic);
        if (!Component) continue;
        var vals = new Component(props).renderVals() || {};
        if (Object.keys(vals).length) {
          console.warn("[openrender] this board computes values (" + Object.keys(vals).join(", ") + "); the shim does not fill them in yet");
        }
      } catch (e) {
        console.warn("[openrender] board script failed:", e);
        tellError(e && e.message ? e.message : e, 0);
      }
    }
  }

  function liftHelmet() {
    var helmets = document.querySelectorAll("x-dc > helmet, helmet");
    for (var i = 0; i < helmets.length; i++) {
      var h = helmets[i];
      while (h.firstChild) document.head.appendChild(h.firstChild);
      h.remove();
    }
  }

  document.addEventListener("click", function (ev) {
    if (editing) return;
    var a = ev.target && ev.target.closest ? ev.target.closest("a[href]") : null;
    if (!a) return;
    ev.preventDefault();
    var href = a.getAttribute("href") || "";
    // href="#play-Detail.dc.html" (what a duplicated page's links become) or "#play-Detail": that board.
    var play = /^#play-(.+)$/.exec(href);
    if (play) post({ type: "navigate", href: play[1], byName: true });
    else if (/\.dc\.html(?:[?#].*)?$/.test(href)) post({ type: "navigate", href: href.replace(/[?#].*$/, "") });
    // href="#Detail": another board by its name (the page plays it when there is one by that name).
    else if (/^#[^#\s]+$/.test(href)) post({ type: "navigate", href: href.slice(1), byName: true });
  }, true);

  // Where the page's links are, for the player: it shows the slide under its own clicks, so a click on one is its to take.
  function linkRects() {
    var out = [], as = document.querySelectorAll("a[href]");
    for (var i = 0; i < as.length && out.length < 300; i++) {
      var href = as[i].getAttribute("href") || "", inner = as[i].querySelectorAll("img, svg, div, video");
      if (!/^(https?:|mailto:|tel:|#slide-)/i.test(href)) continue;
      var rs = [].slice.call(as[i].getClientRects());
      for (var j = 0; j < inner.length && j < 20; j++) rs.push(inner[j].getBoundingClientRect());
      for (var k = 0; k < rs.length; k++) if (rs[k].width && rs[k].height) out.push({ x: rs[k].left, y: rs[k].top, w: rs[k].width, h: rs[k].height, href: href.slice(0, 4000) });
    }
    return out;
  }

  // A slide's films, for the player (it takes the clicks): where they are, play or pause one, and when the slide shows
  // or goes, those marked autoplay start from the beginning and every one stops.
  function films() { return [].slice.call(document.querySelectorAll("video")).slice(0, 20); }
  function filmRects() {
    var out = [], vs = films();
    for (var i = 0; i < vs.length; i++) { var r = vs[i].getBoundingClientRect(); if (r.width && r.height) out.push({ i: i, x: r.left, y: r.top, w: r.width, h: r.height }); }
    return out;
  }
  function film(i, act) {
    var v = films()[i];
    if (!v) return null;
    if (act === "pause" || (act === "toggle" && !v.paused)) { v.pause(); return "paused"; }
    var p = v.play();
    if (p && p.catch) p.catch(function () {});
    return "playing";
  }
  // In a show the slides ahead are loaded beforehand: a film there doesn't play (nor sound) until its slide shows.
  var FILMS_ON = !/[?&]present\b/.test(QUERY);
  if (!FILMS_ON) document.addEventListener("play", function (e) { if (!FILMS_ON && e.target && e.target.tagName === "VIDEO") e.target.pause(); }, true);
  function filmsShown(on) {
    FILMS_ON = !!on;
    var vs = films();
    for (var i = 0; i < vs.length; i++) {
      if (!on) { vs[i].pause(); continue; }
      if (vs[i].hasAttribute("autoplay")) { try { vs[i].currentTime = 0; } catch (e) {} var p = vs[i].play(); if (p && p.catch) p.catch(function () {}); }
    }
    return vs.length;
  }

  // The links to other artboards (what Play follows): the link's path, where it points and its box, for the arrows
  // the canvas draws from a linked button to its screen (link-arrows.js).
  function boardLinks() {
    var out = [], as = document.querySelectorAll("a[href]");
    for (var i = 0; i < as.length && out.length < 200; i++) {
      var href = as[i].getAttribute("href") || "";
      if (!/^#play-.|\.dc\.html(?:[?#].*)?$|^#[^#\s]+$/.test(href) || /^#slide-/.test(href)) continue;
      var r = as[i].getBoundingClientRect(), inner = as[i].querySelectorAll("*");
      var x0 = r.width ? r.left : Infinity, y0 = r.width ? r.top : Infinity, x1 = r.width ? r.right : -Infinity, y1 = r.width ? r.bottom : -Infinity;
      for (var j = 0; j < inner.length && j < 20; j++) { var q = inner[j].getBoundingClientRect(); if (q.width && q.height) { x0 = Math.min(x0, q.left); y0 = Math.min(y0, q.top); x1 = Math.max(x1, q.right); y1 = Math.max(y1, q.bottom); } }
      var path = pathOf(as[i]);
      if (path && x1 > x0) out.push({ path: path, href: href.slice(0, 400), x: x0 + scrollX, y: y0 + scrollY, w: x1 - x0, h: y1 - y0 });
    }
    return out;
  }

  // The colour behind the top of the screen, so the viewer can stand a plain box of it in for the board when it
  // is too small to be worth drawing.
  function background() {
    try {
      var el = document.elementFromPoint(6, 6);
      while (el && el.nodeType === 1) {
        var c = getComputedStyle(el).backgroundColor;
        if (c && c !== "transparent" && !/^rgba\(.*,\s*0\)$/.test(c)) return c;
        el = el.parentElement;
      }
    } catch (e) {}
    return "";
  }

  // ---------- looking inside: paths, the tree, an element's styles

  var SKIP = { HELMET: 1, SCRIPT: 1, STYLE: 1, LINK: 1, META: 1, TEMPLATE: 1, NOSCRIPT: 1, TITLE: 1, BASE: 1, HEAD: 1 };
  function kids(el) {
    var out = [];
    for (var c = el.firstElementChild; c; c = c.nextElementSibling) if (!SKIP[c.tagName.toUpperCase()]) out.push(c);
    return out;
  }
  function tagOf(el) { return el.tagName.toLowerCase(); }
  function nodeAt(path) {
    var n = document.body;
    if (!n || !path) return null;
    for (var i = 0; i < path.length; i++) {
      var k = kids(n);
      if (path[i] < 0 || path[i] >= k.length) return null;
      n = k[path[i]];
    }
    return n;
  }
  function pathOf(el) {
    var out = [];
    while (el && el !== document.body) {
      var p = el.parentElement;
      if (!p) return null;
      var i = kids(p).indexOf(el);
      if (i < 0) return null;
      out.unshift(i);
      el = p;
    }
    return el === document.body ? out : null;
  }
  // An element's words, n letters at most. Parts that aren't letters in a line (cells, paragraphs) have a space between.
  var INLINE = /^(a|abbr|b|bdi|bdo|cite|code|em|font|i|kbd|mark|q|s|samp|small|span|strike|strong|sub|sup|time|u|var)$/;
  function words(el, n) {
    var t = "";
    var add = function (s) { s = s.replace(/\s+/g, " "); t += !t || t.charAt(t.length - 1) === " " ? s.replace(/^ /, "") : s; };
    var walk = function (p) {
      for (var c = p.firstChild; c && t.length <= n; c = c.nextSibling) {
        if (c.nodeType === 3) add(c.nodeValue);
        if (c.nodeType !== 1 || /^(script|style)$/.test(tagOf(c))) continue;
        var gap = INLINE.test(tagOf(c)) ? "" : " ";
        add(gap); walk(c); add(gap);
      }
    };
    walk(el);
    return t.slice(0, n).trim();
  }
  function ownText(el) {
    for (var c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 3 && /\S/.test(c.nodeValue)) return true;
    return false;
  }
  function isLeaf(el) {
    for (var c = el.firstElementChild; c; c = c.nextElementSibling) if (c.tagName !== "BR") return false;
    return true;
  }
  // Words with marks in them (<h1>Fresh <em>bread</em> today</h1>): only inline elements inside, and words.
  function isInline(el) {
    if (isLeaf(el)) return false;
    var ok = function (p) { for (var c = p.firstElementChild; c; c = c.nextElementSibling) if (c.tagName !== "BR" && !(INLINE.test(tagOf(c)) && ok(c))) return false; return true; };
    return ok(el) && /\S/.test(el.textContent || "");
  }
  // Their words with the marks, as the file keeps them (board-source.js takes only these): inline elements with their
  // own attributes but handlers and ours, line breaks, words; anything else only its words.
  function inlineHtml(p) {
    var esc = function (t) { return t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\u00a0/g, "&nbsp;"); };
    var out = "";
    for (var c = p.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) {
        // The browser types a non-breaking space for a space next to a mark: a plain one, as it was
        var t = c.nodeValue;
        if (c.nextSibling && /[^ \u00a0]\u00a0$/.test(t)) t = t.slice(0, -1) + " ";
        if (c.previousSibling && /^\u00a0[^ \u00a0]/.test(t)) t = " " + t.slice(1);
        out += esc(t);
      } else if (c.nodeType !== 1) continue;
      else if (c.tagName === "BR") out += "<br>";
      else if (INLINE.test(tagOf(c))) {
        var at = "";
        for (var i = 0; i < c.attributes.length; i++) {
          var a = c.attributes[i];
          if (/^on/i.test(a.name) || /^(contenteditable|data-oa-)/i.test(a.name)) continue;
          at += " " + a.name + '="' + a.value.replace(/&/g, "&amp;").replace(/"/g, "&quot;") + '"';
        }
        out += "<" + tagOf(c) + at + ">" + inlineHtml(c) + "</" + tagOf(c) + ">";
      } else out += esc(c.textContent || "");
    }
    return out;
  }

  var MAX_NODES = 6000;
  function tree() {
    var count = 0;
    var walk = function (el) {
      count++;
      var cs = getComputedStyle(el), t = tagOf(el);
      var n = { t: t, d: cs.display, f: cs.flexDirection, x: words(el, 48), h: ownText(el) ? 1 : 0, k: [] };
      var a = {};
      if (el.getAttribute("type")) a.type = el.getAttribute("type");
      if (el.getAttribute("role")) a.role = el.getAttribute("role");
      if (el.hasAttribute("data-oa-locked")) a.locked = 1;
      if (el.hasAttribute("data-oa-image")) a.img = 1;
      else if (el.hasAttribute("data-oa-placeholder")) a.ph = 1;
      if (el.hasAttribute("data-oa-shape")) a.shape = el.getAttribute("data-oa-shape") || "rect";
      n.a = a;
      if (t !== "svg" && count < MAX_NODES) {
        var ks = kids(el);
        for (var i = 0; i < ks.length && count < MAX_NODES; i++) n.k.push(walk(ks[i]));
      }
      return n;
    };
    var top = kids(document.body), out = [];
    for (var i = 0; i < top.length; i++) out.push(walk(top[i]));
    return out;
  }

  function rectOf(el) {
    var r = el.getBoundingClientRect();
    // x-dc and other display: contents boxes have no box of their own: use their children's.
    if (!r.width && !r.height && getComputedStyle(el).display === "contents") {
      var ks = kids(el), x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (var i = 0; i < ks.length; i++) {
        var q = rectOf(ks[i]);
        x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x + q.w); y1 = Math.max(y1, q.y + q.h);
      }
      if (x0 < Infinity) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
  }

  var PROPS = ["display", "position", "font-family", "font-weight", "font-size", "font-style", "line-height", "letter-spacing",
    "color", "text-align", "text-decoration-line", "width", "height", "flex-grow", "flex-direction", "flex-wrap", "gap", "row-gap",
    "column-gap", "align-items", "justify-content", "padding-top", "padding-right", "padding-bottom", "padding-left",
    "margin-top", "margin-right", "margin-bottom", "margin-left", "background-color", "background-image", "opacity",
    "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius",
    "border-top-style", "border-top-width", "border-top-color", "list-style-type", "top", "left", "box-shadow", "z-index", "transform", "zoom",
    "box-sizing", "border-left-width", "border-right-width", "border-bottom-width", "object-fit"];
  var INHERITED = ["font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "color", "text-align",
    "text-transform", "white-space", "word-spacing", "list-style-type", "cursor", "visibility"];

  // The design system's colours an element shows, {property: name}: what sets the colour, on the element or in a rule of
  // the page, says var(--name), and that is the colour it has. An inherited colour is its nearest parent's that sets it.
  var SET_BY = { "color": ["color"], "background-color": ["background-color", "background"], "border-top-color": ["border-top-color", "border-color", "border-top", "border"] };
  var ink = null, colourRules = { of: [], list: [] };
  function plain(v) {
    if (!ink) try { ink = document.createElement("canvas").getContext("2d"); } catch (e) {}
    if (!ink || !v) return "";
    ink.fillStyle = "#010203"; ink.fillStyle = String(v).trim();
    return ink.fillStyle === "#010203" ? "" : ink.fillStyle;
  }
  function rulesNow() {
    var of = [], i;
    for (i = 0; i < document.styleSheets.length; i++) { try { of.push(document.styleSheets[i], document.styleSheets[i].cssRules.length); } catch (e) {} }
    if (of.length === colourRules.of.length && of.every(function (x, n) { return x === colourRules.of[n]; })) return colourRules.list;
    var list = [];
    (function add(rules) {
      for (var n = 0; n < rules.length; n++) {
        var r = rules[n];
        if (r.selectorText && r.style && /var\(/.test(r.cssText)) list.push(r);
        if (r.cssRules && r.cssRules.length && (!r.media || matchMedia(r.media.mediaText).matches)) add(r.cssRules);
      }
    }).call(null, of.reduce(function (all, s) { return typeof s === "number" ? all : all.concat([].slice.call(s.cssRules)); }, []));
    colourRules = { of: of, list: list.reverse() };
    return colourRules.list;
  }
  function nameIn(style, prop, el, want) {
    var keys = SET_BY[prop];
    for (var k = 0; k < keys.length; k++) {
      var v = style.getPropertyValue(keys[k]);
      if (!v) continue;
      var names = v.match(/var\(\s*--[^\s,)]+/g) || [];
      for (var n = 0; n < names.length; n++) {
        var name = names[n].replace(/^var\(\s*--/, "").replace(/\\/g, "");
        if (plain(getComputedStyle(el).getPropertyValue("--" + name)) === want) return name;
      }
      return null;            // set, and to a colour of its own
    }
    return undefined;
  }
  function namesOf(el) {
    var out = {}, rules = null;
    Object.keys(SET_BY).forEach(function (prop) {
      var want = plain(getComputedStyle(el).getPropertyValue(prop));
      if (!want || /^rgba\(.*, 0\)$/.test(want)) return;
      for (var a = el; a && a !== document.documentElement; a = prop === "color" ? a.parentElement : null) {
        var got = nameIn(a.style, prop, a, want);
        for (var i = 0; got === undefined && i < (rules = rules || rulesNow()).length; i++) {
          var hit = false;
          try { hit = a.matches(rules[i].selectorText); } catch (e) {}
          if (hit) got = nameIn(rules[i].style, prop, a, want) || undefined;
        }
        if (got) out[prop] = got;
        if (got !== undefined || plain(getComputedStyle(a).getPropertyValue(prop)) !== want) return;
      }
    });
    return out;
  }

  function info(path) {
    var el = nodeAt(path);
    if (!el) return null;
    var cs = getComputedStyle(el), c = {};
    for (var i = 0; i < PROPS.length; i++) c[PROPS[i]] = cs.getPropertyValue(PROPS[i]);
    var p = el.parentElement, pcs = p ? getComputedStyle(p) : null;
    // What it takes from its parents: inherited properties set in a parent's own style, nearest parent first.
    var inherited = [], seen = {};
    for (i = 0; i < el.style.length; i++) seen[el.style[i]] = 1;
    for (var a = p; a && a !== document.documentElement; a = a.parentElement) {
      var decls = [];
      for (var j = 0; j < INHERITED.length; j++) {
        var prop = INHERITED[j], v = a.style ? a.style.getPropertyValue(prop) : "";
        if (v && !seen[prop]) { decls.push([prop, v]); seen[prop] = 1; }
      }
      if (decls.length) inherited.push({ tag: tagOf(a), decls: decls });
    }
    var attrs = {};
    ["href", "src", "alt", "aria-label", "type", "role", "target", "data-oa-locked", "class", "id", "data-oa-placeholder", "data-oa-image", "data-oa-shape", "data-oa-chart"].forEach(function (n) { if (el.hasAttribute(n)) attrs[n] = el.getAttribute(n); });
    return {
      path: path, tag: tagOf(el), rect: rectOf(el), style: el.getAttribute("style") || "", leaf: isLeaf(el), inline: isInline(el),
      text: isLeaf(el) ? (el.innerText != null ? el.innerText : el.textContent) : words(el, 200), cs: c,
      parent: p && p !== document.body ? { tag: tagOf(p), display: pcs.display, dir: pcs.flexDirection } : null,
      inherited: inherited, attrs: attrs, kids: kids(el).length, near: wordBoxes(el), names: namesOf(el),
    };
  }

  // Where the words around an element are, a box per line: its tool bar keeps off them (inspect.js). An empty
  // placeholder's grey words are its first line.
  function wordBoxes(el) {
    var out = [], most = 400, w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), n, range = document.createRange(), i, r;
    while ((n = w.nextNode()) && out.length < most) {
      var pe = n.parentElement;
      if (!/\S/.test(n.nodeValue) || el.contains(n) || !pe || /^(SCRIPT|STYLE|TEMPLATE)$/.test(pe.tagName)) continue;
      range.selectNodeContents(n);
      var rs = range.getClientRects();
      for (i = 0; i < rs.length && out.length < most; i++) if (rs[i].width && rs[i].height) out.push({ x: rs[i].left + scrollX, y: rs[i].top + scrollY, w: rs[i].width, h: rs[i].height });
    }
    var ph = document.querySelectorAll("[data-oa-placeholder]:empty");
    for (i = 0; i < ph.length && out.length < most; i++) {
      if (ph[i] === el || el.contains(ph[i]) || ph[i].contains(el)) continue;
      r = rectOf(ph[i]);
      var cs = getComputedStyle(ph[i]), line = (parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 16) * 1.3) + (parseFloat(cs.paddingTop) || 0);
      if (r.w && r.h) out.push({ x: r.x, y: r.y, w: r.w, h: Math.min(r.h, line) });
    }
    return out;
  }

  // ---------- changing it live

  function apply(path, ch) {
    var el = nodeAt(path);
    if (!el || !ch) return null;
    var k;
    if (ch.text != null && isLeaf(el)) {
      var lines = String(ch.text).split("\n");
      while (el.firstChild) el.removeChild(el.firstChild);
      for (var i = 0; i < lines.length; i++) {
        if (i) el.appendChild(document.createElement("br"));
        el.appendChild(document.createTextNode(lines[i]));
      }
    }
    if (ch.css != null) {
      if (String(ch.css).trim()) el.setAttribute("style", ch.css); else el.removeAttribute("style");
    } else if (ch.style) {
      for (k in ch.style) {
        if (ch.style[k] == null || ch.style[k] === "") el.style.removeProperty(k);
        else el.style.setProperty(k, String(ch.style[k]).replace(/\s*!important\s*$/i, ""));
      }
      if (!el.getAttribute("style")) el.removeAttribute("style");
    }
    for (k in ch.attrs || {}) {
      if (/^on/i.test(k)) continue;
      if (ch.attrs[k] == null) el.removeAttribute(k); else el.setAttribute(k, ch.attrs[k]);
    }
    return info(path);
  }

  // Typing over an element's words, in place. Enter, Escape or a click elsewhere leaves it and keeps them (⌘Z on
  // the page takes them back).
  var editing = null;
  var tabbed = [];
  // On a slide, keys pressed here while nothing is being typed in (the page gave the slide the keyboard and asked
  // it to type in an element; the ask is on its way): kept a moment, and typed in that element once it is ready.
  // A design's board is left alone (its own fields and scripts take keys).
  var early = [];
  var TYPED = { Tab: 1, Backspace: 1, Delete: 1, Enter: 1, Escape: 1, ArrowLeft: 1, ArrowRight: 1, Home: 1, End: 1 };
  // Just after typing starts, keys reach this element two ways: the ones the page caught before the slide had the
  // keyboard come as messages (type), the rest are pressed here. The browser runs a key pressed here before a
  // message that is already waiting, so for a moment both are held, put in the order they were pressed (each has
  // its time, a clock both sides share) and typed in that order.
  var held = [], settleUntil = 0, flushT = null;
  function nowAbs() { return performance.timeOrigin + performance.now(); }
  function hold(k, t) {
    held.push({ k: k, t: t, n: held.length });
    settleUntil = Math.max(settleUntil, nowAbs() + 150);
    if (flushT) clearTimeout(flushT);
    flushT = setTimeout(flushHeld, 40);
  }
  function flushHeld() {
    if (flushT) { clearTimeout(flushT); flushT = null; }
    if (!held.length) return;
    var hs = held.sort(function (a, b) { return a.t - b.t || a.n - b.n; });
    held = [];
    typeKeys(hs.map(function (x) { return x.k; }), hs.map(function (x) { return x.t; }));
  }
  function isTypedKey(e) {
    if (e.metaKey || e.ctrlKey || e.isComposing || (e.altKey && e.key.length !== 1)) return false;
    return e.key.length === 1 || !!TYPED[e.key];
  }
  // The page is about to open words for typing here (a double-click on a design's text): keys that reach the board
  // before that are kept, as on a slide, and typed in once it is open (expect).
  var expectUntil = 0;
  document.addEventListener("keydown", function (e) {
    if (!document.body || !(document.body.classList.contains("slide") || nowAbs() < expectUntil)) return;
    if (editing) {
      // Typing has just started (or keys are still held): this key waits its turn with the others.
      if (!held.length && nowAbs() > settleUntil) return;
      if (isTypedKey(e)) { e.preventDefault(); e.stopPropagation(); hold(e.key === "Tab" && e.shiftKey ? "BackTab" : e.key, performance.timeOrigin + e.timeStamp); }
      else flushHeld();
      return;
    }
    if (e.target && e.target.closest && e.target.closest("input, textarea, select, [contenteditable]")) return;
    if (!isTypedKey(e)) return;
    var t = performance.timeOrigin + e.timeStamp;
    early = early.filter(function (x) { return x.t > t - 3000; });
    early.push({ k: e.key === "Tab" && e.shiftKey ? "BackTab" : e.key, t: t });
    e.preventDefault();
  }, true);
  // softKeys: a phone's keyboard is up for the page (its keys come here as "type"); taking the focus from it would
  // drop the keyboard, so the words are typed in without it, also in the next bullet or cell Enter or Tab moves to.
  var softKeys = false;
  // A tap in the words being typed (a phone, whose keyboard is the page's): the caret goes there, the typing goes on.
  function caretTo(x, y) {
    if (!editing || !document.caretRangeFromPoint) return false;
    var c = document.caretRangeFromPoint(x, y);
    if (!c || !editing.el.contains(c.startContainer)) return false;
    c.collapse(true);
    var s = getSelection();
    s.removeAllRanges();
    s.addRange(c);
    return true;
  }
  // The word a caret is in or next to (letters and digits, not the spaces around), as a range; null on none.
  function wordAt(c) {
    var n = c.startContainer, at = c.startOffset;
    if (!n || n.nodeType !== 3 || typeof Intl === "undefined" || !Intl.Segmenter) return null;
    var text = n.data, segs = new Intl.Segmenter(undefined, { granularity: "word" }).segment(text), hit = null;
    for (var seg of segs) {
      var a = seg.index, b = a + seg.segment.length;
      if (!seg.isWordLike) continue;
      if (at >= a && at <= b) { hit = [a, b]; if (at < b) break; }
    }
    if (!hit) return null;
    var r = document.createRange();
    r.setStart(n, hit[0]);
    r.setEnd(n, hit[1]);
    return r;
  }
  function edit(path, initial, point, since, end) {
    expectUntil = 0;
    // Tab moves on here at once and the page asks for each of those cells after: an ask for one of them is
    // answered (the typing stays where it is now); the words and the caret are left be.
    var at = tabbed.indexOf(String(path));
    // One that was left already (Enter ended the list, Escape, a click away) stays closed.
    if (at >= 0) { tabbed.splice(0, at + 1); return !!editing; }
    if (editing && editing.path.join() === String(path)) return true;
    stopEdit(true);
    var el = nodeAt(path);
    var rich = !!el && isInline(el);
    if (!el || !(rich || isLeaf(el))) return false;
    var before = el.innerText;
    // Words with marks: typed in place, the marks kept around the words they are on.
    if (!rich) { try { el.setAttribute("contenteditable", "plaintext-only"); } catch (e) {} }
    if (rich || el.contentEditable !== "plaintext-only") el.setAttribute("contenteditable", "true");
    el.setAttribute("data-oa-editing", "");
    editing = { el: el, path: path, before: before, rich: rich ? el.innerHTML : null, richBefore: rich ? inlineHtml(el) : null };
    if (!softKeys) el.focus();
    try {
      var r = document.createRange();
      r.selectNodeContents(el);
      // A double-click: the word there picked, as a double-click does in any text (else the caret there).
      if (point && document.caretRangeFromPoint) {
        var c = document.caretRangeFromPoint(point.x, point.y);
        if (c && el.contains(c.startContainer)) { c.collapse(true); r = wordAt(c) || c; }
      }
      // Tab to a text on a slide: its words stay, the caret after them.
      if (end) r.collapse(false);
      var s = getSelection();
      s.removeAllRanges();
      s.addRange(r);
    } catch (e) {}
    // Typing on a selected element: the first key replaces its words.
    if (typeof initial === "string" && initial) { try { document.execCommand("insertText", false, initial); } catch (e) {} }
    el.addEventListener("keydown", onEditKey);
    el.addEventListener("blur", onEditBlur);
    el.addEventListener("input", onEditInput);
    // The keys pressed here since the page asked for this (since), in order with the ones still on their way. With
    // no since (the page opened the element itself, after a new bullet or a new table row): the ones pressed in the
    // last moment, while it was being made.
    var from = since != null ? since : nowAbs() - 2000;
    var kept = early.filter(function (x) { return x.t >= from; });
    early = [];
    settleUntil = nowAbs() + 150;
    for (var i = 0; i < kept.length; i++) hold(kept[i].k, kept[i].t);
    return true;
  }
  // Enter: out of the words; on a bullet, a new bullet after it (an empty bullet ends the list instead).
  // An empty bullet after another one ends the list: it goes.
  function enterKey() {
    var ed = editing;
    var isBullet = ed && ed.el.classList && ed.el.classList.contains("oa-bullet");
    var empty = isBullet && ed.el.innerText.replace(/\s+/g, "") === "";
    var prev = isBullet && ed.el.previousElementSibling;
    var afterBullet = !!(prev && prev.classList.contains("oa-bullet"));
    var next = isBullet && ed.el.nextElementSibling;
    var nextBullet = !!(next && next.classList.contains("oa-bullet"));
    // The next bullet is still empty (a layout's "Second point"): typing goes on in it, as Tab does in a table.
    if (nextBullet && next.innerText.replace(/\s+/g, "") === "") {
      var np = pathOf(next);
      // Without a path, "next" would make the page add a table row: just stop typing then.
      if (!np) { stopEdit(true, null); return; }
      stopEdit(true, "next", np);
      unTab(np);
      edit(np);
      tabbed.push(String(np));
      return;
    }
    // An empty bullet ends the list only at its end: one between others just stops typing.
    stopEdit(true, !isBullet ? null : !empty ? "bullet" : afterBullet && !nextBullet ? "bullet-end" : null);
  }
  // Tab and Shift-Tab: in a table cell, the next and the previous cell. Elsewhere on a slide, the next and the
  // previous text on it (the heading, then each bullet), as the slide reads; at either end Tab stays where it is.
  // The next one takes the typing at once, so what is typed next lands there and not on the page; the page writes
  // the one left and asks for this one too (edit() above keeps it as it is).
  function tabKey(back) {
    if (!editing) return;
    var cur = editing.el, t = /^T[DH]$/.test(cur.tagName) && cur.closest("table"), next;
    if (t) {
      var cells = [].slice.call(t.querySelectorAll("th, td")).filter(function (c) { return c.closest("table") === t; });
      next = cells[cells.indexOf(cur) + (back ? -1 : 1)];
      var cp = next && pathOf(next);
      stopEdit(true, back ? "prev" : "next", cp || null);
      if (cp) { unTab(cp); edit(cp); tabbed.push(String(cp)); } else document.body.focus();
      return;
    }
    // A design's board: Tab is the browser's (its fields and scripts may want it).
    if (!document.body.classList.contains("slide")) return;
    // A bullet: Tab one level in, Shift-Tab one out, as in Keynote and PowerPoint (the page writes it, board-edits.js
    // bulletLevel, and typing goes on in it); Shift-Tab at the first level goes to the text before, as other texts do.
    if (cur.classList && cur.classList.contains("oa-bullet") && (!back || bulletLevelOf(cur.style.marginLeft) > 0)) {
      stopEdit(true, back ? "outdent" : "indent");
      return;
    }
    var texts = textStops(), i = texts.indexOf(cur);
    next = i >= 0 ? texts[i + (back ? -1 : 1)] : null;
    var np = next && pathOf(next);
    if (!np) return;
    stopEdit(true, "tab", np);
    unTab(np);
    edit(np, null, null, null, true);
    tabbed.push(String(np));
  }
  // As board-edits.js bulletLevelOf: 1.5em a level from 1.2em, or 46px from 38px.
  function bulletLevelOf(v) {
    v = String(v || "");
    var n = parseFloat(v);
    if (!isFinite(n)) return 0;
    return Math.max(0, Math.round(/em$/i.test(v) ? (n - 1.2) / 1.5 : /px$/i.test(v) ? (n - 38) / 46 : 0));
  }
  // Going back to one the page has not asked for yet (it is behind): that old ask must not keep this one shut.
  function unTab(p) { tabbed = tabbed.filter(function (x) { return x !== String(p); }); }
  var TEXT_TAGS = { H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, P: 1, LI: 1, SPAN: 1, DIV: 1, BLOCKQUOTE: 1, FIGCAPTION: 1, LABEL: 1, SMALL: 1, STRONG: 1, EM: 1, A: 1 };
  // The texts on a slide one can type in, in reading order: leaves that show, not a picture, a shape or a locked
  // one. A table's cells are among them, so Tab from a heading goes into its table (inside, Tab goes cell by cell).
  function textStops() {
    var out = [];
    var all = document.body ? document.body.querySelectorAll("*") : [];
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (!(TEXT_TAGS[el.tagName] || el.tagName === "TD" || el.tagName === "TH") || !isLeaf(el) || el.closest("svg, [data-oa-locked], [data-oa-image], [data-oa-shape]")) continue;
      if (!el.getClientRects().length) continue;
      if (!el.innerText.trim() && !el.hasAttribute("data-oa-placeholder") && !/^T[DH]$/.test(el.tagName) && el !== (editing && editing.el)) continue;
      out.push(el);
    }
    return out;
  }
  function onEditKey(e) {
    // A word being composed (Japanese, Chinese, Korean): its Enter and Escape are the keyboard's. (touch-press.js composedKey)
    if (e.keyCode === 229 || (e.isComposing && e.keyCode !== 13)) return;
    if (e.key === "Escape") { e.preventDefault(); stopEdit(true); }
    // F6: on to the next area of the page (keyboard.js), the words kept.
    else if (e.key === "F6" && !e.altKey) { e.preventDefault(); stopEdit(true); post({ type: "area", back: e.shiftKey }); }
    else if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enterKey(); }
    // A button's words: Chrome takes a space in a button as a press of it and types none, so it is typed here.
    else if (e.key === " " && !e.metaKey && !e.ctrlKey && !e.altKey && editing && editing.el.closest && editing.el.closest("button")) { e.preventDefault(); document.execCommand("insertText", false, " "); }
    // Tab goes cell to cell in a table and text to text on a slide; in a design's other text it is the browser's, so
    // the words are left and kept as before.
    // ⌘Z on a slide's text nothing was typed in yet (a new slide's heading, ready to type): the typing ends and the
    // page's Undo takes back what it did last, the new slide itself, in one press, as Keynote does.
    else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && /^z$/i.test(e.key) && document.body.classList.contains("slide")
      && editing && !editing.typed && !held.length && editing.el.innerText === editing.before) {
      e.preventDefault();
      stopEdit(true);
      post({ type: "key", key: e.key, code: e.code, shift: false, alt: false, meta: e.metaKey, ctrl: e.ctrlKey });
    }
    else if (e.key === "Tab" && (document.body.classList.contains("slide") || /^T[DH]$/.test(editing && editing.el.tagName))) { e.preventDefault(); tabKey(e.shiftKey); }
    // The text shortcuts belong to the page (bold, lists, bigger text...): pass them up.
    else if ((e.metaKey || e.ctrlKey) && !/^[acvxz]$/i.test(e.key)) {
      post({ type: "key", key: e.key, code: e.code, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey, ctrl: e.ctrlKey });
      if (/^[biu]$/i.test(e.key) || e.shiftKey) e.preventDefault();
    }
  }
  // Keys kept while this element was being made ready for typing, typed now, in order (times: when each was
  // pressed). After an Enter that ends the words, the rest wait for the next element the page opens (a new bullet).
  function typeKeys(keys, times) {
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (!editing) { early.push({ k: k, t: times ? times[i] : nowAbs() }); continue; }
      try {
        if (k === "Escape") { stopEdit(true); continue; }
        if (k === "Enter") { enterKey(); continue; }
        if (k === "Tab" || k === "BackTab") { tabKey(k === "BackTab"); continue; }
        if (k === "Backspace") document.execCommand("delete");
        else if (k === "Delete") document.execCommand("forwardDelete");
        else if (k === "SelectAll") document.execCommand("selectAll");
        else if (k === "ArrowLeft" || k === "ArrowRight" || k === "Home" || k === "End") {
          var s = getSelection(), back = k === "ArrowLeft" || k === "Home";
          // Words picked: an arrow puts the caret at that end of them, as in any text (Home and End go on to the line's).
          if (s.rangeCount && !s.isCollapsed) {
            var pr = s.getRangeAt(0);
            pr.collapse(back);
            s.removeAllRanges();
            s.addRange(pr);
            if (k.indexOf("Arrow") !== 0 && s.modify) s.modify("move", back ? "backward" : "forward", "lineboundary");
          } else if (s.modify) s.modify("move", back ? "backward" : "forward", k.indexOf("Arrow") === 0 ? "character" : "lineboundary");
          // Never out of the words being typed (the next paragraph would get the next letters).
          if (editing && s.rangeCount && !editing.el.contains(s.getRangeAt(0).startContainer)) {
            var er = document.createRange();
            er.selectNodeContents(editing.el);
            er.collapse(back);
            s.removeAllRanges();
            s.addRange(er);
          }
        } else document.execCommand("insertText", false, k);
      } catch (e) {}
    }
    return true;
  }
  function onEditBlur() { stopEdit(true); }
  // Each change of the words goes to the page as it is typed, so leaving the page keeps them.
  function onEditInput() { if (editing) editing.typed = true; if (editing) post({ type: "typing", path: editing.path, text: editing.el.innerText.replace(/\n$/, "") }); }
  function stopEdit(keep, nav, to) {
    if (!editing) return;
    // Keys still held go in first (one of them may end the words itself).
    if (held.length) { flushHeld(); if (!editing) return; }
    var ed = editing;
    editing = null;
    ed.el.removeEventListener("keydown", onEditKey);
    ed.el.removeEventListener("blur", onEditBlur);
    ed.el.removeEventListener("input", onEditInput);
    ed.el.removeAttribute("contenteditable");
    ed.el.removeAttribute("data-oa-editing");
    var text = ed.el.innerText.replace(/\n$/, "");
    var html = ed.rich != null ? inlineHtml(ed.el) : null;
    if (!keep) { if (ed.rich != null) { ed.el.innerHTML = ed.rich; html = ed.richBefore; } else apply(ed.path, { text: ed.before }); text = ed.before; }
    try { getSelection().removeAllRanges(); } catch (e) {}
    var said = { type: "edited", path: ed.path, text: text, changed: keep && (html != null ? html !== ed.richBefore : text !== ed.before), nav: nav || null, to: to || null };
    if (html != null) said.html = html;
    post(said);
  }

  // ---------- changing the tree live, as viewer/board-source.js changes the file (applyEdits)

  function fragment(html) {
    var t = document.createElement("template");
    t.innerHTML = html;
    return t.content;
  }
  function struct(edits) {
    for (var i = 0; i < edits.length; i++) {
      var e = edits[i], el, k, p;
      if (!e.op) { if (!apply(e.path, e)) return null; continue; }
      if (e.op === "insert") {
        p = e.parent.length ? nodeAt(e.parent) : document.body;
        if (!p) return null;
        k = kids(p);
        var idx = e.index == null || e.index > k.length ? k.length : e.index;
        if (idx < k.length) p.insertBefore(fragment(e.html), k[idx]); else p.appendChild(fragment(e.html));
      } else if (e.op === "remove") {
        el = nodeAt(e.path);
        if (!el) return null;
        el.remove();
      } else if (e.op === "move") {
        el = nodeAt(e.path);
        if (!el) return null;
        p = el.parentElement;
        el.remove();
        k = kids(p);
        if (e.index < k.length) p.insertBefore(el, k[e.index]); else p.appendChild(el);
      } else if (e.op === "replace") {
        p = nodeAt(e.path.slice(0, -1)) || document.body;
        k = kids(p);
        var at = e.path[e.path.length - 1], n = Math.max(1, e.count || 1);
        if (at + n > k.length) return null;
        var next = k[at + n - 1].nextSibling;
        for (var j = 0; j < n; j++) k[at + j].remove();
        if (e.html) p.insertBefore(fragment(e.html), next);
      }
    }
    return true;
  }

  // Where a new element goes for a point: the nearest element there that holds others (or the board), and
  // whether that one places its elements by position.
  var HOLDS = { DIV: 1, SECTION: 1, MAIN: 1, ARTICLE: 1, ASIDE: 1, HEADER: 1, FOOTER: 1, NAV: 1, FORM: 1, BODY: 1, "X-DC": 1, LI: 1, FIGURE: 1, FIELDSET: 1, BLOCKQUOTE: 1 };
  function drop(x, y) {
    var el = document.elementFromPoint(x, y) || document.body;
    while (el.ownerSVGElement) el = el.ownerSVGElement;
    while (el && el !== document.body && (!HOLDS[el.tagName.toUpperCase()] || getComputedStyle(el).display === "contents")) el = el.parentElement;
    if (!el) el = document.body;
    // An x-dc wrapper takes no box: its parent is the body, and its elements are what show.
    if (el === document.body) { var xs = kids(document.body); if (xs.length === 1 && xs[0].tagName === "X-DC") el = xs[0]; }
    var path = el === document.body ? [] : pathOf(el);
    var ks = kids(el), abs = 0;
    for (var i = 0; i < ks.length; i++) { var ps = getComputedStyle(ks[i]).position; if (ps === "absolute" || ps === "fixed") abs++; }
    // The body and an x-dc wrapper: positions are from the board's corner (an x-dc takes no box of its own).
    var top = el === document.body || el.tagName === "X-DC";
    var r = top ? { x: 0, y: 0, w: innerWidth, h: innerHeight } : rectOf(el);
    var pos = top ? "relative" : getComputedStyle(el).position;
    // An empty board places by position: what goes in lands where it was dropped.
    return { path: path, rect: r, abs: ks.length > 0 ? abs * 2 >= ks.length : top, positioned: pos !== "static", tag: tagOf(el) };
  }

  // A table's rows and cells, as rectangles.
  function table(path) {
    var t = nodeAt(path);
    while (t && t.tagName !== "TABLE") t = t.parentElement;
    if (!t) return null;
    var rows = [];
    for (var i = 0; i < t.rows.length; i++) {
      var tr = t.rows[i], cells = [];
      for (var j = 0; j < tr.cells.length; j++) cells.push({ path: pathOf(tr.cells[j]), rect: rectOf(tr.cells[j]), tag: tagOf(tr.cells[j]) });
      rows.push({ path: pathOf(tr), rect: rectOf(tr), cells: cells });
    }
    return { path: pathOf(t), rect: rectOf(t), rows: rows };
  }

  // The element's parent and its elements: their boxes, how the parent lays them out, their z-index.
  function siblings(path) {
    var el = nodeAt(path);
    if (!el) return null;
    var p = el.parentElement || document.body;
    if (p.tagName === "X-DC" || getComputedStyle(p).display === "contents") { /* its box is its children's */ }
    var pcs = getComputedStyle(p), ks = kids(p), out = [];
    for (var i = 0; i < ks.length; i++) {
      var cs = getComputedStyle(ks[i]);
      out.push({ rect: rectOf(ks[i]), z: parseInt(cs.zIndex, 10) || 0, position: cs.position, display: cs.display });
    }
    // Where left: 0 and top: 0 are for it: the inner corner of the nearest box things are placed against.
    var o = el.offsetParent, or = o && o !== document.body ? rectOf(o) : null;
    if (o === document.body && getComputedStyle(o).position !== "static") or = rectOf(o);
    return {
      index: ks.indexOf(el), kids: out, from: or ? { x: or.x + o.clientLeft, y: or.y + o.clientTop } : { x: 0, y: 0 }, parent: { rect: rectOf(p), display: pcs.display, dir: pcs.flexDirection, wrap: pcs.flexWrap,
        padding: [pcs.paddingTop, pcs.paddingRight, pcs.paddingBottom, pcs.paddingLeft].map(parseFloat),
        border: [pcs.borderTopWidth, pcs.borderLeftWidth].map(parseFloat), cols: pcs.gridTemplateColumns },
    };
  }

  // The element with its looks written into each part, as XHTML (Copy as SVG).
  var LOOKS = ["display", "box-sizing", "width", "height", "padding", "margin", "border", "border-radius", "background-color", "background-image",
    "color", "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-align", "text-decoration",
    "flex-direction", "flex-wrap", "gap", "align-items", "justify-content", "grid-template-columns", "opacity", "box-shadow", "white-space",
    "list-style", "vertical-align", "border-collapse", "overflow", "object-fit", "transform"];
  function snapshot(path) {
    var el = nodeAt(path);
    if (!el) return null;
    var copy = el.cloneNode(true);
    var walk = function (a, b) {
      if (a.nodeType !== 1) return;
      var cs = getComputedStyle(a), s = "";
      for (var i = 0; i < LOOKS.length; i++) { var v = cs.getPropertyValue(LOOKS[i]); if (v) s += LOOKS[i] + ":" + v + ";"; }
      b.setAttribute("style", s);
      b.removeAttribute("data-oa-locked");
      for (var j = 0; j < a.children.length; j++) walk(a.children[j], b.children[j]);
    };
    walk(el, copy);
    var r = rectOf(el);
    var html = new XMLSerializer().serializeToString(copy).replace(/ xmlns="http:\/\/www\.w3\.org\/1999\/xhtml"/g, "");
    return { html: html, w: r.w, h: r.h };
  }

  // The deepest element at a point, an svg as a whole.
  // The element whose words are these (a comment on them follows them, viewer/comments.js): the same words, else the
  // most like them (half their words or more in common), the one nearest x, y of those. {found: its rect or null}.
  // Only like them, and other words stand right at x, y: they were rewritten there, and the ones found are another's.
  // times: in how many places the same words stand.
  function findWords(want, x, y) {
    var norm = function (s) { return String(s || "").replace(/\s+/g, " ").trim().toLowerCase(); };
    var toks = function (s) { return s.split(/[^\p{L}\p{N}]+/u).filter(Boolean); };
    var w = norm(want).slice(0, 400), wt = toks(w);
    if (!w) return { found: null };
    var like = function (t) {
      if (t === w) return 1;
      var tt = toks(t), have = {}, n = 0, i;
      for (i = 0; i < wt.length; i++) have[wt[i]] = (have[wt[i]] || 0) + 1;
      for (i = 0; i < tt.length; i++) if (have[tt[i]] > 0) { have[tt[i]]--; n++; }
      return tt.length + wt.length ? (2 * n) / (tt.length + wt.length) : 0;
    };
    var best = null, times = 0, last = null, there = false, all = document.body.querySelectorAll("*"), most = Math.min(all.length, MAX_NODES);
    for (var i = 0; i < most; i++) {
      var el = all[i];
      if (SKIP[el.tagName.toUpperCase()] || el.ownerSVGElement || !(isLeaf(el) || /^(P|LI|H[1-6]|TD|TH|BLOCKQUOTE|FIGCAPTION)$/.test(el.tagName))) continue;
      var t = norm(el.tagName === "IMG" ? el.getAttribute("alt") || "" : words(el, 600)).slice(0, 400);      // a picture: what it shows, said
      if (!t) continue;
      var s = like(t);
      if (s === 1 && !(last && last.contains(el))) { times++; last = el; }
      var r = rectOf(el), d = Math.hypot(r.x - x, r.y - y);
      if (s < 0.5) { if (d < 2) there = true; continue; }
      if (!best || s > best.s + 1e-9 || (Math.abs(s - best.s) <= 1e-9 && d < best.d)) best = { s: s, d: d, r: r };
    }
    if (best && best.s < 1 && best.d >= 2 && there) best = null;
    return { found: best ? best.r : null, same: !!best && best.s === 1, times: times };
  }

  function hit(x, y) {
    var el = document.elementFromPoint(x, y);
    if (!el || el === document.body || el === document.documentElement) return null;
    while (el.ownerSVGElement) el = el.ownerSVGElement;
    while (el && el !== document.body && SKIP[el.tagName.toUpperCase()]) el = el.parentElement;
    return el && el !== document.body ? pathOf(el) : null;
  }

  // The thing drawn straight on the board at x, y: an element placed by position right in the body (or the board's
  // x-dc wrapper), as the design's tools place shapes and words, and not most of the board. null for the board's own
  // layout.
  function drawn(x, y) {
    var el = document.elementFromPoint(x, y);
    while (el && el.ownerSVGElement) el = el.ownerSVGElement;
    while (el && el !== document.body && el !== document.documentElement) {
      var p = el.parentElement;
      if (p === document.body || (p && p.tagName === "X-DC" && p.parentElement === document.body)) {
        var pos = getComputedStyle(el).position, r = el.getBoundingClientRect();
        if (pos !== "absolute" && pos !== "fixed") return null;
        if (r.width * r.height > 0.6 * innerWidth * innerHeight) return null;
        return pathOf(el);
      }
      el = p;
    }
    return null;
  }

  window.addEventListener("message", function (ev) {
    var m = ev.data;
    if (!m || m.source !== "oa-host" || ev.source !== parent) return;
    var out = null;
    try {
      switch (m.type) {
        case "hit": out = hit(m.x, m.y); break;
        case "drawn": out = drawn(m.x, m.y); break;
        case "tree": out = tree(); break;
        case "info": out = info(m.path); break;
        case "find": out = findWords(m.words, m.x, m.y); break;
        case "rects": out = (m.paths || []).map(function (p) { var el = nodeAt(p); return el ? rectOf(el) : null; }); break;
        // what is to be seen on the board, element by element: the words' own lines (not their box, often as wide as the
        // slide) and everything else's box; a new picture goes where none of it is (slides.js pictureSpot)
        case "ink": out = (function () {
          var list = [], all = document.body ? document.body.querySelectorAll("*") : [];
          for (var i = 0; i < all.length && list.length < 400; i++) {
            var el = all[i], tag = el.tagName.toLowerCase();
            if (/^(script|style|link|meta|br)$/.test(tag)) continue;
            var cs = getComputedStyle(el);
            if (cs.visibility === "hidden" || cs.display === "none") continue;
            var own = false;
            for (var c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 3 && c.data.trim()) { own = true; break; }
            var r = null;
            if (own) { var rg = document.createRange(); rg.selectNodeContents(el); r = rg.getBoundingClientRect(); }
            else if (/^(img|svg|video|iframe|canvas|table|hr)$/.test(tag) || (cs.backgroundImage !== "none") || (cs.backgroundColor && !/rgba?\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor) && el !== document.body && el.parentElement !== document.documentElement) || parseFloat(cs.borderTopWidth) > 0) r = el.getBoundingClientRect();
            if (r && r.width > 0 && r.height > 0) list.push({ x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height });
          }
          return list;
        })(); break;
        case "words": out = (m.paths || []).map(function (p) { var el = nodeAt(p); return el ? words(el, 48) : null; }); break;
        case "apply": out = apply(m.path, m.change); break;
        case "edit": softKeys = !!m.keepFocus; out = edit(m.path, m.initial, m.at, m.since, m.end); break;
        case "expect": expectUntil = nowAbs() + 2000; out = true; break;
        case "type": {
          var keys = m.keys || [], t = m.t != null ? m.t : nowAbs();
          if (editing) for (var ki = 0; ki < keys.length; ki++) hold(keys[ki], t);
          else for (var kj = 0; kj < keys.length; kj++) early.push({ k: keys[kj], t: t });
          out = true;
          break;
        }
        case "magic": out = magicList(); break;
        case "links": out = linkRects(); break;
        case "films": out = filmRects(); break;
        case "film": out = film(m.i, m.act); break;
        case "shown": out = filmsShown(!!m.on); break;
        case "boardLinks": out = boardLinks(); break;
        case "flip": out = flip(m.items || [], m.ms || 600); break;
        case "pan": PAN.on = !!m.on; out = true; break;
        case "keys": KEYS.on = !!m.on; KEYS.only = m.only || null; out = true; break;
        case "present": document.documentElement.classList.toggle("oa-present", !!m.on); out = true; break;
        case "stop-edit": stopEdit(m.keep !== false); out = true; break;
        case "caret": out = caretTo(m.x, m.y); break;
        case "struct": out = struct(m.edits || []); break;
        case "drop": out = drop(m.x, m.y); break;
        case "table": out = table(m.path); break;
        case "siblings": out = siblings(m.path); break;
        case "snapshot": out = snapshot(m.path); break;
        case "tweaks": setTweaks(m.tweaks); out = true; requestAnimationFrame(() => post({ type: "bg", bg: background() })); break;
        case "ds": setSystem(m.href || null); if (m.vars) setTweaks({ vars: m.vars }); out = true; break;
        default: return;
      }
    } catch (e) { out = null; }
    if (m.req != null) post({ type: "reply", req: m.req, data: out });
  });

  // ---------- keys, passed to the design while it plays this board full window (play.js): Escape, the arrows left
  // and right, Page Up and Down and N, when the board's own page didn't take them and no field has the caret.

  var KEYS = { on: false };
  var PASSED = { Escape: 1, ArrowLeft: 1, ArrowRight: 1, PageUp: 1, PageDown: 1, n: 1, N: 1 };
  window.addEventListener("keydown", function (e) {
    if (!KEYS.on || e.defaultPrevented || !PASSED[e.key] || e.metaKey || e.ctrlKey || e.altKey) return;
    if (KEYS.only && KEYS.only.indexOf(e.key) < 0) return;      // played in place: only Escape goes up
    var t = e.target;
    if (t && t.closest && t.closest("input, textarea, select, [contenteditable]")) return;
    e.preventDefault();
    post({ type: "key", key: e.key, shift: e.shiftKey });
  });

  // ---------- a right press, passed to the design

  var PAN = { on: false, id: null };
  var MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || "");
  function rightPress(e) { return e.button === 2 || (MAC && e.button === 0 && e.ctrlKey); }
  // x, y: where in the board (its own pixels); sx, sy: where on the screen, which the viewer follows after the press
  // (the board itself moves while the design pans).
  function panPost(kind, e) {
    post({ type: "pan", kind: kind, x: e.clientX, y: e.clientY, sx: e.screenX, sy: e.screenY });
  }
  window.addEventListener("pointerdown", function (e) {
    if (!PAN.on || PAN.id != null || !rightPress(e)) return;
    PAN.id = e.pointerId;
    try { document.documentElement.setPointerCapture(e.pointerId); } catch (err) {}
    e.preventDefault();
    e.stopPropagation();
    panPost("down", e);
  }, true);
  window.addEventListener("pointermove", function (e) {
    if (PAN.id == null || e.pointerId !== PAN.id) return;
    e.stopPropagation();
    panPost("move", e);
  }, true);
  function panEnd(kind) {
    return function (e) {
      if (PAN.id == null || e.pointerId !== PAN.id) return;
      e.stopPropagation();
      panPost(kind, e);
      PAN.id = null;
    };
  }
  window.addEventListener("pointerup", panEnd("up"), true);
  window.addEventListener("pointercancel", panEnd("cancel"), true);
  window.addEventListener("contextmenu", function (e) {
    if (!PAN.on) return;
    e.preventDefault();
    e.stopPropagation();
    panPost("menu", e);
  }, true);

  // ---------- slides: a file let go on one, Magic move, and what the PowerPoint export needs

  // A file let go on a slide while its words are typed (the frame has the pointer then): to the deck page, which puts it
  // on the slide where it was let go (viewer/slides.js takeFiles); never the browser opening it in place of the deck.
  // Presenting, or in a picture of the slide: nothing.
  function slideFiles(e) { return !!document.body && document.body.classList.contains("slide") && !!e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") >= 0; }
  document.addEventListener("dragover", function (e) { if (slideFiles(e)) e.preventDefault(); });
  document.addEventListener("drop", function (e) {
    if (!slideFiles(e)) return;
    e.preventDefault();
    if (/[?&](present|measure|print)\b/.test(QUERY)) return;
    post({ type: "files", x: e.clientX + (window.scrollX || 0), y: e.clientY + (window.scrollY || 0), files: Array.prototype.slice.call(e.dataTransfer.files || []) });
  });

  // The elements a slide shows, each with a key another slide can share: its id, its data-oa-key, a shape's kind,
  // a picture's or a video's source, a table's words or a text's words. Two elements with the same key are paired
  // in the order they come (the second ellipse with the second ellipse).
  function magicList() {
    var out = [];
    var walk = function (el) {
      var ks = kids(el);
      for (var i = 0; i < ks.length; i++) {
        var c = ks[i], cs = getComputedStyle(c);
        if (cs.display === "none" || cs.visibility === "hidden") continue;
        var t = tagOf(c), key = null, w;
        if (c.id) key = "#" + c.id;
        else if (c.getAttribute("data-oa-key")) key = "k:" + c.getAttribute("data-oa-key");
        else if (c.hasAttribute("data-oa-shape")) key = "shape:" + (c.getAttribute("data-oa-shape") || "rect");
        else if (t === "img" || t === "video" || t === "iframe") key = t + ":" + (c.getAttribute("src") || "");
        else if (t === "table") { w = words(c, 400).toLowerCase(); key = "table:" + w; }
        else if (isLeaf(c)) { w = words(c, 200).toLowerCase(); if (w) key = "t:" + w; }
        var leafish = t === "img" || t === "video" || t === "iframe" || t === "svg" || isLeaf(c) || c.hasAttribute("data-oa-shape") || t === "table";
        if (key || leafish) out.push({ path: pathOf(c), key: key, rect: rectOf(c) });
        if (!leafish && !key) walk(c);
      }
    };
    walk(document.body);
    return out;
  }

  // Magic move on the slide coming in: the elements both slides show start where they were on the slide going out
  // and move and resize into place (one whose box is the same stays put); the rest fade in. The page asks for this
  // before it shows the slide, so nothing jumps.
  function flip(items, ms) {
    var moved = {};
    var ease = "cubic-bezier(.45,0,.2,1)";
    for (var i = 0; i < items.length; i++) {
      var it = items[i], el = nodeAt(it.path);
      if (!el || !it.from) continue;
      moved[it.path.join(".")] = 1;
      var to = rectOf(el), f = it.from;
      if (!to.w || !to.h || !el.animate) continue;
      var dx = f.x - to.x, dy = f.y - to.y, sx = f.w / to.w, sy = f.h / to.h;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(f.w - to.w) < 0.5 && Math.abs(f.h - to.h) < 0.5) continue;
      // Words grow and shrink evenly, from their line's height.
      if (isLeaf(el) && words(el, 1) && !el.hasAttribute("data-oa-shape")) sx = sy;
      el.animate([{ transformOrigin: "0 0", transform: "translate(" + dx + "px," + dy + "px) scale(" + sx + "," + sy + ")" },
        { transformOrigin: "0 0", transform: "none" }], { duration: ms, easing: ease });
    }
    var list = magicList();
    for (var j = 0; j < list.length; j++) {
      var p = list[j].path.join(".");
      if (moved[p]) continue;
      var e2 = nodeAt(list[j].path);
      if (e2 && e2.animate) e2.animate([{ opacity: 0 }, { opacity: 1 }], { duration: Math.round(ms * 0.6), delay: Math.round(ms * 0.35), easing: "ease-out", fill: "backwards" });
    }
    return true;
  }

  // Where everything sits, for the PowerPoint export (viewer/measure.js, loaded only when it is asked for).
  // ?measure posts it; ?measure&layer=<n> shows only what goes over as pictures in that layer, for their picture.
  function measure() {
    var layer = /[?&]layer=(\d+)/.exec(QUERY), s = document.createElement("script");
    var send = function (d) { if (!layer) post({ type: "measure", data: d }); };
    s.src = "/viewer/measure.js";
    s.onload = function () { var d = null; try { d = window.__OPENRENDER_MEASURE(layer ? Number(layer[1]) : null); } catch (e) { d = { error: String(e) }; } send(d); };
    s.onerror = function () { send({ error: "measure.js did not load" }); };
    document.head.appendChild(s);
  }

  // A slide printed into a PDF (viewer/deck-print.html): what a Mac's PDF readers draw wrong goes in as a picture
  // (viewer/print-soft.js). ?print=words: the words of those pictures, for a frame over this one.
  function print() {
    var s = document.createElement("script"), words = /[?&]print=words\b/.test(QUERY);
    var send = function (n) { if (!words) post({ type: "print", soft: n }); };
    s.src = "/viewer/print-soft.js";
    s.onload = function () { var n = 0; try { n = window.__OPENRENDER_PRINT(words); } catch (e) {} send(n); };
    s.onerror = function () { send(0); };
    document.head.appendChild(s);
  }

  function start() {
    liftHelmet();
    runScripts();
    var done = function () {
      // scripts: the board runs code of its own (besides this shim), so it can be run again.
      var scripts = 0, ss = document.querySelectorAll("script");
      for (var i = 0; i < ss.length; i++) if (!/(^|\/)support\.js$/.test(ss[i].getAttribute("src") || "")) scripts++;
      post({ type: "ready", run: RUN, width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight, bg: background(), scripts: scripts });
      if (/[?&]print\b/.test(QUERY)) { if (document.readyState === "complete") print(); else addEventListener("load", print); }
      if (/[?&]measure\b/.test(QUERY)) { if (document.readyState === "complete") setTimeout(measure, 300); else addEventListener("load", function () { setTimeout(measure, 300); }); }
    };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(done, done); else done();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
