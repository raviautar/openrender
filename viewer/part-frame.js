// A 3D part, drawn in its sandboxed frame (lib/code-frame.mjs): the picture that turns, its sizes, the panel of its
// parameters, and what a face or an edge measures. The part's code runs in a thread of its own (viewer/part-worker.js);
// what that thread says is numbers and names, and names go on the page as text. A classic script with no imports; three
// comes from viewer/vendor/code, by __orRequire.
//
// Words to and from the page around it go through code-frame.js: {type: "param", name, value} when the person let go of a
// parameter (the page writes it into the code), {type: "step", back} for ⌘Z in here, {type: "made", ...} for what a check says.
(function () {
  "use strict";
  var F = window.__OPENRENDER_FRAME, R = window.__OPENRENDER_RENDER || {}, host = window.parent;
  var T = null, dark = false, q = new URLSearchParams(location.search);
  // sheet: four views on one picture, as on a drawing (what an agent looks at): from above, from the front, from the side, at an angle
  var bare = !!R.card, sheet = bare && q.get("views") === "4", sized = !bare || sheet || q.has("sized");
  var LOOK = {
    light: { page: "#eef2f9", ink: "#1d2433", soft: "#5b6472", line: "#c3cddd", panel: "#ffffff", edge: 0x26324a, body: "#9db0cf", grid: 0xcfd8e6, pick: "#3d6df2" },
    dark: { page: "#131a29", ink: "#e8edf8", soft: "#a5b0c6", line: "#3a465f", panel: "#1b2436", edge: 0x0a0f1a, body: "#8fa3c6", grid: 0x2c3850, pick: "#7f9dff" },
  };
  var C = LOOK.light;
  var MAKE_MS = 60000;
  var STYLE = [
    "html,body{margin:0;height:100%;overflow:hidden;font:13px/1.4 'Public Sans',system-ui,sans-serif}",
    "#part{position:fixed;inset:0;color:var(--p-ink);background:var(--p-page)}",
    "#part canvas{display:block;position:absolute;inset:0;outline:0;cursor:grab;touch-action:none}#part canvas.turning{cursor:grabbing}",
    "#part canvas:focus-visible{box-shadow:inset 0 0 0 2px var(--p-pick)}",
    ".p-dim{position:absolute;left:0;top:0;padding:1px 6px;border-radius:5px;background:var(--p-panel);color:var(--p-ink);font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;pointer-events:none;box-shadow:0 0 0 1px var(--p-line)}",
    ".p-cap{position:absolute;padding:8px 10px;color:var(--p-soft);font-weight:600}",
    ".p-panel{position:absolute;top:14px;right:14px;width:252px;max-height:calc(100% - 28px);display:flex;flex-direction:column;box-sizing:border-box;border-radius:12px;background:var(--p-panel);box-shadow:0 0 0 1px var(--p-line),0 8px 24px rgba(20,32,60,.12)}",
    ".p-scroll{overflow:auto;padding:12px 14px}",
    ".p-row{margin:0 0 12px}.p-row:last-child{margin-bottom:0}.p-row label{display:block;margin-bottom:4px;font-weight:500;overflow-wrap:anywhere}",
    ".p-in{display:flex;align-items:center;gap:8px}.p-in input[type=range]{flex:1;min-width:0;height:20px;margin:0;accent-color:var(--p-pick)}",
    ".p-num{display:inline-flex;align-items:center;gap:4px;color:var(--p-soft)}.p-num input,.p-text,.p-row select{box-sizing:border-box;height:28px;padding:0 7px;border:1px solid var(--p-line);border-radius:7px;background:transparent;color:var(--p-ink);font:inherit;font-variant-numeric:tabular-nums}",
    ".p-num input{width:66px;text-align:right}.p-wide .p-num input{width:104px}.p-text,.p-row select{width:100%}.p-row select option{color:#1d2433;background:#fff}",
    ".p-row input:focus-visible,.p-row select:focus-visible,.p-btn:focus-visible{outline:2px solid var(--p-pick);outline-offset:1px}",
    ".p-about{margin:3px 0 0;color:var(--p-soft);font-size:12px}.p-check{display:flex;gap:8px;align-items:center;cursor:pointer}.p-check input{width:16px;height:16px;margin:0;accent-color:var(--p-pick)}",
    ".p-foot{padding:10px 14px;border-top:1px solid var(--p-line);color:var(--p-soft);font-variant-numeric:tabular-nums}.p-foot b{color:var(--p-ink);font-weight:600}.p-foot .p-btn{margin:6px 0 0 -8px}",
    ".p-btn{border:0;border-radius:7px;padding:5px 8px;background:none;color:var(--p-ink);font:inherit;font-weight:500;cursor:pointer}.p-btn:hover{background:rgba(120,140,180,.18)}.p-btn[aria-pressed=true]{background:rgba(120,140,180,.24)}",
    ".p-views{position:absolute;left:14px;top:14px;display:flex;gap:2px;padding:3px;border-radius:10px;background:var(--p-panel);box-shadow:0 0 0 1px var(--p-line)}",
    ".p-say{position:absolute;left:14px;bottom:14px;max-width:min(420px,calc(100% - 28px));box-sizing:border-box;display:flex;gap:6px;align-items:flex-start;padding:9px 6px 9px 12px;border-radius:10px;background:var(--p-panel);box-shadow:0 0 0 1px var(--p-line)}.p-say[hidden]{display:none}.p-x{flex:none;margin:-3px 0;padding:0;width:28px;height:28px;font-size:17px;line-height:1;color:var(--p-soft)}.p-say b{font-weight:600}.p-say span{color:var(--p-soft)}",
    ".p-busy{position:absolute;left:50%;top:18px;transform:translateX(-50%);padding:6px 12px;border-radius:99px;background:var(--p-panel);box-shadow:0 0 0 1px var(--p-line)}.p-busy[hidden]{display:none}",
    "@media (max-width:640px){.p-panel{top:auto;bottom:0;right:0;left:0;width:auto;max-height:42%;border-radius:14px 14px 0 0}.p-say{bottom:calc(42% + 10px)}.p-num input{width:72px;font-size:16px}.p-views{left:8px;top:8px}}",
  ].join("\n");

  var el = function (tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  // A length as people say it: at most three decimals, more for what is very small.
  var len = function (v) { var a = Math.abs(v), d = a >= 100 ? 1 : a >= 1 ? 2 : 3; return String(Number(v.toFixed(d))); };
  var big = function (v, unit) { var k = unit === "mm³" && v >= 1000 ? [1000, "cm³"] : unit === "mm²" && v >= 10000 ? [100, "cm²"] : [1, unit]; return Number((v / k[0]).toPrecision(4)).toLocaleString("en-US") + " " + k[1]; };

  // ---------- the thread

  var worker = null, started = false, params = [], values = {}, busy = false, again = false, n = 0, made = null, waits = {}, slow = 0, dead = 0, code = null;
  function boot() {
    // (whole addresses: the thread's own is a blob:)
    var ours = function (f) { return new URL("/viewer/" + f, location.href).href; };
    var src = "importScripts(" + ["vendor/cad/opencascade.js", "vendor/cad/replicad.js"].concat(/\b(drawText|sketchText|textBlueprints)\b/.test(code.js) ? "vendor/cad/lettering.js" : [], "part-worker.js").map(function (f) { return JSON.stringify(ours(f)); }).join(",") + ");";
    var url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
    worker = new Worker(url);
    worker.onmessage = function (ev) { hear(ev.data || {}); };
    worker.onerror = function (ev) { ev.preventDefault(); F.error({ kind: "load", message: "The part's code didn't start: " + String(ev.message || "its files didn't load").slice(0, 300) }); idle(); F.ready(); owed(); };
    started = false; busy = true;
    say("Making the part…");
    worker.postMessage({ type: "start", wasm: ours("vendor/cad/opencascade.wasm"), js: code.js, file: code.file });
    guard();
  }
  // A part that never ends is stopped, and its thread with it.
  function guard() { clearTimeout(dead); dead = setTimeout(function () { stop(); F.error({ message: "The part took longer than a minute to make, so it was stopped. Look for a loop that doesn't end, or make it simpler." }); idle(); F.ready(); owed(); }, MAKE_MS); }
  function stop() { if (worker) worker.terminate(); worker = null; Object.keys(waits).forEach(function (k) { waits[k](null); }); waits = {}; }
  function make() {
    if (busy) { again = true; return; }
    if (!worker) return boot();
    busy = true; again = false;
    clearTimeout(slow); slow = setTimeout(function () { say("Making the part…"); }, 350);
    worker.postMessage({ type: "make", n: ++n, values: values });
    guard();
  }
  function idle() { busy = false; clearTimeout(slow); clearTimeout(dead); say(""); }
  function ask(m) { return new Promise(function (ok) { if (!worker) return ok(null); m.n = ++n; waits[m.n] = ok; worker.postMessage(m); }); }
  function hear(m) {
    if (m.type === "params") {
      started = true;
      var was = values;
      params = m.params; values = {};
      params.forEach(function (p) { values[p.name] = Object.prototype.hasOwnProperty.call(was, p.name) && typeof was[p.name] === typeof p.value ? was[p.name] : p.value; });
      panel();
      busy = false;
      return make();
    }
    if (m.type === "made") { made = m; idle(); clearError(); draw(m); if (!gl) tell([el("span", "", NO_GL)]); if (again) make(); else owed(); return; }
    if (m.type === "looked" || m.type === "file") { var w = waits[m.n]; delete waits[m.n]; if (w) w(m); return; }
    if (m.type === "error") {
      var f = waits[m.n];
      if (f) { delete waits[m.n]; return f(m); }
      idle();
      if (m.of === "start") stop();
      // A size the person tries that can't be made is told here, beside the last shape that could; else it is the part's error.
      if (made && m.of === "make" && !same(values, made.values)) { trouble(m.message); if (again) make(); return; }
      F.error({ message: m.message, stack: m.stack, line: m.line });
      F.ready();
      owed();
    }
  }
  // A file asked for while the part is still being made is made from it once it's there.
  var NO_GL = "This browser can't draw in 3D (WebGL is off). The files can still be taken out.", late = [];
  function owed() { late.splice(0).forEach(function (f) { f(); }); }
  var same = function (a, b) { return JSON.stringify(a) === JSON.stringify(b); };

  // ---------- the page: the panel, the views, what is said

  var root = document.getElementById("part"), canvas, views, side, foot, sayBox, busyBox, dims = [], fields = {};
  var say = function (t) { if (!busyBox) return; busyBox.textContent = t; busyBox.hidden = !t; };
  function trouble(t) { tell([el("b", "", "Not with these sizes. "), el("span", "", t + " Shown is the last one that worked.")], true); }
  // (closed, it stays away until the part's code is another)
  var quiet = false;
  function warn(t) { if (!quiet) tell([el("span", "", t)], true, function () { quiet = true; }); }
  function tell(what, bad, onClose) {
    var x = el("button", "p-btn p-x", "×"), words = el("div");
    x.type = "button"; x.setAttribute("aria-label", "Close");
    x.addEventListener("click", function () { if (onClose) onClose(); if (!bad) pick(null); sayBox.hidden = true; delete sayBox.dataset.bad; });
    words.append.apply(words, what); sayBox.replaceChildren(words, x); sayBox.hidden = false;
    if (bad) sayBox.dataset.bad = "1"; else delete sayBox.dataset.bad;
  }
  function clearError() { if (sayBox.dataset.bad) { sayBox.hidden = true; delete sayBox.dataset.bad; } }
  function theme(d) {
    dark = d; C = d ? LOOK.dark : LOOK.light;
    var s = document.documentElement.style;
    ["page", "ink", "soft", "line", "panel", "pick"].forEach(function (k) { s.setProperty("--p-" + k, C[k]); });
    s.colorScheme = d ? "dark" : "light";
    if (scene) { if (made) draw(made, true); else paint(); }
  }
  function build() {
    document.head.appendChild(el("style", "", STYLE));
    canvas = document.createElement("canvas");
    canvas.tabIndex = bare ? -1 : 0;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "3D part");
    root.appendChild(canvas);
    for (var i = 0; i < (sheet ? 12 : 3); i++) { var d = el("div", "p-dim"); d.hidden = true; root.appendChild(d); dims.push(d); }
    if (sheet) SHEET.forEach(function (v) { var c = el("div", "p-cap", v[0]); c.style.left = v[3] * 50 + "%"; c.style.top = v[4] * 50 + "%"; root.appendChild(c); });
    busyBox = el("div", "p-busy"); busyBox.setAttribute("role", "status"); busyBox.hidden = true; root.appendChild(busyBox);
    sayBox = el("div", "p-say"); sayBox.setAttribute("role", "status"); sayBox.hidden = true; root.appendChild(sayBox);
    if (bare) return;
    views = el("div", "p-views"); views.setAttribute("role", "group"); views.setAttribute("aria-label", "View");
    [["Fit", null], ["Front", [-Math.PI / 2, Math.PI / 2]], ["Side", [0, Math.PI / 2]], ["Top", [-Math.PI / 2, 0.0001]]].forEach(function (v) {
      var b = el("button", "p-btn", v[0]); b.type = "button";
      b.addEventListener("click", function () { cam.flat = !!v[1]; cam.a = (v[1] || [HOME.a])[0]; cam.b = (v[1] || [0, HOME.b])[1]; fit(); });
      views.appendChild(b);
    });
    var z = el("button", "p-btn", "Sizes"); z.type = "button"; z.setAttribute("aria-pressed", "true");
    z.addEventListener("click", function () { sized = !sized; z.setAttribute("aria-pressed", String(sized)); paint(); });
    views.appendChild(z);
    root.appendChild(views);
    side = el("form", "p-panel"); side.setAttribute("aria-label", "Parameters"); side.addEventListener("submit", function (e) { e.preventDefault(); });
    side.hidden = true;
    root.appendChild(side);
  }
  function panel() {
    fields = {};
    if (bare) return;
    var list = el("div", "p-scroll");
    params.forEach(function (p, i) { list.appendChild(row(p, "p" + i)); });
    foot = el("div", "p-foot");
    side.replaceChildren();
    if (params.length) side.appendChild(list);
    side.appendChild(foot);
    side.hidden = false;
    sums();
  }
  var stepOf = function (p) { if (p.step > 0) return p.step; if (p.min != null && p.max != null) { var s = (p.max - p.min) / 200; return s >= 1 ? 1 : s >= 0.1 ? 0.5 : s >= 0.01 ? 0.1 : 0.01; } return Number.isInteger(p.value) ? 1 : 0.1; };
  var tidy = function (p, v) { var d = (String(stepOf(p)).split(".")[1] || "").length; return Number(v.toFixed(Math.max(d, 3))); };
  function row(p, id) {
    var r = el("div", "p-row"), about = p.about ? el("p", "p-about", p.about) : null, f = fields[p.name] = { set: null };
    if (about) about.id = id + "-a";
    var lead = function (e) { e.id = id; if (about) e.setAttribute("aria-describedby", about.id); return e; };
    if (p.type === "boolean") {
      var l = el("label", "p-check"), c = lead(document.createElement("input"));
      c.type = "checkbox"; c.checked = !!values[p.name];
      l.append(c, document.createTextNode(p.label));
      c.addEventListener("change", function () { change(p, c.checked, true); });
      f.set = function (v) { c.checked = !!v; };
      r.appendChild(l);
    } else {
      var lb = el("label", "", p.label); lb.htmlFor = id; r.appendChild(lb);
      if (p.options && p.options.length) {
        var s = lead(document.createElement("select"));
        p.options.forEach(function (o, i) { var op = el("option", "", String(o) + (p.unit ? " " + p.unit : "")); op.value = i; s.appendChild(op); });
        s.value = String(p.options.indexOf(values[p.name]));
        s.addEventListener("change", function () { change(p, p.options[Number(s.value)], true); });
        f.set = function (v) { s.value = String(p.options.indexOf(v)); };
        r.appendChild(s);
      } else if (p.type === "string") {
        var t = lead(el("input", "p-text")); t.type = "text"; t.value = values[p.name]; t.maxLength = 200;
        t.addEventListener("input", function () { change(p, t.value, false); });
        t.addEventListener("change", function () { change(p, t.value, true); });
        f.set = function (v) { t.value = v; };
        r.appendChild(t);
      } else {
        var box = el("div", "p-in"), slide = null, w = el("span", "p-num"), num = lead(document.createElement("input"));
        num.type = "text"; num.inputMode = "decimal"; num.autocomplete = "off"; num.value = String(values[p.name]);
        if (p.min != null && p.max != null && p.max > p.min) {
          slide = document.createElement("input");
          slide.type = "range"; slide.min = p.min; slide.max = p.max; slide.step = stepOf(p); slide.value = values[p.name];
          slide.setAttribute("aria-label", p.label);
          slide.addEventListener("input", function () { var v = tidy(p, Number(slide.value)); num.value = String(v); change(p, v, false); });
          slide.addEventListener("change", function () { change(p, tidy(p, Number(slide.value)), true); });
          box.appendChild(slide);
        } else box.className += " p-wide";
        w.append(num, document.createTextNode(p.unit != null && p.unit !== "" ? p.unit : p.unit === "" && !/count|number|holes|teeth|sides|rows|columns|segments/i.test(p.name) ? "mm" : ""));
        // A size typed past the slider's ends is his to choose: the part says when it can't be made.
        var typed = function () { var v = Number(num.value.trim().replace(",", ".")); return num.value.trim() && isFinite(v) ? v : null; };
        num.addEventListener("change", function () { var v = typed(); if (v == null) { num.value = String(values[p.name]); return; } num.value = String(v); if (slide) slide.value = v; change(p, v, true); });
        num.addEventListener("keydown", function (e) {
          if (e.key === "Enter") { e.preventDefault(); num.dispatchEvent(new Event("change")); num.select(); return; }
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          e.preventDefault();
          var v = typed(); if (v == null) return;
          v = tidy(p, v + (e.key === "ArrowUp" ? 1 : -1) * stepOf(p) * (e.shiftKey ? 10 : 1));
          num.value = String(v); if (slide) slide.value = v;
          change(p, v, true);
        });
        f.set = function (v) { num.value = String(v); if (slide) slide.value = v; };
        box.appendChild(w); r.appendChild(box);
      }
    }
    if (about) r.appendChild(about);
    return r;
  }
  // done: the person let go of it, so it goes into the part's code; before that it is only shown.
  function change(p, v, done) {
    var was = values[p.name];
    if (was !== v) { values[p.name] = v; make(); }
    if (done && p.kept !== v && (p.kept !== undefined || p.value !== v)) { p.kept = v; F.say("param", { name: p.name, value: v }); }
  }
  function sums() {
    if (!foot || !made) return;
    foot.replaceChildren();
    var b = el("b", "", made.size.map(len).join(" × ") + " mm");
    foot.append(b, el("div", "", big(made.volume, "mm³") + (made.solids > 1 ? " in " + made.solids + " pieces" : "")));
  }

  // ---------- the picture

  var gl = null, scene = null, camera = null, group = null, marks = null, floor = null, faces = [], lines = [], HOME = { a: -0.95, b: 1.05 };
  var cam = { a: HOME.a, b: HOME.b, d: 100, x: 0, y: 0, z: 0 }, radius = 50, placed = false, frame = 0;
  function setUp() {
    T = window.__orRequire("three");
    try { gl = new T.WebGLRenderer({ canvas: canvas, antialias: true, preserveDrawingBuffer: true }); } catch (e) { gl = null; }
    if (!gl) return;       // the part is made all the same: hear() says why it isn't seen
    scene = new T.Scene();
    camera = new T.PerspectiveCamera(FOV, 1, 0.1, 1000);
    camera.up.set(0, 0, 1);
    scene.add(new T.HemisphereLight(0xffffff, 0x8a93a6, 0.75));
    var sun = new T.DirectionalLight(0xffffff, 0.55); sun.position.set(-0.6, -1, 1.4); camera.add(sun); scene.add(camera);
    var c = (q.get("cam") || "").split(",").map(Number);
    if (c.length >= 3 && c.every(isFinite) && c[2] > 0) { cam.a = c[0]; cam.b = c[1]; cam.k = c[2]; cam.flat = c[3] === 1; }
    window.addEventListener("resize", size);
    moves();
  }
  function size() { if (!gl) return; var w = innerWidth, h = innerHeight; gl.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); gl.setSize(w, h, false); canvas.style.width = w + "px"; canvas.style.height = h + "px"; paint(); }
  // What of the window is free for the part: the panel stands beside it, or under it on a phone.
  function free() { var on = side && !side.hidden, r = on ? side.getBoundingClientRect() : null, phone = innerWidth <= 640, c = cell || { w: innerWidth, h: innerHeight }; return { w: c.w - (on && !phone ? r.width + 28 : 0), h: c.h - (on && phone ? r.height : 0) }; }
  // Front, Side and Top are flat, as on a drawing: seen from so far away that nothing gets smaller with its distance.
  // Everything else counts with FOV and cam.d; turned, it is seen from near again.
  var cell = null;       // the piece of the picture that is drawn: {x, y, w, h} in px from the top left
  var FOV = 32, half = function (deg) { return Math.tan((deg * Math.PI) / 360); };
  function fit() { if (!made) return; middle(); cam.d = far(); paint(); told(); }
  function middle() { cam.x = made.low[0] + made.size[0] / 2; cam.y = made.low[1] + made.size[1] / 2; cam.z = made.low[2] + made.size[2] / 2; }
  function far() { var f = free(), t = half(FOV), k = Math.min(f.h, f.w) / (cell ? cell.h : innerHeight); return (radius * (sized ? 1.32 : 1.12)) / Math.sin(Math.atan(t * k)); }
  function clear(g) { if (!g) return; g.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); scene.remove(g); }
  function draw(m, keep) {
    if (!keep) m.values = JSON.parse(JSON.stringify(values));
    var first = !placed;
    if (scene) {
      clear(group); group = new T.Group(); faces = []; lines = [];
      if (!keep) pick(null);
      m.parts.forEach(function (p, i) {
        var g = new T.BufferGeometry();
        g.setAttribute("position", new T.BufferAttribute(p.vertices, 3)); g.setAttribute("normal", new T.BufferAttribute(p.normals, 3)); g.setIndex(new T.BufferAttribute(p.triangles, 1));
        var clearly = p.opacity != null && p.opacity < 1;
        var mesh = new T.Mesh(g, new T.MeshStandardMaterial({ color: p.color || C.body, roughness: 0.62, metalness: 0.04, side: T.DoubleSide, transparent: clearly, opacity: clearly ? Math.max(0.05, p.opacity) : 1, depthWrite: !clearly, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
        mesh.userData.part = i; group.add(mesh); faces.push(mesh);
        var lg = new T.BufferGeometry(); lg.setAttribute("position", new T.BufferAttribute(p.lines, 3));
        var ls = new T.LineSegments(lg, new T.LineBasicMaterial({ color: C.edge, transparent: true, opacity: dark ? 0.85 : 0.55 }));
        ls.userData.part = i; group.add(ls); lines.push(ls);
      });
      scene.add(group);
      radius = Math.max(1e-6, Math.hypot(m.size[0], m.size[1], m.size[2]) / 2);
      ground();
      if (first) { size(); if (cam.k) { middle(); cam.d = far() * cam.k; } else fit(); placed = true; } else paint();
    }
    sums();
    canvas.setAttribute("aria-label", "3D part, " + m.size.map(len).join(" by ") + " millimetres");
    if (m.gap && !bare) warn(m.gap.message);
    F.say("made", { size: m.size, volume: m.volume, solids: m.solids, parts: m.parts.length, gap: m.gap });
    requestAnimationFrame(function () { requestAnimationFrame(F.ready); });
  }
  // A floor of squares under it, 1, 10 or 100 mm wide, so its size is seen.
  function ground() {
    clear(floor);
    var step = Math.pow(10, Math.max(0, Math.round(Math.log10(radius / 4)))), count = Math.ceil((radius * 2.2) / step) * 2;
    floor = new T.GridHelper(count * step, Math.min(200, count), C.grid, C.grid);
    floor.material.transparent = true; floor.material.opacity = 0.6;
    floor.rotation.x = Math.PI / 2;
    floor.position.set(Math.round((made.low[0] + made.size[0] / 2) / step) * step, Math.round((made.low[1] + made.size[1] / 2) / step) * step, made.low[2] - radius * 0.002);
    scene.add(floor);
  }
  function paint() { if (!gl || frame) return; frame = requestAnimationFrame(function () { frame = 0; now(); }); }
  function now() {
    if (!gl || !made) return;
    if (!sheet) { cell = { x: 0, y: 0, w: innerWidth, h: innerHeight }; return shoot(dims); }
    middle();
    SHEET.forEach(function (v, i) {
      cell = { x: v[3] * innerWidth / 2, y: v[4] * innerHeight / 2, w: innerWidth / 2, h: innerHeight / 2 };
      cam.a = v[1]; cam.b = v[2]; cam.flat = v[0] !== ""; cam.d = far();
      shoot(dims.slice(i * 3, i * 3 + 3));
    });
  }
  var SHEET = [["Top", -Math.PI / 2, 0.0001, 0, 0], ["", HOME.a, HOME.b, 1, 0], ["Front", -Math.PI / 2, Math.PI / 2, 0, 1], ["Side", 0, Math.PI / 2, 1, 1]];
  function shoot(dims) {
    var s = Math.sin(cam.b), d, W = cell.w, H = cell.h;
    gl.setViewport(cell.x, innerHeight - cell.y - H, W, H); gl.setScissor(cell.x, innerHeight - cell.y - H, W, H); gl.setScissorTest(true);
    camera.aspect = W / Math.max(1, H);
    camera.fov = cam.flat ? 1 : FOV; d = (cam.d * half(FOV)) / half(camera.fov);
    camera.position.set(cam.x + d * s * Math.cos(cam.a), cam.y + d * s * Math.sin(cam.a), cam.z + d * Math.cos(cam.b));
    camera.near = Math.max(d / 1000, d - radius * 6); camera.far = d + radius * 12;
    var f = free(); camera.setViewOffset(W, H, (W - f.w) / 2, (H - f.h) / 2, W, H);
    camera.updateProjectionMatrix(); camera.lookAt(cam.x, cam.y, cam.z); camera.updateMatrixWorld();
    scene.background = new T.Color(C.page);
    measures(dims);
    gl.render(scene, camera);
  }
  // Its width, depth and height beside it, on the sides of its box that face the person.
  var dimLines = null;
  function measures(dims) {
    clear(dimLines); dimLines = null;
    var on = sized && made;
    dims.forEach(function (d) { d.hidden = !on; });
    if (!on) return;
    var lo = made.low, sz = made.size, gap = radius * 0.16, px = camera.position.x > lo[0] + sz[0] / 2, py = camera.position.y > lo[1] + sz[1] / 2;
    var x = px ? lo[0] + sz[0] + gap : lo[0] - gap, y = py ? lo[1] + sz[1] + gap : lo[1] - gap, z = lo[2], tick = gap * 0.45, pts = [];
    // the upright one stands on the corner that shows at the picture's edge
    var ux = px === py ? lo[0] - gap : lo[0] + sz[0] + gap, uy = py ? lo[1] + sz[1] : lo[1];
    if (px !== py) { ux = px ? lo[0] + sz[0] + gap : lo[0] - gap; uy = py ? lo[1] : lo[1] + sz[1]; }
    // seen end on (from the front or the top) a size says nothing
    var to = new T.Vector3(cam.x, cam.y, cam.z).sub(camera.position).normalize(), seen = [to.x, to.y, to.z].map(function (v) { return Math.abs(v) <= 0.985; });
    var line = function (i, a, b, t) { if (!seen[i]) return; pts.push(a, b); [a, b].forEach(function (p) { pts.push([p[0] - t[0], p[1] - t[1], p[2] - t[2]], [p[0] + t[0], p[1] + t[1], p[2] + t[2]]); }); };
    // from the front and from the side: the width under it, the height right of it
    var level = cam.flat && Math.abs(to.z) < 0.02, up = [0, 0, tick], out = [tick, 0, 0], h = level ? z - gap : z;
    if (level && !seen[1]) { ux = lo[0] + sz[0] + gap; uy = y; } else if (level) { uy = lo[1] + sz[1] + gap; ux = x; out = [0, tick, 0]; }
    line(0, [lo[0], y, h], [lo[0] + sz[0], y, h], level ? up : [0, tick, 0]);
    line(1, [x, lo[1], h], [x, lo[1] + sz[1], h], level ? up : [tick, 0, 0]);
    line(2, [ux, uy, z], [ux, uy, z + sz[2]], out);
    var g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(new Float32Array([].concat.apply([], pts)), 3));
    dimLines = new T.LineSegments(g, new T.LineBasicMaterial({ color: C.soft })); scene.add(dimLines);
    [[lo[0] + sz[0] / 2, y, h], [x, lo[1] + sz[1] / 2, h], [ux, uy, z + sz[2] / 2]].forEach(function (p, i) {
      var v = new T.Vector3(p[0], p[1], p[2]).project(camera), d = dims[i];
      d.textContent = len(sz[i]) + (i === 0 || bare ? " mm" : "");
      d.style.transform = "translate(-50%,-50%) translate(" + Math.round(cell.x + ((v.x + 1) / 2) * cell.w) + "px," + Math.round(cell.y + ((1 - v.y) / 2) * cell.h) + "px)";
      d.hidden = v.z > 1 || !seen[i];
    });
  }

  // ---------- turning it, and picking what to measure

  var tellCam = 0;
  function told() { clearTimeout(tellCam); tellCam = setTimeout(function () { if (made) F.say("cam", { at: [Number(cam.a.toFixed(4)), Number(cam.b.toFixed(4)), Number((cam.d / far()).toFixed(4)), cam.flat ? 1 : 0] }); }, 200); }
  function turn(dx, dy) { cam.flat = false; cam.a -= dx; cam.b = Math.max(0.0001, Math.min(Math.PI - 0.0001, cam.b - dy)); paint(); told(); }
  function shift(dx, dy) {
    var k = (2 * cam.d * half(FOV)) / innerHeight, m = camera.matrixWorld.elements;
    cam.x += (-m[0] * dx + m[4] * dy) * k; cam.y += (-m[1] * dx + m[5] * dy) * k; cam.z += (-m[2] * dx + m[6] * dy) * k;
    paint(); told();
  }
  function near(by) { cam.d = Math.max(radius * 0.05, Math.min(radius * 60, cam.d / by)); paint(); told(); }
  function moves() {
    if (bare) return;
    var down = new Map(), moved = 0;
    canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    canvas.addEventListener("pointerdown", function (e) { if (!down.size) moved = 0; down.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button }); try { canvas.setPointerCapture(e.pointerId); } catch (x) {} canvas.classList.add("turning"); });
    canvas.addEventListener("pointermove", function (e) {
      var p = down.get(e.pointerId);
      if (!p) return;
      var dx = e.clientX - p.x, dy = e.clientY - p.y, all = Array.from(down.values());
      moved += Math.abs(dx) + Math.abs(dy);
      if (all.length === 2) {
        var o = all[0] === p ? all[1] : all[0], was = Math.hypot(p.x - o.x, p.y - o.y), is = Math.hypot(e.clientX - o.x, e.clientY - o.y);
        if (was > 0) near(is / was);
        shift(dx / 2, dy / 2);
      } else if (moved > 3) { if (p.b === 2 || p.b === 1 || e.altKey) shift(dx, dy); else turn((dx * Math.PI) / Math.max(300, innerHeight * 0.8), (dy * Math.PI) / Math.max(300, innerHeight * 0.8)); }
      p.x = e.clientX; p.y = e.clientY;
    });
    var up = function (e) { var p = down.get(e.pointerId); down.delete(e.pointerId); if (!down.size) canvas.classList.remove("turning"); if (p && e.type === "pointerup" && moved <= 3 && !down.size && p.b === 0) { touch = e.pointerType === "touch"; hit(e.clientX, e.clientY, touch ? !!picked && !picked.b : e.shiftKey); } };
    canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("wheel", function (e) { e.preventDefault(); near(Math.exp(-Math.max(-80, Math.min(80, e.deltaY * (e.deltaMode === 1 ? 16 : 1))) / (e.ctrlKey ? 100 : 500))); }, { passive: false });
    canvas.addEventListener("dblclick", fit);
    canvas.addEventListener("keydown", function (e) {
      var k = e.key, s = 0.12;
      if (e.metaKey || e.ctrlKey) return;
      if (k === "ArrowLeft") turn(-s, 0); else if (k === "ArrowRight") turn(s, 0); else if (k === "ArrowUp") turn(0, -s); else if (k === "ArrowDown") turn(0, s);
      else if (k === "+" || k === "=") near(1.25); else if (k === "-") near(0.8); else if (k === "0") fit(); else if (k === "Escape") pick(null); else return;
      e.preventDefault();
    });
    // ⌘Z in here is the page's: a parameter back to what it was. In a box somebody types in, the box has its own.
    window.addEventListener("keydown", function (e) {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== "z") return;
      e.preventDefault();
      F.say("step", { back: !e.shiftKey });
    });
  }
  var picked = null, touch = false;
  function hit(x, y, second) {
    if (!group || busy) return;
    var at = nearEdge(x, y) || faceAt(x, y);
    if (!at) return pick(null);
    if (second && picked && picked.a) pick(picked.a, at); else pick(at);
  }
  function rayTo(x, y) { var r = new T.Raycaster(); r.setFromCamera(new T.Vector2((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera); return r; }
  function faceAt(x, y) {
    var h = rayTo(x, y).intersectObjects(faces, false)[0];
    if (!h) return null;
    var i = h.object.userData.part, t = h.faceIndex * 3, g = made.parts[i].faces, k = -1;
    for (var j = 0; j < g.length; j++) if (t >= g[j][0] && t < g[j][0] + g[j][1]) { k = j; break; }
    return k < 0 ? null : { part: i, face: k };
  }
  // The edge within 6 px of the pointer that isn't behind the part.
  function nearEdge(x, y) {
    var best = null, most = 6, v = new T.Vector3(), front = rayTo(x, y).intersectObjects(faces, false)[0], depth = front ? front.distance : Infinity;
    var to = function (a, i) { v.set(a[i], a[i + 1], a[i + 2]); var d = v.distanceTo(camera.position); v.project(camera); return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight, d]; };
    made.parts.forEach(function (p, i) {
      p.edges.forEach(function (g, j) {
        for (var k = g[0]; k + 1 < g[0] + g[1]; k += 2) {
          var a = to(p.lines, k * 3), b = to(p.lines, k * 3 + 3), ux = b[0] - a[0], uy = b[1] - a[1], l = ux * ux + uy * uy, t = l ? Math.max(0, Math.min(1, ((x - a[0]) * ux + (y - a[1]) * uy) / l)) : 0;
          var d = Math.hypot(a[0] + t * ux - x, a[1] + t * uy - y);
          if (d < most && a[2] + t * (b[2] - a[2]) <= depth + radius * 0.03) { most = d; best = { part: i, edge: j }; }
        }
      });
    });
    return best;
  }
  function pick(a, b) {
    picked = a ? { a: a, b: b || null } : null;
    clear(marks); marks = null;
    if (!sayBox.dataset.bad) sayBox.hidden = true;
    if (!a) return paint();
    marks = new T.Group();
    [a, b].forEach(function (m) {
      if (!m) return;
      var p = made.parts[m.part], g = new T.BufferGeometry();
      if (m.face != null) {
        g.setAttribute("position", new T.BufferAttribute(p.vertices, 3)); g.setIndex(new T.BufferAttribute(p.triangles.slice(p.faces[m.face][0], p.faces[m.face][0] + p.faces[m.face][1]), 1));
        marks.add(new T.Mesh(g, new T.MeshBasicMaterial({ color: C.pick, transparent: true, opacity: 0.45, side: T.DoubleSide, depthWrite: false })));
      } else {
        g.setAttribute("position", new T.BufferAttribute(p.lines.slice(p.edges[m.edge][0] * 3, (p.edges[m.edge][0] + p.edges[m.edge][1]) * 3), 3));
        marks.add(new T.LineSegments(g, new T.LineBasicMaterial({ color: C.pick, depthTest: false })));
        // a line one pixel wide is easily missed: its ends and corners get a dot
        marks.add(new T.Points(g, new T.PointsMaterial({ color: C.pick, size: 5, sizeAttenuation: false, depthTest: false })));
      }
    });
    scene.add(marks); paint();
    var mine = picked;
    ask({ type: "look", a: a, b: b || undefined }).then(function (m) {
      if (picked !== mine || !m || m.type !== "looked" || !m.a) return;
      if (m.b) tell([el("b", "", m.distance != null ? len(m.distance) + " mm between them" : "Two picked"), el("div", "", words(m.a) + "; " + words(m.b).replace(/^./, function (c) { return c.toLowerCase(); }))]);
      else tell([el("b", "", words(m.a)), el("div", "p-about", (touch ? "Tap" : "Shift-click") + " another to measure between the two.")]);
    });
  }
  function words(m) {
    var r = m.radius, d = r && "⌀ " + len(2 * r) + " mm";
    if (m.edge != null) return m.kind === "CIRCLE" ? (m.whole ? "Round edge, " + d : "Arc, radius " + len(r) + " mm, " + len(m.length) + " mm long") : (m.kind === "LINE" ? "Edge, " : "Curved edge, ") + len(m.length) + " mm";
    var a = big(m.area, "mm²");
    if (m.kind === "CYLINDRE") return m.whole ? (m.hole ? "Hole, " : "Round, ") + d + ", " + len(m.length) + " mm " + (m.hole ? "deep" : "long") : "Rounded face, radius " + len(r) + " mm";
    if (m.kind === "SPHERE") return "Ball, " + d;
    if (m.kind === "PLANE") return "Flat face, " + (m.sides ? m.sides.map(len).join(" × ") + " mm" : a);
    return "Curved face, " + a;
  }

  // ---------- what the page asks

  window.addEventListener("message", function (ev) {
    var m = ev.data;
    if (ev.source !== host || !m || m.or !== 1 || m.ch !== "frame") return;
    if (m.type === "param-set" && fields[m.name]) {
      var p = params.find(function (x) { return x.name === m.name; });
      if (!p || typeof m.value !== typeof p.value) return;
      p.kept = m.value; values[m.name] = m.value; fields[m.name].set(m.value); make();
    }
    if (m.type === "theme") theme(!!m.dark);
    if (m.type === "export") { if (busy) late.push(function () { out(m); }); else out(m); }
  });
  function out(m) {
    var no = function (t) { F.say("exported", { id: m.id, ok: false, error: t }); };
    if (m.as === "png") {
      if (!gl || !made) return no(made ? "This browser can't draw in 3D (WebGL is off), so there is no picture of it." : "The part isn't made yet: fix its error first.");
      var was = marks;
      if (was) was.visible = false;
      now();
      canvas.toBlob(function (b) { if (was) was.visible = true; paint(); if (b) F.say("exported", { id: m.id, ok: true, png: b }); else no("The picture couldn't be made."); }, "image/png");
      return;
    }
    ask({ type: "out", as: m.as }).then(function (r) { if (r && r.type === "file" && r.blob) F.say("exported", { id: m.id, ok: true, file: r.blob }); else no((r && r.message) || "The part isn't made yet: fix its error first."); });
  }

  window.__OPENRENDER_PART = function (c) {
    code = c;
    build();
    theme(q.get("theme") === "dark");
    setUp();
    boot();
  };
})();
