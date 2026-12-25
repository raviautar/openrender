// The two files build.mjs doesn't make: plotly-all.js, which a React render gets in place of plotly.js when its code
// names a kind of chart only the whole Plotly has (lib/code.mjs), with the map outlines inside, since a render may fetch
// nothing; and three-addons.js, the controls, loaders and passes that come beside three (three/examples/jsm/...).
//   node more.mjs <folder>       a new folder of yours: it installs there, and nothing in the repo
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
const dir = path.resolve(process.argv[2] || "."), out = new URL("../../viewer/vendor/code/", import.meta.url).pathname;
const PLOTLY = "2.35.3", THREE = "0.128.0", TOPO = "4.0.0", ESBUILD = "0.28.2";
const mods = path.join(dir, "node_modules"), read = (f) => fs.readFileSync(f, "utf8"), q = JSON.stringify;
if (!fs.existsSync(mods)) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), `{"private": true}`);
  execFileSync("npm", ["install", "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund", `plotly.js@${PLOTLY}`, `plotly.js-dist-min@${PLOTLY}`, `sane-topojson@${TOPO}`, `three@${THREE}`, `esbuild@${ESBUILD}`], { cwd: dir, stdio: "inherit" });
}
const { transform, build } = await import(path.join(mods, "esbuild/lib/main.js"));
const min = async (code) => (await transform(code, { minify: true, legalComments: "none", target: "es2019" })).code.trim();

