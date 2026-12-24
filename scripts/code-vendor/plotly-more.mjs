// The two Plotly builds a React render gets in place of plotly.js when its code names their kinds (lib/code.mjs):
// plotly-gl3d.js (scatter3d, surface, mesh3d, cone, streamtube, volume, isosurface) and plotly-geo.js (scattergeo,
// choropleth, with the map outlines inside, since a render may fetch nothing). Same shape as build.mjs makes plotly.js.
//   node plotly-more.mjs <plotly-gl3d.min.js> <plotly-geo.min.js> <folder of the outlines>
// The files: npm pack plotly.js-gl3d-dist-min@2.35.3 plotly.js-geo-dist-min@2.35.3; the outlines: the *_110m.json of
// https://cdn.plot.ly/ (Natural Earth, public domain, as sane-topojson makes them).
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
const out = new URL("../../viewer/vendor/code/", import.meta.url).pathname;
const [gl3d, geo, topo] = process.argv.slice(2);
const SPECS = ["plotly.js-dist-min", "plotly.js", "plotly.js-basic-dist", "plotly.js-basic-dist-min", "plotly.js-cartesian-dist-min", "plotly.js/dist/plotly", "plotly.js-gl3d-dist-min", "plotly.js-geo-dist-min"];
const wrap = (name, body, before = "") => `/*! plotly.js-${name}-dist-min 2.35.3 | MIT | all licences: LICENCES.md */\n${before}__orDefine("plotly.js-dist",function(require,module,exports){${body.replace(/\/\/# sourceMappingURL=\S*\s*$/, "")}\n});\n${SPECS.map((s) => `__orDefine(${JSON.stringify(s)},function(r,m){m.exports=r("plotly.js-dist")});`).join("\n")}\n`;
fs.writeFileSync(path.join(out, "plotly-gl3d.js"), wrap("gl3d", fs.readFileSync(gl3d, "utf8")));
// Each scope at 110m; 50m asks for the same outlines (finer ones would be three times the size).
const assets = {};
for (const f of fs.readdirSync(topo).filter((f) => /_110m\.json$/.test(f)).sort()) {
  const j = JSON.parse(fs.readFileSync(path.join(topo, f), "utf8")), n = f.replace(/\.json$/, "");
  assets[n] = j; assets[n.replace("_110m", "_50m")] = j;
}
const names = Object.keys(assets).filter((n) => /_110m$/.test(n));
const pre = `(function(t){var a=window.PlotlyGeoAssets=window.PlotlyGeoAssets||{};a.topojson=a.topojson||{};${names.map((n) => `a.topojson[${JSON.stringify(n)}]=a.topojson[${JSON.stringify(n.replace("_110m", "_50m"))}]=t[${JSON.stringify(n)}];`).join("")}})(${JSON.stringify(Object.fromEntries(names.map((n) => [n, assets[n]])))});\n`;
fs.writeFileSync(path.join(out, "plotly-geo.js"), wrap("geo", fs.readFileSync(geo, "utf8"), pre));
const mf = path.join(out, "manifest.json"), manifest = JSON.parse(fs.readFileSync(mf, "utf8"));
for (const n of ["gl3d", "geo"]) {
  const data = fs.readFileSync(path.join(out, `plotly-${n}.js`));
  manifest.files[`plotly-${n}.js`] = { bytes: data.length, sha256: createHash("sha256").update(data).digest("hex"), version: "2.35.3", licence: "MIT" };
}
fs.writeFileSync(mf, JSON.stringify(manifest, null, 1) + "\n");
console.log("wrote plotly-gl3d.js and plotly-geo.js");
