// The site's build puts the viewer's scripts up without their comments and spaces (site/scripts/copy-viewer.mjs --small).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { small, smallCss } from "../site/scripts/copy-viewer.mjs";
import { frameScript } from "../viewer/dash-page.js";

test("a script goes up smaller, and as written when the minifier fails, gives more back, or it carries a licence", async () => {
  const src = "// what it does\nexport const a = 1;\n", asked = [];
  const minify = async (s, o) => { asked.push(o); return { code: "export const a=1;" }; };
  assert.equal(await small(src, minify), "export const a=1;");
  assert.equal(asked[0].mangle, false);
  assert.equal(asked[0].compress, false);
  assert.equal(asked[0].module, true);
  assert.equal(await small(src, async () => { throw new Error("no"); }), src);
  assert.equal(await small(src, async () => ({ code: src + src })), src);
  assert.equal(await small(src, async () => ({ code: "" })), src);
  const theirs = "/* Copyright 2024 Somebody */\nvar x = 1;\n";
  assert.equal(await small(theirs, minify), theirs);
});

test("a style file goes up without its comments and indentation, its strings and addresses as they are", () => {
  const src = '/* why */\n.a { color: red; } /* a red */\n\n.b::after {\n  content: "/* no comment */";\n  background: url(data:image/svg+xml;/*x*/);\n}\n';
  assert.equal(smallCss(src), '.a { color: red; }\n.b::after {\ncontent: "/* no comment */";\nbackground: url(data:image/svg+xml;/*x*/);\n}\n');
  assert.equal(smallCss("/* Copyright 2024 Somebody */\n  .x { top: 0; }\n"), "/* Copyright 2024 Somebody */\n  .x { top: 0; }\n");
  const words = (t) => t.replace(/\/\*[^]*?\*\//g, " ").replace(/\s+/g, " ").trim();
  for (const f of fs.readdirSync(new URL("../viewer/", import.meta.url)).filter((x) => x.endsWith(".css"))) {
    const was = fs.readFileSync(new URL(`../viewer/${f}`, import.meta.url), "utf8");
    assert.equal(words(smallCss(was)), words(was), f);
  }
});

// The scripts of a dashboard's frame are read as text and put in one plain script: an export left in it stops every
// dashboard, on the hosted site alone, where each file is one line.
test("a dashboard's frame starts with its scripts as the site puts them up, each on one line", () => {
  const file = (f) => fs.readFileSync(new URL(`../viewer/${f}.js`, import.meta.url), "utf8");
  const oneLine = (src) => src.replace(/^\s*\/\/.*$/gm, "").replace(/\s+(?=export )/g, "");
  assert.match(oneLine(file("chart-say")), /\}export function/);
  assert.match(oneLine(file("dash-trace")), /;export const[^]*\}export async function/);
  for (const as of [(x) => x, oneLine]) {
    const window = {}, all = frameScript(as(file("chart-say")), "", "", as(file("dash-trace")));
    new Function("window", all)(window);
    assert.deepEqual(Object.values(window.__oaSay).concat(Object.values(window.__oaTrace)).map((f) => typeof f), Array(6).fill("function"));
  }
  // Another file of the frame with an export in it has to go through the same.
  const names = JSON.parse(/FRAME_TEXTS = (\[[^\]]*\])/.exec(file("dash"))[1]);
  assert.deepEqual(names.filter((f) => /^export /m.test(file(f))), ["chart-say", "dash-trace"]);
});
