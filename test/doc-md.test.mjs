// The doc format: Markdown to blocks and back. The serializer's own output comes back exactly, for every block type.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDoc, serializeDoc, parseInline, serializeInline, plainOf, headings, wordCount, hashText, blockKey, docHtml } from "../viewer/doc-md.js";

// Parse, forget the source, write: the canonical form. Then the canonical form must be a fixed point.
const canon = (md) => serializeDoc(parseDoc(md).map((b) => ({ ...b, raw: null })));
function roundTrips(md, expectType) {
  const blocks = parseDoc(md);
  if (expectType) assert.ok(blocks.some((b) => b.type === expectType), `no ${expectType} in ${JSON.stringify(blocks.map((b) => b.type))}`);
  assert.equal(serializeDoc(blocks), md.endsWith("\n") ? md : md + "\n", "unchanged blocks write their own source");
  const c = canon(md);
  assert.equal(canon(c), c, "canonical form is a fixed point");
  return { blocks, canonical: c };
}

const CASES = {
  p: "Plain words in a paragraph.\n",
  h1: "# Heading one\n",
  h2: "## Heading two\n",
  h3: "### Heading three\n",
  bullet: "- one\n- two\n  - nested\n",
  number: "1. one\n2. two\n   1. inner\n",
  check: "- [ ] to do\n- [x] done\n",
  quote: "> a quoted line\n",
  callout: "> [!warning] Mind the gap.\n",
  toggle: "<details><summary>More</summary>\n\nInside the toggle.\n\n</details>\n",
  code: "```js\nconst x = 1;\n```\n",
  divider: "---\n",
  toc: "[[toc]]\n",
  image: "![A photo](assets/photo.png)\n",
  table: "| Item | Count |\n| --- | ---: |\n| apples | 3 |\n",
  footnote: "Words with a note[^1].\n\n[^1]: The note.\n",
};

for (const [type, md] of Object.entries(CASES)) {
  test(`round-trip: ${type}`, () => {
    const { canonical } = roundTrips(md, type === "image" ? "image" : type);
    assert.ok(canonical.length > 0);
  });
}

test("round-trip: video, alignment and colour attributes", () => {
  const { blocks } = roundTrips("![video](assets/clip.mp4)\n\nCentred words. {align=center}\n\nSome [red words]{color=red bg=yellow} here.\n");
  assert.equal(blocks[0].video, true);
  assert.equal(blocks[1].attrs.align, "center");
  const run = blocks[2].inl.find((r) => r.color);
  assert.equal(run.color, "red");
  assert.equal(run.bg, "yellow");
});

test("round-trip: dates, dropdowns and footnote refs are inline atoms", () => {
  const { blocks } = roundTrips("Due @2026-12-10 and pick [[select: A | *B | C]] with a note[^n].\n\n[^n]: Here.\n");
  const atoms = blocks[0].inl.filter((r) => r.atom).map((r) => r.atom);
  assert.deepEqual(atoms, ["date", "select", "fn"]);
  assert.equal(blocks[0].inl.find((r) => r.atom === "select").selected, 1);
});

test("round-trip: a document with every block, written from scratch", () => {
  const md = Object.values(CASES).join("\n");
  const c = canon(md);
  assert.equal(canon(c), c);
  const types = new Set(parseDoc(c).map((b) => b.type));
  for (const t of ["p", "h1", "h2", "h3", "bullet", "number", "check", "quote", "callout", "toggle", "code", "divider", "toc", "image", "table", "footnote"]) assert.ok(types.has(t), t);
});

test("inline marks round-trip", () => {
  for (const s of ["**bold** and _italic_ and ~~gone~~", "<u>under</u> and `code` and [a link](https://example.com)", "mid<i>word</i>italic", "a `` tick ` inside `` b", "[**_styled_**]{color=blue font=\"Times New Roman\" size=14}"]) {
    const runs = parseInline(s);
    assert.equal(serializeInline(parseInline(serializeInline(runs))), serializeInline(runs), s);
  }
});

