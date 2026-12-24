#!/usr/bin/env node
// Builds viewer/vendor/code (what a code render loads in the browser) and lib/vendor (what the
// server uses) from the packages pinned in package.json. See README.md.
//   node build.mjs          installs into a new temp folder, builds, says where it was
//   node build.mjs <dir>    uses that folder (installs there when it has no node_modules)
// Nothing is ever installed inside the repo.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../..");
const browserOut = path.join(repo, "viewer/vendor/code");
const serverOut = path.join(repo, "lib/vendor");
const src = (f) => path.join(here, "src", f);

// ---- The libraries ------------------------------------------------------------------------------
// specs: the specifiers a file defines. `of` is the package to bundle when it isn't the specifier.
// A specifier of another file is never bundled: it is required at run time, so there is one of each.
// also: packages inside a prebuilt file, which esbuild can't see, for the licences.

const ui = "accordion alert alert-dialog avatar badge breadcrumb button card checkbox collapsible context-menu dialog dropdown-menu hover-card input label menubar navigation-menu pagination popover progress radio-group scroll-area select separator sheet skeleton slider switch table tabs textarea toggle toggle-group tooltip".split(" ");

const PLOTLY_INSIDE = "native-promise-only @plotly/d3 d3-time-1 d3-time-format-2 d3-format-1 is-string-blank fast-isnumeric base64-arraybuffer tinycolor2 gl-mat4 is-mobile is-browser has-hover events parse-svg-path mouse-event-offset has-passive-events polybooljs point-in-polygon probe-image-size object-assign world-calendars".split(" ");

const LIBS = [
  { file: "react.js", specs: ["react", "react/jsx-runtime", "react-dom", "react-dom/client"] },
  { file: "clsx.js", specs: ["clsx"], esm: true },
  { file: "tailwind-merge.js", specs: ["tailwind-merge"], esm: true },
  { file: "class-variance-authority.js", specs: ["class-variance-authority"], esm: true },
  { file: "lucide-react.js", specs: ["lucide-react"], esm: true },
  { file: "lodash.js", specs: ["lodash"] },
  { file: "recharts.js", specs: ["recharts"], esm: true },
  { file: "d3.js", specs: ["d3"], esm: true },
  { file: "mathjs.js", specs: ["mathjs"], esm: true },
  { file: "papaparse.js", specs: ["papaparse"] },
  { file: "xlsx.js", specs: ["xlsx"] },
  { file: "chart.js", specs: ["chart.js", "chart.js/auto", "chart.js/helpers"] },
  { file: "three.js", specs: ["three"], esm: true },
  { file: "tone.js", specs: ["tone"], esm: true },
  { file: "mammoth.js", specs: ["mammoth"], also: ["pako", "lie", "immediate", "setimmediate"] },
  { file: "plotly.js", specs: ["plotly.js-dist", "plotly.js-dist-min", "plotly.js", "plotly.js-basic-dist", "plotly.js-basic-dist-min", "plotly.js-cartesian-dist-min", "plotly.js/dist/plotly"], of: "plotly.js-cartesian-dist-min", also: PLOTLY_INSIDE, text: ["maplibre-gl", "css-loader"] },
  { file: "react-plotly.js", specs: ["react-plotly.js", "react-plotly.js/factory"], version: "react-plotly.js" },
  { file: "tfjs.js", specs: ["@tensorflow/tfjs"], path: "@tensorflow/tfjs/dist/tf.es2017.min.js", inside: "@tensorflow/tfjs",
    node: ["fs", "util", "crypto", "string_decoder", "node-fetch", "os"] }, // asked for only when it runs in Node
  { file: "shadcn.js", specs: [...ui.map((n) => "@/components/ui/" + n), "@/lib/utils"], shadcn: true },
];
const ALIASES = { sheetjs: "xlsx" }; // rt.js holds them too

// @mermaid-js/parser is published with these already bundled in.
const MERMAID_PARSER_INSIDE = "chevrotain @chevrotain/gast @chevrotain/regexp-to-ast @chevrotain/utils chevrotain-allstar langium path-browserify vscode-jsonrpc vscode-languageserver-protocol vscode-languageserver-textdocument vscode-languageserver-types vscode-uri".split(" ");

