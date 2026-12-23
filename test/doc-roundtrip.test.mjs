// Opening a doc and saving it loses nothing: Markdown to blocks and back, for text the app wrote itself, for Markdown
// from elsewhere (a README, an agent), and for blocks made of random nasty words. canon() writes every block anew, as
// after an edit; serializeDoc(parseDoc(x)) alone writes untouched blocks as they were.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDoc, serializeDoc, docHtml, readText, plainOf } from "../viewer/doc-md.js";

const fresh = (blocks) => blocks.map((b) => ({ ...b, raw: null }));
const canon = (md) => serializeDoc(fresh(parseDoc(md)));
// What a block says, without its source.
const said = (b) => { const { raw, snug, fromSrc, kidCount, pad, id, dirty, ...x } = b; return JSON.parse(JSON.stringify(x)); };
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
  for (const md of ["[text][ref], [ref][] and ![pic][ref]\n", "## [1.2.0] - 2024\n", "Press <kbd>K</kbd>, H<sub>2</sub>O &copyx; 2\n", "x[0] = y[i][j] and [[a wiki page]]\n", "$\\alpha_1*b*c$ costs $5 and $6\n",
    "a <!-- note --> b <a@b.co> <ftp://x.y/z>\n", "**[1.2.0]** and <span style=\"color:red\">**b**</span>\n", "1. [ ] a numbered task\n2. [x] done\n", "| [a][b] | x&copyx; |\n| --- | --- |\n", "<b>never closed\n"]) assert.equal(canon(md), md);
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

// ---------- whole documents

// Markdown in the app's own form: opened and written anew, it comes back byte for byte.
const OWN = [
  "", "Plain words.\n", "One\\\ntwo\\\nthree\n", "# One\n\n## Two {align=center}\n\n### Three<br>lines\n", "#### Four\n\n##### Five\n\n###### Six\n", "#\n\n-\n\n>\n",
  "- one\n- two\n  - deeper\n    - deepest\n- three\n", "1. one\n2. two\n   1. inner\n   2. inner two\n3. three\n", "3. starts at three\n4. four\n", "- [ ] to do\n- [x] done {align=right}\n",
  "- a\n  3. nested, from three\n  4. four\n", "- item\\\n  its second line\n", "- item\n\n  a paragraph in it\n\n  another\n\n- next\n", "1. step\n\n   ```sh\n   npm i\n     indented\n   ```\n\n2. next\n\n   | a | b |\n   | --- | --- |\n   | 1 | 2 |\n\n   ![p](a.png)\n\n3. last\n",
  "- a\n\n  > quoted in an item\n\n- b\n", "> a quote\\\n> its next line\n", "> first\n>\n> second paragraph {align=center}\n", "> [!warning] Mind the gap.\n\n> [!tip]\n> - one\n> - two\n",
  "> [!note]\n> On its own line.\n", "<details><summary>More **here**</summary>\n\nInside\n\n- a\n  - b\n\n<details open><summary>Deeper</summary>\n\n```\n</details>\n```\n\n</details>\n\n</details>\n\nAfter\n",
  "```js title=\"x.js\" {1,3}\nconst a = `b`;\n\n\tif (x) {}\n```\n", "````md\n```js\nx\n```\n````\n", "---\n", "[[toc]]\n", "![A photo](assets/photo.png \"Title\")\n", "![video](assets/clip.mp4)\n",
  "<img src=\"a.png\" alt=\"x\" width=\"40%\" align=\"right\">\n", "| a | b |\n| :---: | ---: |\n| `x\\|y` | |\n| a\\|b<br>c | **b** |\n{header=off borders=rows width=full}\n", "Note[^1] and[^n-2].\n\n[^1]: One.\n\n[^n-2]: Two\\\n  lines\n\n    and a paragraph\n",
  "---\ntitle: A doc\ntags: [a, b]\nlist:\n  - x\n---\n\n# Body\n", "Due @2026-12-10, [[select: A | *B]], [red]{color=red bg=yellow font=Georgia size=14}.\n", "**bold** _it_ ~~no~~ <u>u</u> `c` **_both_** x<i>y</i>z https://a.io/x_(y) [w](u \"T\")\n",
  "1986\\. A year\n", "\\# not\n", "\\- not\n", "\\> not\n", "\\| not\n", "a | b\\\n\\--- | ---\n", "words\\\n\\===\n", "a \\*star\\* \\`tick\\` \\[b\\] \\<b> \\&amp; \\_x\\_ \\~\\~s\\~\\~ $5 and $6\n", "x \\{align=center}\n",
  "Emoji 😀👩‍👩‍👧 漢字、かな שלום עולם مرحبا é\n", "\u00a0\n", "\u3000全角で始まる\n", "a\tb\n", "[ref]: https://e.com/a \"T\"\n[two]: <b c>\n", "<div align=\"center\">\n  <img src=\"a.png\" width=\"200\">\n  <b>x*y*z</b>\n</div>\n", "<!-- a comment\n\nover empty lines -->\n",
  "$$\n\\begin{aligned} a &= b_1 \\\\ c &= d*e*f \\end{aligned}\n$$\n", "w".repeat(30000) + " " + "x_y ".repeat(2000).trim() + "\n",
];

