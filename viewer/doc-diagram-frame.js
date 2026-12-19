// Draws the Mermaid diagrams of a doc, inside a sandboxed frame with an origin of its own (doc-diagram.js makes it; an
// export's page does too, lib/doc-art-export.mjs). The code of a diagram may come from anyone: here it can reach no page,
// no cookie and no network, and only the picture's SVG text goes back, which the page shows as an image. A classic
// script with no imports; mermaid.js is loaded before it.
//
// In:  {or: 1, ch: "dg", n, code, dark}      Out: {or: 1, ch: "dg", ready: true}, then for each
//                                                 {or: 1, ch: "dg", n, svg, w, h} or {or: 1, ch: "dg", n, error}
(function () {
  "use strict";
  var host = window.parent, m = window.mermaid, last = Promise.resolve(), count = 0;
  var say = function (o) { o.or = 1; o.ch = "dg"; host.postMessage(o, "*"); };
  var FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif";
  var LIGHT = {
    darkMode: false, background: "#ffffff", primaryColor: "#e7eefc", primaryTextColor: "#1d2433", primaryBorderColor: "#8ea9e6", lineColor: "#5b6472", textColor: "#1d2433",
    secondaryColor: "#fdf0dc", tertiaryColor: "#eef7f1", noteBkgColor: "#fff6d6", noteTextColor: "#1d2433", noteBorderColor: "#e2c977", edgeLabelBackground: "#ffffff",
    cScale0: "#d5e2fd", cScale1: "#fde3c8", cScale2: "#cdeedd", cScale3: "#e6d9fb", cScale4: "#fbd5d7", cScale5: "#cdebf0", cScale6: "#f7eac0", cScale7: "#e1e6ef",
    pie1: "#3d6df2", pie2: "#f08c3a", pie3: "#1fa67a", pie4: "#9b5de5", pie5: "#e5484d", pie6: "#14a3b8", pie7: "#c99a12", pie8: "#7c8aa5", pieSectionTextColor: "#ffffff", pieOuterStrokeColor: "#ffffff", pieStrokeColor: "#ffffff",
  };
  var DARK = {
    darkMode: true, background: "#10182a", primaryColor: "#24345c", primaryTextColor: "#e8edf8", primaryBorderColor: "#5c7ac4", lineColor: "#9aa6bf", textColor: "#e8edf8",
    secondaryColor: "#42331a", tertiaryColor: "#17352a", noteBkgColor: "#41381a", noteTextColor: "#f4ecd2", noteBorderColor: "#8a7433", edgeLabelBackground: "#10182a",
    cScale0: "#26396b", cScale1: "#5a3a1b", cScale2: "#1c4a37", cScale3: "#43306b", cScale4: "#5c272d", cScale5: "#194651", cScale6: "#4d421a", cScale7: "#333d52",
    pie1: "#5b84f5", pie2: "#e08437", pie3: "#1f9a72", pie4: "#9867db", pie5: "#d9525a", pie6: "#1894a6", pie7: "#b38a18", pie8: "#74829c", pieSectionTextColor: "#ffffff", pieOuterStrokeColor: "#10182a", pieStrokeColor: "#10182a",
  };
  for (var i = 0; i < 12; i++) { LIGHT["cScaleLabel" + i] = "#1d2433"; DARK["cScaleLabel" + i] = "#e8edf8"; }
  function setup(dark) {
    m.initialize({
      startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true, theme: "base", themeVariables: Object.assign({ fontFamily: FONT, fontSize: "14px" }, dark ? DARK : LIGHT),
      fontFamily: FONT, htmlLabels: false, flowchart: { htmlLabels: false, useMaxWidth: false }, maxTextSize: 50000, maxEdges: 500, logLevel: "fatal",
      // What a diagram's own settings (%%{init}%%, a --- block) may not change.
      secure: ["secure", "securityLevel", "startOnLoad", "maxTextSize", "maxEdges", "suppressErrorRendering", "htmlLabels", "dompurifyConfig", "fontFamily", "altFontFamily", "themeCSS"],
    });
  }
  function size(svg) {
    var vb = (svg.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) return vb;
    // No viewBox of its own: the room its parts take.
    var r = svg.getBBox ? svg.getBBox() : { x: 0, y: 0, width: 300, height: 150 };
    return [r.x - 8, r.y - 8, (r.width || 300) + 16, (r.height || 150) + 16];
  }
  function draw(o) {
    var id = "dg" + (++count);
    setup(!!o.dark);
    return m.render(id, String(o.code)).then(function (r) {
      var box = document.createElement("div");
      box.innerHTML = r.svg;
      var svg = box.querySelector("svg");
      if (!svg) throw new Error("nothing was drawn");
      document.body.appendChild(box);
      var vb = size(svg);
      box.remove();
      svg.setAttribute("viewBox", vb.join(" "));
      svg.setAttribute("width", Math.ceil(vb[2])); svg.setAttribute("height", Math.ceil(vb[3]));
      svg.style.maxWidth = ""; svg.style.backgroundColor = "";
      svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
      say({ n: o.n, svg: new XMLSerializer().serializeToString(svg), w: Math.ceil(vb[2]), h: Math.ceil(vb[3]) });
    }).catch(function (e) {
      say({ n: o.n, error: String(e && (e.str || e.message) || e).slice(0, 2000) });
    }).then(function () { var left = document.querySelectorAll("body > :not(script)"); for (var k = 0; k < left.length; k++) left[k].remove(); });
  }
  window.addEventListener("message", function (ev) {
    var o = ev.data;
    if (ev.source !== host || !o || o.or !== 1 || o.ch !== "dg") return;
    last = last.then(function () { return draw(o); });      // one at a time: mermaid keeps its settings between them
  });
  if (m) say({ ready: true }); else say({ broken: true });
})();
