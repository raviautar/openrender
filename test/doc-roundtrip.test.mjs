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

test("a picture in the middle of a line stays a picture: in a paragraph, a badge row, a heading, an item, a cell, a quote", () => {
  for (const md of [
    "See ![logo](logo.png) here\n",
    "[![build](https://x.io/b.svg)](https://x.io/ci) [![npm](n.svg \"On npm\")](https://npm.im/x \"The package\")\n",
    "## Title ![a](i.png)\n", "- item ![a](i.png \"Hover \\\"it\\\"\") end\n", "> quote ![a](i.png)\n",
    "| ![a](i.png) | [![b](j.png)](u) |\n| --- | --- |\n| x ![c](<k l.png>) | ![d](m.png) |\n",
    "**bold ![a](i.png) on**\n", "[words ![a](i.png) words](https://e.com)\n", "![a](i.png) ![b](j.png =20x10)\n",
    "<details open><summary>More ![a](i.png)</summary>\n\n</details>\n",
  ]) {
    assert.equal(canon(md), md);
    const pics = (bs) => bs.flatMap((b) => [...(b.inl || []), ...(b.rows || []).flat(2)]).filter((r) => r.atom === "img");
    assert.ok(pics(parseDoc(md)).length, md);
    assert.match(docHtml(parseDoc(md)), /<img src="[^"]+"[^>]* alt="[a-z]+">/, md);
  }
  const inl = parseDoc("See ![logo](assets/a.png) here")[0].inl;
  assert.deepEqual(inl.map((r) => r.atom || r.text), ["See ", "img", " here"]);
  assert.equal(plainOf({ type: "p", inl }).length, "See ".length + 1 + " here".length, "a picture is one character long, as a date is");
  assert.equal(readText(inl), "See logo here");
  assert.match(docHtml(parseDoc("See ![logo](assets/a.png) here"), { assetUrl: (s) => "/f/" + s }), /See <img src="\/f\/assets\/a.png" alt="logo"> here/);
});

test("a picture's alt and title, a link's title, and an address with spaces or brackets in it stay", () => {
  for (const md of ["![a \\[b\\]](x.png \"Title\")\n", "[w](u \"Title\")\n", "[w](<a b> \"T (1)\")\n", "![a](<my pic (1).png>)\n", "[w](<a\\>b>)\n", "[w](https://e.com/a\\\\b)\n"]) assert.equal(canon(md), md);
  assert.equal(canon("[w](u 'T') ![a](my pic.png 'T2')\n").includes("T2"), true);
  assert.equal(canon("[w](my file.md)\n"), "[w](<my file.md>)\n");
  assert.equal(readText(parseDoc("[w](see the thing)\n")[0].inl), "[w](see the thing)", "words in round brackets aren't an address");
  assert.equal(canon("<img src=\"a.png\" alt=\"x\" width=\"40%\" title=\"T\">\n"), "<img src=\"a.png\" alt=\"x\" width=\"40%\" title=\"T\">\n");
  // Words ending in ! before a link don't make a picture of it.
  const inl = [{ text: "wow!" }, { text: "x", link: "u" }, { text: " so!" }, { text: "y", color: "red" }];
  assert.deepEqual(parseDoc(serializeDoc(para(inl)))[0].inl, inl);
});

test("a date, a dropdown or a footnote keeps the bold, the link and the colour around it", () => {
  for (const md of ["**due @2026-12-10 ok**\n", "[see @2026-12-10](https://e.com)\n", "[a [[select: A | *B]] b]{color=red}\n", "~~x[^1]~~\n\n[^1]: n\n"]) assert.equal(canon(md), md);
});

test("a picture from a file named video.png stays a picture; videos stay videos, and keep their description", () => {
  const pic = (src, alt, video = false) => ({ type: "image", src, alt, video, indent: 0 });
  for (const b of [pic("assets/video.png", "video"), pic("assets/VIDEO.JPG", "Video"), pic("https://e.com/i/123", "video"), pic("assets/clip.mp4", "video", true), pic("https://e.com/v/9", "video", true), pic("assets/a.webm", "My clip", true)]) {
    const md = serializeDoc([b]);
    const [x] = parseDoc(md);
    assert.deepEqual([x.type, x.src, x.alt, x.video], [b.type, b.src, b.alt, b.video], md);
  }
  assert.equal(canon("![video](assets/clip.mp4)\n"), "![video](assets/clip.mp4)\n");
  assert.equal(parseDoc("![video](assets/video.png)\n")[0].video, false);
});