// Scripts that aren't libraries of the registry.
const TOOLS = [
  { file: "tailwind.js", entry: "tailwind.js", package: "tailwindcss", format: "iife" },
  { file: "mermaid.js", entry: "mermaid.js", package: "mermaid", format: "iife", also: MERMAID_PARSER_INSIDE },
  { file: "editor.js", entry: "editor.js", package: "@codemirror/view", format: "esm" },
];

// A licence as package.json has it -> the one we take. Anything else stops the build.
const PERMISSIVE = new Set(["MIT", "ISC", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "0BSD", "CC0-1.0", "Unlicense", "BlueOak-1.0.0", "Zlib", "MIT-0"]);
const CHOSEN = { "(MIT OR GPL-3.0-or-later)": "MIT", "(MPL-2.0 OR Apache-2.0)": "Apache-2.0", "(MIT AND Zlib)": "MIT AND Zlib", "MIT AND ISC": "MIT AND ISC" };

// Licence texts of packages that don't ship one, and of what is inside a prebuilt file.
const EXTRA = {
  "maplibre-gl": { name: "maplibre-gl", version: "4.7.1", licence: "BSD-3-Clause", note: "its stylesheet, inside plotly.js" },
  "css-loader": { name: "css-loader, style-loader and webpack's runtime", version: "", licence: "MIT", note: "inside plotly.js", file: "webpack-loaders.txt" },
  "sane-topojson": { name: "sane-topojson", version: "4.0.0", licence: "MIT", note: "its *_110m map outlines, from Natural Earth (public domain)" },
};

// What we changed in a package (Apache-2.0 asks that it's said).
const CHANGED = { mathjs: "changed: its LGPL sparse solver is left out, see src/mathjs-permissive.js" };

// ---- Setting up ---------------------------------------------------------------------------------

const dir = process.argv[2] ? path.resolve(process.argv[2]) : fs.mkdtempSync(path.join(os.tmpdir(), "openrender-code-vendor-"));
if (dir === repo || dir.startsWith(repo + path.sep)) throw new Error("Give a folder outside the repo");
if (!fs.existsSync(path.join(dir, "node_modules"))) {
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ["package.json", "package-lock.json", ".npmrc"]) fs.copyFileSync(path.join(here, f), path.join(dir, f));
  console.log("Installing in " + dir);
  execFileSync("npm", ["ci"], { cwd: dir, stdio: "inherit" });
}
const modules = fs.realpathSync(path.join(dir, "node_modules"));
const esbuild = createRequire(path.join(dir, "package.json"))("esbuild");
const pinned = JSON.parse(fs.readFileSync(path.join(here, "package.json"), "utf8")).dependencies;
const read = (f) => fs.readFileSync(f, "utf8");
const packageJson = (name) => JSON.parse(read(path.join(modules, name, "package.json")));

for (const [name, want] of Object.entries(pinned)) {
  const has = packageJson(name).version;
  const exact = want.startsWith("npm:") ? want.slice(want.lastIndexOf("@") + 1) : want.startsWith("http") ? /-([\d.]+)\.tgz$/.exec(want)[1] : want;
  if (has !== exact) throw new Error(`${name} is ${has} in ${modules}, package.json pins ${exact}: run npm ci there`);
}

const fileOf = new Map(); // specifier -> its LIBS entry
for (const l of LIBS) for (const s of l.specs) fileOf.set(s, l);

// Specifiers of other files stay require() calls. lodash/<fn> is answered by the registry.
const shared = (lib) => ({
  name: "shared",
  setup(b) {
    b.onResolve({ filter: /^[^./]/ }, (a) => {
      const owner = fileOf.get(a.path) || (a.path.startsWith("lodash/") ? fileOf.get("lodash") : null);
      if (!owner || owner === lib || a.kind === "entry-point") return null;
      return { path: a.path, external: true };
    });
  },
});

