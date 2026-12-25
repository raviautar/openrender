// A deck's background is the deck's own (deck.json), set over what theme.css says. An agent that gives the theme its
// colours writes --slide-bg there with the others: the deck takes it, or the colour would never show.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { themeWith, cssPieces } from "../mcp/theme-css.mjs";

let server, T;
before(async () => {
  server = await startServer({ watch: false, browser: null });
  const call = async (method, p, body, { raw, type } = {}) => {
    const res = await fetch(server.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
    if (!res.ok) { const data = await res.json().catch(() => ({})); throw Object.assign(new ToolError(data.error || String(res.status)), { status: res.status, data }); }
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
  };
  T = makeTools({ client: { call }, link: (p) => p, agent: () => "Agent" });
});
after(() => server.stop());

const deck = async () => JSON.parse(await T.call("create_artifact", { type: "slides", title: "Talk" })).id;
const ground = async (id) => JSON.parse(await T.call("get_deck", { id })).background;

test("--slide-bg written into a deck's theme is the deck's background, and the answer says so", async () => {
  const id = await deck();
  assert.equal(await ground(id), "#ffffff");
  const r = JSON.parse(await T.call("edit_file", { id, path: "project/theme.css", edits: [{ find: ":root {", replace: ":root {\n  --slide-bg: #ffc82e;" }] }));
  assert.equal(r.background, "#ffc82e");
  assert.equal(await ground(id), "#ffc82e");
  // a colour of the theme's own, by its name
  await T.call("edit_file", { id, path: "project/theme.css", edits: [{ find: "--slide-bg: #ffc82e;", replace: "--night: #10243a; --slide-bg: var(--night);" }] });
  assert.equal(await ground(id), "#10243a");
});

test("a whole theme.css too; one that says nothing new of it leaves what the user picked", async () => {
  const id = await deck();
  const css = await T.call("read_file", { id, path: "project/theme.css" }).then(() => fetch(`${server.url}/a/${id}/files/project/theme.css`)).then((r) => r.text());
  await T.call("write_file", { id, path: "project/theme.css", content: css.replace(":root {", ":root {\n  --slide-bg: #f1f5f0;") });
  assert.equal(await ground(id), "#f1f5f0");
  await T.call("deck_ops", { id, ops: [{ op: "deck.update", background: "#223344" }] });       // as the page's own Background does
  const r = JSON.parse(await T.call("edit_file", { id, path: "project/theme.css", edits: [{ find: "/* The deck's theme", replace: "/* This deck's theme" }] }));
  assert.equal(r.background, undefined);
  assert.equal(await ground(id), "#223344");
});

test("deck.update takes the theme's changes alone and keeps the rest; the first slide on the plain theme says how", async () => {
  const id = await deck(), css = async () => T.call("read_file", { id, path: "project/theme.css" });
  const first = JSON.parse(await T.call("add_slide", { id, layout: "title", text: { title: "Talk" } }));
  assert.match(first.next, /plain theme.*deck_ops deck\.update \{theme_css: ":root \{ --font: /);
  assert.equal(JSON.parse(await T.call("add_slide", { id, layout: "closing" })).next, undefined, "said once");
  const r = JSON.parse(await T.call("deck_ops", { id, ops: [{ op: "deck.update", theme_css: '@import url("https://fonts.googleapis.com/css2?family=Oswald:wght@400;700&display=swap");\n:root { --font: "Oswald", sans-serif; --ink: #14323d; --slide-bg: #f4f1ea; --rope: 6px }\n.t-eyebrow2 { color: red }' }] }));
  assert.deepEqual([r.theme, r.background], ["written, the rest of the theme kept", "#f4f1ea"]);
  const now = await css();
  assert.match(now, /--font: "Oswald", sans-serif;/); assert.match(now, /--ink: #14323d;/); assert.match(now, /--rope: 6px;/); assert.match(now, /--ink-2: #4a5470;/);
  assert.equal((now.match(/--ink:/g) || []).length, 1, "in place, not a second time");
  assert.match(now, /\.t-h1 \{ font-size: 96px/); assert.match(now, /\.t-eyebrow2 \{ color: red \}\s*$/);
  assert.ok(now.indexOf("family=Oswald:wght@400;700&display=swap") < now.indexOf(":root"), "an import comes before the rules");
  assert.doesNotMatch(now, /family=Public\+Sans/, "the font that was there isn't loaded when nothing uses it");
  // beside other ops, in one batch; a background given is the one that counts
  const both = JSON.parse(await T.call("deck_ops", { id, ops: [{ op: "slide.update", slide: "1", notes: "Hello." }, { op: "deck.update", background: "#101010", theme_css: ":root{--ink-2:#667;--slide-bg:#eeeeee}" }] }));
  assert.deepEqual([both.done, both.background, await ground(id)], [2, "#101010", "#101010"]);
  await assert.rejects(T.call("deck_ops", { id, ops: [{ op: "deck.update", theme_css: "#fff" }] }), /theme_css is CSS, like/);
  await assert.rejects(T.call("deck_ops", { id, ops: [{ op: "deck.update", theme_css: ":root{--ink:#abc}" }, { op: "slide.remove", slide: "9" }] }));
  assert.match(await css(), /--ink: #14323d;/, "a refused batch leaves the theme as it was");
  // changed again in the same chat, and in a new one that hasn't read it: only its own variables move
  await T.call("set_deck", { id, theme_css: ":root{--accent:#d9480f}" });
  assert.match(await css(), /--accent: #d9480f;/); assert.match(await css(), /--ink: #14323d;/);
  // a whole theme is still written whole
  const whole = ":root{--ink:#000}\nbody.slide{padding:0}\n.t-h1{font-size:90px}.t-h2{font-size:60px}.t-body{font-size:30px}";
  assert.equal(JSON.parse(await T.call("set_deck", { id, theme_css: whole })).theme, "written");
  assert.ok((await css()).startsWith(whole));
  // a deck that has its look says nothing
  const own = await deck();
  await T.call("set_deck", { id: own, theme_css: ":root{--ink:#222}" });
  assert.equal(JSON.parse(await T.call("add_slide", { id: own, layout: "title" })).next, undefined);
});

test("what an agent gives for the dark or for print stays in its @media: the deck doesn't turn black", async () => {
  const dark = "@media (prefers-color-scheme: dark) { :root { --slide-bg: #000000; --ink: #eeeeee; } }";
  for (const how of [(id, theme_css) => T.call("set_deck", { id, theme_css }), (id, theme_css) => T.call("deck_ops", { id, ops: [{ op: "deck.update", theme_css }] })]) {
    const id = await deck(), r = JSON.parse(await how(id, `:root { --ink: #1b2a41; }\n${dark}`)), css = await T.call("read_file", { id, path: "project/theme.css" });
    assert.equal(r.background, undefined); assert.equal(await ground(id), "#ffffff");
    assert.match(/:root \{[^}]*\}/.exec(css)[0], /--ink: #1b2a41;/);
    assert.ok(css.includes(dark), "the dark part whole, where it only counts in the dark");
  }
});

test("a theme's variables in their place: a picture's address with a semicolon, a comment, no ; at the end, a rule of the theme's own", () => {
  const cur = '/* The theme; {its} colours */\n@import url("https://a.example/f.css?w=4;7");\n:root {\n  --ink: #111; /* the ; words */\n  --paper: url(data:image/png;base64,AAAA);\n  --last: 1px\n}\n@media print { :root { --ink: #000; } }\n.t-h1 { color: var(--ink); }\n';
  const now = themeWith(cur, ':root { --paper: url(data:image/svg+xml;base64,BB/*=); --ink: #222; --new: "a;b}"; font-size: 12px }\n[data-theme="dark"], :root { --x: 1 }');
  assert.equal(now, '/* The theme; {its} colours */\n@import url("https://a.example/f.css?w=4;7");\n:root {\n  --ink: #222; /* the ; words */\n  --paper: url(data:image/svg+xml;base64,BB/*=);\n  --last: 1px;\n  --new: "a;b}";\n}\n@media print { :root { --ink: #000; } }\n.t-h1 { color: var(--ink); }\n\n:root { font-size: 12px }\n[data-theme="dark"], :root { --x: 1 }\n');
  assert.equal(cssPieces(now).join(""), now);
  // no :root of its own there yet, only one for print: it gets one, after what must come first
  assert.equal(themeWith('@import "a.css";\n@media print { :root { --ink: #000; } }\n', ":root{--ink:#333}"), '@import "a.css";\n:root {\n  --ink: #333;\n}\n@media print { :root { --ink: #000; } }\n');
  assert.match(themeWith("", ":root{--ink:#333}"), /^:root \{\n {2}--ink: #333;\n\}\n$/);
  assert.equal(themeWith(":root { --ink: #111; ", ":root{--ink:#333}"), ":root { --ink: #333; }", "one that was never closed: a browser closes it at the end");
});

test("a variable goes where it counts: the last :root that sets it, or one after a rule for more than :root", () => {
  assert.equal(themeWith(":root { --ink: #111; --gap: 1px }\n.a { color: red }\n:root { --ink: #222; }\n", ":root { --ink: #c00; --gap: 2px; --new: 1 }"), ":root { --ink: #111; --gap: 2px;\n  --new: 1;\n}\n.a { color: red }\n:root { --ink: #c00; }\n");
  assert.equal(themeWith(":root, .light { --ink: #111; }\n.dark { --ink: #eee; }\n", ":root{--ink:#c00}"), ":root, .light { --ink: #111; }\n:root {\n  --ink: #c00;\n}\n.dark { --ink: #eee; }\n");
  assert.equal(themeWith(".dark { --ink: #eee; }\n", ":root{--ink:#c00}"), ":root {\n  --ink: #c00;\n}\n.dark { --ink: #eee; }\n");
});

test("the deck's background is the one of the :root that counts", async () => {
  const id = await deck(), css = await T.call("read_file", { id, path: "project/theme.css" });
  await T.call("write_file", { id, path: "project/theme.css", content: `${css.replace(":root {", ":root {\n  --slide-bg: #dddddd;")}\n:root { --slide-bg: #eeeeee; }\n.dark { --slide-bg: #000000; }\n` });
  assert.equal(await ground(id), "#eeeeee");
  const r = JSON.parse(await T.call("deck_ops", { id, ops: [{ op: "deck.update", theme_css: ":root{--slide-bg:#ffc82e}" }] }));
  assert.equal(r.background, "#ffc82e");
  assert.equal(await ground(id), "#ffc82e");
});

// A slide made of a PowerPoint names its fonts itself; theme.css only loads them.
const LOBSTER = '@import url("https://fonts.googleapis.com/css2?family=Lobster&display=swap");', loads = (css, name) => css.includes(`family=${name}`);
test("a font a slide, or another file of the deck, names stays loaded when an agent changes the theme", async () => {
  const id = await deck(), read = () => T.call("read_file", { id, path: "project/theme.css" }), give = (theme_css) => T.call("deck_ops", { id, ops: [{ op: "deck.update", theme_css }] });
  const slide = JSON.parse(await T.call("add_slide", { id, html: `<h2 class="t-h2" style="font-family: 'Lobster', cursive">Fresh every day</h2>` })).added;
  const css = await read();
  await T.call("write_file", { id, path: "project/theme.css", content: `${LOBSTER}\n${css}` });
  await give(":root { --accent: #c2410c }");
  assert.ok(loads(await read(), "Lobster"), "a colour alone");
  await give(':root { --font: "Lobster", cursive }');
  await give(":root { --font: Arial, sans-serif }");
  assert.ok(loads(await read(), "Lobster"), "the variable that named it too, as the slide still does");
  assert.ok(!loads(await read(), "Public+Sans"), "the one nothing names goes with the variable that named it");
  // named by nothing the theme's variables said: whatever it is for, it stays
  await T.call("write_slide", { id, slide, html: `<h2 class="t-h2">Fresh every day</h2>` }).catch(() => T.call("deck_ops", { id, ops: [{ op: "slide.html", slide, html: `<h2 class="t-h2">Fresh every day</h2>` }] }));
  await give(":root { --accent: #1b7f5c }");
  assert.ok(loads(await read(), "Lobster"));
  // named in a stylesheet of the deck's own
  await give(':root { --font: "Lobster", cursive }');
  await T.call("write_file", { id, path: "project/extra.css", content: '.hand { font-family: "Lobster" }' });
  await give(":root { --font: Georgia, serif }");
  assert.ok(loads(await read(), "Lobster"), "named in another file");
});

test("a font file goes only when what is given takes away the variable that named it and nothing else names it", () => {
  const cur = `${LOBSTER}\n:root { --font: "Lobster", cursive; --ink: #111; }\n`, given = ":root { --font: Arial }";
  assert.ok(loads(themeWith(cur, given), "Lobster"), "not known what the slides name");
  assert.ok(!loads(themeWith(cur, given, "<p>Hello</p>"), "Lobster"));
  assert.ok(loads(themeWith(cur, given, "<p style=\"font-family:Lobster\">Hello</p>"), "Lobster"));
  assert.ok(loads(themeWith(cur, ":root { --ink: #222 }", ""), "Lobster"));
  assert.ok(loads(themeWith(`${LOBSTER}\n:root { --ink: #111; }\n`, ":root { --ink: #222 }", ""), "Lobster"), "no variable named it");
});