test("escapes keep plain text plain", () => {
  for (const text of ["1. not a list", "# not a heading", "- not a bullet", "> not a quote", "C# and F#", "a {align=center} tail", "*stars* and _unders_"]) {
    const md = serializeDoc([{ type: "p", inl: [{ text }], indent: 0, attrs: {} }]);
    const back = parseDoc(md);
    assert.equal(back.length, 1, md);
    assert.equal(back[0].type, "p", md);
    assert.equal(plainOf(back[0]), text, md);
  }
});

test("headings, word count, hash and block keys", () => {
  const blocks = parseDoc("# One\n\nTwo words.\n\n## Sub\n");
  assert.deepEqual(headings(blocks).map((h) => [h.level, h.text, h.slug]), [[1, "One", "one"], [2, "Sub", "sub"]]);
  assert.equal(wordCount(blocks).words, 4);
  assert.equal(hashText("abc"), hashText("abc"));
  assert.notEqual(hashText("abc"), hashText("abd"));
  assert.notEqual(blockKey(blocks[0]), blockKey(blocks[1]));
});

test("lists of different kinds stay apart: bulleted, numbered and checklist", () => {
  const B = (type, text, extra = {}) => ({ type, inl: [{ text }], indent: 0, attrs: {}, ...extra });
  // As the editor makes them: a bulleted list, then a checklist typed under it.
  const md = serializeDoc([B("bullet", "Run three times"), B("bullet", "Swim twice"), B("check", "Book the pool", { checked: false })]);
  assert.equal(md, "- Run three times\n- Swim twice\n\n- [ ] Book the pool\n");
  assert.deepEqual(parseDoc(md).map((b) => b.type), ["bullet", "bullet", "check"]);
  assert.equal(serializeDoc(parseDoc(md)), md, "the serializer's own output comes back exactly");
  assert.equal(serializeDoc(parseDoc(md).map((b) => ({ ...b, raw: null }))), md);
  const html = docHtml(parseDoc(md));
  assert.match(html, /<ul>\n<li>Run three times<\/li>\n<li>Swim twice<\/li>\n<\/ul>\n<ul class="checks">\n<li><input type="checkbox" aria-label="To-do" disabled> Book the pool<\/li>\n<\/ul>/);
  // Every pair of kinds, at the top and nested.
  const kinds = [["bullet", "- "], ["number", "1. "], ["check", "- [ ] "]];
  for (const [a] of kinds) for (const [b] of kinds) {
    if (a === b) continue;
    for (const nested of [false, true]) {
      const blocks = [...(nested ? [B("bullet", "Parent")] : []), B(a, "First", a === "check" ? { checked: false } : {}), B(b, "Second", b === "check" ? { checked: true } : {})];
      if (nested) { blocks[1].indent = 1; blocks[2].indent = 1; }
      const out = serializeDoc(blocks);
      assert.match(out, /\n\n *(-|1\.) .*Second/, `${a} then ${b}${nested ? " nested" : ""}: ${JSON.stringify(out)}`);
      const back = parseDoc(out);
      assert.deepEqual(back.map((x) => [x.type, x.indent]), blocks.map((x) => [x.type, x.indent]), out);
      assert.equal(serializeDoc(back), out);
      assert.equal(serializeDoc(back.map((x) => ({ ...x, raw: null }))), out);
    }
  }
  // An existing doc that wrote them as one list still loads as it did.
  assert.deepEqual(parseDoc("- Swim twice\n- [ ] Book the pool\n").map((b) => b.type), ["bullet", "check"]);
  // One kind stays one list.
  assert.equal(serializeDoc([B("check", "a", { checked: false }), B("check", "b", { checked: true })]), "- [ ] a\n- [x] b\n");
});