const registry = (name) => JSON.parse(read(path.join(here, "shadcn", name + ".json"))).files[0].content;
const shadcn = {
  name: "shadcn",
  setup(b) {
    b.onResolve({ filter: /^@\/(registry\/new-york\/ui|components\/ui|lib)\// }, (a) => ({ path: a.path.split("/").pop(), namespace: "shadcn" }));
    b.onLoad({ filter: /.*/, namespace: "shadcn" }, (a) => ({ contents: registry(a.path), loader: "tsx", resolveDir: dir }));
    // The few icons the components draw come along, so a Button doesn't load all of Lucide.
    b.onResolve({ filter: /^lucide-react$/ }, () => ({ path: path.join(modules, "lucide-react/dist/esm/lucide-react.js"), sideEffects: false }));
  },
};

const tailwindInBrowser = {
  name: "tailwind-in-browser",
  setup(b) {
    b.onResolve({ filter: /^(fs|path|url|crypto)$/ }, () => ({ path: src("tailwind-stubs.js") }));
    b.onLoad({ filter: /preflight\.css$/ }, (a) => ({ contents: read(a.path), loader: "text" }));
    b.onLoad({ filter: /tailwindcss\/package\.json$/ }, () => ({ contents: JSON.stringify({ version: pinned.tailwindcss }), loader: "json" }));
  },
};

const mathjsPermissive = {
  name: "mathjs-permissive",
  setup(b) {
    b.onResolve({ filter: /sparse\/cs(Ipvec|Sqr|Lu)\.js$/ }, () => ({ path: src("mathjs-permissive.js") }));
    // Not in the package's exports, so it's named by its path.
    b.onResolve({ filter: /^mathjs-factory$/ }, () => ({ path: path.join(modules, "mathjs/lib/esm/utils/factory.js") }));
  },
};

const common = {
  bundle: true, minify: true, write: false, metafile: true, legalComments: "none", sourcemap: false, splitting: false,
  target: "es2020", charset: "ascii", logLevel: "warning", absWorkingDir: modules, nodePaths: [modules], outdir: "/out",
  define: { "process.env.NODE_ENV": '"production"' },
};

async function bundle(options) {
  const r = await esbuild.build({ ...common, ...options });
  const meta = Object.values(r.metafile.outputs)[0];
  const lazy = meta.imports.filter((i) => i.kind === "dynamic-import");
  if (lazy.length) throw new Error("Loads more at run time: " + lazy.map((i) => i.path).join(", "));
  return { code: r.outputFiles[0].text.trim(), meta };
}

// ---- Licences -----------------------------------------------------------------------------------

const problems = []; // all of them are told at once, at the end
const licences = { browser: new Map(), server: new Map() };
const textFile = /^(licen[cs]e|copying|unlicense)([-.].*)?$/i;

function addPackage(where, root, usedBy) {
  const j = JSON.parse(read(path.join(root, "package.json")));
  const key = `${j.name}@${j.version}`;
  const entry = where.get(key) || { name: j.name, version: j.version, files: new Set() };
  entry.files.add(usedBy);
  if (where.has(key)) return;
  const raw = typeof j.license === "string" ? j.license : j.license?.type || j.licenses?.map((l) => l.type || l).join(" OR ") || "";
  const texts = fs.readdirSync(root).filter((f) => textFile.test(f) && fs.statSync(path.join(root, f)).isFile()).sort();
  let own = path.join(here, "licences", j.name.replace("/", "__") + ".txt");
  if (!fs.existsSync(own) && j.name.startsWith("@tensorflow/")) own = path.join(here, "licences/tensorflow.txt");
  entry.licence = PERMISSIVE.has(raw) ? raw : CHOSEN[raw] || (fs.existsSync(own) ? /^SPDX: (.+)$/m.exec(read(own))?.[1] : null);
  if (!entry.licence) return void problems.push(`${key} in ${usedBy}: licence "${raw}" isn't on the permissive list`);
  if (entry.licence !== raw.replace(/^\((.*)\)$/, "$1")) entry.note = raw ? `offered as ${raw}; used under ${entry.licence}` : "";
  entry.text = [...texts.map((f) => read(path.join(root, f)).trim()), ...(fs.existsSync(own) ? [read(own).replace(/^SPDX: .+\n+/, "").trim()] : [])].join("\n\n");
  if (!entry.text) return void problems.push(`${key} (${raw}) in ${usedBy} ships no licence text: put it in licences/${path.basename(own)} (${JSON.stringify(j.author || j.repository)})`);
  const notice = fs.readdirSync(root).find((f) => /^notice(\.|$)/i.test(f));
  if (CHANGED[j.name]) entry.note = [entry.note, CHANGED[j.name]].filter(Boolean).join("; ");
  if (notice) entry.text += "\n\nNOTICE\n\n" + read(path.join(root, notice)).trim();
  where.set(key, entry);
}

// Some packages carry single files under another licence than their own: those say so in their header.
const COPYLEFT = /\b[AL]?GPL(-|v)\d|GNU (Lesser |Affero )?General Public|Mozilla Public License|\bCC-BY-(SA|NC|ND)/;
const DUAL = /node_modules\/(jszip|dompurify)\//; // offered under a permissive licence too

function addInputs(where, meta, usedBy) {
  for (const [input, { bytesInOutput }] of Object.entries(meta.inputs)) {
    if (!bytesInOutput) continue;
    const abs = path.resolve(modules, input.replace(/^[\w-]+:/, ""));
    if (fs.existsSync(abs) && !DUAL.test(abs) && COPYLEFT.test(read(abs))) problems.push(`${input} in ${usedBy} has a copyleft notice in it`);
    const m = /^(.*\/node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(abs);
    if (m && fs.existsSync(path.join(m[1], "package.json"))) addPackage(where, m[1], usedBy);
  }
}

function addText(where, key, usedBy) {
  const { file = key + ".txt", ...e } = EXTRA[key];
  where.set(key, { ...e, text: read(path.join(here, "licences", file)).trim(), files: new Set([usedBy]) });
}

// One block per text, however many packages share it: the copyright lines are theirs, the rest is the licence.
function licencesPage(title, where) {
  const all = [...where.values()].sort((a, b) => a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en"));
  const groups = new Map();
  for (const p of all) {
    const lines = p.text.replace(/\r/g, "").split("\n");
    const mine = lines.filter((l) => /^\W*(copyright\b(?! (notice|holder|owner|license))|\(c\) )/i.test(l) && !/\[yyyy\]|\{yyyy\}/.test(l)).map((l) => l.trim());
    const rest = lines.filter((l) => !mine.includes(l.trim()) && !/^\W*(the )?(mit|isc|bsd 3-clause|bsd-3-clause|bsd 2-clause)( license)?( \(mit\))?\W*$/i.test(l.trim())).join("\n").trim();
    const key = p.licence + rest.replace(/[\s"'`“”*]+/g, " ").toLowerCase();
    if (!groups.has(key)) groups.set(key, { licence: p.licence, rest, packages: [] });
    groups.get(key).packages.push({ ...p, mine });
  }
  const out = [`# ${title}`, "", "Made by scripts/code-vendor/build.mjs. Every package in the files of this folder, with its version and licence, then the licence texts.", "", "| Package | Version | Licence | In |", "|---|---|---|---|"];
  for (const p of all) out.push(`| ${p.name} | ${p.version} | ${p.licence}${p.note ? ` (${p.note})` : ""} | ${[...p.files].sort().join(", ")} |`);
  for (const g of [...groups.values()].sort((a, b) => b.packages.length - a.packages.length || a.packages[0].name.localeCompare(b.packages[0].name, "en"))) {
    out.push("", `## ${g.licence}: ${g.packages.map((p) => `${p.name}${p.version ? " " + p.version : ""}`).join(", ")}`, "", "```text");
    for (const p of g.packages) for (const l of p.mine) out.push(g.packages.length > 1 ? `${p.name}: ${l}` : l);
    if (g.packages.some((p) => p.mine.length)) out.push("");
    out.push(g.rest.replace(/```/g, "'''"), "```");
  }
  return out.join("\n") + "\n";
}

// ---- Building -----------------------------------------------------------------------------------

fs.mkdirSync(browserOut, { recursive: true });
fs.mkdirSync(serverOut, { recursive: true });
const manifest = { libs: {}, files: {} };
const banner = (name, version, licence) => `/*! ${name} ${version} | ${licence} | all licences: LICENCES.md */\n`;

function write(file, text, info = {}) {
  if (/\/\/[#@] ?sourceMappingURL=/.test(text)) throw new Error(`${file} still points at a source map`);
  fs.writeFileSync(path.join(browserOut, file), text);
  const bytes = Buffer.byteLength(text);
  manifest.files[file] = { bytes, sha256: createHash("sha256").update(text).digest("hex"), ...info };
  console.log(`${file.padEnd(30)} ${(bytes / 1024).toFixed(0).padStart(6)} KB  ${info.version || ""}`);
}

const q = JSON.stringify;
const needsOf = new Map();

for (const lib of LIBS) {
  // One specifier: the module itself. Several: a hidden module that hands each of them out when asked.
  const target = (s) => lib.path || (lib.of && lib.specs.includes(s) ? lib.of : s);
  const single = lib.specs.length === 1 || lib.of;
  let contents;
  if (lib.shadcn) {
    contents = lib.specs.map((s, i) => `import * as m${i} from ${q(s)};`).join("\n") + `\nexport const all = {${lib.specs.map((s, i) => `${q(s)}: m${i}`).join(",")}};`;
  } else if (single && lib.esm) {
    const name = lib.specs[0];
    const entry = await esbuild.build({ ...common, stdin: { contents: `export * from ${q(name)}; export {default} from ${q(name)}`, resolveDir: dir }, format: "cjs", plugins: [shared(lib)], logLevel: "silent" }).then(() => true, () => false);
    contents = `export * from ${q(name)};` + (entry ? `\nexport { default } from ${q(name)};` : "");
  } else if (single) {
    contents = `module.exports = require(${q(target(lib.specs[0]))});`;
  } else {
    contents = `module.exports = {${lib.specs.map((s) => `${q(s)}: () => require(${q(s)})`).join(",")}};`;
  }
  const { code, meta } = await bundle({ stdin: { contents, resolveDir: dir, sourcefile: "entry.js" }, format: "cjs", platform: "browser", external: lib.node || [], plugins: [...(lib.shadcn ? [shadcn] : []), ...(lib.specs[0] === "mathjs" ? [mathjsPermissive] : []), shared(lib)] });

  const factory = `function(require,module,exports){${code}\n}`;
  let text;
  if (lib.shadcn) {
    text = `__orDefine("#${lib.file}",${factory});\n` + lib.specs.map((s) => `__orDefine(${q(s)},function(r,m){m.exports=Object.assign(Object.defineProperty({},"__esModule",{value:true}),r("#${lib.file}").all[${q(s)}])});`).join("\n");
  } else if (single) {
    text = `__orDefine(${q(lib.specs[0])},${factory});\n` + lib.specs.slice(1).map((s) => `__orDefine(${q(s)},function(r,m){m.exports=r(${q(lib.specs[0])})});`).join("\n");
  } else {
    text = `__orDefine("#${lib.file}",${factory});\n` + lib.specs.map((s) => `__orDefine(${q(s)},function(r,m){m.exports=r("#${lib.file}")[${q(s)}]()});`).join("\n");
  }

  const main = lib.shadcn ? null : lib.of || lib.inside || lib.specs[0].replace(/^((?:@[^/]+\/)?[^/]+).*$/, "$1");
  const version = main ? packageJson(main).version : "new-york (Tailwind v3)";
  const licence = main ? CHOSEN[packageJson(main).license] || packageJson(main).license : "MIT";
  write(lib.file, banner(main || "shadcn/ui", version, licence) + text.trim() + "\n", { version, licence });

  const own = new Set();
  for (const i of meta.imports) if (i.external && !lib.node?.includes(i.path)) own.add(i.path.startsWith("lodash/") ? "lodash" : i.path);
  needsOf.set(lib.file, own);
  for (const s of lib.specs) manifest.libs[s] = { file: lib.file, version, licence };

  addInputs(licences.browser, meta, lib.file);
  for (const p of lib.also || []) addPackage(licences.browser, path.join(modules, p), lib.file);
  for (const t of lib.text || []) addText(licences.browser, t, lib.file);
  // A prebuilt file hides its packages: bundle the same library from its modules only to read them.
  if (lib.inside) addInputs(licences.browser, (await bundle({ stdin: { contents: `export * from ${q(lib.inside)}`, resolveDir: dir }, format: "cjs", platform: "browser", external: lib.node || [], logLevel: "error" })).meta, lib.file);
}
// plotly-more.mjs makes plotly-gl3d.js and plotly-geo.js: the same Plotly with 3D or map kinds, so what is in plotly.js is in them.
for (const v of licences.browser.values()) if (v.files.has("plotly.js")) v.files.add("plotly-gl3d.js").add("plotly-geo.js");
for (const n of ["gl3d", "geo"]) {
  const c = [...licences.browser.values()].find((v) => v.name === "plotly.js-cartesian-dist-min");
  licences.browser.set(`plotly.js-${n}-dist-min`, { ...c, name: `plotly.js-${n}-dist-min`, files: new Set([`plotly-${n}.js`]) });
  manifest.libs[`plotly.js-${n}-dist-min`] = { ...manifest.libs["plotly.js"], file: `plotly-${n}.js` };
}
addText(licences.browser, "sane-topojson", "plotly-geo.js");
licences.browser.set("shadcn/ui", { name: "shadcn/ui", version: "new-york", licence: "MIT", text: read(path.join(here, "shadcn/LICENSE")).trim(), files: new Set(["shadcn.js", "tailwind.js"]) });

// What a file needs, and what those need, in the order to load them: one specifier per file.
function needs(file, out = [], path_ = new Set()) {
  path_.add(file);
  for (const s of [...needsOf.get(file)].sort()) {
    const l = fileOf.get(s);
    if (path_.has(l.file) || out.includes(l.specs[0])) continue;
    needs(l.file, out, path_);
    out.push(l.specs[0]);
  }
  path_.delete(file);
  return out;
}
for (const e of Object.values(manifest.libs)) e.needs = needs(e.file);
manifest.libs["lodash/*"] = { ...manifest.libs.lodash };
for (const [from, to] of Object.entries(ALIASES)) manifest.libs[from] = { ...manifest.libs[to] };

for (const t of TOOLS) {
  const { code, meta } = await bundle({
    entryPoints: [src(t.entry)], format: t.format, platform: "browser",
    ...(t.file === "tailwind.js" ? { plugins: [tailwindInBrowser], inject: [src("process-shim.js")], define: { ...common.define, __dirname: '""', __TAILWIND_VERSION__: q(pinned.tailwindcss) } } : {}),
  });
  const { version, license } = packageJson(t.package);
  write(t.file, banner(t.package, version, license) + code + "\n", { version, licence: license });
  addInputs(licences.browser, meta, t.file);
  for (const p of t.also || []) addPackage(licences.browser, path.join(modules, p), t.file);
}
{
  const text = read(path.join(browserOut, "rt.js"));
  manifest.files["rt.js"] = { bytes: Buffer.byteLength(text), sha256: createHash("sha256").update(text).digest("hex") };
}

// For every key="…" Sucrase cuts the key's code off the end of all it has written so far, which copies all of it: the
// time grows with the square of the component. The key's code is written into an empty string instead.
const sucraseKeys = {
  name: "sucrase-keys",
  setup(b) {
    b.onLoad({ filter: /sucrase\/dist\/esm\/transformers\/JSXTransformer\.js$/ }, (a) => {
      const was = /const snapshot = this\.tokens\.snapshot\(\);\s*this\.processPropValue\(\);\s*keyCode = this\.tokens\.dangerouslyGetAndRemoveCodeSinceSnapshot\(snapshot\);/;
      const text = read(a.path);
      if (!was.test(text)) throw new Error("Sucrase changed how it writes keys: look at sucraseKeys again");
      return { loader: "js", contents: text.replace(was, "const before = this.tokens.resultCode; this.tokens.resultCode = \"\"; this.processPropValue(); keyCode = this.tokens.resultCode; this.tokens.resultCode = before;") };
    });
  },
};
const sucrase = await bundle({ entryPoints: [src("sucrase.js")], format: "esm", platform: "neutral", mainFields: ["module", "main"], plugins: [sucraseKeys] });
const sv = packageJson("sucrase");
fs.writeFileSync(path.join(serverOut, "sucrase.mjs"), banner("sucrase", sv.version, sv.license) + sucrase.code + "\n");
console.log(`lib/vendor/sucrase.mjs ${(sucrase.code.length / 1024).toFixed(0)} KB ${sv.version}`);
addInputs(licences.server, sucrase.meta, "sucrase.mjs");

if (problems.length) throw new Error("Licences to settle first:\n" + [...new Set(problems)].join("\n"));

const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
fs.writeFileSync(path.join(browserOut, "manifest.json"), JSON.stringify({ libs: sorted(manifest.libs), files: sorted(manifest.files) }, null, 1) + "\n");
fs.writeFileSync(path.join(browserOut, "LICENCES.md"), licencesPage("Licences of the libraries in viewer/vendor/code", licences.browser));
fs.writeFileSync(path.join(serverOut, "LICENCES.md"), licencesPage("Licences of the libraries in lib/vendor", licences.server));
const total = Object.values(manifest.files).reduce((n, f) => n + f.bytes, 0);
console.log(`${Object.keys(manifest.files).length} files, ${(total / 1024 / 1024).toFixed(2)} MB. Packages in ${modules}`);