// Markdown from elsewhere: a README, an agent. saved: what it is after the first edit, where that isn't the same.
const FOREIGN = [
  ["Title\n===\n\nSub\n---\n\ntext\n", "# Title\n\n## Sub\n\ntext\n"], ["Two lines\nof title\n=====\n", "# Two lines of title\n"], ["A sentence that ends.\n---\nmore\n", "A sentence that ends.\n\n---\n\nmore\n"],
  ["* a\n* b\n    * c\n+ d\n", "- a\n- b\n  - c\n- d\n"], ["3) three\n4) four\n", "3. three\n4. four\n"], ["~~~py\nx = 1\n~~~\n", "```py\nx = 1\n```\n"], ["~~~ a`b\nx\n~~~\n", "~~~a `b\nx\n~~~\n"],
  ["See [the docs][d] and [d][], [d].\n\n[d]: https://e.com/docs (The docs)\n"], ["[a]: x\n[b]: y 'T'\nwords after\n", "[a]: x\n[b]: y 'T'\nwords after\n"],
  ["> a\n> > b\n> > > c\n>\n> back\n"], ["> - a\n>   - b\n>\n> ```js\n> x = '> y';\n>\n>   z\n> ```\n>\n> # Head\n> | a | b |\n> |---|---|\n> | 1 | 2 |\n"], ["> **Note**\n> This is a note\n", "> **Note** This is a note\n"],
  ["> [!IMPORTANT]\n> 1. a\n> 2. b\n>\n> after\n", "> [!important]\n> 1. a\n> 2. b\n>\n> after\n"], ["> [!DANGER]\n> x\n", "> [!DANGER] x\n"],
  ["- a\n\n  second paragraph\n\n      indented code\n\n- b\n", "- a\n\n  second paragraph\n\n  ```\n  indented code\n  ```\n\n- b\n"], ["1. a\n\n    ```go\n    \tx\n    ```\n2. b\n", "1. a\n\n   ```go\n   \tx\n   ```\n\n2. b\n"],
  ["- ```js\n  a\n\n  b\n  ```\n- > quote\n- # head\n- - nested\n"], ["- a\n  | x | y |\n  |---|---|\n  | 1 | 2 |\n- b\n", "- a\n\n  | x | y |\n  | --- | --- |\n  | 1 | 2 |\n\n- b\n"], ["- [ ] task\n\n      lined up after the box\n", "- [ ] task\n\n  lined up after the box\n"],
  ["a  \nb\\\nc\nd\n", "a\\\nb\\\nc d\n"], ["a<br>b<br />c\n", "a\\\nb\\\nc\n"], ["Text\n| a | b |\n|:--|--:|\n| don`t | won`t |\n| x \\| y | `p\\|q` |\n|  | |\nafter\n", "Text\n\n| a | b |\n| :--- | ---: |\n| don\\`t | won\\`t |\n| x \\| y | `p\\|q` |\n| | |\n\nafter\n"],
  ["a | b\n- | -\n1 | 2\n", "| a | b |\n| --- | --- |\n| 1 | 2 |\n"], ["&copy; &amp; &lt;b&gt; &#169; &nbsp;x &hellip;\n", "© & \\<b> © \u00a0x …\n"], ["Press <kbd>K</kbd>, H<sub>2</sub>O &copy; 2 &hellip;\n", "Press <kbd>K</kbd>, H<sub>2</sub>O © 2 …\n"], ["<https://e.com/a_b> <mailto:a@b.co> <a@b.co>\n", "https://e.com/a_b [mailto:a@b.co](mailto:a@b.co) <a@b.co>\n"],
  ["snake_case *a*b **bold**text __init__ _a_b ***x*** *a **b** c* **a *b***\n", "snake_case <i>a</i>b **bold**text **init** \\_a_b **_x_** _a **b** c_ **a _b_**\n"], ["5 * 3 * 2, a*b, 2**8, ~x~, ~~~~\n", "5 \\* 3 \\* 2, a\\*b, 2\\*\\*8, ~x~, \\~\\~\\~\\~\n"],
  ["a\r\nb\r\n\r\n- c\r\n- d\r\n", "a b\n\n- c\n- d\n"], ["trailing   \n\nspaces \t\n", "trailing\n\nspaces\n"], ["+++\ntitle = \"x\"\n[params]\na = 1\n+++\n\nBody\n"], ["---\n\nnot: settings\n\n---\n"],
  ["<h1 align=\"center\">\n  <a href=\"https://e.com\"><img src=\"logo.svg\" alt=\"Logo\"></a><br>\n  Name\n</h1>\n\n<p align=\"center\"><img src='b.png' width=300 /></p>\n"], ["<br>\n\n<hr>\n\n<a name=\"top\"></a>\n"], ["<pre>\na\n\n  b\n</pre>\n"],
  ["<img src=\"a.png\" width=\"300\" height=\"20\" title=\"T\">\n", "<img src=\"a.png\" alt=\"\" title=\"T\" width=\"300\" height=\"20\">\n"], ["![a](b.png =100x20)\n"], ["![a](b.png){width=50%}\n"],
  ["[^1]: first\n    goes on\n\n    second paragraph\n\n        code\n\nx[^1]\n", "[^1]: first goes on\n\n    second paragraph\n\n    code\n\nx[^1]\n"],
  ["<details>\n<summary>\n  Sum <b>bold</b>\n</summary>\n\n  text\n  - a\n\n</details> and after\n", "<details><summary>Sum **bold**</summary>\n\ntext\n\n- a\n\n</details>\n\nand after\n"], ["<details><summary>S</summary>Same line</details>\n", "<details><summary>S</summary>\n\nSame line\n\n</details>\n"],
  ["<details>no summary</details>\n", "<details><summary></summary>\n\nno summary\n\n</details>\n"], ["<details><summary>S</summary>\n\nnever closed\n", "<details><summary>S</summary>\n\nnever closed\n\n</details>\n"],
  ["It began in\n1986. A year later it ended.\n", "It began in 1986. A year later it ended.\n"], ["1986. A year\n"], ["- \n+\n- x\n", "-\n-\n- x\n"], ["#hashtag\n\n#\n\n# a #\n\n####### seven\n", "#hashtag\n\n#\n\n# a\n\n####### seven\n"],
  ["    four spaces\n\n      more\n\nwords\n", "```\nfour spaces\n\n  more\n```\n\nwords\n"], ["\tmake:\n\t\tall\n", "```\nmake:\n    all\n```\n"], ["```\nnever closed\n", "```\nnever closed\n```\n"], ["```js x=\"1\"\nnever closed\n\n- a\n", "\\`\\`\\`js x=\"1\" never closed\n\n- a\n"],
  ["[a](my file.md) [b](see this) [c]() [](d) [e](f(g)h)\n", "[a](<my file.md>) [b](see this) [c]() [](d) [e](<f(g)h>)\n"], ["\n\n   \n", ""], ["no newline at the end", "no newline at the end\n"], ["$x_1*y*z$ and $$a_b$$, $5 to $10\n"], ["term\n: definition\n", "term : definition\n"],
];

