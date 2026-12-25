// The prebuilt libraries of code renders (scripts/code-vendor makes them): what is on disk is what the
// manifest says, nothing loads more at run time, and they answer to the imports a render writes.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { transform } from "../lib/vendor/sucrase.mjs";
import { LANGUAGES, languageOf } from "../viewer/code-langs.js";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dir = path.join(root, "viewer/vendor/code");
const read = (f) => fs.readFileSync(path.join(dir, f), "utf8");
const manifest = JSON.parse(read("manifest.json"));

// A window with the globals a browser has and none of Node's.
function frame(...files) {
  const context = vm.createContext({ console, setTimeout, clearTimeout });
  vm.runInContext("var window = globalThis, self = globalThis;", context);
  for (const f of ["rt.js", ...files]) vm.runInContext(read(f), context, { filename: f });
  return context;
}

// A render's source, compiled and run the way the frame does it.
function run(context, source, options = {}) {
  const { code } = transform(source, { transforms: ["jsx", "typescript", "imports"], production: true, ...options });
  context.module = { exports: {} };
  vm.runInContext(`(function (require, module, exports, React) {${code}\n})(__orRequire, module, module.exports, __orRequire("react"))`, context);
  return context.module.exports;
}

test("every file is the one in the manifest, and the manifest has every file", () => {
  for (const [file, { bytes, sha256 }] of Object.entries(manifest.files)) {
    const data = fs.readFileSync(path.join(dir, file));
    assert.equal(data.length, bytes, file);
    assert.equal(createHash("sha256").update(data).digest("hex"), sha256, file);
  }
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith(".js")).sort(), Object.keys(manifest.files).sort());
});

test("each specifier has a file, a version, a licence, and needs that exist", () => {
  for (const [name, lib] of Object.entries(manifest.libs)) {
    assert.ok(manifest.files[lib.file], name);
    assert.ok(lib.version && lib.licence, name);
    for (const n of lib.needs) {
      assert.ok(manifest.libs[n], `${name} needs ${n}`);
      assert.notEqual(manifest.libs[n].file, lib.file, `${name} needs itself`);
    }
    if (!name.endsWith("/*") && name !== "sheetjs") assert.ok(read(lib.file).includes(`__orDefine(${JSON.stringify(name)},`), `${lib.file} defines ${name}`);
  }
  for (const name of ["react", "react/jsx-runtime", "react-dom/client", "recharts", "lucide-react", "lodash", "d3", "mathjs", "papaparse", "xlsx", "sheetjs", "chart.js/auto", "three", "tone", "mammoth", "plotly.js-dist", "react-plotly.js", "@tensorflow/tfjs", "@/components/ui/button", "@/components/ui/toggle-group", "@/lib/utils"]) assert.ok(manifest.libs[name], name);
});