test("a numbered item that becomes the first of its list writes the number the editor shows; lazy 1. 1. 1. lists stay as written", () => {
  const d = parseDoc("1. a\n2. b\n3. c\n");
  d.splice(0, 1);
  assert.equal(serializeDoc(d), "1. b\n2. c\n");
  const d2 = parseDoc("1. a\n2. b\n3. c\n");
  d2.splice(1, 0, { type: "p", inl: [{ text: "mid" }], indent: 0, attrs: {}, dirty: true });
  assert.equal(serializeDoc(d2), "1. a\n\nmid\n\n1. b\n2. c\n");
  assert.equal(serializeDoc(parseDoc("1. a\n1. b\n1. c\n")), "1. a\n1. b\n1. c\n");
  assert.equal(serializeDoc(parseDoc("3. a\n4. b\n")), "3. a\n4. b\n");
});

test("a line break at the very end of a paragraph or item doesn't come back as a backslash", () => {
  for (const type of ["p", "bullet", "quote"]) {
    const md = serializeDoc([{ type, inl: [{ text: "abc\n" }], indent: 0, attrs: {} }]);
    assert.equal(plainOf(parseDoc(md)[0]), "abc", type);
  }
  assert.equal(plainOf(parseDoc(serializeDoc([{ type: "p", inl: [{ text: "a\\\n" }], indent: 0, attrs: {} }]))[0]), "a\\");
});

test("code fenced at the left edge keeps its tabs; list levels still read tabs as four spaces", () => {
  const md = "```go\nfunc f() {\n\treturn\n}\n```\n\n- a\n\t- b\n";
  const d = parseDoc(md);
  assert.equal(d[0].text, "func f() {\n\treturn\n}");
  assert.equal(d[2].indent, 1);
  assert.equal(canon(md), "```go\nfunc f() {\n\treturn\n}\n```\n\n- a\n  - b\n");
});

test("a ``` line that isn't a fence doesn't keep tabs raw for the rest of the doc", () => {
  const d = parseDoc('```js title="x"\nfoo\n\n- a\n\t- b\n');
  const items = d.filter((b) => b.type === "bullet");
  assert.deepEqual(items.map((b) => b.indent || 0), [0, 1]);
});

test("a line break in a heading comes back as a line break, not a space", () => {
  const md = serializeDoc([{ type: "h2", inl: [{ text: "One\ntwo" }], indent: 0, attrs: {} }]);
  assert.equal(md.trim(), "## One<br>two");
  const b = parseDoc(md)[0];
  assert.equal(b.type, "h2");
  assert.equal(plainOf(b), "One\ntwo");
  assert.equal(parseDoc(serializeDoc([{ type: "h1", inl: [{ text: "End\n" }], indent: 0, attrs: {} }]))[0].inl.map((r) => r.text).join(""), "End");
});

test("a paragraph under a numbered item is written under the item's words, and the list counts on after it", () => {
  const md = serializeDoc([
    { type: "number", inl: [{ text: "A" }], indent: 0, attrs: {} },
    { type: "p", inl: [{ text: "more\nline" }], indent: 1, attrs: {} },
    { type: "number", inl: [{ text: "B" }], indent: 0, attrs: {} },
  ]);
  assert.equal(md, "1. A\n\n   more\\\n   line\n\n2. B\n");
  const back = parseDoc(md);
  assert.deepEqual(back.map((b) => `${b.type}@${b.indent}`), ["number@0", "p@1", "number@0"]);
  assert.equal(back[2].start, undefined);
  assert.equal(canon("1. A\n\nnot in the list\n\n2. B\n"), "1. A\n\nnot in the list\n\n2. B\n");
  // The exported page counts on too, and a list that starts at 3 starts at 3 there.
  assert.match(docHtml(back), /<ol start="2">\s*<li>B/);
  assert.match(docHtml(parseDoc("3. a\n4. b\n")), /<ol start="3">\s*<li>a<\/li>\s*<li>b/);
});