const letters = (s) => s.replace(/&(amp|lt|gt|nbsp|copy|hellip|#169);/g, "").replace(/\\([!-/:-@[-`{-~])/g, "$1").match(/[\p{L}\p{N}]+/gu) || [];

test("Markdown in the app's own form comes back byte for byte, edited or not", () => {
  for (const md of OWN) {
    assert.equal(serializeDoc(parseDoc(md)), md, "untouched");
    assert.equal(canon(md), md, "written anew");
  }
});

test("Markdown from elsewhere loses nothing: the same blocks after the first save, every word and address still there", () => {
  for (const [md, saved = md] of FOREIGN) {
    const out = canon(md);
    assert.equal(out, saved, JSON.stringify(md));
    assert.deepEqual(saidAll(out), saidAll(md), JSON.stringify(md));
    assert.equal(canon(out), out);
    const have = letters(out);
    for (const w of letters(md).filter((x) => !/^(br|b|details|summary)$/i.test(x) && !/^\d\)?$/.test(x))) assert.ok(have.some((h) => h.toLowerCase() === w.toLowerCase()), `${w} is gone from ${JSON.stringify(md)}`);
    // Nothing edited: only the empty lines between blocks may change.
    const bare = (s) => s.replace(/\r/g, "").replace(/\s+/g, "");
    assert.equal(bare(serializeDoc(parseDoc(md))).replace(/<\/details>$/, ""), bare(md).replace(/<\/details>$/, ""));
  }
});

test("a block edited in the middle of Markdown from elsewhere leaves the others as they were", () => {
  const md = FOREIGN.map(([x]) => x.replace(/\r/g, "").trim()).filter((x) => x && !/^(---|\+\+\+|```)|never closed/.test(x)).join("\n\nbetween\n\n") + "\n";
  const blocks = parseDoc(md);
  const before = blocks.filter((b) => b.type === "p" && plainOf(b) === "between").length;
  for (const b of blocks) if (plainOf(b) === "between") Object.assign(b, { raw: null, dirty: true, inl: [{ text: "edited" }] });
  const out = serializeDoc(blocks);
  const shape = (bs) => bs.filter((b) => !["between", "edited"].includes(plainOf(b))).map(said);
  assert.ok(before > 40);
  assert.deepEqual(shape(parseDoc(out)), shape(parseDoc(md)));
});

// ---------- drawn on the page and read back

const { openDoc } = await import("./doc-dom.mjs");
// Every block read back from what the editor drew, as after typing in it.
function throughPage(md) {
  const { E } = openDoc(md);
  for (const b of E.blocks) {
    const el = E.els.get(b.id);
    if (b.inl) b.inl = E.readRuns(el.querySelector(":scope > .tx"));
    if (b.rows) b.rows = b.rows.map((row, r) => row.map((_, c) => E.readRuns(el.querySelector(`.cell[data-r="${r}"][data-c="${c}"]`))));
    b.raw = null; b.dirty = true;
  }
  return E.markdown();
}
test("the editor draws a doc and reads it back the same: pictures, titles and words kept as written too", () => {
  const skip = (md) => !md.trim() || md.length > 5000 || /\u3000|^\u00a0/.test(md);
  for (const md of [...OWN, ...FOREIGN.map(([x]) => x)].filter((x) => !skip(x))) assert.equal(throughPage(md), canon(md), JSON.stringify(md));
  const d = openDoc("See [![logo](assets/a.png \"T\")](https://e.com) and [r][x]\n");
  d.caret(0, 4);
  d.compose(0, 4, 4, ["the "]);
  assert.equal(d.md(), "See the [![logo](assets/a.png \"T\")](https://e.com) and [r][x]\n");
});

// ---------- random nasty words, the same ones every time

function random(seed) {
  const next = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, pick: (a) => a[Math.floor(next() * a.length)], upTo: (n) => 1 + Math.floor(next() * n) };
}
const NASTY = ["a", "foo", "*", "**", "_", "__", "~~", "~", "`", "``", "[", "]", "(", ")", "![", "](", "|", "\\", "\\|", "<", "<b>", "</b>", "<u>", "</details>", "<details>", "</summary>", "<br>", "<!--", "&amp;", "&copy;", "&", "#", "# ", "##",
  "- ", "+ ", "1. ", "12) ", "1986. ", ">", "> ", "---", "===", "```", "~~~", "$", "$$", "$a_b$", "{align=center}", "{color=red}", "@2026-12-10", "@", "[[toc]]", "[[select: a]]", "[^1]", "[^1]:", "[x]", "[ ] ", "!", "https://a.io/x_y", "www.b.co", ":", ".", ",",
  "snake_case", "5*3", "😀", "漢字", "שלום", " ", "  ", "\t", "\u00a0", "'", "\"", "=", "-", "--", "|--|", "{header=off}", "http://x.y/(a)", "mailto:a@b.c", "<a@b.co>", "%7C", "é"];
const nasty = (R, n, lines = true) => { let s = ""; for (let i = R.upTo(n); i; i--) { s += R.pick(NASTY) + (R.next() < 0.35 ? " " : ""); if (lines && R.next() < 0.06) s += "\n"; } return s; };
const ATOMS = [{ atom: "date", value: "2026-12-10" }, { atom: "fn", id: "n1" }, { atom: "select", options: ["A", "*b]", "c|d"], selected: 1 }, { atom: "img", src: "a b.png", alt: "x ] `y" }, { atom: "img", src: "v.png", alt: "", title: "t \"u\"" }];
function nastyRuns(R) {
  const marks = () => {
    const m = {};
    for (const k of ["b", "i", "s", "u"]) if (R.next() < 0.22) m[k] = true;
    if (R.next() < 0.15) { m.link = R.pick(["https://e.com/a_(b)", "u v", "#x", "https://a.io/x_y", "a|b\\c", "<x>"]); if (R.next() < 0.3) m.tip = R.pick(["T", "a \"q\" )"]); }
    if (R.next() < 0.1) m.color = R.pick(["red", "#c0392b"]);
    if (R.next() < 0.06) m.font = "Times New Roman";
    return m;
  };
  return Array.from({ length: R.upTo(5) }, () => (R.next() < 0.15 ? { ...marks(), ...R.pick(ATOMS) } : { ...marks(), ...(R.next() < 0.12 ? { code: true } : {}), text: nasty(R, 6) }));
}
// What Markdown can hold of a block: every character with its styles and link, except blanks at the ends of a line
// (nobody sees them) and the styles on a blank.
function held(b) {
  const one = (runs) => {
    const out = [];
    for (const { text, md, ...m } of runs || []) {
      if (m.atom) { out.push(JSON.stringify(Object.entries(m).sort())); continue; }
      for (const ch of text) out.push(ch === "\n" ? ch : ch + JSON.stringify(Object.entries(/\s/.test(ch) ? { ...m, b: null, i: null, s: null, u: null } : m).filter(([, v]) => v != null).sort()));
    }
    const blank = (c) => /^[ \t]/.test(c || "") && !c.includes("\"code\"");
    const kept = [];
    for (const c of out) {
      if (blank(c) && (!kept.length || kept.at(-1) === "\n")) continue;
      if (c === "\n") while (blank(kept.at(-1))) kept.pop();
      kept.push(c);
    }
    while (kept.length && (blank(kept.at(-1)) || kept.at(-1) === "\n")) kept.pop();
    return kept;
  };
  const x = { type: b.type, indent: b.indent || 0 };
  if (b.inl) { x.inl = one(b.inl); if (x.inl.length) x.align = b.attrs?.align || ""; }
  if (b.rows) x.rows = b.rows.map((r) => r.map(one));
  if (b.type === "code") Object.assign(x, { text: b.text, lang: b.lang });
  if (b.type === "check") x.checked = !!b.checked;
  return x;
}

test("blocks of random nasty words come back the same after a save and a reload", () => {
  const R = random(20261219);
  const listed = ["bullet", "number", "check"];
  const block = () => {
    const type = R.pick(["p", "p", "h1", "h2", "h3", "bullet", "bullet", "number", "check", "quote", "callout", "footnote", "table", "table", "code", "divider", "toggle"]);
    const b = { type, indent: 0, attrs: {} };
    if (type === "table") { const w = R.upTo(3); return { ...table(...Array.from({ length: R.upTo(3) }, () => Array.from({ length: w }, () => nastyRuns(R)))), attrs: undefined }; }
    if (type === "code") return { ...b, lang: R.pick(["", "js"]), text: nasty(R, 8) };
    if (type === "divider") return b;
    if (!["callout", "footnote", "toggle"].includes(type) && R.next() < 0.15) b.attrs = { align: R.pick(["center", "right"]) };
    return { ...b, inl: nastyRuns(R), ...(type === "check" ? { checked: R.next() < 0.5 } : {}), ...(type === "callout" ? { kind: "tip" } : {}), ...(type === "footnote" ? { fid: "n1" } : {}), ...(type === "toggle" ? { open: false } : {}) };
  };
  for (let round = 0; round < 700; round++) {
    const doc = [];
    for (let i = R.upTo(5); i; i--) {
      const b = block(), prev = doc.at(-1);
      // (An empty paragraph is no block in Markdown, and one with only a picture is a picture block.)
      if (b.type === "p" && (held(b).inl.length < 2)) continue;
      if (prev && (prev.type === "toggle" || (listed.includes(prev.type) && listed.includes(b.type) && R.next() < 0.4))) b.indent = prev.indent + 1;
      doc.push(b);
    }
    const md = serializeDoc(doc);
    assert.deepEqual(parseDoc(md).map(held), doc.map(held), md);
    const out = canon(md);
    assert.equal(canon(out), out, md);
  }
});

test("random lines of Markdown come to rest with the first save, with the same words in the same blocks", () => {
  const R = random(7);
  const START = ["- ", "  - ", "1. ", "   ", "    ", "> ", "> - ", "", "", "", "# ", "\t", "| a | b |", "|---|---|", "```", "```js", "</details>", "<details><summary>s</summary>", "---", "===", "<div>", "[r]: u"];
  for (let round = 0; round < 2500; round++) {
    let md = "";
    for (let i = R.upTo(7); i; i--) md += R.pick(START) + (R.next() < 0.7 ? nasty(R, 5, false) : "") + "\n";
    const out = canon(md);
    assert.deepEqual(parseDoc(out).map(held), parseDoc(md).map(held), JSON.stringify(md));
    assert.equal(canon(out), out, JSON.stringify(md));
  }
});
