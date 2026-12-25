// A logo's name written as text goes in as outlines of its typeface (lib/letters.mjs). A picture loads no web font, so it
// showed in another letter, and agents that knew it drew an alphabet by hand that nobody could read.

import test from "node:test";
import assert from "node:assert/strict";
import { drawWords, hasWords, readFont } from "../lib/letters.mjs";
import { tinyFont, woffOf } from "./tiny-font.mjs";
import { startServer } from "./helpers.mjs";
import { people } from "./over-cases.mjs";

// Google Fonts as it answers: the css of a weight it has, 400 for one it hasn't.
const google = (file = tinyFont(), { has = ["Brand"], weights = [400, 700], asked = [] } = {}) => Object.assign(async (url) => {
  asked.push(url);
  const u = new URL(url);
  if (u.hostname === "fonts.gstatic.com") return file;
  const fam = /family=([^:&]+)/.exec(u.href)[1].replace(/\+/g, " "), w = Number(/wght@(?:\d,)?(\d+)/.exec(u.href)?.[1] || 400);
  if (!has.includes(fam) || !weights.includes(w)) throw Object.assign(new Error("it answered 400"), { status: 400 });
  return Buffer.from(`@font-face {\n font-family: '${fam}';\n font-style: normal;\n font-weight: ${w};\n src: url(https://fonts.gstatic.com/l/font?kit=abc&v=1) format('truetype');\n}`);
}, { asked });
const svg = (inner, style = "") => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 200">${style ? `<style>${style}</style>` : ""}${inner}</svg>`;

