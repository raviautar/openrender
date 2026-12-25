// Inside a code render's sandboxed frame, before any of its code (lib/code-frame.mjs puts it there): tells the page
// around it what happened (errors, what was blocked, links, files to save, scrolling) and draws the React component,
// the SVG or the Mermaid diagram. It has no more rights than the render itself: the page treats every message as
// coming from the render. A classic script with no imports.
//
// Messages are {or: 1, ch: "frame", type, ...} (parity/SEAM: the runtime bridge uses ch: "rt"); the page is the only
// window listened to.
(function () {
  "use strict";
  var R = window.__OPENRENDER_RENDER || {};
  var host = window.parent;
  var post = host.postMessage.bind(host);
  var say = function (type, m) { var o = { or: 1, ch: "frame", type: type }; for (var k in m) o[k] = m[k]; try { post(o, "*"); } catch (e) { try { post({ or: 1, ch: "frame", type: type }, "*"); } catch (e2) {} } };
  var str = function (v, n) { try { v = v == null ? "" : typeof v === "string" ? v : v instanceof Error ? String(v.message || v) : typeof v === "object" ? JSON.stringify(v) : String(v); } catch (e) { v = "(something that can't be shown)"; } return String(v).slice(0, n || 2000); };
  var errors = 0;

  // ---------- errors

  var missing = [];        // names asked of a library that it doesn't have
  var note = function (t) { if (missing.indexOf(t) < 0) missing.push(t); };
  var REACT = {
    31: "A plain object can't be shown as text. Show one of its fields, or turn it into text first.",
    130: "One of the parts drawn is undefined: check how it is imported or exported.",
    152: "The component returned nothing. Return some markup, or null.",
    185: "The component sets its own state every time it draws, so it never stops. Move that into an event or an effect.",
    300: "Fewer hooks ran than the time before: a hook sits after an early return or inside a condition.",
    310: "More hooks ran than the time before: a hook sits after an early return or inside a condition.",
    321: "A hook was called outside a component.",
  };
  function plain(msg) {
    var m = /Minified React error #(\d+)/.exec(msg);
    if (m) msg = REACT[m[1]] || "React stopped with its error " + m[1] + " (https://react.dev/errors/" + m[1] + ").";
    if (m && m[1] === "130" && missing.length) msg = missing.slice(0, 3).join(" ") + " So part of the component is undefined.";
    if (/'(local|session)Storage' property from 'Window'|access is denied for this document|The operation is insecure/i.test(msg)) msg = "localStorage and sessionStorage don't work in a render. Use window.storage to keep things between visits, or React state.";
    return msg.replace(/^Uncaught\s+/, "");
  }
  function where(stack) {
    var m = /\b(?:component\.[jt]sx|page\.html)[^\s:)]*:(\d+):(\d+)/.exec(stack || "");
    // Compiling keeps a component's lines, not its columns.
    return m ? { line: Number(m[1]), col: R.kind === "react" ? undefined : Number(m[2]) } : {};
  }
  function error(e) {
    if (++errors > 20) return;
    var stack = str(e.stack, 4000), at = e.line ? { line: e.line, col: e.col } : where(stack);
    // at: when, on the render's own clock, so a check can tell whether it came within the seconds it watches
    say("error", { kind: e.kind || "runtime", message: plain(str(e.message, 2000)) || "The render stopped.", stack: stack, line: at.line, col: at.col, find: e.find, at: Math.round(performance.now()) });
  }
  // A library is asked for in our own folder (lib/code-libs.mjs); what is said names it where it is on the web.
  var onWeb = function (url) { return String(url || "").replace(/^https?:\/\/[^/]+\/a\/[^/]+\/run\/libs\//, "https://"); };
  window.addEventListener("error", function (ev) {
    var t = ev.target;
    if (t && t !== window && t.tagName) {
      var url = onWeb(t.src || t.href);
      var near = /\/a\/[^/]+\/run\/([^/?#]+)$/.exec(url);
      if (near && (t.tagName === "SCRIPT" || t.tagName === "LINK")) error({ kind: "load", message: near[1] + " isn't beside this page: it loads the code file titled " + near[1] + " in the page's folder, and there is none.", find: near[1] });
      else if (t.tagName === "SCRIPT" && url) error({ kind: "load", message: "A script didn't load: " + str(url, 300) + (navigator.onLine === false ? " (you're offline)" : "") });
      return;
    }
    var own = /\/run\/(?!libs\/)|component\.[jt]sx/.test(ev.filename || "");
    error({ message: (ev.error && ev.error.message ? (ev.error.name && ev.error.name !== "Error" ? ev.error.name + ": " : "") + ev.error.message : ev.message), stack: ev.error && ev.error.stack, line: own && ev.lineno || undefined, col: own && R.kind !== "react" && ev.colno || undefined });
  }, true);
  window.addEventListener("unhandledrejection", function (ev) { var r = ev.reason; error({ kind: "promise", message: r && r.message ? r.message : str(r, 500), stack: r && r.stack }); });
  // What the policy stopped: said once for each address.
  var blocked = {};
  document.addEventListener("securitypolicyviolation", function (ev) {
    var d = ev.effectiveDirective || "", url = str(ev.blockedURI, 200), key = d + url;
    if (blocked[key] || Object.keys(blocked).length > 12) return;
    blocked[key] = 1;
    var what = /^connect/.test(d) ? "asked the web for data" : /^img|^media/.test(d) ? "asked for a picture or video on the web" : /^script/.test(d) ? "asked for a script" : /^style|^font/.test(d) ? "asked for a style or a font" : /^frame/.test(d) ? "tried to show another page" : /^form/.test(d) ? "tried to send a form" : "asked for something";
    var hint = /^img|^media/.test(d) ? " Put pictures in the code as data: addresses." : /^script|^style|^font/.test(d) ? " Scripts and styles load from cdnjs, jsdelivr, unpkg, jquery, tailwindcss and plot.ly only." : "";
    say("error", { kind: "blocked", message: "The render " + what + (url ? ": " + url : "") + ". That's blocked." + hint });
  });

  // ---------- words that go nowhere in a sandbox

  var quiet = function (name, answer) { return function (t) { say("error", { kind: "blocked", message: name + "() doesn't work in a render" + (t ? ": “" + str(t, 120) + "”" : "") + ". Show the question in the page itself." }); return answer; }; };
  try { window.alert = quiet("alert"); window.confirm = quiet("confirm", false); window.prompt = quiet("prompt", null); window.print = quiet("print"); } catch (e) {}

  // WebRTC talks to any address, and only Chrome and Edge let the server say no to it (lib/code-frame.mjs). Elsewhere,
  // taking it away stops code that just uses it, not code that gets a fresh one from a frame of its own.
  ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCIceTransport", "RTCDtlsTransport"].forEach(function (k) { try { if (k in window) Object.defineProperty(window, k, { value: undefined, configurable: false }); } catch (e) {} });

  // Copying goes through the page, which shows the person what was copied.
  var copies = {}, nCopy = 0;
  var copyText = function (t) {
    return new Promise(function (ok, no) {
      var id = "c" + (++nCopy);
      copies[id] = function (yes) { delete copies[id]; if (yes) ok(); else no(new DOMException("Copying works right after a click.", "NotAllowedError")); };
      setTimeout(function () { if (copies[id]) copies[id](false); }, 3000);
      say("copy", { id: id, text: String(t) });
    });
  };
  try {
    if (navigator.clipboard) {
      navigator.clipboard.writeText = copyText;
      navigator.clipboard.write = function (items) {
        var it = items && items[0];
        if (!it || !it.types || it.types.indexOf("text/plain") < 0) return Promise.reject(new DOMException("A render can copy text only.", "NotAllowedError"));
        return it.getType("text/plain").then(function (b) { return b.text ? b.text() : String(b); }).then(copyText);
      };
    }
  } catch (e) {}

  // ---------- links and files to save: the page asks the person first

  var nativeFetch = window.fetch ? window.fetch.bind(window) : null;
  function leave(a) {
    var href = a.href && a.href.baseVal !== undefined ? a.href.baseVal : a.getAttribute("href") || "";
    var file = a.hasAttribute("download") || /^(blob|data):/i.test(href);
    if (file && /^(blob|data):/i.test(href)) {
      var name = str(a.getAttribute("download"), 120);
      // Asked for at once: code that makes a file takes its address back right after the click.
      nativeFetch(href).then(function (r) { return r.blob(); }).then(function (b) { say("download", { name: name || "file", blob: b }); }, function () { error({ kind: "load", message: "The file to save couldn't be read." }); });
      return true;
    }
    if (/^(https?:)?\/\//i.test(href) || /^mailto:/i.test(href)) { say("link", { url: str(/^\/\//.test(href) ? "https:" + href : href, 2000) }); return true; }
    if (!href || /^#|^javascript:/i.test(href)) return false;
    // another render on this site: the page decides (one of his, and only on his click)
    if (/^\/(v\/[^/]+\/)?a\/[A-Za-z0-9][\w-]*\/?(#.*)?$/.test(href)) { say("link", { url: str(href, 2000) }); return true; }
    say("error", { kind: "blocked", message: "That link goes to another page (" + str(href, 100) + "), and a render is one page." });
    return true;
  }
  window.addEventListener("click", function (ev) {
    if (ev.defaultPrevented || ev.button > 0) return;
    var a = ev.composedPath ? ev.composedPath().find(function (n) { return n.tagName && String(n.tagName).toLowerCase() === "a" && n.hasAttribute; }) : null;
    if (a && leave(a)) ev.preventDefault();
  });
  // A file dropped on a render that doesn't take it: told to the page (which asks him whether to keep it), not lost
  // and not left to the browser. Decided after the render's own listeners, wherever they are, have had their turn.
  var holdsFiles = function (ev) { var t = ev.dataTransfer && ev.dataTransfer.types; return !!t && Array.prototype.indexOf.call(t, "Files") >= 0; };
  ["dragover", "drop"].forEach(function (type) {
    window.addEventListener(type, function (ev) {
      if (!holdsFiles(ev)) return;
      window.addEventListener(type, function (e2) {
        if (e2 !== ev || ev.defaultPrevented) return;
        ev.preventDefault();
        if (type === "dragover") ev.dataTransfer.dropEffect = "copy";
        else say("drop", { files: Array.prototype.slice.call(ev.dataTransfer.files, 0, 10) });
      }, { once: true });
    }, true);
  });
  // A link dragged in from another page and let go where the render doesn't take it: not opened (in a new tab, or in
  // place of the render); the page says to paste it. A drag that started in the render is its own.
  var dragHere = false;
  document.addEventListener("dragstart", function () { dragHere = true; }, true);
  document.addEventListener("dragend", function () { dragHere = false; }, true);
  var outsideLink = function (ev) { var t = ev.dataTransfer && ev.dataTransfer.types; return !dragHere && !!t && Array.prototype.indexOf.call(t, "text/uri-list") >= 0 && Array.prototype.indexOf.call(t, "Files") < 0; };
  ["dragover", "drop"].forEach(function (type) {
    window.addEventListener(type, function (ev) {
      if (!outsideLink(ev)) return;
      window.addEventListener(type, function (e2) {
        if (e2 !== ev || ev.defaultPrevented) return;
        ev.preventDefault();
        if (type === "dragover") ev.dataTransfer.dropEffect = "copy";
        else say("link-drop", {});
      }, { once: true });
    }, true);
  });
  var click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (this.isConnected || !leave(this)) click.call(this); };
  window.open = function (u) { if (u) { var a = document.createElement("a"); a.setAttribute("href", String(u)); leave(a); } return null; };

  // ---------- what the page asks: where a comment sits, zoom, a picture to save

  function describe(el) {
    if (!el || el === document.documentElement || el === document.body || el.id === "root" || el.id === "view") return "";
    var t = String(el.tagName).toLowerCase(), words = str(el.getAttribute("aria-label") || el.alt || el.placeholder || el.innerText || el.textContent || "", 400).replace(/\s+/g, " ").trim();
    var name = { a: "Link", button: "Button", img: "Picture", input: "Field", textarea: "Field", select: "Menu", h1: "Heading", h2: "Heading", h3: "Heading", p: "Text", span: "Text", li: "List item", td: "Cell", th: "Cell", svg: "Drawing", canvas: "Drawing", label: "Label", text: "Text" }[t] || "<" + t + ">";
    return name + (words ? " “" + (words.length > 60 ? words.slice(0, 60) + "…" : words) + "”" : "");
  }
  // What scrolls the page: the document, or the biggest part of it that scrolls on its own. A picture has none.
  function tallest() {
    if (P) return null;
    var d = scroller(), best = null, most = 0;
    if (d.scrollHeight > d.clientHeight + 4) return d;
    document.querySelectorAll("body, body *").forEach(function (e) {
      var by = (e.scrollHeight - e.clientHeight) * e.clientWidth;
      if (by > most && e.clientHeight > innerHeight * 0.4 && /auto|scroll/.test(getComputedStyle(e).overflowY)) { best = e; most = by; }
    });
    return best || d;
  }
  var scroller = function () { return document.scrollingElement || document.documentElement; };
  function scrolled() { var s = scroller(); say("scroll", P ? { x: -P.x, y: -P.y, z: P.z } : { x: s.scrollLeft, y: s.scrollTop, z: 1 }); }
  var raf = 0;
  window.addEventListener("scroll", function () { if (!raf) raf = requestAnimationFrame(function () { raf = 0; scrolled(); }); }, { passive: true, capture: true });
  // Words the person typed into a box here and that are still in it: while there are some, the page holds a new
  // version of the code back, so they aren't swept away with this one. Only what a person typed counts, not what the
  // render's own code put there; a box its code empties (a form sent) is free again.
  var typedIn = [];
  var TEXTY = /^(text|search|email|url|tel|number|password|)$/;
  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (!ev.isTrusted || !t || typedIn.indexOf(t) >= 0 || typedIn.length > 200) return;
    if (t.isContentEditable || t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && TEXTY.test(t.type || ""))) typedIn.push(t);
  }, true);
  function typing() {
    for (var i = 0; i < typedIn.length; i++) {
      var t = typedIn[i];
      if (t.isConnected && /\S/.test(t.isContentEditable ? t.textContent || "" : t.value || "")) return true;
    }
    return false;
  }

  window.addEventListener("message", function (ev) {
    var m = ev.data;
    if (ev.source !== host || !m || m.or !== 1 || m.ch !== "frame") return;
    if (m.type === "typed") say("typed", { id: m.id, on: typing() });
    // The design system it uses changed, or another was picked: its tokens in place of the ones it was served with.
    if (m.type === "ds") {
      var st = document.querySelector("style[data-oa-ds]");
      if (typeof m.css === "string" && m.css) { if (!st) { st = document.createElement("style"); st.setAttribute("data-oa-ds", ""); (document.head || document.documentElement).insertBefore(st, (document.head || document.documentElement).firstChild); } st.textContent = m.css; }
      else if (st) st.remove();
    }
    if (m.type === "copied" && copies[m.id]) copies[m.id](m.ok === true);
    if (m.type === "at") say("at", { id: m.id, element: describe(document.elementFromPoint(m.x, m.y)) });
    if (m.type === "scrollTo") { if (P) { P.x = -m.x; P.y = -m.y; place(); } else scroller().scrollTo({ left: m.x, top: m.y }); }
    if (m.type === "part") {
      var s = tallest(), tell = function () { say("part", { id: m.id, h: s ? s.scrollHeight : 0, view: s ? s.clientHeight : 0 }); };
      if (s && m.y > 0) { s.scrollTo({ top: m.y, behavior: "instant" }); requestAnimationFrame(function () { requestAnimationFrame(tell); }); }      // answered once it shows there: a picture is taken right after
      else tell();
    }
    // a link to a part of the page: the page's own hash too, so a page that shows its views by the hash opens on the one linked
    if (m.type === "anchor") {
      if (location.hash.slice(1) !== m.name) try { location.hash = m.name; } catch (e) {}
      if (document.getElementById(m.name)) document.getElementById(m.name).scrollIntoView();
    }
    if (m.type === "zoom" && P) { if (m.fit) fit(); else zoom(m.to ? m.to / P.z : m.by); }
    if (m.type === "export" && P) save(m.id, m.as);
  });

  // ---------- a React component

  function react(code) {
    var base = window.__orRequire;
    if (!base) return error({ kind: "load", message: "React didn't load. Reload the render." });
    var seen = {};
    // The component's own require: a name a library doesn't have is noted, for the error it leads to.
    var req = function (name) {
      var lib = base(name);
      if (!/^(lucide-react|recharts|@\/)/.test(name) || typeof Proxy !== "function" || !lib) return lib;
      return seen[name] || (seen[name] = new Proxy(lib, { get: function (t, k) { if (typeof k === "string" && !(k in t) && !/^(__esModule|default|then|\$\$typeof|toJSON)$/.test(k)) note("“" + k + "” isn't in " + name + "."); return t[k]; } }));
    };
    try {
      var React = base("react"), client = base("react-dom/client");
      var module = { exports: {} };
      (0, eval)("(function(require,module,exports){" + code.js + "\n})\n//# sourceURL=" + code.file)(req, module, module.exports);
      var C = module.exports && module.exports.default !== undefined ? module.exports.default : module.exports;
      if (!React.isValidElement(C) && typeof C !== "function" && !(C && C.$$typeof)) return error({ message: "The default export isn't a component. Write \"export default function App() { … }\"." });
      var Guard = function (p) { React.Component.call(this, p); this.state = { broke: false }; };
      Guard.prototype = Object.create(React.Component.prototype);
      Guard.prototype.constructor = Guard;
      Guard.getDerivedStateFromError = function () { return { broke: true }; };
      Guard.prototype.componentDidCatch = function (e) { error({ message: (e && e.name && e.name !== "Error" ? e.name + ": " : "") + str(e), stack: e && e.stack }); };
      Guard.prototype.render = function () { return this.state.broke ? null : this.props.children; };
      client.createRoot(document.getElementById("root")).render(React.createElement(Guard, null, React.isValidElement(C) ? C : React.createElement(C)));
    } catch (e) { error({ message: (e && e.name && e.name !== "Error" ? e.name + ": " : "") + str(e), stack: e && e.stack }); }
    try { window.__orTailwind.start({ preflight: true }); applyAll(); } catch (e) { error({ kind: "load", message: "The Tailwind classes didn't load: " + str(e) }); }
  }

  // ---------- @apply in a React render's own <style>: the classes' rules under its selector, in a <style> of ours
  // in the head (React keeps the text of its own), redone when that text changes. A page has no Tailwind of ours:
  // there @apply works only in Tailwind's <style type="text/tailwindcss">, and a plain <style> with it is said.
  var made = [];
  function applyAll() {
    var run = function () {
      made = made.filter(function (m) { if (m.src.isConnected) return true; m.out.remove(); return false; });
      [].forEach.call(document.querySelectorAll("style"), function (el) { if (!el.hasAttribute("data-tailwind") && !el.hasAttribute("data-or-apply") && el.textContent.indexOf("@apply") >= 0) applyOne(el); });
    };
    run();
    new MutationObserver(function (rs) {
      if (rs.some(function (r) { var t = r.target.nodeType === 3 ? r.target.parentNode : r.target; return t && t.tagName === "STYLE" || [].some.call(r.addedNodes, function (n) { return n.nodeType === 1 && (n.tagName === "STYLE" || n.querySelector("style")); }) || r.removedNodes.length; })) run();
    }).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
  }
  function applyOne(el) {
    var text = el.textContent, m = made.filter(function (x) { return x.src === el; })[0];
    if (m && m.text === text) return;
    if (!m) { m = { src: el, out: document.createElement("style") }; m.out.setAttribute("data-or-apply", ""); document.head.appendChild(m.out); made.push(m); }
    m.text = text;
    var uses = [], all = {};
    text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/([^{}]+)\{([^{}]*@apply[^{}]*)\}/g, function (x, sel, body) {
      body.replace(/@apply\s+([^;}]+)/g, function (y, list) {
        var imp = /\s!important\s*$/.test(list), cls = list.replace(/\s!important\s*$/, "").trim().split(/\s+/);
        cls.forEach(function (c) { all[c] = 1; });
        uses.push({ sel: sel.trim(), cls: cls, imp: imp });
      });
    });
    var sheet = new CSSStyleSheet(), out = [], bad = [];
    try { sheet.replaceSync(window.__orTailwind.compile(Object.keys(all), { preflight: false })); } catch (e) { return; }
    uses.forEach(function (u) {
      var sel = u.sel.indexOf(",") >= 0 ? ":is(" + u.sel + ")" : u.sel, plain = [];
      u.cls.forEach(function (c) {
        var dot = "." + CSS.escape(c), hit = false;
        var walk = function (rules, wrap) {
          [].forEach.call(rules, function (r) {
            if (r.cssRules && !r.selectorText) return walk(r.cssRules, wrap.concat(r.cssText.slice(0, r.cssText.indexOf("{")).trim()));
            if (!r.selectorText) return;
            var parts = r.selectorText.split(dot);
            if (parts.length < 2 || parts.slice(1).some(function (p) { return /^[\w-]/.test(p) || p.charAt(0) === "\\"; })) return;
            hit = true;
            var body = u.imp ? r.style.cssText.replace(/;/g, " !important;") : r.style.cssText, s2 = parts.join(sel);
            if (s2 === sel && !wrap.length) plain.push(body);
            else out.push(wrap.reduceRight(function (inner, w) { return w + "{" + inner + "}"; }, s2 + "{" + body + "}"));
          });
        };
        walk(sheet.cssRules, []);
        if (!hit) bad.push(c);
      });
      if (plain.length) out.unshift(sel + "{" + plain.join("") + "}");
    });
    m.out.textContent = out.join("\n");
    if (bad.length) error({ message: "@apply: " + bad.map(function (c) { return "“" + c + "”"; }).join(", ") + (bad.length > 1 ? " aren't Tailwind classes" : " isn't a Tailwind class") + ", so it does nothing.", find: bad[0] });
  }
  function applyUnseen() {
    [].forEach.call(document.querySelectorAll("style"), function (el) {
      var t = el.textContent, i = t.indexOf("@apply");
      if (i < 0 || /^text\/tailwindcss$/i.test(el.type || "")) return;
      error({ message: "@apply does nothing in a plain <style>: the browser skips it. With Tailwind's script (cdn.tailwindcss.com) on the page, put it in <style type=\"text/tailwindcss\">; or write the CSS out, or put the classes on the elements.", find: t.slice(i, i + 80).split("\n")[0] });
    });
  }

  // ---------- a picture: an SVG or a Mermaid diagram, moved and zoomed

  var P = null, pic, svg;
  function picture(o) {
    var view = document.getElementById("view");
    pic = document.getElementById("pic");
    if (R.kind === "mermaid") return diagram(o.text, view);
    var d = new DOMParser().parseFromString(o.text, "image/svg+xml"), bad = d.querySelector("parsererror");
    var el = !bad && d.documentElement;
    if (!el || String(el.localName).toLowerCase() !== "svg") {
      // Not strict XML (an attribute without quotes, say): read as a browser reads it inside a page.
      el = new DOMParser().parseFromString(o.text, "text/html").querySelector("svg");
      if (!el) {
        var said = bad ? str(bad.textContent, 400).replace(/\s+/g, " ") : "", at = /line (\d+) at column (\d+): (.*?)(?: Below is|$)/.exec(said);
        return error({ kind: "compile", message: at ? at[3].trim() : "There's no <svg> in this code.", line: at ? Number(at[1]) : undefined, col: at ? Number(at[2]) : undefined });
      }
    }
    show(document.importNode(el, true), view);
  }
  function diagram(text, view) {
    var m = window.mermaid;
    if (!m) return error({ kind: "load", message: "Mermaid didn't load. Reload the render." });
    m.initialize({ startOnLoad: false, securityLevel: "strict", theme: R.dark ? "dark" : "default", fontFamily: "system-ui, sans-serif", suppressErrorRendering: true });
    m.render("diagram", text).then(function (r) {
      var el = new DOMParser().parseFromString(r.svg, "image/svg+xml").documentElement;
      if (!el || el.localName !== "svg") el = new DOMParser().parseFromString(r.svg, "text/html").querySelector("svg");
      show(document.importNode(el, true), view);
    }).catch(function (e) {
      var msg = str(e), line = /line (\d+)/i.exec(msg);
      error({ kind: "compile", message: msg, line: line ? Number(line[1]) : undefined });
      ready();
    });
  }
  function show(el, view) {
    svg = el;
    var vb = (svg.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
    var px = function (v) { return v && /^[\d.]+(px)?$/.test(v.trim()) ? parseFloat(v) : 0; };
    var w = px(svg.getAttribute("width")), h = px(svg.getAttribute("height"));
    var ok = vb.length === 4 && vb[2] > 0 && vb[3] > 0;
    if (ok && w && !h) h = w * vb[3] / vb[2];
    if (ok && h && !w) w = h * vb[2] / vb[3];
    if (!w || !h) { w = ok ? vb[2] : 300; h = ok ? vb[3] : 150; }
    if (!ok) svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    svg.style.maxWidth = "none";
    pic.replaceChildren(svg);
    P = { w: w, h: h, z: 1, x: 0, y: 0, fitted: true };
    fit();
    window.addEventListener("resize", function () { if (P.fitted) fit(); else place(); });
    view.addEventListener("wheel", function (ev) {
      ev.preventDefault();
      var k = ev.deltaMode === 1 ? 16 : 1;
      if (ev.ctrlKey || ev.metaKey) zoom(Math.exp(-Math.max(-60, Math.min(60, ev.deltaY * k)) / 100), ev.clientX, ev.clientY);
      else { P.x -= ev.deltaX * k; P.y -= ev.deltaY * k; P.fitted = false; place(); }
    }, { passive: false });
    var down = new Map();
    view.addEventListener("pointerdown", function (ev) { if (ev.button) return; down.set(ev.pointerId, { x: ev.clientX, y: ev.clientY }); try { view.setPointerCapture(ev.pointerId); } catch (e) {} view.classList.add("drag"); });
    view.addEventListener("pointermove", function (ev) {
      var p = down.get(ev.pointerId);
      if (!p) return;
      var dx = ev.clientX - p.x, dy = ev.clientY - p.y, all = Array.from(down.values());
      if (all.length === 1) { P.x += dx; P.y += dy; P.fitted = false; place(); }
      else if (all.length === 2) {
        var q = all[0] === p ? all[1] : all[0], was = Math.hypot(p.x - q.x, p.y - q.y), now = Math.hypot(ev.clientX - q.x, ev.clientY - q.y);
        P.x += dx / 2; P.y += dy / 2;
        if (was > 0) zoom(now / was, (ev.clientX + q.x) / 2, (ev.clientY + q.y) / 2);
      }
      p.x = ev.clientX; p.y = ev.clientY;
    });
    var up = function (ev) { down.delete(ev.pointerId); if (!down.size) view.classList.remove("drag"); };
    view.addEventListener("pointerup", up);
    view.addEventListener("pointercancel", up);
    view.addEventListener("dblclick", function () { fit(); });
    window.addEventListener("keydown", function (ev) {
      if (ev.key === "+" || ev.key === "=") zoom(1.25); else if (ev.key === "-") zoom(0.8); else if (ev.key === "0") fit(); else return;
      ev.preventDefault();
    });
    ready();
  }
  function place() {
    svg.setAttribute("width", P.w * P.z);
    svg.setAttribute("height", P.h * P.z);
    pic.style.transform = "translate(" + P.x + "px," + P.y + "px)";
    say("view", { z: P.z });
    scrolled();
  }
  // The whole picture in view with some room around it: never bigger than its own size, but a small icon is made
  // big enough to see.
  function fit() {
    var W = innerWidth, H = innerHeight, f = Math.min((W - 32) / P.w, (H - 32) / P.h);
    P.z = Math.max(0.02, R.card ? f : Math.min(f, Math.max(1, 240 / Math.max(P.w, P.h))));
    P.x = (W - P.w * P.z) / 2; P.y = (H - P.h * P.z) / 2; P.fitted = true;
    place();
  }
  function zoom(by, cx, cy) {
    if (!(by > 0)) return;
    if (cx == null) { cx = innerWidth / 2; cy = innerHeight / 2; }
    var z = Math.max(0.02, Math.min(40, P.z * by)), k = z / P.z;
    P.x = cx - (cx - P.x) * k; P.y = cy - (cy - P.y) * k; P.z = z; P.fitted = false;
    place();
  }
  function save(id, as) {
    var c = svg.cloneNode(true);
    c.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    c.setAttribute("width", P.w); c.setAttribute("height", P.h);
    c.style.maxWidth = "";
    var text = '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(c);
    if (as === "svg") return say("exported", { id: id, ok: true, svg: text });
    var fail = function () { say("exported", { id: id, ok: false, error: "The picture couldn't be drawn as a PNG. Download it as SVG instead." }); };
    var s = Math.min(Math.max(2, 1024 / Math.max(P.w, P.h)), 8192 / Math.max(P.w, P.h), Math.sqrt(6e7 / (P.w * P.h)));
    var img = new Image();
    img.onerror = fail;
    img.onload = function () {
      try {
        var cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round(P.w * s)); cv.height = Math.max(1, Math.round(P.h * s));
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        cv.toBlob(function (b) { if (b) say("exported", { id: id, ok: true, png: b }); else fail(); }, "image/png");
      } catch (e) { fail(); }
    };
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(text);
  }

  // ---------- nothing shown: a page, or a chart without its size or its data, is said (a check never takes it for ok)

  var EMPTY_AT = 2400;      // after load: data that comes a little later still counts
  var tagOf = function (e) { var t = String(e.tagName).toLowerCase(), c = String(e.getAttribute("class") || "").trim().split(/\s+/)[0]; return "<" + t + (e.id ? ' id="' + e.id + '"' : c ? ' class="' + c + '"' : "") + ">"; };
  function drawnProblems() {
    var out = [], shown = function (e) { return e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden"; };
    var box = function (e) { var r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
    var sized = function (e) { var b = box(e); return b[0] > 1 && b[1] > 1; };
    var flat = function (what, e) {
      if (sized(e)) return false;
      var b = box(e);
      out.push(what + " " + tagOf(e) + " is " + b[0] + " × " + b[1] + " px, so none of it shows: its container has no " + (b[1] <= 1 ? "height" : "width") + ". Give the container one (height: 320px, or h-80).");
      return true;
    };
    var inChart = ".recharts-wrapper, .recharts-responsive-container, .js-plotly-plot";
    // Recharts: the props of the chart, for the fields its rows have and the dataKeys it names
    var fiberOf = function (e) { for (var k in e) if (k.indexOf("__reactFiber$") === 0) return e[k]; return null; };
    var keysOf = function (kids, into) { (Array.isArray(kids) ? kids : [kids]).forEach(function (k) { if (!k || typeof k !== "object") return; if (Array.isArray(k)) return keysOf(k, into); var p = k.props || {}; if (typeof p.dataKey === "string") into.push(p.dataKey); if (p.children) keysOf(p.children, into); }); return into; };
    document.querySelectorAll(".recharts-responsive-container").forEach(function (e) { if (shown(e)) flat("A Recharts ResponsiveContainer", e); });
    document.querySelectorAll(".recharts-wrapper").forEach(function (e) {
      if (!shown(e) || flat("A Recharts chart", e)) return;
      var marks = e.querySelectorAll(".recharts-bar-rectangle, .recharts-line-curve, .recharts-area-area, .recharts-pie-sector, .recharts-scatter-symbol, .recharts-radar-polygon, .recharts-radial-bar-sector, .recharts-funnel-trapezoid, .recharts-treemap-depth-1, .recharts-sankey-node, .recharts-rectangle");
      if ([].some.call(marks, function (m) { var b = m.getBoundingClientRect(); return (b.width > 0 || b.height > 0) && (m.tagName !== "path" || (m.getAttribute("d") || "").length > 2); })) return;
      var why = "its data is empty, or a dataKey names a field its rows don't have";
      try {
        for (var f = fiberOf(e), i = 0; f && i < 20; f = f.return, i++) {
          var pr = f.memoizedProps || {};
          if (Array.isArray(pr.data)) {
            var fields = pr.data.length && pr.data[0] && typeof pr.data[0] === "object" ? Object.keys(pr.data[0]) : [];
            var missing = keysOf(pr.children, []).filter(function (k) { return fields.length && fields.indexOf(k) < 0; });
            why = !pr.data.length ? "its data has no rows (yet)" : missing.length ? "its dataKey " + missing.map(function (k) { return "“" + k + "”"; }).join(", ") + " isn't a field of its rows, which have " + fields.join(", ") : why;
            break;
          }
        }
      } catch (x) {}
      out.push("A Recharts chart " + tagOf(e) + " draws no data: " + why + ".");
    });
    // Chart.js, as the page's own script or a React render's import
    var CJ = window.Chart; try { if (!CJ && window.__orRequire) CJ = window.__orRequire("chart.js").Chart; } catch (x) {}
    var charts = CJ && CJ.instances ? Object.keys(CJ.instances).map(function (k) { return CJ.instances[k]; }) : [];
    charts.forEach(function (c) {
      if (!c.canvas || !shown(c.canvas) || flat("A Chart.js chart", c.canvas)) return;
      // maintainAspectRatio: false takes the container's height; a container without one leaves the canvas's 150 px
      if (c.options && c.options.maintainAspectRatio === false && Math.round(c.canvas.getBoundingClientRect().height) === 150 && box(c.canvas.parentElement)[1] <= 150) return out.push("A Chart.js chart " + tagOf(c.canvas) + " is squashed to the canvas's default 150 px: with maintainAspectRatio: false it takes its container's height, and the container has none. Give the container one (height: 320px, or h-80).");
      var n = 0; (c.data && c.data.datasets || []).forEach(function (d) { (d.data || []).forEach(function (v) { var y = v && typeof v === "object" ? (v.y != null ? v.y : v.r != null ? v.r : v.x) : v; if (y != null && isFinite(y)) n++; }); });
      if (!n) out.push("A Chart.js chart " + tagOf(c.canvas) + " draws no data: every value in its datasets is empty (a field its rows don't have?).");
    });
    // Plotly: a kind this build lacks is drawn as something else, or not at all
    document.querySelectorAll(".js-plotly-plot").forEach(function (gd) {
      if (!shown(gd) || flat("A Plotly chart", gd)) return;
      var asked = (gd.data || []).map(function (t) { return t && t.type; }), got = (gd._fullData || []).map(function (t) { return t && t.type; });
      var lacks = asked.filter(function (t, i) { return t && got[i] && t !== got[i]; });
      if (lacks.length) {
        var P = window.Plotly, has = []; try { if (!P && window.__orRequire) P = window.__orRequire("plotly.js-dist"); has = Object.keys(P.PlotSchema.get().traces); } catch (x) {}
        // (in a React render the small Plotly gives way to the whole one when the code names one of its other kinds in quotes)
        var apart = has.length && has.length < 20 && window.__orRequire ? "A React render has every kind of Plotly 2 but the ones on map tiles when the code names it in quotes" : "Look the name up, or draw it with Recharts or D3";
        return out.push("Plotly here has no “" + lacks[0] + "” chart, so it drew " + (got[asked.indexOf(lacks[0])] || "nothing") + " in its place." + (has.length ? " It has " + has.join(", ") + ". " : " ") + apart + ".");
      }
      if ((gd._fullData || []).length && gd._fullData.every(function (t) { return t.visible === false || t._length === 0; })) return out.push("A Plotly chart " + tagOf(gd) + " draws no data: its traces have no values (a field its rows don't have?).");
      var geo = gd.querySelector(".geo");
      if (geo && !geo.querySelector(".layer.land path[d], .layer.countries path[d], .layer.coastlines path[d], .layer.subunits path[d], .choroplethlocation")) out.push("A Plotly map " + tagOf(gd) + " has no countries under it: their outlines come from cdn.plot.ly, which a render can't reach. In a React render that imports Plotly, maps have them.");
    });
    // A drawing of its own (D3, plain SVG): nothing in it with a size
    document.querySelectorAll("svg").forEach(function (e) {
      if (!shown(e) || e.closest(inChart) || e.parentElement && e.parentElement.closest("svg")) return;
      var b = box(e);
      if (b[0] < 80 || b[1] < 60) return;
      var parts = e.querySelectorAll("rect, circle, ellipse, line, path, polygon, polyline, text, image, use, foreignObject");
      if ([].some.call(parts, function (m) { var r = m.getBoundingClientRect(); return r.width > 0.5 && r.height > 0.5 || (m.tagName === "line" || m.tagName === "path") && (r.width > 0.5 || r.height > 0.5); })) return;
      out.push("An " + tagOf(e) + " of " + b[0] + " × " + b[1] + " px is empty: nothing in it has a size" + (parts.length ? " (its " + parts.length + " shapes got NaN or 0: a field its rows don't have?)" : ", so nothing was drawn in it (drawn before it was on the page? In React, draw in useEffect with a ref)") + ".");
    });
    // A canvas of its own (three.js, a game): without its size
    document.querySelectorAll("canvas").forEach(function (e) { if (shown(e) && !e.closest(inChart) && !charts.some(function (c) { return c.canvas === e; })) flat("A drawing", e); });
    // The page as a whole
    if (!out.length) {
      var root = document.getElementById("root"), media = [].some.call(document.querySelectorAll("img, svg, canvas, video, iframe, input, button, select, textarea"), function (m) { return shown(m) && sized(m); });
      // a shape made of CSS (a colour, a gradient, a border, a shadow) shows too
      var painted = function () {
        var all = document.body.getElementsByTagName("*"), bodyBg = getComputedStyle(document.body).backgroundColor;
        if ([document.documentElement, document.body].some(function (e) { return getComputedStyle(e).backgroundImage !== "none"; })) return true;
        for (var i = 0; i < all.length && i < 3000; i++) {
          var c = getComputedStyle(all[i]);
          if (!sized(all[i]) || c.visibility === "hidden" || c.opacity === "0") continue;
          if (c.backgroundImage !== "none" || c.boxShadow !== "none" || parseFloat(c.borderTopWidth) + parseFloat(c.borderLeftWidth) > 0 && !/^rgba\(.*, 0\)$|transparent/.test(c.borderTopColor) || !/^rgba\(.*, 0\)$|transparent/.test(c.backgroundColor) && c.backgroundColor !== bodyBg) return true;
        }
        return false;
      };
      if (!media && !String(document.body.innerText || "").trim() && !painted()) out.push(R.kind === "react" && root && !root.childElementCount ? "The component rendered nothing: it returned null or an empty fragment, so the page is blank." : "The page shows nothing: no words, pictures or drawings in it.");
    }
    return out;
  }
  function checkDrawn() {
    var said;
    try { said = R.kind === "part" ? [] : drawnProblems(); } catch (e) { said = []; }
    said.slice(0, 4).forEach(function (m) { say("error", { kind: "empty", message: m }); });
    say("drawn", { problems: said.slice(0, 4) });
  }

  // ---------- drawn: said once

  var told = false;
  // at: when it loaded, on the render's own clock; the page may hear of it much later on a busy machine.
  function ready() { if (told) return; told = true; var at = Math.round(performance.now()); requestAnimationFrame(function () { setTimeout(function () { say("ready", { hash: R.hash, at: at }); scrolled(); }, 0); }); setTimeout(checkDrawn, EMPTY_AT); if (R.kind === "html") applyUnseen(); }
  say("hello", { hash: R.hash });
  if (R.kind === "html" || R.kind === "react") window.addEventListener("load", ready);

  window.__OPENRENDER_FRAME = Object.freeze({ error: error, react: react, picture: picture, say: say, ready: ready });
})();
