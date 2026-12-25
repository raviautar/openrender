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

test("what a dashboard's frame takes apart by its lines stays as written", () => {
  const say = fs.readFileSync(new URL("../viewer/chart-say.js", import.meta.url), "utf8"), copy = fs.readFileSync(new URL("../site/scripts/copy-viewer.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(frameScript(say, "", ""), /^export /m);
  assert.match(copy, /BY_LINES = new Set\(\["chart-say\.js"\]\)/);
  // No other script of the viewer is read that way: one that is goes into BY_LINES too.
  const readers = fs.readdirSync(new URL("../viewer/", import.meta.url)).filter((f) => f.endsWith(".js") && /replace\(\/\^export/.test(fs.readFileSync(new URL(`../viewer/${f}`, import.meta.url), "utf8")));
  assert.deepEqual(readers, ["dash-page.js"]);
});