test("a bare web address reads as a link and is written back bare; one taken off stays plain words", () => {
  const md = "See https://en.wikipedia.org/wiki/Foo_(bar). and www.a.io/x_y, ok\n";
  const runs = parseDoc(md)[0].inl;
  assert.deepEqual(runs.filter((r) => r.link).map((r) => [r.text, r.link]), [
    ["https://en.wikipedia.org/wiki/Foo_(bar)", "https://en.wikipedia.org/wiki/Foo_(bar)"],
    ["www.a.io/x_y", "https://www.a.io/x_y"],
  ]);
  assert.equal(canon(md), md);
  assert.equal(canon("[https://z.io](https://z.io)\n"), "https://z.io\n");
  assert.equal(canon("`https://code.io` and [words https://no.io](https://l.io)\n"), "`https://code.io` and [words https://no.io](https://l.io)\n");
  const plain = serializeDoc([{ type: "p", inl: [{ text: "see https://z.io and www.a.io" }], indent: 0, attrs: {} }]);
  assert.equal(parseDoc(plain)[0].inl.some((r) => r.link), false);
  assert.equal(plainOf(parseDoc(plain)[0]), "see https://z.io and www.a.io");
});

test("a picture made smaller is written as an <img> with its width and read back the same", () => {
  const md = serializeDoc([{ type: "image", src: "assets/a b.png", alt: 'a "pic" & b', width: 50, indent: 0, attrs: {} }]);
  assert.equal(md, '<img src="assets/a b.png" alt="a &quot;pic&quot; &amp; b" width="50%">\n');
  const b = parseDoc(md)[0];
  assert.deepEqual([b.type, b.src, b.alt, b.width], ["image", "assets/a b.png", 'a "pic" & b', 50]);
  assert.equal(canon("text\n<img src=\"x.png\" width=\"300\">\nmore\n"), "text\n\n<img src=\"x.png\" alt=\"\" width=\"300\">\n\nmore\n");
  assert.match(docHtml(parseDoc(md)), /style="width:50%/);
});

test("paragraphs under items: wide markers keep them inside; an older {indent} paragraph stays outside the list", () => {
  const shape = (md) => parseDoc(md).map((b) => `${b.type}@${b.indent}${b.start ? " s" + b.start : ""}`).join(", ");
  const wide = "1.  a\n\n    x\n\n2.  b\n";
  // The items are kept as written; the paragraph, edited, is written under their words.
  const edited = serializeDoc(parseDoc(wide).map((b) => (b.type === "p" ? { ...b, raw: null, dirty: true, inl: [{ text: "y" }] } : b)));
  assert.equal(edited, "1.  a\n\n    y\n\n2.  b\n");
  assert.equal(shape(edited), "number@0, p@1, number@0");
  assert.equal(shape("-   a\n    -   n\n"), "bullet@0, bullet@1");
  assert.equal(canon("-   a\n    -   n\n"), "- a\n  - n\n");
  const old = "1. a\n\nx {indent=1}\n\n5. b\n";
  assert.equal(shape(old), "number@0, p@1, number@0 s5");
  assert.equal(canon(old), old);
});

test("a link written as a bare address only where it reads back the same", () => {
  const L = (t) => ({ text: t, link: t });
  const back = (inl) => parseDoc(serializeDoc([{ type: "p", inl, indent: 0, attrs: {} }]))[0].inl.map((r) => [r.text, r.link || "", !!r.b]);
  assert.deepEqual(back([L("https://a.io"), { text: "\nnext" }]), [["https://a.io", "https://a.io", false], ["\nnext", "", false]]);
  assert.deepEqual(back([{ text: "(" }, L("https://a.io"), { text: ")" }, { text: "Note", b: true }]), [["(", "", false], ["https://a.io", "https://a.io", false], [")", "", false], ["Note", "", true]]);
  assert.deepEqual(back([L("https://a.io"), { text: ".com" }]), [["https://a.io", "https://a.io", false], [".com", "", false]]);
  assert.deepEqual(back([{ text: "x" }, { text: "www.a.io", b: true }]), [["x", "", false], ["www.a.io", "", true]]);
  const fn = parseDoc("see https://a.io[^1]\n\n[^1]: note\n")[0].inl;
  assert.equal(fn[1].link, "https://a.io");
  assert.equal(fn[2].atom, "fn");
  // A \ ends a bare address (an escape, a line break); a [ inside one stays in; & doesn't make it a [..](..).
  assert.equal(parseDoc("https://a.io/x\\_y\n")[0].inl[0].link, "https://a.io/x");
  assert.equal(canon("https://a.com/x\\\nnext\n"), canon(canon("https://a.com/x\\\nnext\n")));
  assert.equal(canon("See https://e.com/i?f[s]=open now\n"), "See https://e.com/i?f[s]=open now\n");
  assert.equal(canon("x https://a.com/?a=1&b=2 y\n"), "x https://a.com/?a=1&b=2 y\n");
  assert.equal(parseDoc('<img src="logo.png" width="50">\n')[0].width, undefined);
});

test("addresses in styled words, after = or : or quotes, and before a hard break are left as written", () => {
  for (const md of ["**go to https://e.com now**\n", "_see https://example.com_\n", "Set BASE_URL=https://api.example.com\n", "Mirror:https://e.com\n",
    "Open \"https://e.com/x\"\n", "https://e.com/?q=[1]\n", "Line https://e.com/x[^1] more\n\n[^1]: n\n"]) assert.equal(canon(md), md, md);
  assert.equal(parseDoc("**go https://e.com**\n")[0].inl.some((r) => r.link), false);
  assert.equal(parseDoc("https://e.com/?q=[1]\n")[0].inl[0].link, "https://e.com/?q=[1]");
  const bs = serializeDoc([{ type: "p", inl: [{ text: "x", link: "https://a.io/x\\y" }], indent: 0, attrs: {} }]);
  assert.equal(parseDoc(bs)[0].inl[0].link, "https://a.io/x\\y");
});

test("a picture set left or right keeps its side (GitHub's align) and its width", () => {
  const md = '<img src="assets/a.png" alt="team" width="40%" align="right">\n';
  const [b] = parseDoc(md);
  assert.equal(b.float, "right");
  assert.equal(b.width, 40);
  assert.equal(canon(md), md);
  assert.equal(canon('<img src="a.png" alt="" align="left">\n'), '<img src="a.png" alt="" align="left">\n');
  assert.equal(parseDoc('<img src="a.png" align="center">\n')[0].float, undefined);
  assert.match(docHtml(parseDoc(md), { title: "t" }) || "", /float:right/);
});

test("a table's settings count right under it and after one empty line; other words in braces stay words", () => {
  const T = "| A | B |\n| --- | --- |\n| 1 | 2 |\n", sets = (md) => { const [t, ...rest] = parseDoc(md); return [t.header, t.borders, t.width, rest.map((b) => b.type).join()]; };
  for (const gap of ["", "\n"]) assert.deepEqual(sets(`${T}${gap}{header=off borders=rows width=full}\n\nAfter.\n`), [false, "rows", "full", "p"]);
  assert.deepEqual(sets(`${T}\n{header=on borders=rows width=full}\n`), [true, "rows", "full", ""]);
  for (const words of ["{borders=thick}", "{name=x}", "{header=on} and more", "Words.\n\n{header=off}"]) assert.deepEqual(sets(`${T}\n${words}\n`).slice(0, 3), [true, "all", ""], words);
  assert.deepEqual(sets(`${T}\n\n{header=off}\n`).slice(0, 1), [true], "two empty lines apart are two things");
  const blocks = parseDoc(`${T}\nx\n`);
  Object.assign(blocks[1], { inl: [{ text: "{header=off}" }], raw: null, dirty: true });
  const back = parseDoc(serializeDoc(blocks));
  assert.deepEqual([back[0].header, plainOf(back[1])], [true, "{header=off}"], "typed under a table, they are words");
});

test("a table whose cells keep a | only in code is written anew, escaped, so GitHub reads the same columns", () => {
  const src = "| x \\| y | `p | q` |\n|---|---|\n| a | b |\n";
  const out = serializeDoc(parseDoc(src));
  assert.equal(out, "| x \\| y | `p \\| q` |\n| --- | --- |\n| a | b |\n");
  assert.deepEqual(parseDoc(out)[0].rows, parseDoc(src)[0].rows);
  // a table GitHub reads the same way stays as it was written
  const plain = "| a | `b` |\n|:-|-:|\n| 1 | 2 |\n";
  assert.equal(serializeDoc(parseDoc(plain)), plain);
});