test("bold or italic words with a link, a colour or other styling in them stay one style", () => {
  for (const md of ["**bold [link](https://e.com) more**\n", "_a [b](u) c_ d\n", "**a [b]{color=red} c**\n", "[a **b**](u)**c**\n", "**_a_ b** c\n", "_**a** b_\n", "**see https://x.io**foo\n", "**a @2026-12-10 [l](u \"T\") z**\n",
    "<u>a `</u>` b</u>\n", "snake_case_name and 2 \\* 3\n", "x <i>a</i>b\n"]) assert.equal(canon(md), md);
  // Styles inside each other, as CommonMark pairs them.
  const marks = (md) => parseDoc(md)[0].inl.map((r) => r.text + ":" + ["b", "i", "s", "u"].filter((m) => r[m]).join(""));
  assert.deepEqual(marks("***a** b*"), ["a:bi", " b:i"]);
  assert.deepEqual(marks("**a *b***"), ["a :b", "b:bi"]);
  assert.deepEqual(marks("*a **b***"), ["a :i", "b:bi"]);
  assert.deepEqual(marks("*a*b 5 * 3 _x_y"), ["a:i", "b 5 * 3 _x_y:"]);
  assert.deepEqual(marks("<u>a <u>b</u> c</u>"), ["a b c:u"]);
  for (const md of ["***a** b*", "**a *b***", "*a **b*** c", "**foo*", "****x****", "a __b__ c__d__e", "`a`_b c_`d`"]) assert.deepEqual(saidAll(canon(md)), saidAll(md), md);
});

test("a dropdown's options keep a * or a ] in them; a date touching a letter or a digit stays a date", () => {
  const inl = [{ text: "on" }, { atom: "date", value: "2026-12-10" }, { text: "5 or:" }, { atom: "date", value: "2026-12-11" }, { text: "-x " }, { atom: "select", options: ["*A", "B]]", "C|D", "e\\"], selected: 1 }];
  assert.deepEqual(parseDoc(serializeDoc(para(inl)))[0].inl, inl);
  assert.deepEqual(parseDoc(serializeDoc([table([inl], [[{ text: "x" }]])]))[0].rows[0][0], inl, "in a table cell too");
  assert.equal(parseDoc("me@2026-12-10\n")[0].inl.length, 1);
});

test("words with a meaning elsewhere are kept as written: references, HTML tags, entities, math, task boxes", () => {
  for (const md of ["[text][ref], [ref][] and ![pic][ref]\n", "## [1.2.0] - 2024\n", "Press <kbd>K</kbd>, H<sub>2</sub>O &copy; 2 &hellip;\n", "x[0] = y[i][j] and [[a wiki page]]\n", "$\\alpha_1*b*c$ costs $5 and $6\n",
    "a <!-- note --> b <a@b.co> <ftp://x.y/z>\n", "**[1.2.0]** and <span style=\"color:red\">**b**</span>\n", "1. [ ] a numbered task\n2. [x] done\n", "| [a][b] | <br/>x&copy; |\n| --- | --- |\n".replace("<br/>", ""), "<b>never closed\n"]) assert.equal(canon(md), md);
  // They show as the words they are, and words typed the same way in the editor stay words.
  assert.equal(readText(parseDoc("Press <kbd>K</kbd> [a][b]\n")[0].inl), "Press <kbd>K</kbd> [a][b]");
  for (const text of ["<kbd>K</kbd> [a](b) [x]{color=red} &copy; $a_b*c*$", "![a](b) \\[c\\] <b>x</b>", "[^1] @2026-12-10 [[select: a]]"]) assert.deepEqual(parseDoc(serializeDoc(para([{ text }])))[0].inl, [{ text }], text);
  // Kept words changed in the editor into something else are escaped, not turned into it.
  const typed = [{ text: "[a]", md: true }, { text: "(b) and " }, { text: "*so*", md: true }];
  assert.equal(readText(parseDoc(serializeDoc(para(typed)))[0].inl), "[a](b) and *so*");
  // Tags closed in the wrong order: nothing lost, and it settles with the first save.
  const odd = canon("<b>a <i>b</b> c</i>\n");
  assert.equal(readText(parseDoc(odd)[0].inl), "a <i>b c</i>");
  assert.equal(canon(odd), odd);
});
