// Opening a doc and saving it loses nothing: Markdown to blocks and back, for text the app wrote itself, for Markdown
// from elsewhere (a README, an agent), and for blocks made of random nasty words. canon() writes every block anew, as
// after an edit; serializeDoc(parseDoc(x)) alone writes untouched blocks as they were.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDoc, serializeDoc, docHtml, readText, plainOf } from "../viewer/doc-md.js";

const fresh = (blocks) => blocks.map((b) => ({ ...b, raw: null }));
const canon = (md) => serializeDoc(fresh(parseDoc(md)));
// What a block says, without its source.
const said = (b) => { const { raw, fromSrc, kidCount, pad, id, dirty, ...x } = b; return JSON.parse(JSON.stringify(x)); };
const saidAll = (md) => parseDoc(md).map(said);
const para = (inl) => [{ type: "p", inl, indent: 0, attrs: {} }];
const table = (...rows) => ({ type: "table", rows, aligns: rows[0].map(() => ""), header: true, borders: "all", width: "", indent: 0 });

test("a table cell keeps a backtick, a backslash before a |, and code with a | in it; no cells merge", () => {
  const T = (text, m = {}) => [{ text, ...m }];
  const rows = [
    [T("don`t"), T("a|b"), T("c")],
    [T("a\\|b"), T("won`t"), T("end\\")],
    [T("a\\|b", { code: true }), T("x|y", { code: true }), T("`", { code: true })],
    [T("\\\\|"), T("a`|`b"), T("w", { link: "https://e.com/a|b" })],
  ];
  const md = serializeDoc([table(...rows)]);
  assert.deepEqual(parseDoc(md)[0].rows, rows, md);
  assert.equal(canon(md), md);
  // As GitHub reads a row: a lone backtick in two cells isn't code across them. Code saved with a bare | stays one cell.
  assert.deepEqual(parseDoc("| don`t | won`t |\n|---|---|\n| isn`t | x |\n").map((b) => b.rows.map((r) => r.map(plainOf2)))[0], [["don`t", "won`t"], ["isn`t", "x"]]);
  assert.deepEqual(parseDoc("| a | b |\n|---|---|\n| `x|y` | z |\n")[0].rows[1].map(plainOf2), ["x|y", "z"]);
});
const plainOf2 = (runs) => readText(runs);
