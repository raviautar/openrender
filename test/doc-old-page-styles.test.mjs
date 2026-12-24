// A doc tab opened before Word's Subtitle and Caption were known saves {style=subtitle} as \{style=subtitle}: the line
// keeps its style. A line that wasn't styled keeps the words someone typed. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { parseDoc } from "../viewer/doc-md.js";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });
const j = async (m, p, b) => (await fetch(S.url + p, { method: m, headers: { "content-type": "application/json" }, body: b == null ? undefined : JSON.stringify(b) })).json();

test("an escaped style mark from an old page on a styled line: the style stays", async () => {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Quay" });
  await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "A made-up plan for the river quay {style=subtitle}\n\n# Goals\n\nFigure 1: the quay {style=caption}\n\nHow to write it: \\{style=caption}\n" });
  // what last night's page saves after a word typed in the subtitle and one in the last line
  await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "A made-up plan for the river quay, 2027 \\{style=subtitle}\n\n# Goals\n\nFigure 1: the quay \\{style=caption}\n\nHow to write it, again: \\{style=caption}\n" });
  const md = (await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).markdown;
  const b = parseDoc(md);
  assert.equal(b[0].attrs.style, "subtitle");
  assert.equal(b[2].attrs.style, "caption");
  assert.match(md, /How to write it, again: \\\{style=caption\}/, "words someone typed stay words");
  assert.equal(b[3].attrs.style, undefined);
});
