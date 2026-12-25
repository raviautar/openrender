// A 3D part's own thread, inside its sandboxed frame (viewer/part-frame.js starts it): it loads the geometry library,
// runs the part's code and gives back what to draw and measure, and the files to take out. The code is untrusted; here it
// has no page, no network but the library's own file (lib/code-frame.mjs), and can be stopped at any time.
//
//   in    {type: "start", wasm, js, file}     the compiled code (CommonJS)
//         {type: "make", n, values}           made with these values
//         {type: "look", n, a, b?}            what a face or an edge is, {part, face} | {part, edge}; the distance of two
//         {type: "out", n, as}                stl, 3mf or step
//   out   {type: "params", params}            [{name, label, type, value, min, max, step, unit, options, about}]
//         {type: "made", n, parts, size, low, volume, area, solids, ms, gap?: {message, line}}, parts: [{name, color, opacity, vertices, normals, triangles, faces, lines, edges}]
//         {type: "looked", n, a, b?, distance?}, {type: "file", n, blob}, {type: "error", n?, message, line?, col?, stack}
(function () {
  "use strict";
  var R = self.replicad, OC = null, making = null, main = null, wantsLib = false, defaults = {}, shapes = [];
  var send = self.postMessage.bind(self);

  // ---------- errors: in words, with the line of the part's code they came from

  // What the geometry library couldn't do comes as an exception without words, so its functions say which one it was.
  var CANT = {
    fillet: "This fillet can't be made: its radius is likely bigger than the edge or the wall beside it has room for.",
    chamfer: "This chamfer can't be made: it is likely bigger than the edge or the wall beside it has room for.",
    shell: "This shape can't be hollowed out like this: the wall is likely thicker than a rounding on it, or no face was found to open.",
    cut: "One shape couldn't be cut from the other.", fuse: "The two shapes couldn't be joined.", intersect: "What the two shapes share couldn't be made.",
    extrude: "This outline can't be extruded: it has to be closed and may not cross itself.", revolve: "This outline can't be turned round the axis: it may not cross it.",
    loft: "The outlines can't be joined into one shape.", sweepSketch: "The outline can't be drawn along this path.", draft: "The faces can't be sloped like this.", offset: "This offset can't be made.",
  };
  var wordless = function (e) { return typeof e === "number" || (typeof WebAssembly.Exception === "function" && e instanceof WebAssembly.Exception) || e instanceof WebAssembly.RuntimeError; };
  function worded(on, name) {
    var was = on && Object.getOwnPropertyDescriptor(on, name);
    if (!was || typeof was.value !== "function" || was.value.worded) return;
    var f = was.value, g = function () {
      var out;
      try { out = f.apply(this, arguments); } catch (e) { throw wordless(e) ? new Error(CANT[name] || name + " couldn't be made with these sizes.") : e; }
      if (watch && !watch.name && sound(out) === false) { watch.name = name; watch.line = said(new Error("")).line; }
      return out;
    };
    g.worded = true;
    Object.defineProperty(on, name, Object.assign({}, was, { value: g }));
  }
  // A shape can come back broken without an error: a face with a hole or a fold in it. watch: {name, line} of the first
  // step that gave one, filled while the part is made a second time to find it.
  var watch = null;
  function sound(s) { try { var c = new OC.BRepCheck_Analyzer(s.wrapped, true, false, false), ok = c.IsValid(); c.delete(); return ok; } catch (e) { return null; } }
  function wordAll() {
    Object.keys(R).forEach(function (k) {
      var C = R[k];
      if (typeof C !== "function" || !C.prototype) return;
      Object.getOwnPropertyNames(C.prototype).forEach(function (n) { if (Object.prototype.hasOwnProperty.call(CANT, n)) worded(C.prototype, n); });
    });
  }
  function said(e) {
    var stack = String((e && e.stack) || "").slice(0, 4000), at = /\bpart\.[jt]s[^\s:)]*:(\d+)(?::(\d+))?/.exec(stack);
    var text = wordless(e) ? "The geometry can't be made with these sizes. A radius bigger than its edge is the usual cause." : String((e && e.message) || e);
    if (/This object has been deleted/.test(text)) text = "A shape is used after it was used up: translate, rotate, mirror and scale take the shape they are called on, and extrude its sketch. Keep one with .clone() first.";
    if (e && e.name && !/^Error$/.test(e.name) && !wordless(e)) text = e.name + ": " + text;
    return { message: text.slice(0, 1500), stack: stack, line: at ? Number(at[1]) : undefined };
  }

  // ---------- the parameters

  var words = function (k) { var t = String(k).replace(/_/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
  var num = function (v) { return typeof v === "number" && isFinite(v) ? v : undefined; };
  function read(raw) {
    var out = [];
    Object.keys(raw && typeof raw === "object" ? raw : {}).slice(0, 60).forEach(function (name) {
      var v = raw[name], o = v && typeof v === "object" && !Array.isArray(v) ? v : { value: v };
      var value = o.value !== undefined ? o.value : o.default !== undefined ? o.default : o.initial;
      if (!/^(number|string|boolean)$/.test(typeof value)) return;
      var p = { name: name, label: String(o.label || words(name)).slice(0, 60), type: typeof value, value: value };
      if (typeof value === "number") { p.min = num(o.min); p.max = num(o.max); p.step = num(o.step); p.unit = o.unit === undefined ? "" : String(o.unit).slice(0, 8); }
      if (Array.isArray(o.options)) p.options = o.options.filter(function (x) { return typeof x === typeof value; }).slice(0, 60);
      if (o.about || o.description) p.about = String(o.about || o.description).slice(0, 200);
      out.push(p);
      defaults[name] = value;
    });
    return out;
  }

  function start(m) {
    var ready = new Promise(function (ok, no) {
      self.__orOpenCascade({
        print: function () {}, printErr: function () {},
        instantiateWasm: function (imports, done) {
          WebAssembly.instantiateStreaming(fetch(m.wasm), imports).then(function (r) { done(r.instance); }).catch(function (e) { no(new Error("The geometry library didn't load. Reload the part. (" + String((e && e.message) || e).slice(0, 200) + ")")); });
          return {};
        },
      }).then(ok, no);
    });
    return ready.then(function (oc) {
      OC = oc;
      R.setOC(OC);
      // (only a part that writes text comes with the font)
      return self.__orPartFont && R.loadFont(Uint8Array.from(atob(self.__orPartFont), function (c) { return c.charCodeAt(0); }).buffer);
    }).then(function () {
      wordAll();
      var module = { exports: {} };
      var require = function (name) { if (name === "replicad") return R; throw new Error("“" + name + "” isn't included. A part can import from replicad only."); };
      (0, eval)("(function(require,module,exports){" + m.js + "\n})\n//# sourceURL=" + m.file)(require, module, module.exports);
      var x = module.exports, own = x.params || x.defaultParams || (x.default && x.default.params);
      main = typeof x.default === "function" ? x.default : typeof x.main === "function" ? x.main : typeof module.exports === "function" ? module.exports : null;
      if (!main) throw new Error("The part isn't exported. Write “export default function part(p) { … return shape; }”.");
      // replicad's own examples take the library first: main(replicad, params)
      wantsLib = main.length >= 2;
      send({ type: "params", params: read(own) });
    });
  }

  // ---------- making it

  function listed(out) {
    var all = Array.isArray(out) ? out.flat(3) : [out];
    var list = all.filter(function (x) { return x != null; }).map(function (x, i) {
      var c = x.shape ? x : { shape: x }, s = c.shape;
      if (s && typeof s.mesh !== "function") throw new Error(typeof s.extrude === "function" || typeof s.sketchOnPlane === "function" ? "The part returns a flat drawing. Give it a height: .sketchOnPlane().extrude(10)." : "What the part returns isn't a shape. Return a solid, a list of solids, or {shape, name, color}.");
      return { shape: s, name: String(c.name || (all.length > 1 ? "Part " + (i + 1) : "")).slice(0, 80), color: hex(c.color), opacity: num(c.opacity) };
    });
    if (!list.length) throw new Error("The part returns nothing. End it with “return shape;”.");
    if (list.length > 300) throw new Error("The part returns " + list.length + " shapes; 300 is the most. Join the ones that belong together with fuse.");
    return list;
  }
  var hex = function (c) { c = String(c || "").trim(); var m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(c); return m ? "#" + m[1] + m[1] + m[2] + m[2] + m[3] + m[3] : /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : null; };
  function boundsOf(list) {
    var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    list.forEach(function (s) { var b = s.shape.boundingBox.bounds; for (var i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], b[0][i]); hi[i] = Math.max(hi[i], b[1][i]); } });
    return { lo: lo, hi: hi, size: hi.map(function (v, i) { return v - lo[i]; }) };
  }
  var longest = function (b) { return Math.hypot(b.size[0], b.size[1], b.size[2]); };

  var run = function (values) { var p = Object.assign({}, defaults, values); return wantsLib ? main(R, p) : main(p); };
  function make(m) {
    var t0 = performance.now(), out = run(m.values);
    if (out && typeof out.then === "function") return out.then(function (o) { return made(m, o, t0); });
    return made(m, out, t0);
  }
  // Whether a shape's triangles close: every edge has one on either side. A file with a gap can't be printed as it is.
  function closed(f) {
    var w = welded(f), n = w.v.length / 3, at = new Map();
    for (var i = 0; i < w.t.length; i += 3) for (var k = 0; k < 3; k++) {
      var a = w.t[i + k], b = w.t[i + ((k + 1) % 3)], id = a < b ? a * n + b : b * n + a, c = (at.get(id) || 0) + (a < b ? 1 : -1);
      if (c) at.set(id, c); else at.delete(id);
    }
    return !at.size;
  }
  // The step of the part's code that broke it: made again, each step looked at.
  function broke(values) {
    watch = { name: "", line: 0 };
    return Promise.resolve().then(function () { return run(values); }).catch(function () {}).then(function (out) {
      var w = watch;
      watch = null;
      (Array.isArray(out) ? out.flat(3) : [out]).forEach(function (x) { try { (x.shape || x).delete(); } catch (e) {} });
      return w;
    });
  }
  var STEPS = { fillet: "fillet", chamfer: "chamfer", shell: "shell", cut: "cut", fuse: "fuse", intersect: "intersect" };
  function gapWords(w) {
    var by = STEPS[w.name], from = by ? "It comes from the " + by + (w.line ? " on line " + w.line : "") + ": " : "";
    return "There's a gap in its surface, so it can't be printed as it is. " + (/fillet|chamfer/.test(w.name) ? from + "it has no room at an end of its edge. A smaller one, or one made before the shapes are joined, may do." : from ? from + "two of its faces lie on or just touch each other. Move one a little, or let them overlap." : "Two of its faces likely just touch each other. Let them overlap a little.");
  }
  function made(m, out, t0) {
    var list = listed(out), box = boundsOf(list), d = longest(box);
    if (!(d > 0) || !isFinite(d)) throw new Error("The part is empty: nothing is left of it with these sizes.");
    var fine = { tolerance: Math.min(1, Math.max(0.005, d / 2500)), angularTolerance: 0.2 }, move = [], volume = 0, area = 0, solids = 0, gap = false;
    var parts = list.map(function (s) {
      var f = s.shape.mesh(fine), e = s.shape.meshEdges(fine);
      try { volume += Math.abs(R.measureVolume(s.shape)); area += R.measureArea(s.shape); } catch (err) {}
      try { for (var it = R.iterTopo(s.shape.wrapped, "solid"), x = it.next(); !x.done; x = it.next()) solids++; } catch (err) {}
      if (!closed(f)) gap = true;
      var one = {
        name: s.name, color: s.color, opacity: s.opacity,
        vertices: new Float32Array(f.vertices), normals: new Float32Array(f.normals), triangles: new Uint32Array(f.triangles), faces: f.faceGroups.map(function (g) { return [g.start, g.count]; }),
        lines: new Float32Array(e.lines), edges: e.edgeGroups.map(function (g) { return [g.start, g.count]; }),
      };
      move.push(one.vertices.buffer, one.normals.buffer, one.triangles.buffer, one.lines.buffer);
      s.faceIds = f.faceGroups.map(function (g) { return g.faceId; });
      s.edgeIds = e.edgeGroups.map(function (g) { return g.edgeId; });
      return one;
    });
    shapes.forEach(function (s) { try { s.shape.delete(); } catch (e) {} });
    shapes = list;
    var done = { type: "made", n: m.n, parts: parts, size: box.size, low: box.lo, volume: volume, area: area, solids: solids, ms: Math.round(performance.now() - t0) };
    if (!gap) return send(done, move);
    return broke(m.values).then(function (w) { done.gap = { message: gapWords(w), line: w.line || undefined }; send(done, move); });
  }

  // ---------- measuring: one face or edge, or the distance between two

  function find(at) {
    var s = at && shapes[at.part];
    if (!s) return null;
    var id = at.face != null ? s.faceIds[at.face] : s.edgeIds[at.edge], among = at.face != null ? s.shape.faces : s.shape.edges;
    for (var i = 0; i < among.length; i++) if (among[i].hashCode === id) return among[i];
    return null;
  }
  function about(at, it) {
    var out = { part: at.part, face: at.face, edge: at.edge, kind: String(it.geomType || "") }, a = null;
    try { a = it._geomAdaptor(); } catch (e) {}
    try {
      if (at.edge != null) {
        out.length = it.length;
        if (out.kind === "CIRCLE") { out.radius = a.Circle().Radius(); out.whole = Math.abs(out.length - 2 * Math.PI * out.radius) < 1e-3 * out.radius + 1e-6; }
      } else {
        out.area = R.measureArea(it);
        if (out.kind === "CYLINDRE") {
          out.radius = a.Cylinder().Radius();
          var uv = it.UVBounds;
          out.whole = Math.abs(Math.abs(uv.uMax - uv.uMin) - 2 * Math.PI) < 1e-3;
          out.length = Math.abs(uv.vMax - uv.vMin);
          // a hole when the face looks at its axis
          var c = a.Cylinder().Axis().Location(), dir = a.Cylinder().Axis().Direction(), pt = it.pointOnSurface(0.5, 0.5), nn = it.normalAt(pt);
          var rel = [pt.x - c.X(), pt.y - c.Y(), pt.z - c.Z()], along = rel[0] * dir.X() + rel[1] * dir.Y() + rel[2] * dir.Z();
          var from = [rel[0] - along * dir.X(), rel[1] - along * dir.Y(), rel[2] - along * dir.Z()];
          out.hole = nn.x * from[0] + nn.y * from[1] + nn.z * from[2] < 0;
        } else if (out.kind === "SPHERE") out.radius = a.Sphere().Radius();
        else if (out.kind === "PLANE") {
          // the two sides of a rectangle: four straight edges
          var w = it.outerWire().edges, straight = w.length === 4 && w.every(function (e) { return e.geomType === "LINE"; });
          if (straight) { var l = w.map(function (e) { return e.length; }); if (Math.abs(l[0] - l[2]) < 1e-6 * l[0] + 1e-9 && Math.abs(l[1] - l[3]) < 1e-6 * l[1] + 1e-9 && Math.abs(l[0] * l[1] - outerArea(it, l)) < 1e-3) out.sides = [Math.max(l[0], l[1]), Math.min(l[0], l[1])]; }
        }
      }
    } catch (e) {}
    return out;
  }
  // The area inside a face's outer edge: its own when it has no holes in it.
  function outerArea(face, l) { return face.innerWires().length ? l[0] * l[1] : R.measureArea(face); }
  function look(m) {
    var a = find(m.a), b = m.b && find(m.b), out = { type: "looked", n: m.n, a: a && about(m.a, a) };
    if (a && b) { out.b = about(m.b, b); try { out.distance = R.measureDistanceBetween(a, b); } catch (e) {} }
    send(out);
  }

  // ---------- files

  // A mesh's triangles with every corner once, so it can be told which triangles share an edge.
  function welded(f) {
    var at = new Map(), v = [], t = [], of = [];
    for (var i = 0; i < f.vertices.length; i += 3) {
      var x = f.vertices[i], y = f.vertices[i + 1], z = f.vertices[i + 2], k = Math.round(x * 1e4) + "," + Math.round(y * 1e4) + "," + Math.round(z * 1e4), n = at.get(k);
      if (n === undefined) { n = v.length / 3; at.set(k, n); v.push(x, y, z); }
      of.push(n);
    }
    for (i = 0; i < f.triangles.length; i += 3) { var a = of[f.triangles[i]], b = of[f.triangles[i + 1]], c = of[f.triangles[i + 2]]; if (a !== b && b !== c && a !== c) t.push(a, b, c); }
    return { v: v, t: t };
  }
  function stl(list) {
    var n = list.reduce(function (k, m) { return k + m.t.length / 3; }, 0), buf = new ArrayBuffer(84 + n * 50), d = new DataView(buf), at = 84;
    "OpenRender, millimetres".split("").forEach(function (c, i) { d.setUint8(i, c.charCodeAt(0)); });
    d.setUint32(80, n, true);
    list.forEach(function (m) {
      for (var i = 0; i < m.t.length; i += 3) {
        var p = [0, 1, 2].map(function (k) { var q = m.t[i + k] * 3; return [m.v[q], m.v[q + 1], m.v[q + 2]]; });
        var u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], w = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
        var nn = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(nn[0], nn[1], nn[2]) || 1;
        [[nn[0] / l, nn[1] / l, nn[2] / l], p[0], p[1], p[2]].forEach(function (r) { r.forEach(function (x) { d.setFloat32(at, x, true); at += 4; }); });
        at += 2;
      }
    });
    return new Blob([buf], { type: "model/stl" });
  }
  var xml = function (s) { return String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  var short = function (x) { return String(Number(x.toFixed(5))); };
  // 3MF: each shape an object of its own, with its name and colour, in millimetres.
  function threeMf(list) {
    var plain = "#9aa7bd", colours = list.map(function (m) { return (m.color || plain).toUpperCase(); });
    var out = ['<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n<metadata name="Application">OpenRender</metadata>\n<resources>\n<basematerials id="1">'];
    colours.forEach(function (c, i) { out.push('<base name="' + xml(list[i].name || "Part") + '" displaycolor="' + c + 'FF"/>'); });
    out.push("</basematerials>\n");
    list.forEach(function (m, i) {
      out.push('<object id="' + (i + 2) + '" type="model" name="' + xml(m.name || "Part") + '" pid="1" pindex="' + i + '"><mesh><vertices>\n');
      for (var k = 0; k < m.v.length; k += 3) out.push('<vertex x="' + short(m.v[k]) + '" y="' + short(m.v[k + 1]) + '" z="' + short(m.v[k + 2]) + '"/>\n');
      out.push("</vertices><triangles>\n");
      for (k = 0; k < m.t.length; k += 3) out.push('<triangle v1="' + m.t[k] + '" v2="' + m.t[k + 1] + '" v3="' + m.t[k + 2] + '"/>\n');
      out.push("</triangles></mesh></object>\n");
    });
    out.push("</resources>\n<build>" + list.map(function (_, i) { return '<item objectid="' + (i + 2) + '"/>'; }).join("") + "</build>\n</model>\n");
    return zipped([
      ["[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'],
      ["_rels/.rels", '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'],
      ["3D/3dmodel.model", out.join("")],
    ]);
  }
  var CRC = null;
  function crc(b) {
    if (!CRC) { CRC = new Uint32Array(256); for (var n = 0; n < 256; n++) { for (var c = n, k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c; } }
    for (var r = ~0, i = 0; i < b.length; i++) r = CRC[(r ^ b[i]) & 255] ^ (r >>> 8);
    return ~r >>> 0;
  }
  function packed(b) { return typeof CompressionStream !== "function" ? Promise.resolve(null) : new Response(new Blob([b]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer().then(function (a) { return new Uint8Array(a); }, function () { return null; }); }
  function zipped(files) {
    var enc = new TextEncoder();
    return Promise.all(files.map(function (f) { var raw = enc.encode(f[1]); return packed(raw).then(function (z) { return { name: enc.encode(f[0]), raw: raw, data: z || raw, how: z ? 8 : 0, crc: crc(raw) }; }); })).then(function (list) {
      var out = [], dir = [], at = 0;
      var head = function (n, f, from) {
        var h = new DataView(new ArrayBuffer(n)), o = from == null ? 0 : 2;
        h.setUint32(0, from == null ? 0x04034b50 : 0x02014b50, true);
        if (o) h.setUint16(4, 20, true);
        h.setUint16(4 + o, 20, true); h.setUint16(8 + o, f.how, true); h.setUint16(12 + o, 0x5a21, true);      // (1 January 2025: a file is the same each time)
        h.setUint32(14 + o, f.crc, true); h.setUint32(18 + o, f.data.length, true); h.setUint32(22 + o, f.raw.length, true); h.setUint16(26 + o, f.name.length, true);
        if (o) h.setUint32(42, from, true);
        return h.buffer;
      };
      list.forEach(function (f) { dir.push(head(46, f, at), f.name); out.push(head(30, f), f.name, f.data); at += 30 + f.name.length + f.data.length; });
      var size = dir.reduce(function (n, d) { return n + (d.byteLength != null ? d.byteLength : d.length); }, 0), end = new DataView(new ArrayBuffer(22));
      end.setUint32(0, 0x06054b50, true); end.setUint16(8, list.length, true); end.setUint16(10, list.length, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
      return new Blob(out.concat(dir, [end.buffer]), { type: "model/3mf" });
    });
  }
  function takeOut(m) {
    if (!shapes.length) throw new Error("The part isn't made yet.");
    var made = null;
    if (m.as === "step") made = R.exportSTEP(shapes.map(function (s, i) { return { shape: s.shape.clone(), name: s.name || (shapes.length > 1 ? "Part " + (i + 1) : "Part"), color: s.color || "#9aa7bd" }; }), { unit: "MM", modelUnit: "MM" });
    else {
      // Fine enough to print: a curve is never more than 0.02 mm off, on a big part a 10,000th of its length.
      var d = longest(boundsOf(shapes)), o = { tolerance: Math.max(0.02, d / 10000), angularTolerance: 0.15 };
      var list = shapes.map(function (s) { var x = welded(s.shape.mesh(o)); x.name = s.name; x.color = s.color; return x; });
      made = m.as === "3mf" ? threeMf(list) : stl(list);
    }
    return Promise.resolve(made).then(function (b) { send({ type: "file", n: m.n, blob: b }); });
  }

  var turn = Promise.resolve();
  self.onmessage = function (ev) {
    var m = ev.data || {};
    turn = turn.then(function () { return m.type === "start" ? start(m) : m.type === "make" ? make(m) : m.type === "look" ? look(m) : m.type === "out" ? takeOut(m) : null; }).catch(function (e) { send(Object.assign({ type: "error", n: m.n, of: m.type }, said(e))); });
  };
})();
