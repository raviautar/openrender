// The library a 3D part (kind "part") is made with, in viewer/vendor/cad, apart from the libraries of React renders:
//   opencascade.wasm.br  Open CASCADE's geometry, built for the web by replicad-opencascadejs (LGPL-2.1), as published, Brotli
//   opencascade.js       what loads it (LGPL-2.1), changed only so that it is a classic script a worker can load
//   replicad.js          the functions a part is written with (MIT), as published
//   lettering.js         the font drawText writes with: Public Sans Bold, Latin (OFL-1.1), as published
// The LGPL files stay files of their own, so anyone can put their own build of the same version in their place.
//   node cad.mjs <unpacked replicad> <unpacked replicad-opencascadejs> <unpacked @fontsource/public-sans>
// The packages: npm pack replicad@1.2.2 replicad-opencascadejs@1.2.1 @fontsource/public-sans@5.3.1
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createHash } from "node:crypto";

const out = new URL("../../viewer/vendor/cad/", import.meta.url).pathname;
const [cad, oc, font] = process.argv.slice(2).map((d) => path.join(d, "package"));
const read = (d, f) => fs.readFileSync(path.join(d, f), "utf8"), version = (d) => JSON.parse(read(d, "package.json")).version;
fs.mkdirSync(out, { recursive: true });
const write = (f, data) => fs.writeFileSync(path.join(out, f), data);

let glue = read(oc, "dist/replicad_single.js");
const end = /export default Module;\s*$/;
if (!end.test(glue)) throw new Error("replicad_single.js is written differently now: look at it");
glue = glue.replace(end, "").replaceAll("import.meta.url", '"file:///"').replace('await import("node:module")', "{}");
write("opencascade.js", `/*! replicad-opencascadejs ${version(oc)} (Open CASCADE Technology) | LGPL-2.1 | text and source: LICENCES.md | changed: loads as a classic script */\nself.__orOpenCascade=(function(){${glue}return Module;})();\n`);
write("opencascade.wasm.br", zlib.brotliCompressSync(fs.readFileSync(path.join(oc, "dist/replicad_single.wasm")), { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_LGWIN]: 24 } }));
write("replicad.js", `/*! replicad ${version(cad)} | MIT | LICENCES.md */\n${read(cad, "dist/replicad.umd.cjs").replace(/\/\/# sourceMappingURL=\S*\s*$/, "")}`);
write("lettering.js", `/*! Public Sans Bold, Latin (@fontsource/public-sans ${version(font)}) | OFL-1.1 | LICENCES.md */\nself.__orPartFont=${JSON.stringify(fs.readFileSync(path.join(font, "files/public-sans-latin-700-normal.woff")).toString("base64"))};\n`);

const row = (n, v, l, f) => `| ${n} | ${v} | ${l} | ${f} |`;
write("LICENCES.md", `# Licences of the library in viewer/vendor/cad

Made by scripts/code-vendor/cad.mjs. A 3D part loads these files, and nothing else in OpenRender does.

| Package | Version | Licence | In |
|---|---|---|---|
${row("replicad", version(cad), "MIT", "replicad.js")}
${row("replicad-opencascadejs", version(oc), "LGPL-2.1-only", "opencascade.js, opencascade.wasm.br")}
${row("@fontsource/public-sans", version(font), "OFL-1.1", "lettering.js")}

Open CASCADE Technology is (C) Open Cascade SAS, under the LGPL 2.1 with the Open CASCADE exception. The build is the one published on
npm as replicad-opencascadejs ${version(oc)}; its source and build files are in https://github.com/sgenoud/replicad (packages/replicad-opencascadejs),
which builds on https://github.com/donalffons/opencascade.js and https://github.com/Open-Cascade-SAS/OCCT. To use a build of your own, put its
.wasm, packed with Brotli, and its loader in place of the two files.

## MIT: replicad ${version(cad)}

\`\`\`text
${read(cad, "LICENSE").trim()}
\`\`\`

## LGPL-2.1-only: replicad-opencascadejs ${version(oc)}

\`\`\`text
${read(oc, "LICENSE").trim()}
\`\`\`

## OFL-1.1: @fontsource/public-sans ${version(font)}

\`\`\`text
${read(font, "LICENSE").trim()}
\`\`\`
`);
const files = {};
for (const [f, v, licence] of [["replicad.js", version(cad), "MIT"], ["opencascade.js", version(oc), "LGPL-2.1-only"], ["opencascade.wasm.br", version(oc), "LGPL-2.1-only"], ["lettering.js", version(font), "OFL-1.1"]]) {
  const data = fs.readFileSync(path.join(out, f));
  files[f] = { bytes: data.length, sha256: createHash("sha256").update(data).digest("hex"), version: v, licence };
}
write("manifest.json", JSON.stringify({ files }, null, 1) + "\n");
console.log(files);
