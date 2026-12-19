// What other people see: files that leave OpenRender, read back as their reader would.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { startServer } from "./helpers.mjs";
import { findBrowser } from "../lib/thumbs.mjs";
import { docx } from "../lib/docx.mjs";
import { pptx } from "../lib/pptx.mjs";
import { pdfOfPngs } from "../lib/pdf-images.mjs";
import { pixels } from "../lib/png.mjs";
import { docHtml, parseDoc, isRtl } from "../viewer/doc-md.js";
import { outwardLinks } from "../viewer/doc-text.js";
import { unzip } from "../lib/zip.mjs";

let S;
before(async () => { S = await startServer({ env: {} }); });
after(() => S.stop());
const chrome = { skip: !findBrowser() && "no Chrome on this computer" };
const api = async (m, p, b) => { const r = await fetch(S.url + p, { method: m, headers: { "content-type": "application/json" }, body: b && JSON.stringify(b) }), j = await r.json(); assert.ok(r.ok, JSON.stringify(j)); return j; };
const bytes = async (p) => { const r = await fetch(S.url + p); assert.ok(r.ok, `${p} ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
const part = (zip, name) => unzip(zip)[name].toString();
const parts = (zip) => Object.keys(unzip(zip));
const png = (w, h, ch = 3) => {
  const crc = (b) => { const n = Buffer.alloc(4); n.writeUInt32BE(zlib.crc32 ? zlib.crc32(b) : 0); return n; };
  const chunk = (t, d) => { const l = Buffer.alloc(4), td = Buffer.concat([Buffer.from(t), d]); l.writeUInt32BE(d.length); return Buffer.concat([l, td, crc(td)]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = ch === 3 ? 2 : 6;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(Buffer.alloc((w * ch + 1) * h, 90))), chunk("IEND", Buffer.alloc(0))]);
};
const html = (md) => docHtml(parseDoc(md));

// ---------- docs

test("a highlight in a file has the highlight's colour, not the colour words take", () => {
  assert.match(html("[x]{bg=yellow} [y]{color=yellow}\n"), /background:#fff3b0">x<[\s\S]*color:#a17c00">y</);
});
