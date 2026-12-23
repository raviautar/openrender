// A Word file in and out again: what Word showed comes back. Its comments under the names of who wrote them in Word
// (not "You"), the ones marked done still there and done, and A4 paper stays A4. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { readZip } from "../lib/zip.mjs";
import { file, p, r, W } from "./docx-samples.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });

const A4 = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>';
const said = (id, who, words, pid) => `<w:comment w:id="${id}" w:author="${who}" w:date="2026-11-02T09:00:00Z"><w:p w14:paraId="${pid}"><w:r><w:annotationRef/></w:r>${r(words)}</w:p></w:comment>`;
const report = (sect) => file({
  sect,
  comments: `<w:comments>${said(0, "Ada Brook", "Is this the real count?", "0C000001")}${said(1, "Lars Visser", "Yes, from the tickets.", "0C000002")}${said(2, "Mina Osei", "Fixed in the second draft.", "0C000003")}</w:comments>`,
  commentsEx: `<w15:commentsEx ${W}><w15:commentEx w15:paraId="0C000001" w15:done="0"/><w15:commentEx w15:paraId="0C000002" w15:paraIdParent="0C000001" w15:done="0"/><w15:commentEx w15:paraId="0C000003" w15:done="1"/></w15:commentsEx>`,
  body: [
    p(`<w:commentRangeStart w:id="0"/>${r("Forty lamps were mended")}<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r><w:commentReference w:id="1"/>${r(" in the first month.")}`),
    p(`${r("The cafe opens on ")}<w:commentRangeStart w:id="2"/>${r("Saturdays")}<w:commentRangeEnd w:id="2"/><w:r><w:commentReference w:id="2"/></w:r>${r(" only.")}`),
  ].join(""),
});
const roundTrip = async (buf) => {
  const made = await (await fetch(`${S.url}/api/artifacts/import?file=report.docx`, { method: "POST", body: buf })).json();
  const out = await fetch(`${S.url}/api/artifacts/${made.id}/doc/export?format=docx`);
  assert.equal(out.status, 200);
  return Object.fromEntries(readZip(Buffer.from(await out.arrayBuffer())).map((x) => [x.name, x.data.toString("utf8")]));
};

test("Word in and out: comments go back under their Word authors, the done one done, and A4 stays A4", async () => {
  const out = await roundTrip(report(A4));
  const cs = [...out["word/comments.xml"].matchAll(/<w:comment [^>]*w:author="([^"]+)"[^>]*>([\s\S]*?)<\/w:comment>/g)].map((m) => [m[1], m[2].replace(/<[^>]+>/g, "")]);
  assert.deepEqual(cs, [["Ada Brook", "Is this the real count?"], ["Lars Visser", "Yes, from the tickets."], ["Mina Osei", "Fixed in the second draft."]]);
  assert.equal((out["word/commentsExtended.xml"].match(/paraIdParent/g) || []).length, 1, "the reply still answers the first");
  assert.equal((out["word/commentsExtended.xml"].match(/w15:done="1"/g) || []).length, 1, "the done one is done in Word");
  assert.match(out["word/document.xml"], /<w:pgSz w:w="11906" w:h="16838"/);
});

test("Word in and out: a Letter file stays Letter", async () => {
  const out = await roundTrip(report(undefined));
  assert.match(out["word/document.xml"], /<w:pgSz w:w="12240" w:h="15840"/);
});