// ---- Plotly: every specifier a render may write for it, as plotly.js has them
const SPECS = ["plotly.js-dist-min", "plotly.js", "plotly.js-basic-dist", "plotly.js-basic-dist-min", "plotly.js-cartesian-dist-min", "plotly.js/dist/plotly", "plotly.js-gl3d-dist-min", "plotly.js-geo-dist-min"];
const topo = fs.readdirSync(path.join(mods, "sane-topojson/dist")).filter((f) => /_110m\.json$/.test(f)).sort();
// Each scope at 110m; 50m asks for the same outlines (finer ones would be three times the size).
const assets = Object.fromEntries(topo.map((f) => [f.replace(/\.json$/, ""), JSON.parse(read(path.join(mods, "sane-topojson/dist", f)))]));
const pre = `(function(t){var a=window.PlotlyGeoAssets=window.PlotlyGeoAssets||{};a.topojson=a.topojson||{};Object.keys(t).forEach(function(n){a.topojson[n]=a.topojson[n.replace("_110m","_50m")]=t[n]})})(${q(assets)});\n`;
const plotly = read(path.join(mods, "plotly.js-dist-min/plotly.min.js")).replace(/\/\/# sourceMappingURL=\S*\s*$/, "");
fs.writeFileSync(path.join(out, "plotly-all.js"), `/*! plotly.js-dist-min ${PLOTLY} | MIT | all licences: LICENCES-MORE.md */\n${pre}__orDefine("plotly.js-dist",function(require,module,exports){${plotly}\n});\n${SPECS.map((s) => `__orDefine(${q(s)},function(r,m){m.exports=r("plotly.js-dist")});`).join("\n")}\n`);

// ---- three's add-ons, each a module of its own under the names people import it by
const ADDONS = `controls/OrbitControls controls/TrackballControls controls/TransformControls controls/DragControls controls/PointerLockControls controls/FlyControls controls/FirstPersonControls
 loaders/GLTFLoader loaders/OBJLoader loaders/STLLoader loaders/PLYLoader loaders/SVGLoader loaders/RGBELoader exporters/GLTFExporter exporters/STLExporter exporters/OBJExporter
 geometries/RoundedBoxGeometry geometries/ConvexGeometry geometries/DecalGeometry renderers/CSS2DRenderer renderers/CSS3DRenderer
 utils/BufferGeometryUtils utils/SkeletonUtils utils/SceneUtils math/SimplexNoise math/ImprovedNoise math/MeshSurfaceSampler math/ConvexHull
 objects/Sky objects/Water objects/Water2 objects/Reflector objects/Refractor objects/Lensflare environments/RoomEnvironment effects/OutlineEffect curves/CurveExtras libs/stats.module
 lines/Line2 lines/LineGeometry lines/LineMaterial lines/LineSegments2 lines/LineSegmentsGeometry
 postprocessing/EffectComposer postprocessing/Pass postprocessing/MaskPass postprocessing/RenderPass postprocessing/ShaderPass postprocessing/UnrealBloomPass postprocessing/OutlinePass postprocessing/SSAOPass
 postprocessing/BokehPass postprocessing/FilmPass postprocessing/GlitchPass postprocessing/SMAAPass postprocessing/AfterimagePass
 shaders/CopyShader shaders/LuminosityHighPassShader shaders/GammaCorrectionShader shaders/SSAOShader shaders/FilmShader shaders/DigitalGlitch shaders/SMAAShader shaders/BokehShader shaders/AfterimageShader shaders/VignetteShader`.split(/\s+/);
// What three moved out of its core later, and is still in it at this version: the later names lead to it.
const CORE = { "controls/MapControls": ["OrbitControls", "MapControls"], "loaders/FontLoader": [null, "FontLoader", "Font"], "geometries/TextGeometry": [null, "TextGeometry"], "geometries/ParametricGeometry": [null, "ParametricGeometry"] };
const BASE = "three/examples/jsm/", names = [], parts = [];
const names4 = (n) => `["${BASE}${n}","three/addons/${n}.js","three/addons/${n}"].forEach(function(a){__orAlias(a,${q(`${BASE}${n}.js`)})});`;
for (const n of ADDONS) {
  const src = read(path.join(mods, "three/examples/jsm", n + ".js"));
  const cjs = (await transform(src, { format: "cjs", minify: true, legalComments: "none", target: "es2019" })).code.trim()
    .replace(/require\((["'`])(\.\.?\/[^"'`]+)\1\)/g, (_, __, to) => `require(${q(BASE + path.posix.join(path.posix.dirname(n), to))})`);
  for (const [, to] of cjs.matchAll(/require\("three\/examples\/jsm\/([^"]+)\.js"\)/g)) if (!ADDONS.includes(to)) throw new Error(`${n} needs ${to}, which isn't in ADDONS`);
  parts.push(`__orDefine(${q(`${BASE}${n}.js`)},function(require,module,exports){${cjs}\n});${names4(n)}`);
  names.push(n);
}
for (const [n, [from, ...what]] of Object.entries(CORE)) {
  parts.push(`__orDefine(${q(`${BASE}${n}.js`)},function(require,module,exports){var t=require(${q(from ? `${BASE}controls/${from}.js` : "three")});${what.map((w) => `exports.${w}=t.${w};`).join("")}});${names4(n)}`);
  names.push(n);
}
fs.writeFileSync(path.join(out, "three-addons.js"), `/*! three/examples/jsm ${THREE} | MIT | all licences: LICENCES-MORE.md */\n${parts.join("\n")}\n`);

// ---- the manifest
const mf = path.join(out, "manifest.json"), manifest = JSON.parse(read(mf));
for (const k of Object.keys(manifest.libs)) if (k.startsWith(BASE)) delete manifest.libs[k];
for (const n of names) manifest.libs[`${BASE}${n}.js`] = { file: "three-addons.js", version: THREE, licence: "MIT", needs: ["three"] };
for (const n of ["gl3d", "geo"]) manifest.libs[`plotly.js-${n}-dist-min`] = { ...manifest.libs["plotly.js"], file: "plotly-all.js" };
const sha = (d) => createHash("sha256").update(d).digest("hex");
for (const [f, version] of [["plotly-all.js", PLOTLY], ["three-addons.js", THREE]]) { const d = fs.readFileSync(path.join(out, f)); manifest.files[f] = { bytes: d.length, sha256: sha(d), version, licence: "MIT" }; }
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
fs.writeFileSync(mf, JSON.stringify({ libs: sorted(manifest.libs), files: sorted(manifest.files) }, null, 1) + "\n");

// ---- the licences: the packages the whole Plotly is made of are those a bundle of it takes something from
const { metafile } = await build({ entryPoints: [path.join(mods, "plotly.js/lib/index.js")], bundle: true, write: false, outfile: "x.js", metafile: true, define: { global: "window" }, logLevel: "error", external: ["buffer", "buffer/", "stream", "assert", "util", "path", "fs", "events/"], absWorkingDir: dir });
const roots = new Set([path.join(mods, "three"), path.join(mods, "sane-topojson")]);
for (const o of Object.values(metafile.outputs)) for (const [f, { bytesInOutput: b }] of Object.entries(o.inputs)) { const m = b && /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(f); if (m) roots.add(path.join(dir, m[1])); }
const OK = new Set(["MIT", "ISC", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "Zlib"]), SAYS = { "@plotly/mapbox-gl": "BSD-3-Clause" }, rows = [], texts = new Map();
const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;
for (const root of [...roots].sort()) {
  const j = JSON.parse(read(path.join(root, "package.json"))), licence = SAYS[j.name] || (typeof j.license === "string" ? j.license : j.license?.type || j.licenses?.[0]?.type);
  if (!OK.has(licence)) throw new Error(`${j.name} ${j.version}: ${licence}`);
  const f = fs.readdirSync(root).filter((x) => /^(licen[sc]e|copying)/i.test(x)).sort()[0], who = typeof j.author === "string" ? j.author : j.author?.name || "its authors";
  if (!f && licence !== "MIT") throw new Error(`${j.name} has no licence text`);
  const text = (f ? read(path.join(root, f)) : `The MIT License (MIT)\n\nCopyright (c) ${who.replace(/\s*[<(].*$/, "")}\n\n${MIT}`).replace(/\r/g, "").replace(/```/g, "'''").trim();
  rows.push(`| ${j.name} | ${j.version} | ${licence} | ${root.endsWith("/three") ? "three-addons.js" : "plotly-all.js"} |`);
  const key = text.replace(/^.*copyright.*$/gim, "").replace(/[\s*#=_-]+/g, " ").toLowerCase().trim(), g = texts.get(key) || texts.set(key, { licence, text, of: [] }).get(key);
  g.of.push({ name: `${j.name} ${j.version}`, who: (text.match(/^.*copyright (?:\(c\)|©|\d).*$/gim) || []).map((l) => l.trim()).join("; ") });
}
fs.writeFileSync(path.join(out, "LICENCES-MORE.md"), `# Licences of plotly-all.js and three-addons.js\n\nMade by scripts/code-vendor/more.mjs. Every package in the two files, with its version and licence, then the licence texts.\n\n| Package | Version | Licence | In |\n|---|---|---|---|\n${rows.join("\n")}\n\n${[...texts.values()].map((g) => `## ${g.licence}: ${g.of.map((o) => o.name).join(", ")}\n\n${g.of.length > 1 ? `${g.of.map((o) => `${o.name.replace(/ [^ ]+$/, "")}: ${o.who || "as below"}`).join("\n")}\n\n` : ""}\`\`\`text\n${g.text}\n\`\`\``).join("\n\n")}\n`);
for (const f of ["plotly-all.js", "three-addons.js", "LICENCES-MORE.md"]) console.log(f, fs.statSync(path.join(out, f)).size);