test("no file loads another at run time or points at a source map", () => {
  for (const file of Object.keys(manifest.files)) {
    const text = read(file);
    // ok(!test) and not doesNotMatch, which would print the whole library.
    for (const no of [/\bimport\(\s*["'`](\.|\/|https?:)/, /\b(fetch|importScripts)\(\s*["'`]https?:/, /\/\/[#@] ?sourceMappingURL=/]) assert.ok(!no.test(text), `${file} has ${no}`);
    if (file !== "editor.js") assert.doesNotThrow(() => new vm.Script(text), file); // a classic script
  }
});

test("only permissive licences, each with its text", () => {
  const ok = /^(MIT|ISC|BSD-2-Clause|BSD-3-Clause|Apache-2\.0|0BSD|CC0-1\.0|Unlicense|BlueOak-1\.0\.0|Zlib)( AND (MIT|ISC|Zlib))?( \(.*\))?$/;
  for (const page of [read("LICENCES.md"), read("LICENCES-MORE.md"), fs.readFileSync(path.join(root, "lib/vendor/LICENCES.md"), "utf8")]) {
    const rows = [...page.matchAll(/^\| ([^|]+) \| ([^|]*) \| ([^|]+) \| [^|]+ \|$/gm)].slice(1);
    assert.ok(rows.length >= 4);
    for (const [, name, version, licence] of rows) {
      assert.match(licence, ok, name);
      assert.ok(page.split("\n").some((l) => l.startsWith("## ") && l.includes(`${name}${version.trim() ? " " + version.trim() : ""}`)), `${name} has its text`);
    }
  }
});

test("three's add-ons are modules beside the one three, under each name people import them by", () => {
  const w = frame("three.js", "three-addons.js"), T = w.__orRequire("three"), at = (n) => w.__orRequire(n);
  const names = Object.keys(manifest.libs).filter((n) => n.startsWith("three/"));
  assert.ok(names.length > 50);
  for (const n of names) assert.ok(Object.values(at(n)).some((v) => v && /function|object/.test(typeof v)), n);
  const O = at("three/examples/jsm/controls/OrbitControls.js");
  for (const n of ["three/examples/jsm/controls/OrbitControls", "three/addons/controls/OrbitControls.js", "three/addons/controls/OrbitControls"]) assert.equal(at(n), O, n);
  assert.ok(O.OrbitControls.prototype instanceof T.EventDispatcher && at("three/addons/geometries/RoundedBoxGeometry.js").RoundedBoxGeometry.prototype instanceof T.BoxGeometry);
  assert.equal(at("three/addons/controls/MapControls.js").MapControls, O.MapControls);
  assert.equal(at("three/addons/geometries/TextGeometry.js").TextGeometry, T.TextGeometry);
});

test("a render's imports get what they ask for", () => {
  const w = frame("react.js", "clsx.js", "tailwind-merge.js", "lodash.js", "papaparse.js", "d3.js");
  const { r } = run(w, `
    import React, { useState } from "react"; import * as R from "react"; import { createRoot } from "react-dom/client"; import { jsx } from "react/jsx-runtime";
    import _, { chunk } from "lodash"; import debounce from "lodash/debounce"; import get from "lodash/get.js";
    import Papa from "papaparse"; import * as d3 from "d3"; import clsx, { clsx as named } from "clsx"; import { twMerge } from "tailwind-merge";
    export const r = [React.useState === useState, R.useState === useState, React.version, typeof createRoot, typeof jsx,
      _.chunk === chunk, debounce === _.debounce, get({ a: 1 }, "a"), Papa.parse("a,b\\n1,2", { header: true }).data[0].b,
      d3.scaleLinear().domain([0, 1]).range([0, 10])(0.5), clsx("a", { b: true }), named === clsx, twMerge("p-2 p-4")];`);
  assert.deepEqual([...r], [true, true, "18.3.1", "function", "function", true, true, 1, "2", 5, "a b", true, "p-4"]);
});

test("an unknown import says so, and a module runs once", () => {
  const w = frame();
  assert.throws(() => w.__orRequire("axios"), { message: '"axios" isn\'t a library a React render can import' });
  w.runs = 0;
  vm.runInContext(`__orDefine("a", function (require, module, exports) { runs++; exports.b = require("b"); });
    __orDefine("b", function (require, module) { module.exports = { a: require("a") }; }); __orAlias("also-a", "a");`, w);
  assert.equal(w.__orRequire("also-a"), w.__orRequire("a"));
  assert.equal(w.__orRequire("b").a, w.__orRequire("a"));
  assert.equal(w.runs, 1);
});

test("Tailwind makes the rules of the classes it is given, offline", () => {
  const w = frame("tailwind.js");
  const css = w.__orTailwind.compile("p-4 bg-blue-500/50 md:flex hover:underline w-[123px] dark:bg-black space-y-2 animate-pulse animate-in bg-primary not-a-class");
  for (const want of ["padding: 1rem", "rgb(59 130 246 / 0.5)", "@media (min-width: 768px)", ".hover\\:underline:hover", "width: 123px", ".dark\\:bg-black:is(.dark *)", "@keyframes pulse", "--tw-enter-opacity", "hsl(var(--primary))", "--background: 0 0% 100%", "--background: 0 0% 3.9%", "box-sizing: border-box"]) assert.ok(css.includes(want), want);
  assert.ok(!css.includes("not-a-class"));
  assert.ok(!w.__orTailwind.compile("p-4", { preflight: false }).includes("box-sizing: border-box"));
});

test("Tailwind keeps every class of a page that mixes selectors in brackets, as shadcn's table and button do", () => {
  const T = frame("tailwind.js").__orTailwind, both = ["[&_svg]:size-4", "[&_tr]:border-b", "[&:has([role=checkbox])]:pr-0", "[&>[role=checkbox]]:translate-y-[2px]"];
  const css = T.compile(["p-4", "hover:underline", ...both].join(" "));
  for (const want of ["padding: 1rem", "text-decoration-line: underline", "width: 1rem", "border-bottom-width: 1px", "padding-right: 0px"]) assert.ok(css.includes(want), want);
  // every class name in the shadcn components, on one page
  const all = [...new Set([...read("shadcn.js").matchAll(/"([^"\\\n]*)"/g)].flatMap((m) => m[1].split(" ")).filter((c) => /^[\w[&!-][^\s"]*$/.test(c)))], out = T.compile(["p-4", ...all].join(" "));
  assert.ok(all.length > 300 && out.includes("padding: 1rem") && out.length > 25000, `${all.length} classes, ${out.length} characters of CSS`);
});

test("Sucrase turns JSX and TypeScript into CommonJS", () => {
  const source = `import React, { useState } from "react";
    interface Props { name: string }
    export default function Hello({ name }: Props) { const [n] = useState<number>(1); return <><b title="x">{name as string}</b>{n}</>; }`;
  const transforms = ["jsx", "typescript", "imports"];
  const classic = transform(source, { transforms, production: true, jsxRuntime: "classic" }).code;
  assert.match(classic, /require\(['"]react['"]\)/);
  assert.match(classic, /createElement/);
  assert.match(classic, /exports\.default = /);
  assert.doesNotMatch(classic, /interface|<number>|as string|import /);
  assert.match(transform(source, { transforms, production: true, jsxRuntime: "automatic" }).code, /require\(['"]react\/jsx-runtime['"]\)/);
  const element = run(frame("react.js"), `import React from "react"; export default <i id="a">{[1, 2].map((n: number) => n * 2)}</i>;`).default;
  assert.equal(element.type, "i");
  assert.equal(element.props.children.join(), "2,4");
});

test("languages: ids are unique, extensions and names lead back", () => {
  assert.ok(LANGUAGES.length >= 55);
  assert.equal(new Set(LANGUAGES.map((l) => l.id)).size, LANGUAGES.length);
  const owner = new Map();
  for (const l of LANGUAGES) {
    assert.ok(l.name && l.ext.length && Array.isArray(l.aliases), l.id);
    assert.equal(languageOf(l.id), l);
    for (const e of l.ext) {
      assert.ok(!owner.has(e), `.${e} is ${owner.get(e)} and ${l.id}`);
      owner.set(e, l.id);
      assert.equal(languageOf("file." + e), l, e);
      assert.equal(languageOf("." + e), l, e);
    }
    for (const a of l.aliases) assert.equal(languageOf(a), l, a);
  }
  const ids = { "C++": "cpp", "src/App.TSX": "tsx", "Dockerfile": "dockerfile", "a/Dockerfile.dev": "dockerfile", ".env": "ini", "CMakeLists.txt": "cmake", "golang": "go", "chart.mmd": "mermaid", "logo.svg": "svg" };
  for (const [from, id] of Object.entries(ids)) assert.equal(languageOf(from)?.id, id, from);
  for (const none of ["", null, undefined, "constructor", "what.isthis"]) assert.equal(languageOf(none), null);
});