test("a name in a logo is drawn in its typeface: the letters' outlines, closer where they meet, the words kept as its title", async () => {
  const load = google(), r = await drawWords(svg(`<rect width="9" height="9"/><text id="n" class="big" x="10" y="100" font-family="'Brand', sans-serif" font-weight="700" font-size="100" fill="#123456">AVo</text>`), { load });
  assert.deepEqual(r.left, []);
  assert.deepEqual(r.drawn, [{ words: "AVo", family: "Brand", weight: 700, box: [10, 30, 160, 100] }]);
  assert.ok(!hasWords(r.svg) && r.svg.includes('<rect width="9" height="9"/>'), r.svg);
  assert.match(r.svg, /<g id="n" class="big" fill="#123456" data-words="AVo" data-font="Brand" data-weight="700" data-size="100" data-at="10 100"><title>AVo<\/title><path d="M10 100L40 30L70 100ZM50 30L110 30L80 100Z/);
  // o has no point on the line: it starts halfway between two
  assert.match(r.svg, /M110 75Q110 100 135 100Q160 100 160 75Q160 50 135 50Q110 50 110 75Z"/);
});

test("what holds for the words goes with them: a parent's font, a class, a rule for text, the anchor, spans, letter-spacing", async () => {
  const load = google();
  const r = await drawWords(svg(`<g font-family="Brand" font-size="100"><text x="500" y="100" text-anchor="middle">AA</text><text class="k" y="50">A <tspan fill="red">o</tspan></text></g>`, "text{fill:#0f4a34} .k{letter-spacing:.1em;font-size:50px}"), { load });
  assert.deepEqual(r.left, []);
  assert.deepEqual(r.drawn.map((d) => d.box), [[440, 30, 560, 100], [0, 15, 80, 50]], "120 wide around 500; 30 + 5, a space of 15 + 5, then o");
  assert.equal(r.svg.match(/<g style="fill:#0f4a34"|<g class="k" style="fill:#0f4a34"/g)?.length, 2, r.svg);
  assert.match(r.svg, /<path fill="red" d=/, "the span keeps its own colour");
  assert.match(r.svg, /<title>A o<\/title>/);
  // f and f are one glyph, not when they are set apart; é is put together from two
  const wide = async (words, more = "") => (await drawWords(svg(`<text y="100" font-family="Brand" font-size="100"${more}>${words}</text>`), { load })).drawn[0].box;
  assert.deepEqual(await wide("ff"), [0, 30, 45, 100]);
  assert.deepEqual(await wide("ff", ' letter-spacing="1"'), [0, 30, 46, 100]);
  assert.deepEqual(await wide("é"), [0, 30, 50, 100]);
  assert.deepEqual(await wide("&#233;"), [0, 30, 50, 100]);
});

test("only the family and the weight are asked of Google, never the words, once; the nearest weight when it hasn't that one", async () => {
  const load = google(tinyFont(), { has: ["Brand Sans"] }), text = (w) => svg(`<text y="100" font-family="Brand Sans" font-weight="${w}" font-size="10">Aoo</text>`);
  const r = await drawWords(text(900), { load });
  assert.deepEqual([r.drawn[0].weight, r.drawn[0].asked], [700, 900]);
  await drawWords(text(900), { load });
  assert.equal(load.asked.filter((u) => u.includes("gstatic")).length, 1, "kept for the next time");
  assert.ok(load.asked.every((u) => /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(u) && !decodeURIComponent(u).includes("Aoo")), load.asked.join("\n"));
  const same = load.asked.filter((u) => u.includes("wght@700"))[0], other = google(tinyFont(), { has: ["Brand Sans"] });
  await drawWords(svg(`<text font-family="Brand Sans" font-weight="700">V</text>`), { load: other });
  assert.equal(other.asked[0], same, "the same address whatever the words are");
});

test("without a font, or with what isn't read here, the words stay as they were and it says why", async () => {
  const load = google(), why = async (inner, o = {}) => { const s = svg(inner), r = await drawWords(s, { load, ...o }); assert.equal(r.svg, s); assert.equal(r.drawn.length, 0); return r.left[0].why; };
  assert.match(await why(`<text font-family="Arial">A</text>`), /Arial isn't on Google Fonts, and the kit has no font file of it/);
  assert.match(await why(`<text font-family="sans-serif">A</text>`), /no typeface by name/);
  assert.match(await why(`<text>A</text>`), /names no typeface/);
  for (const bad of ["Brand:wght@1&text=x", "../x", "Brand%0a", "Bränd", "a".repeat(80)]) assert.match(await why(`<text font-family="${bad.replace(/&/g, "&amp;")}">A</text>`), /can't be a family/);
  assert.match(await why(`<text font-family="Brand">B</text>`), /Brand has no “B”/);
  assert.match(await why(`<text font-family="Brand"><textPath href="#a">A</textPath></text>`), /a <textpath>/);
  assert.match(await why(`<text font-family="Brand" x="1 2 3">AAA</text>`), /each letter's place/);
  assert.match(await why(`<text font-family="Brand" x="10%">A</text>`), /10% isn't read here/);
  assert.match(await why(`<text font-family="Brand" rotate="20">A</text>`), /rotate isn't read here/);
  assert.match(await why(`<text font-family="Brand">${"A".repeat(401)}</text>`), /more than 400 letters/);
  assert.match(await why(`<text font-family="Brand">A</text>`, { load: async () => { throw new TypeError("fetch failed"); } }), /can't be reached/);
  assert.match(await why(`<text font-family="Brand">A</text>`, { load: async () => { throw Object.assign(new Error("x"), { name: "TimeoutError" }); } }), /didn't answer in 5 seconds/);
  // one that can't be and one that can, in one file
  const two = await drawWords(svg(`<text font-family="Arial">A</text><text font-family="Brand">V</text>`), { load });
  assert.deepEqual([two.drawn.length, two.left.length], [1, 1]);
  assert.match(two.svg, /<text font-family="Arial">A<\/text><g data-words="V"/);
});

test("a font file of the kit comes first, as .ttf or .woff; what a .woff2 or an .otf can't is said", async () => {
  const load = async () => { throw new Error("not there"); }, s = svg(`<text y="100" font-family="House" font-size="100">AV</text>`);
  for (const buf of [tinyFont(), woffOf(tinyFont())]) assert.deepEqual((await drawWords(s, { load, own: async (f, w) => { assert.deepEqual([f, w], ["House", 400]); return { buf, weight: 400 }; } })).drawn[0].box, [0, 30, 100, 100]);
  for (const [sign, said] of [["wOF2", /\.woff2 can't be drawn from/], ["OTTO", /\.otf with PostScript outlines/], ["ttcf", /a collection of fonts/], ["GIF8", /isn't a font file/]]) assert.match((await drawWords(s, { load, own: async () => ({ buf: Buffer.concat([Buffer.from(sign), Buffer.alloc(40)]) }) })).left[0].why, said);
});

test("a kit's font file that isn't read here gives way to the same family on Google Fonts, when it is there", async () => {
  const buf = Buffer.concat([Buffer.from("wOF2"), Buffer.alloc(60)]), one = (family, load) => drawWords(svg(`<text y="100" font-family="${family}" font-size="100">AV</text>`), { load, own: async () => ({ buf, weight: 700 }) });
  const r = await one("Brand", google());
  assert.deepEqual([r.drawn[0]?.words, r.drawn[0]?.weight, r.left.length], ["AV", 400, 0]);
  assert.match((await one("House Own", google())).left[0].why, /\.woff2 can't be drawn from/);
});

test("a broken font file ends in a sentence, wherever it is broken, and holds nothing up", async () => {
  const good = tinyFont(), s = svg(`<text y="100" font-family="House" font-size="100">AVé ffo</text>`);
  assert.equal(readFont(good).em, 1000);
  let seed = 7; const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const t0 = Date.now();
  let left = 0;
  for (let i = 0; i < 1500; i++) {
    let buf = Buffer.from(good);
    if (i % 5 === 0) buf = buf.subarray(0, rnd(buf.length)); else for (let k = 0; k <= i % 4; k++) buf[rnd(buf.length)] = [0, 255, 127, 128, rnd(256)][rnd(5)];
    const r = await drawWords(s, { own: async () => ({ buf }), load: async () => { throw new Error("no"); } });
    if (r.left.length) { left++; assert.equal(r.svg, s); assert.match(r.left[0].why, /damaged|no outlines|isn't a font|can't be read|has no “|too large|isn't read here|Google Fonts|can't be drawn from/); }
  }
  assert.ok(left > 200, `${left} said so`);
  assert.ok(Date.now() - t0 < 20000, `${Date.now() - t0} ms`);
});

test("damaged or odd SVG comes back as it was", async () => {
  const load = google();
  for (const s of ["<text", "<text>", "<text font-family='Brand'>A", "<svg><text font-family='Brand'>A</svg>", "<svg><style><text>x</text></style></svg>", "<svg><!-- <text font-family='Brand'>A</text> --></svg>", `<svg>${"<g>".repeat(5000)}`, `<text ${"a='".repeat(3000)}`, "<svg><text font-family='Brand'></text></svg>"]) {
    const r = await drawWords(s, { load });
    assert.equal(r.svg, s);
    assert.equal(r.drawn.length, 0);
  }
  // what a person wrote in it stays words, never markup
  const r = await drawWords(svg(`<text font-family="Brand" data-x="1" onclick="a&quot;b">A&#60;</text>`), { load });
  assert.ok(r.left[0]?.why.includes("“<”"), JSON.stringify(r.left));
});

test("a file made to hold the server up costs no more than its size", async () => {
  const load = google(), most = 1 << 20, full = (s) => s.repeat(Math.floor((most - 200) / s.length));
  const all = [full("<text>"), full("<style>"), `<style>${full("/*")}</style><text>A</text>`, `<style>${full("@import ")}</style><text>A</text>`, `<style>${full("a")}</style><text>A</text>`, full("<g>") + "<text>A</text>", `<text ${full("a")}>A</text>`, `<text ${full("a ")}>A</text>`, `<text font-family="Brand">${full("<")}</text>`, `<text font-family="Brand">${full("&#")}</text>`, full(`<text font-family="Brand">A</text>`), full("<!--"), `<text font-family="${full(" ")}">A</text>`];
  for (const [i, s] of all.entries()) { const t0 = Date.now(); await drawWords(`<svg>${s}</svg>`, { load }); assert.ok(Date.now() - t0 < 2000, `${i} (${s.slice(0, 24)}): ${Date.now() - t0} ms`); }
  const many = Array.from({ length: 40 }, (_, i) => `<text font-family="Fam ${i}">A</text>`).join(""), r = await drawWords(svg(many), { load });
  assert.ok(load.asked.filter((u) => u.includes("Fam")).length <= 6 * 5, "six families at most, five addresses each");
  assert.match(r.left.at(-1).why, /more than 6 typefaces/);
});

test("a font made to hold the server up is given up on after a set amount of work, and other work goes on between two texts", async () => {
  const u16 = (...v) => Buffer.concat(v.map((x) => { const b = Buffer.alloc(2); b.writeUInt16BE(x & 0xffff); return b; })), u32 = (...v) => Buffer.concat(v.map((x) => { const b = Buffer.alloc(4); b.writeUInt32BE(x >>> 0); return b; }));
  const times = (n, fn) => Buffer.concat(Array.from({ length: n }, (_, i) => fn(i)));
  // each letter is 65 letters, six deep, and the last ones have nothing in them: 65^6 of them
  const parts = (to) => Buffer.concat([u16(-1, 0, 0, 9, 9), times(65, (i) => u16(i < 64 ? 0x23 : 0x03, to, 0, 0))]), nest = [Buffer.alloc(0), ...[2, 3, 4, 5, 6, 7].map(parts), Buffer.alloc(0), Buffer.alloc(0)];
  let at = 0; const loca = [0]; for (const g of nest) loca.push(at += g.length);
  // pairs: 60 lookups of 400 tables each, and the most tables that are read at all; each table names every letter
  const gpos = (lookups, subs) => {
    const list = 44, one = 6 + subs * 2, table = lookups * one + 2 + lookups * 2, pair = Buffer.concat([u16(1, 18, 4, 0, 4000), u16(0, 0, 0, 0), u16(2, 4000), times(4000, (i) => u16(i, i, 0))]);
    return Buffer.concat([u16(1, 0, 10, 30, list + lookups * 2), u16(1), Buffer.from("latn"), u16(8), u16(4, 0), u16(0, 0xffff, 1, 0), u16(1), Buffer.from("kern"), u16(8), u16(0, lookups), times(lookups, (i) => u16(i)), u16(lookups), times(lookups, (i) => u16(2 + lookups * 2 + i * one)),
      times(lookups, (i) => Buffer.concat([u16(2, 0, subs), times(subs, () => u16(table - (2 + lookups * 2 + i * one)))])), pair]);
  };
  // one letter of 60,000 points in 500 bytes
  const heavy = Buffer.concat([u16(1, 0, 0, 9, 9), u16(59999), u16(0), times(235, () => Buffer.from([0x39, 255]))]), dots = Buffer.concat([heavy, Buffer.alloc(heavy.length % 2)]);
  // joined letters: 1,000 tables of 200 for each letter, all but right to the last one
  const gsub = (() => {
    const subs = 390, lookups = 2, one = 6 + subs * 2, table = lookups * one + 2 + lookups * 2, ligs = Buffer.concat([u16(200), times(200, (i) => u16(402 + i * 18)), times(200, () => u16(7, 8, 1, 1, 1, 1, 1, 1, 9))]);
    const sub = Buffer.concat([u16(1, 8, 1, 14), u16(1, 1, 1), ligs]);
    return Buffer.concat([u16(1, 0, 10, 30, 44 + lookups * 2), u16(1), Buffer.from("latn"), u16(8), u16(4, 0), u16(0, 0xffff, 1, 0), u16(1), Buffer.from("liga"), u16(8), u16(0, lookups), times(lookups, (i) => u16(i)), u16(lookups), times(lookups, (i) => u16(2 + lookups * 2 + i * one)),
      times(lookups, (i) => Buffer.concat([u16(4, 0, subs), times(subs, () => u16(table - (2 + lookups * 2 + i * one)))])), sub]);
  })();
  // the same table of 32,767 stretches named forty times, none with the letter in it
  const seg = 32767, cmap = Buffer.concat([u16(0, 40), times(40, () => Buffer.concat([u16(3, 1), u32(324)])), u16(4, 0, 0, seg * 2, 0, 0, 0), times(seg, () => u16(1)), u16(0), times(seg * 3, () => u16(1))]);
  const words = `<text font-family="House" font-size="100">AVoffé</text>`.repeat(59) + `<text font-family="House" font-size="9">${"A".repeat(40)}</text>`, said = {};
  for (const [name, swap] of Object.entries({ nested: { glyf: Buffer.concat(nest), loca: u32(...loca) }, manyPairs: { GPOS: gpos(60, 60) }, somePairs: { GPOS: gpos(2, 400) }, letters: { cmap }, points: { glyf: dots, loca: u32(0, 0, ...Array(8).fill(dots.length)) }, joined: { GSUB: gsub } })) {
    const buf = tinyFont({ kern: !swap.GPOS, swap });
    assert.ok(buf.length < 2 << 20);
    let last = performance.now(), most = 0;
    const beat = setInterval(() => { most = Math.max(most, performance.now() - last); last = performance.now(); }, 5), t0 = performance.now(), job = {};
    let r;
    for (let i = 0; i < 20; i++) r = await drawWords(svg(words), { own: async () => ({ buf }), load: async () => { throw new Error("no"); }, job });
    clearInterval(beat);
    said[name] = r.left[0]?.why || "drawn"; if (process.env.SAY) console.log(name, Math.round(performance.now() - t0), "ms,", Math.round(most), "at a stretch,", said[name]);
    assert.ok(performance.now() - t0 < 5000 && most < 700, `${name}: ${Math.round(performance.now() - t0)} ms, ${Math.round(most)} ms at a stretch`);
  }
  assert.match(said.nested, /too much work/);
  // one small .woff that unpacks to megabytes, under a hundred names in one call: unpacked once, and ten such fill a call
  const fat = (n) => woffOf(tinyFont({ swap: { name: Buffer.alloc((8 << 20) - 4000, n) } })), pack = fat(0), names = (n, of) => Array.from({ length: n }, (_, i) => svg(Array.from({ length: 6 }, (_, k) => `<text font-family="House ${of}${i}x${k}">A</text>`).join("")));
  assert.ok(pack.length < 20000, String(pack.length));
  const before = process.memoryUsage().arrayBuffers, one = {}, many = {};
  let ok = 0;
  for (const f of names(17, "a")) ok += (await drawWords(f, { own: async () => ({ buf: Buffer.from(pack) }), job: one })).drawn.length;
  assert.equal(ok, 102); assert.equal(one.files.size, 1);
  for (const [i, f] of names(17, "b").entries()) await drawWords(f, { own: async (fam) => ({ buf: fat(1 + i * 6 + Number(fam.slice(-1))) }), job: many });
  assert.ok(many.files.size <= 10, `${many.files.size} kept`);
  const plain = {};
  for (const [i, f] of names(12, "c").entries()) await drawWords(f, { own: async (fam) => ({ buf: tinyFont({ swap: { name: Buffer.alloc((2 << 20) - 4000, 1 + i * 6 + Number(fam.slice(-1))) } }) }), job: plain });
  assert.ok(plain.files.size <= 40, `${plain.files.size} .ttf kept`);
  assert.ok(process.memoryUsage().arrayBuffers - before < 400 << 20);
  // a kit's font is held to what one from Google is, and what comes too late isn't read
  const s = svg(`<text font-family="House">A</text>`), big = Buffer.concat([tinyFont(), Buffer.alloc(2 << 20)]);
  assert.match((await drawWords(s, { own: async () => ({ buf: big }) })).left[0].why, /larger than 2 MB/);
  let asked = 0;
  assert.match((await drawWords(s, { until: Date.now() - 1, own: async () => { asked++; return { buf: tinyFont() }; } })).left[0].why, /took too long/);
  assert.equal(asked, 0);
});

test("a family several people want at once is fetched once, and one that can't be drawn from isn't fetched again at once", async () => {
  const s = svg(`<text font-family="Fast One">A</text>`), load = google(tinyFont(), { has: ["Fast One"] });
  const got = await Promise.all(["ada", "bo", "cy", "di"].map((who) => drawWords(s, { who, load })));
  assert.ok(got.every((r) => r.drawn.length === 1));
  assert.equal(load.asked.filter((u) => u.includes("gstatic")).length, 1);
  const bad = google(Buffer.from("OTTO and nothing that is read here"), { has: ["Post One"] }), p = svg(`<text font-family="Post One">A</text>`);
  const why = async () => (await drawWords(p, { load: bad })).left[0].why, one = await why(), n = bad.asked.length;
  assert.match(one, /PostScript outlines/);
  assert.equal(await why(), one);
  assert.equal(bad.asked.length, n);
});

test("one font at a time for one person, others not held up by it", async () => {
  let now = 0, most = 0; const free = [];
  const slow = async (url) => { if (url.includes("gstatic")) return tinyFont(); now++; most = Math.max(most, now); await new Promise((r) => free.push(r)); now--; return google(tinyFont(), { has: ["Fa", "Fb", "Fc"] })(url); };
  const ask = (who, f) => drawWords(svg(`<text font-family="${f}">A</text>`), { who, load: slow });
  const all = [ask("ada", "Fa"), ask("ada", "Fb"), ask("bo", "Fc")];
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(now, 2, "ada's first and bo's");
  const go = setInterval(() => free.splice(0).forEach((f) => f()), 5);
  const got = await Promise.all(all); clearInterval(go);
  assert.equal(most, 2);
  assert.ok(got.every((r) => r.drawn.length === 1), JSON.stringify(got.map((r) => r.left)));
});

test("an agent's logo goes into a kit and a design with its name drawn, and the answer says where its ink lies or why not", async (t) => {
  const S = await startServer({ watch: false, browser: null }), P = people(S), A = P.agent(), { me } = P, load = google(tinyFont(), { has: ["Tiny Sans"] }), own = globalThis.fetch;
  // (only Google's two addresses are answered here; the tools' own calls go to the server as ever)
  globalThis.fetch = async (url, o) => {
    if (!/^https:\/\/fonts\./.test(String(url))) return own(url, o);
    assert.equal(o.redirect, "error"); assert.ok(o.signal);
    try { return new Response(await load(String(url))); } catch (e) { return new Response("no", { status: e.status || 500 }); }
  };
  t.after(async () => { globalThis.fetch = own; await S.stop(); });
  const k = await me.make("design-system"), name = (family, fill) => svg(`<text x="10" y="100" font-family="${family}" font-size="100" fill="${fill}">AV</text>`);
  const said = await A.run("write_design_system", { id: k, files: { "tokens.json": JSON.stringify({ type: { fonts: [{ family: "House", file: "fonts/House.ttf", weight: "700" }] } }), "fonts/House.ttf": { base64: tinyFont().toString("base64") }, "project/assets/Logo/house.svg": name("House", "red"), "assets/Logo/a.svg": name("Tiny Sans", "red"), "assets/Logo/b.svg": name("Tiny Sans", "blue"), "assets/Logo/c.svg": name("Arial", "red") } });
  assert.match(said, /Drawn as outlines[^\n]*house\.svg: “AV” in House 700 \(it has no 400\), ink from x 10 to 110 and y 30 to 100; assets\/Logo\/a\.svg, assets\/Logo\/b\.svg: “AV” in Tiny Sans 400/);
  assert.match(said, /c\.svg: “AV” stays text, for Arial isn't on Google Fonts[^\n]*shows? in another letter/);
  const file = async (p) => String(await A.run("get_design_system", { id: k, path: p }));
  assert.match(await file("assets/Logo/b.svg"), /<g fill="blue" data-words="AV" data-font="Tiny Sans"[^>]*><title>AV<\/title><path d="M10 100L/);
  assert.match(await file("assets/Logo/c.svg"), /<text [^>]*>AV<\/text>/);
  const d = await me.make("design");
  assert.match(await A.run("write_file", { id: d, path: "assets/logo.svg", content: name("Tiny Sans", "red") }), /"words": ?\[\s*"Drawn as outlines/);
  assert.match(String(await A.run("read_file", { id: d, path: "assets/logo.svg" })), /<title>AV<\/title>/);
  // a picture without words is stored as it was, and nothing is asked of anybody
  const n = load.asked.length;
  assert.doesNotMatch(await A.run("write_file", { id: d, path: "assets/dot.svg", content: svg("<circle r='4'/>") }), /words/);
  assert.equal(load.asked.length, n);
});
