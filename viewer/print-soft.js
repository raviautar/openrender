// OpenRender: a slide on its way into a PDF. The board shim (dc-shim.js) loads this only for ?print.
//
// Chrome writes a blurred shadow and a see-through gradient into a PDF as a mask that Preview, Quick Look, Mail and every
// iPhone draw as a grey block. So whatever has one is printed as a picture (a filter that changes nothing makes Chrome
// draw it as one), which every reader shows as it is. Its words are in the PDF once more, too faint to see, so they can
// still be selected, searched and clicked: deck-print.html lays a second frame of the slide (?print=words) over it.
//
//   __OPENRENDER_PRINT(words)   words: show only those words; else make the pictures. How many it found.
(function () {
  "use strict";
  var FAINT = "rgba(0, 0, 0, 0.004)", NOTHING = "opacity(0.999)";
  // The parts of a list of shadows or backgrounds: by its commas, not those inside brackets.
  function parts(v) {
    var out = [], deep = 0, at = 0;
    for (var i = 0; i < v.length; i++) { if (v[i] === "(") deep++; else if (v[i] === ")") deep--; else if (v[i] === "," && !deep) { out.push(v.slice(at, i)); at = i + 1; } }
    out.push(v.slice(at));
    return out;
  }
  // A colour that isn't solid, as computed styles write it: rgba(0, 0, 0, 0.3), color(srgb 0 0 0 / 0.3).
  function alphas(v) {
    var out = [], re = /rgba\([^)]*,\s*([\d.e-]+)\)|\/\s*([\d.e-]+)(%?)\s*\)/g, m;
    while ((m = re.exec(v))) out.push(m[1] != null ? +m[1] : m[3] ? +m[2] / 100 : +m[2]);
    return out;
  }
  // "rgba(0, 0, 0, 0.3) 0px 12px 30px 0px inset": the third length is the blur. One whose colour is nothing isn't there.
  function blurred(v) {
    return !!v && v !== "none" && parts(v).some(function (s) {
      var px = s.replace(/[a-z-]+\([^)]*\)/gi, "").match(/-?[\d.]+(?:e-?\d+)?px/g) || [];
      return parseFloat(px[2]) > 0 && alphas(s)[0] !== 0;
    });
  }
  function seeThrough(v) { return !!v && v.indexOf("gradient(") >= 0 && parts(v).some(function (g) { return /gradient\(/.test(g) && alphas(g).some(function (a) { return a < 1; }); }); }
  function clipped(st) { return (st.webkitBackgroundClip || st.backgroundClip) === "text" && /gradient\(/.test(st.backgroundImage); }
  function softStyle(st) { return blurred(st.boxShadow) || blurred(st.textShadow) || seeThrough(st.backgroundImage) || clipped(st); }
  function soft(el) {
    if (el.tagName.toLowerCase() === "svg") return Array.prototype.some.call(el.querySelectorAll("stop"), function (s) { return +getComputedStyle(s).stopOpacity < 1 || alphas(getComputedStyle(s).stopColor).some(function (a) { return a < 1; }); });
    if (softStyle(getComputedStyle(el))) return true;
    return ["::before", "::after"].some(function (p) { var st = getComputedStyle(el, p); return st.content !== "none" && st.content !== "normal" && softStyle(st); });
  }
  // The outermost elements that have one: what is inside is in the same picture.
  function find(el, out) {
    if (/^(script|style|link|meta|template|title|base|head|helmet)$/i.test(el.tagName) || getComputedStyle(el).display === "none") return out;
    if (soft(el)) out.push(el);
    else if (el.tagName.toLowerCase() !== "svg") for (var c = el.firstElementChild; c; c = c.nextElementSibling) find(c, out);
    return out;
  }
  window.__OPENRENDER_PRINT = function (words) {
    var all = find(document.body, []);
    if (!words) {
      // (A filter makes its element the one that things placed inside it are placed from: where that moves one, the
      // whole slide is the picture.)
      var where = function () { return Array.prototype.map.call(document.body.querySelectorAll("*"), function (el) { var r = el.getBoundingClientRect(); return Math.round(r.left) + "," + Math.round(r.top); }).join(" "); };
      var was = where();
      var had = all.map(function (el) { return [el.style.getPropertyValue("filter"), el.style.getPropertyPriority("filter")]; });
      var picture = function (el) { var f = getComputedStyle(el).filter; el.style.setProperty("filter", f && f !== "none" ? f + " " + NOTHING : NOTHING, "important"); };
      all.forEach(picture);
      if (all.length && where() !== was) { all.forEach(function (el, i) { el.style.setProperty("filter", had[i][0], had[i][1]); }); picture(document.body); }
      return all.length;
    }
    var css = document.createElement("style");
    css.textContent = "html,body{background:none!important}*,*::before,*::after{visibility:hidden!important;animation:none!important;transition:none!important}" +
      "[data-oa-words],[data-oa-words] *{visibility:visible!important;color:" + FAINT + "!important;-webkit-text-fill-color:" + FAINT + "!important;fill:" + FAINT + "!important;stroke:none!important;" +
      "background:none!important;border-color:transparent!important;outline:none!important;box-shadow:none!important;text-shadow:none!important;text-decoration-color:transparent!important;filter:none!important;-webkit-mask:none!important;mask:none!important}" +
      "[data-oa-words] *::marker{color:transparent!important}" +
      ["img", "video", "canvas", "iframe", "input", "textarea", "select", "svg :not(text):not(tspan):not(g)"].map(function (t) { return "[data-oa-words] " + t; }).join(",") + "{visibility:hidden!important}";
    document.head.appendChild(css);
    all.forEach(function (el) { el.setAttribute("data-oa-words", ""); });
    return all.length;
  };
})();
