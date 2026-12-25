// Design systems: the tokens.json grammar (every reason a value drops, aliases, themes, caps), tokens.css as compiled,
// the cards and manifest.json, the README's generated sections, the paths a system may hold, the file writes (all or
// none, the index last, refused paths), uploads (fonts join type.fonts), the frame a preview runs in, versions and
// restore, export, a dashboard's look from a system, a design or deck using one, and comments on a row.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, collectEvents } from "./helpers.mjs";
import { unzip } from "../lib/zip.mjs";
import {
  parseTokens, compileCss, checkColor, toRgb, contrast, contrastBadge, groundsOf, checkPath, parseMarker, componentsOf,
  assetsOf, sectionsOf, authorPart, rescueLines, withGenerated, tokensCard, componentCard, propsOf, manifestOf, lookFromSystem, colorIn,
} from "../viewer/ds-compile.js";
import { fontKind, fontFromName } from "../lib/ds.mjs";

const reasons = (m, family, name) => m.drops.filter((d) => d.family === family && (name == null || d.name === name)).map((d) => d.reason);

// ---------- the grammar

test("colours: hex, functions, aliases and the reasons a value drops", () => {
  const m = parseTokens({
    color: {
      themes: [{ id: "Light", name: "Light" }, { id: "dark", name: "Dark" }],
      tokens: [
        { name: "brand", value: { light: "#1F5FA8", dark: "#6AA5EA" }, usage: "Primary actions" },
        { name: "--ink", value: { light: "rgb(20 32 46)", dark: "hsl(210 30% 95%)" } },
        { name: "lab", value: "oklch(0.7 0.1 200 / 50%)" },
        { name: "named", value: "rebeccapurple" },
        { name: "viavar", value: "var(--brand)" },
        { name: "mix", value: "color-mix(in srgb, red, blue)" },
        { name: "url", value: "url(x.png)" },
        { name: "words", value: "rgb(1px 2 3)" },
        { name: "bad name!", value: "#000" },
        { name: "brand", value: "#000" },
        { name: "alias", value: "{brand}" },
        { name: "self", value: "{self}" },
        { name: "gone", value: "{nowhere}" },
        { name: "c1", value: "{c2}" }, { name: "c2", value: "{c1}" },
        { name: "later", value: { dark: "#123456" } },
        { name: "strange", value: { sepia: "#123456" } },
        { name: "notext", value: 12 },
      ],
    },
  });
  assert.deepEqual(m.themes.map((t) => t.id), ["light", "dark"]);
  const names = m.colors.map((c) => c.name);
  assert.deepEqual(names, ["brand", "ink", "lab", "alias", "later"]);
  assert.equal(colorIn(m, "ink", "light").css, "rgb(20 32 46)");
  assert.equal(m.colors.find((c) => c.name === "brand").values.light.css, "#1f5fa8", "hex is lowercased");
  assert.match(reasons(m, "color", "named")[0], /named colour/);
  assert.match(reasons(m, "color", "viavar")[0], /var\(\)/);
  assert.match(reasons(m, "color", "mix")[0], /color-mix/);
  assert.match(reasons(m, "color", "url")[0], /url\(\)/);
  assert.match(reasons(m, "color", "words")[0], /plain numbers/);
  assert.match(reasons(m, "color", "bad name!")[0], /letters, digits/);
  assert.match(reasons(m, "color", "brand")[0], /already used/);
  assert.match(reasons(m, "color", "self")[0], /alias of itself/);
  assert.match(reasons(m, "color", "gone")[0], /isn't there/);
  assert.match(reasons(m, "color", "c1")[0], /cycle/);
  assert.match(reasons(m, "color", "c2")[0], /cycle/);
  assert.match(reasons(m, "color", "strange")[0], /no theme "sepia"/);
  assert.match(reasons(m, "color", "notext")[0], /a value is a colour/);
  // an alias follows each theme; a value only in a later theme is borrowed for the first
  assert.equal(colorIn(m, "alias", "dark").css, "#6aa5ea");
  assert.equal(m.colors.find((c) => c.name === "later").borrowed, "dark");
  assert.equal(colorIn(m, "later", "light").css, "#123456");
  // every drop names its family and a reason; nothing silent
  for (const d of m.drops) { assert.ok(d.family); assert.ok(d.reason); }
});

test("an alias chain over 16 deep drops; 16 is fine", () => {
  const tokens = [{ name: "c0", value: "#000000" }];
  for (let i = 1; i <= 18; i++) tokens.push({ name: `c${i}`, value: `{c${i - 1}}` });
  const m = parseTokens({ color: { tokens } });
  assert.ok(m.colors.some((c) => c.name === "c16"));
  assert.ok(!m.colors.some((c) => c.name === "c17"));
  assert.match(reasons(m, "color", "c17")[0], /over 16 deep/);
});

test("type: families, fonts, styles and their reasons", () => {
  const m = parseTokens({
    type: {
      families: { Serif: '"Source Serif 4", Georgia, serif', bad: "x; y", fn: "var(--x)", q: '"open' },
      fonts: [
        { family: "Source Serif 4", file: "SourceSerif4.woff2", weight: "200 900", style: "normal", features: '"dlig" 0, "pnum" 1', unicodeRange: "U+0-A3, U+E140-10FFFF" },
        { family: '"Quoted"', file: "q.woff2" },
        { family: "Ok", file: "../up.woff2" },
        { family: "Ok2", file: "fonts/ok2.ttf", weight: "heavy", style: "slanted", features: "dlig", unicodeRange: "all" },
      ],
      groups: [{
        name: "Display", family: "serif", styles: [
          { name: "title", fontSize: 40, lineHeight: 1.1, fontWeight: "bold", letterSpacing: "-0.01em", opticalSize: 40 },
          { name: "huge", fontSize: "massive" },
          { name: "odd", fontSize: "14px", lineHeight: "tall", fontWeight: 2000, letterSpacing: "wide", fontStyle: "oblique", opticalSize: "big", family: "Nowhere(" },
          { name: "title", fontSize: 12 },
          { name: "own", fontSize: "1rem", family: "Georgia, serif", sample: "x".repeat(300) },
        ],
      }, { name: "Text", styles: [{ name: "body", fontSize: "15px", lineHeight: "22px", fontWeight: "normal" }] }],
      extra: 1,
    },
  });
  assert.deepEqual(Object.keys(m.type.families), ["serif"]);
  assert.match(reasons(m, "type", "bad")[0], /no ; \{ \}/);
  assert.match(reasons(m, "type", "fn")[0], /no ; \{ \}/);
  assert.match(reasons(m, "type", "q")[0], /quotes/);
  assert.equal(m.type.fonts.length, 2);
  assert.equal(m.type.fonts[0].file, "fonts/SourceSerif4.woff2", "a bare name means fonts/<file>");
  assert.match(reasons(m, "type", '"Quoted"')[0], /bare name/);
  assert.match(reasons(m, "type", "Ok")[0], /a path in the system/);
  const ok2 = reasons(m, "type", "Ok2").join(" | ");
  for (const r of [/weight/, /style is normal/, /features/, /unicodeRange/]) assert.match(ok2, r);
  const styles = m.type.groups.flatMap((g) => g.styles.map((s) => s.name));
  assert.deepEqual(styles, ["title", "odd", "own", "body"]);
  assert.match(reasons(m, "type", "huge")[0], /the style drops/);
  assert.match(reasons(m, "type", "title")[0], /already there/);
  const odd = reasons(m, "type", "odd").join(" | ");
  for (const r of [/lineHeight/, /fontWeight/, /letterSpacing/, /fontStyle/, /opticalSize/, /family/]) assert.match(odd, r);
  const title = m.type.groups[0].styles[0];
  assert.equal(title.fontWeight, "700");
  assert.equal(title.familyCss, "var(--font-serif)");
  assert.equal(m.type.groups[0].styles.find((s) => s.name === "own").sample.length, 200, "samples clamp at 200");
  assert.equal(m.type.groups[1].styles[0].fontWeight, "400");
  assert.ok(m.notes.some((n) => /type\.extra/.test(n)));
});

test("a style's capitals are compiled, and a key a style has no use for is said", () => {
  const m = parseTokens({ type: { fonts: [], groups: [{ name: "Labels", family: "Arial, sans-serif", styles: [{ name: "eyebrow", fontSize: "11px", lineHeight: "16px", fontWeight: 600, textTransform: "uppercase", colour: "red" }, { name: "odd", fontSize: "11px", lineHeight: "16px", fontWeight: 600, textTransform: "shout" }] }] } });
  assert.match(compileCss(m), /text-transform: uppercase/);
  assert.ok(reasons(m, "type", "eyebrow").some((r) => /colour isn't used/.test(r)));
  assert.ok(reasons(m, "type", "odd").some((r) => /textTransform is uppercase/.test(r)));
});

test("spacing, radius, shadows, other families; maps and unknown keys", () => {
  const m = parseTokens({
    name: "X", version: "1",
    color: { themes: [{ id: "light" }, { id: "dark" }], tokens: [{ name: "a", value: "#fff" }] },
    spacing: { tokens: [{ name: "space-1", value: 4 }, { name: "space-1.5", value: "0.375rem" }, { name: "wide", value: "lots" }, { name: "a", value: 2 }] },
    radius: { "radius-sm": { $value: "4px" } },
    shadow: { tokens: [{ name: "s1", value: { light: "0 1px 2px rgba(0,0,0,.12)", dark: "inset 0 0 0 1px #ffffff1a" } }, { name: "s2", value: "0 1px 2px var(--x)" }, { name: "s3", value: "0 1px banana" }] },
    zIndex: { tokens: [{ name: "z-modal", value: 100 }, { name: "z-bad", value: "url(x)" }, { name: "z-odd", value: "a;b" }] },
    motion: { fast: "100ms" },
  });
  assert.deepEqual(m.spacing.map((s) => [s.name, s.css]), [["space-1", "4px"], ["space-1.5", "0.375rem"]]);
  assert.match(reasons(m, "spacing", "wide")[0], /not a length/);
  assert.match(reasons(m, "spacing", "a")[0], /already used/, "one namespace across families");
  assert.match(reasons(m, "radius")[0], /name-to-value map/);
  assert.deepEqual(m.shadow.tokens.map((s) => s.name), ["s1"]);
  assert.match(reasons(m, "shadow", "s2")[0], /var\(\)/);
  assert.match(reasons(m, "shadow", "s3")[0], /banana/);
  assert.equal(m.others[0].title, "Z index");
  assert.deepEqual(m.others[0].tokens.map((t) => t.name), ["z-modal"]);
  assert.match(reasons(m, "zIndex", "z-bad")[0], /url\(\)/);
  assert.match(reasons(m, "zIndex", "z-odd")[0], /plain CSS/);
  assert.ok(m.notes.some((n) => /motion/.test(n)));
  assert.ok(!m.notes.some((n) => /name|version/.test(n)), "name and version are kept silently");
});

test("caps: past them entries stay in the file, listed, not compiled", () => {
  const themes = Array.from({ length: 10 }, (_, i) => ({ id: `t${i}` }));
  const m = parseTokens({ color: { themes, tokens: [] }, spacing: { tokens: Array.from({ length: 62 }, (_, i) => ({ name: `s${i}`, value: i })) } });
  assert.equal(m.themes.length, 8);
  assert.equal(m.spacing.length, 60);
  assert.equal(m.drops.filter((d) => d.kept).length, 4);
  const bad = parseTokens("{ not json");
  assert.match(bad.error, /not JSON/);
  assert.equal(bad.drops[0].family, "tokens.json");
});

// ---------- values a browser takes

test("a colour comes out in a form a browser reads, or drops with why", () => {
  for (const [v, css] of [
    ["oklch(0.7, 0.1, 200)", "oklch(0.7 0.1 200)"], ["lab(50, 20, 30)", "lab(50 20 30)"], ["hsl(210, 50, 40)", "hsl(210 50% 40%)"], ["rgb(20%, 30, 40)", "rgb(20% 30 40)"],
    ["rgb(31 95 168 0.5)", "rgb(31 95 168 / 0.5)"], ["color(srgb, 1, 0, 0)", "color(srgb 1 0 0)"],
    // these are right as they are
    ["rgba(0,0,0,.2)", "rgba(0,0,0,.2)"], ["hsl(210, 50%, 40%)", "hsl(210, 50%, 40%)"], ["rgb(31 95 168/50%)", "rgb(31 95 168/50%)"], ["oklch(0.7 0.1 0.5turn)", "oklch(0.7 0.1 0.5turn)"],
  ]) {
    assert.equal(checkColor(v).css, css);
    assert.deepEqual(toRgb(css), toRgb(v), `${v} is the same colour as before`);
  }
  assert.match(checkColor("rgb(10deg 20 30)").reason, /10deg is an angle/);
  assert.match(checkColor("oklch(0.7 0.1 20%)").reason, /a hue is a number or an angle/);
});

test("a font's name that needs quotes gets them; a style's weight is one number; sizes aren't below zero", () => {
  const m = parseTokens({
    type: {
      families: { sans: "Source Sans 3, sans-serif", own: "Inter,sans-serif", end: "Inter, serif,", half: "\"A\" B, serif" },
      groups: [{ name: "Text", family: "sans", styles: [{ name: "body", fontSize: 15, fontWeight: "300 800", lineHeight: "-4px" }, { name: "neg", fontSize: -4 }] }],
    },
    radius: { tokens: [{ name: "r", value: -2 }] }, spacing: { tokens: [{ name: "pull", value: -2 }] },
  });
  assert.deepEqual({ ...m.type.families }, { sans: "\"Source Sans 3\", sans-serif", own: "Inter,sans-serif", end: "Inter, serif" });
  assert.match(reasons(m, "type", "half")[0], /in quotes as a whole/);
  assert.match(compileCss(m), /--font-sans: "Source Sans 3", sans-serif;/);
  assert.match(reasons(m, "type", "body").join(" | "), /lineHeight: less than zero.*fontWeight: a style's weight is one number/);
  assert.match(compileCss(m), /\.body \{ font-family: var\(--font-sans\); font-size: 15px; \}/);
  assert.match(reasons(m, "type", "neg")[0], /less than zero/);
  assert.match(reasons(m, "radius", "r")[0], /less than zero/);
  assert.deepEqual(m.spacing.map((t) => t.css), ["-2px"], "a space may pull");
});

test("a shadow a browser draws, or why not", () => {
  const of = (value) => { const m = parseTokens({ shadow: { tokens: [{ name: "s", value }] } }); return m.shadow.tokens[0]?.values.light ?? reasons(m, "shadow", "s")[0]; };
  for (const same of ["none", "0 1px 2px rgba(0,0,0,.12)", "inset 0 0 0 1px #ffffff1a", "0px 1px 2px 0px rgba(16, 24, 40, 0.05), 0 4px 8px rgb(0 0 0 / 10%)"]) assert.equal(of(same), same);
  assert.equal(of("0 4 12 rgba(0,0,0,.2)"), "0 4px 12px rgba(0,0,0,.2)");
  assert.equal(of("0 1px 2px oklch(0.7, 0.1, 200),"), "0 1px 2px oklch(0.7 0.1 200)");
  for (const bad of ["inset", "4px", "0 1px 2px 3px 4px #000", "0 1px #000 2px"]) assert.match(of(bad), /two to four lengths/, bad);
  assert.match(of("none none"), /not part of a shadow/);
  assert.match(of("0 1px -2px #000"), /blur/);
  assert.match(of("0 10% 2px #000"), /not %/);
});

// ---------- tokens.css

test("tokens.css as compiled: first theme on :root, later themes override and re-declare aliases, scales, styles, faces", () => {
  const m = parseTokens({
    color: { themes: [{ id: "light" }, { id: "dark" }], tokens: [
      { name: "brand", value: { light: "#1f5fa8", dark: "#6aa5ea" } },
      { name: "ink", value: "#14202e" },
      { name: "accent", value: "{brand}" },
      { name: "space.5", value: "#000" },
    ] },
    type: { families: { sans: '"Source Sans 3", sans-serif' }, fonts: [{ family: "Source Sans 3", file: "SourceSans3.woff2", weight: "200 900" }, { family: "Mono", file: "fonts/m.ttf" }],
      groups: [{ name: "Text", family: "sans", styles: [{ name: "body", fontSize: 15, lineHeight: 1.5, fontWeight: 400 }, { name: "2xl", fontSize: 32, opticalSize: 32 }] }] },
    spacing: { tokens: [{ name: "space-1.5", value: 6 }] }, radius: { tokens: [{ name: "radius-md", value: "8px" }] },
    shadow: { tokens: [{ name: "shadow-1", value: { light: "0 1px 2px #0000001f", dark: "0 1px 2px #00000080" } }] },
    opacity: { tokens: [{ name: "muted", value: 0.6 }] },
  });
  const css = compileCss(m, { title: "Harbor" });
  assert.match(css, /^\/\* Harbor, generated from tokens\.json \*\//);
  assert.match(css, /:root, \[data-theme="light"\] \{\n  --brand: #1f5fa8;\n  --ink: #14202e;\n  --accent: var\(--brand\);\n  --space\\\.5: #000;\n  --shadow-1: 0 1px 2px #0000001f;\n\}/);
  const dark = /\[data-theme="dark"\] \{([^}]*)\}/.exec(css)[1];
  assert.match(dark, /--brand: #6aa5ea;/);
  assert.match(dark, /--accent: var\(--brand\);/, "aliases re-declared");
  assert.doesNotMatch(dark, /--ink/, "a colour the theme doesn't set inherits");
  assert.match(dark, /--shadow-1: 0 1px 2px #00000080;/);
  assert.match(css, /:root \{\n  --space-1\\\.5: 6px;\n  --radius-md: 8px;\n  --muted: 0\.6;\n  --font-sans: "Source Sans 3", sans-serif;\n\}/);
  assert.match(css, /\.body \{ font-family: var\(--font-sans\); font-size: 15px; line-height: 1\.5; font-weight: 400; \}/);
  assert.match(css, /\.\\32 xl \{ font-family: var\(--font-sans\); font-size: 32px; font-variation-settings: 'opsz' 32; \}/);
  assert.match(css, /@font-face \{ font-family: "Source Sans 3"; src: url\("fonts\/SourceSans3\.woff2"\) format\("woff2"\); font-weight: 200 900; font-display: swap; \}/);
  assert.match(css, /url\("fonts\/m\.ttf"\) format\("truetype"\)/);
  assert.match(compileCss(m, { fontBase: "../../" }), /url\("\.\.\/\.\.\/fonts\/SourceSans3\.woff2"\)/);
});

// ---------- colour maths and contrast

test("colours read in every form, WCAG contrast, the grounds a usage names", () => {
  assert.deepEqual(toRgb("#abc"), { r: 170, g: 187, b: 204, a: 1 });
  assert.deepEqual(toRgb("rgb(255 0 0 / 50%)"), { r: 255, g: 0, b: 0, a: 0.5 });
  assert.deepEqual(toRgb("hsl(0 100% 50%)"), { r: 255, g: 0, b: 0, a: 1 });
  assert.deepEqual(toRgb("oklch(0.627955 0.257683 29.2339)"), { r: 255, g: 0, b: 0, a: 1 });
  assert.deepEqual(toRgb("lab(54.29 80.8 69.89)"), { r: 255, g: 0, b: 0, a: 1 });
  assert.equal(checkColor("color(display-p3 1 0 0)").css, "color(display-p3 1 0 0)");
  assert.match(checkColor("color(cmyk 1 0 0)").reason, /colour space/);
  assert.equal(Math.round(contrast(toRgb("#000"), toRgb("#fff")) * 10) / 10, 21);
  const m = parseTokens({ color: { tokens: [
    { name: "ink", value: "#14202e", usage: "Body copy on `surface-100` and `surface-200`." },
    { name: "faint", value: "#c8ccd2", usage: "Hints on surface-100" },
    { name: "surface-100", value: "#f6f8fb" }, { name: "surface-200", value: "#ffffff" },
  ] } });
  assert.deepEqual(groundsOf(m, m.colors[0]), ["surface-100", "surface-200"]);
  const ok = contrastBadge(m, m.colors[0], "light");
  assert.equal(ok.ok, true);
  assert.ok(ok.ratio > 15);
  const bad = contrastBadge(m, m.colors[1], "light");
  assert.equal(bad.ok, false);
  assert.equal(contrastBadge(m, m.colors[2], "light"), null, "no grounds named, no badge");
});

test("contrast: only words a colour is said to carry, never what it is said not to, nor a card on its ground", () => {
  const on = (usage) => { const m = parseTokens({ color: { tokens: [{ name: "x", value: "#A8D5D8", usage }, ...["wall", "lead", "white", "red", "surface.raised"].map((name) => ({ name, value: "#ffffff" }))] } }); return groundsOf(m, m.colors[0]); };
  assert.deepEqual(on("The leak advice's ground, with lead words; short notes on lead. Never words on white"), ["lead"]);
  assert.deepEqual(on("Hover and pressed on red; links and error text on white and on wall"), ["white", "wall"]);
  assert.deepEqual(on("A card, a table or a field standing on wall"), []);
  assert.deepEqual(on("A selected or hovered row on wall"), []);
  assert.deepEqual(on("Words on wall, never on white"), ["wall"]);
  assert.deepEqual(on("Table text on surface.raised"), ["surface.raised"]);
  assert.deepEqual(on("White words read on it; as text on white"), ["white"]);
  assert.deepEqual(on("Second-rank words on wall, red and lead"), ["wall", "red", "lead"]);
});

// ---------- paths, the marker, the parts of a system

test("paths a system refuses", () => {
  for (const p of [".git/config", "a/.env", "node_modules/x.js", "package.json", "x/yarn.lock", "bunfig.toml", "tsconfig.json", "deno.json", "CLAUDE.md", "docs/AGENTS.md",
    "PROGRA~1/x.md", "index.html", "SKILL.md", "artifact-type/x.md", "../up.md", "/abs.md", "a//b.md", "a\\b.md", "components/my-button/preview.html"]) {
    assert.ok(checkPath(p).reason, `${p} is refused`);
  }
  for (const p of ["README.md", "tokens.json", "components/Button/preview.html", "components/lib/react.js", "components/src/x.tsx", "assets/Logos/mark.svg", "fonts/a.woff2", ".image-slots.state.json", "guides/voice.md"]) {
    assert.equal(checkPath(p).path, p);
  }
});

test("the marker, components, the cover, assets and sections from the files", () => {
  assert.deepEqual(parseMarker('<!-- @dsCard group="Actions" height=88 subtitle="Buttons" page -->\n<b>'), { group: "Actions", height: 88, subtitle: "Buttons", page: true });
  assert.equal(parseMarker("<!-- @dsCard height=9 -->").height, 120, "out of 40-4000 is 120");
  assert.equal(parseMarker("<div>"), null);
  const files = {
    "components/bundle.js": '/* @ds-bundle: {"format":4,"namespace":"Harbor","components":[{"name":"Input"},{"name":"Button"}]} */\nwindow.Harbor={};',
    "components/Button/preview.html": '<!-- @dsCard group="Actions" height=88 -->\n<b>', "components/Button/README.md": "# Button\n\nA button starts one action. Use one.",
    "components/Card/README.md": "Cards hold one thing.",
    "components/Cover/preview.html": "<!-- @dsCard height=300 -->\n<svg></svg>",
    "guides/voice.md": "# Voice\n\nPlain.", "a.md": "no heading",
  };
  const { components, cover, namespace } = componentsOf(files);
  assert.deepEqual(components.map((c) => c.name), ["Input", "Button", "Card"]);
  assert.equal(components[1].group, "Actions");
  assert.equal(components[1].summary, "A button starts one action.");
  assert.equal(cover.marker.height, 300);
  assert.equal(namespace, "Harbor");
  assert.equal(componentsOf({ ...files, "components/Cover/README.md": "x" }).cover, null, "a Cover with a README is a component");
  assert.deepEqual(sectionsOf(files).map((s) => [s.path, s.title]), [["a.md", "a"], ["guides/voice.md", "Voice"]]);
  const groups = assetsOf(["assets/Logos/b.svg", "assets/Logos/a.svg", "assets/loose.png", "assets/Icons/README.md"], { groups: ["Icons"], assetGroups: { Logos: { tile: "l", order: ["b.svg"] } } });
  assert.deepEqual(groups.map((g) => [g.name, g.tile, g.files]), [["Icons", "m", []], ["Logos", "l", ["assets/Logos/b.svg", "assets/Logos/a.svg"]], ["Other", "m", ["assets/loose.png"]]]);
  // index.groups orders component groups too: a name there is an asset set only with files or an assetGroups entry
  const mixed = assetsOf(["assets/Logos/a.svg"], { groups: ["Actions", "Logos", "Empty"], assetGroups: { Empty: { tile: "s" } } });
  assert.deepEqual(mixed.map((g) => g.name), ["Logos", "Empty"]);
});

test("a dashboard look from a design system: its fonts, corners and font faces, with tweaks on top", async () => {
  const { lookCss, resolveLook } = await import("../viewer/dash-looks.js");
  const look = { system: { name: "H", designSystem: "x" }, light: { ground: "#fff" }, dark: { ground: "#000" }, fonts: { sans: "\"Brand Sans\", sans-serif" }, corners: 14,
    fontFaces: "@font-face { font-family: \"Brand Sans\"; src: url(\"/a/x/files/project/fonts/B.woff2\") format(\"woff2\"); }\n<script>alert(1)</script>" };
  const css = lookCss(look);
  assert.match(css, /^@font-face \{ font-family: "Brand Sans"/);
  assert.doesNotMatch(css, /<script/);
  assert.match(css, /--font-sans:"Brand Sans", sans-serif;--font-serif:"Brand Sans", sans-serif/);
  assert.match(css, /--cds-radius:14px/);
  assert.equal(resolveLook({ ...look, tweaks: { corners: 4, font: "Mono" } }).corners, 4);
  assert.match(lookCss({ ...look, tweaks: { font: "Mono" } }), /--font-sans:ui-monospace/);
  assert.doesNotMatch(lookCss({ ...look, fonts: { sans: "x;}body{color:red" } }), /color:red/);
  assert.match(lookCss({}), /--cds-radius:8px/);
});

test("the README keeps the author's part and gets the generated sections; cards and manifest", () => {
  const sys = { title: "H", namespace: "H", components: [{ name: "Button", summary: "Starts an action." }], fonts: [{ family: "Sans", file: "fonts/s.woff2", weight: "400" }], sections: [{ path: "guides/voice.md", title: "Voice" }], assets: [{ name: "Logos", files: ["assets/Logos/a.svg"] }], hasBundleCss: true, hasBundle: true, libraries: [] };
  const md = withGenerated("Calm and plain.\n", sys);
  assert.match(md, /^Calm and plain\.\n\n---\n\n## Consuming this system \(generated, do not edit\)/);
  assert.match(md, /## Index \(generated, do not edit\)\n\n- `guides\/voice\.md`: Voice\n- `api\/components\/Button\.md`: Starts an action\./);
  assert.equal(authorPart(md), "Calm and plain.");
  assert.equal(withGenerated(md, sys), md, "regenerating is stable");
  // a README written for Claude, with its own generated heading, keeps only the author's part
  assert.equal(authorPart("Hi.\n\n---\n\n## Consuming this system (generated — do not edit)\n\nold"), "Hi.");
  const m = parseTokens({ color: { themes: [{ id: "light", name: "Light" }, { id: "dark", name: "Dark" }], tokens: [{ name: "ink", value: { light: "#000", dark: "#fff" }, usage: "Text" }, { name: "a", value: "{ink}" }] }, spacing: { tokens: [{ name: "s1", value: 4 }] } });
  const card = tokensCard(m, "H");
  assert.match(card, /\| `ink` \| #000 \| #fff \| Text \|/);
  assert.match(card, /\| `a` \| \{ink\} = #000 \| \{ink\} = #fff \|/);
  const dts = "export interface ButtonProps {\n  label: string; // the words\n  kind?: 'primary' | 'secondary';\n}\n";
  assert.deepEqual(propsOf(dts, "Button").map((p) => [p.name, p.optional, p.type]), [["label", false, "string"], ["kind", true, "'primary' | 'secondary'"]]);
  const cc = componentCard({ name: "Button", summary: "Starts an action.", readme: "# Button\n\nStarts an action.", preview: "components/Button/preview.html" }, { namespace: "H", dts });
  assert.match(cc, /window\.H\.Button/);
  assert.match(cc, /\| `label` \(required\) \| `string` \| the words \|/);
  const man = manifestOf({ index: { title: "H", lastChange: { by: "Ann", at: "2026-01-01T00:00:00Z" } }, components: [{ name: "Button", group: "Actions", summary: "S" }], namespace: "H", libraries: [], assets: [{ name: "Logos", tile: "m", files: ["assets/Logos/a.svg"] }], prev: { storage: { x: 1 } } });
  assert.equal(man.manifestVersion, 3);
  assert.deepEqual(man.components, [{ name: "Button", group: "Actions", summary: "S" }]);
  assert.deepEqual(man.storage, { x: 1 }, "islands carried over");
});

test("a README taken from an export and put back keeps the words written in it, and no generated line", () => {
  const was = withGenerated("Calm and plain.", { title: "H", namespace: "H", components: [], fonts: [], sections: [], assets: [], hasBundle: true });
  const r = rescueLines(was.replaceAll("project/", "").replace("- Use the tokens by name", "- Never on black.\n- Use the tokens by name"), was);
  assert.deepEqual(r.lines, ["- Never on black."]);
});

test("the README's author text stays, before the generated part, under a rule of its own and after the generated part", () => {
  const sys = { title: "H", namespace: "H", components: [], fonts: [{ family: "Sans", file: "fonts/s.woff2" }], sections: [], assets: [], hasBundleCss: false, hasBundle: false, libraries: [] };
  const own = "# Harbor\n\nBe calm.\n\n---\n\n## Index of rules\n\n- Never shout.\n\n## Voice\n\nPlain.";
  const md = withGenerated(own, sys);
  assert.equal(authorPart(md), own);
  assert.equal(withGenerated(md, sys), md);
  assert.equal(authorPart(`${md}\n## More\n\nWords at the end.\n`), `${own}\n\n## More\n\nWords at the end.`);
  assert.equal(authorPart(`${md}\n- A rule at the end.\n`), `${own}\n\n- A rule at the end.`);
  assert.equal(authorPart(withGenerated("", sys)), "");
  assert.equal(authorPart("Hi.\n\n---\n\n## Consuming this system (generated \u2014 do not edit)\n\nold\n\n## Voice\n\nPlain."), "Hi.\n\n## Voice\n\nPlain.");
});

test("a dashboard's look from a system", () => {
  const m = parseTokens({
    color: { themes: [{ id: "light", name: "Light" }, { id: "dark", name: "Dark" }], tokens: [
      { name: "surface-100", value: { light: "#f6f8fb", dark: "#10151c" } }, { name: "surface-200", value: { light: "#ffffff", dark: "#1a212b" } },
      { name: "ink", value: { light: "#14202e", dark: "#eef2f7" } }, { name: "ink-muted", value: { light: "#556070", dark: "#a0aab8" } },
      { name: "line", value: { light: "#d6dde6", dark: "#2a3442" } }, { name: "harbor", value: { light: "#1f5fa8", dark: "#6aa5ea" } },
      { name: "buoy", value: { light: "#c2410c", dark: "#fb923c" } }, { name: "danger", value: "#b42318" }, { name: "success", value: "#18794e" },
    ] },
    type: { families: { sans: '"Source Sans 3", sans-serif', serif: '"Source Serif 4", serif' }, fonts: [{ family: "Source Sans 3", file: "fonts/s.woff2" }], groups: [{ name: "Text", family: "sans", styles: [{ name: "body", fontSize: 15 }] }] },
    radius: { tokens: [{ name: "radius-sm", value: 4 }, { name: "radius-md", value: 8 }] },
  });
  const look = lookFromSystem(m, { name: "Harbor", id: "abc", fontBase: "/a/abc/files/project/" });
  assert.deepEqual(look.system, { name: "Harbor", designSystem: "abc" });
  assert.equal(look.light.ground, "#f6f8fb");
  assert.equal(look.light.card, "#ffffff");
  assert.equal(look.light.text, "#14202e");
  assert.equal(look.light.muted, "#556070");
  assert.equal(look.light.border, "#d6dde6");
  assert.equal(look.light.bad, "#b42318");
  assert.equal(look.light.good, "#18794e");
  assert.equal(look.dark.ground, "#10151c");
  assert.deepEqual(look.light.charts, ["#1f5fa8", "#c2410c"]);
  assert.equal(look.corners, 8);
  assert.match(look.fonts.sans, /Source Sans 3/);
  assert.match(look.fonts.serif, /Source Serif 4/);
  assert.match(look.fontFaces, /url\("\/a\/abc\/files\/project\/fonts\/s\.woff2"\)/);
});

test("font files by their first bytes", () => {
  assert.equal(fontKind(Buffer.from("wOF2\0\0\0\0")), "woff2");
  assert.equal(fontKind(Buffer.from("wOFF\0\0\0\0")), "woff");
  assert.equal(fontKind(Buffer.from("OTTO\0\0\0\0")), "otf");
  assert.equal(fontKind(Buffer.from([0, 1, 0, 0, 0, 0])), "ttf");
  assert.equal(fontKind(Buffer.from("<svg>")), null);
});

// ---------- the server

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });
const call = async (method, p, body, { raw = false, type } = {}) => {
  const res = await fetch(S.url + p, { method, headers: body != null ? { "content-type": type || "application/json" } : {}, body: body == null ? undefined : type ? body : JSON.stringify(body) });
  if (raw) return { status: res.status, headers: res.headers, buf: Buffer.from(await res.arrayBuffer()) };
  const j = await res.json().catch(() => null);
  return { status: res.status, ...(j && typeof j === "object" && !Array.isArray(j) ? j : { list: j }) };
};
const TOKENS = {
  name: "Harbor",
  color: { themes: [{ id: "light", name: "Light" }, { id: "dark", name: "Dark" }], tokens: [
    { name: "harbor", value: { light: "#1F5FA8", dark: "#6AA5EA" }, usage: "One primary action per screen" },
    { name: "surface", value: { light: "#ffffff", dark: "#10151c" }, usage: "The page" },
    { name: "ink", value: { light: "#14202e", dark: "#eef2f7" }, usage: "Body copy on `surface`." },
    { name: "oops", value: "tomato" },
  ] },
  spacing: { tokens: [{ name: "space-1", value: 4 }] },
};
const FONT = Buffer.concat([Buffer.from("wOF2"), Buffer.alloc(60)]);   // not a real font: the first bytes are enough

// Makes the last version look older than a minute, so the next write starts another.
function ageVersion(id) {
  const f = path.join(S.dataDir, "artifacts", id, ".ds-history", "index.json");
  const idx = JSON.parse(fs.readFileSync(f, "utf8"));
  idx.at(-1).startedAt = idx.at(-1).at = new Date(Date.now() - 120000).toISOString();
  fs.writeFileSync(f, JSON.stringify(idx));
}
async function newSystem(title = "Harbor") {
  const a = await call("POST", "/api/artifacts", { type: "design-system", title });
  assert.equal(a.status, 201);
  return a.id;
}

test("a new design system: its index, tokens and what is generated", async () => {
  const id = await newSystem();
  const d = await call("GET", `/api/artifacts/${id}/ds`);
  const paths = d.files.map((f) => f.path);
  for (const p of ["design-system.json", "tokens.json", "tokens.css", "manifest.json", "api/tokens.md", "README.md"]) assert.ok(paths.includes(p), p);
  assert.equal(d.index.title, "Harbor");
  assert.equal(d.index.namespace, "Harbor");
  assert.equal(d.files.find((f) => f.path === "manifest.json").what, "Made by OpenRender on every save");
  assert.equal(d.files.find((f) => f.path === "README.md").what, "Shown in Overview");
  const list = (await call("GET", "/api/artifacts")).list;
  const card = list.find((x) => x.id === id);
  assert.equal(card.type, "design-system");
  assert.equal(card.preview.ds, true);
  assert.equal(card.thumbnail, undefined, "no cover yet: the colours as blocks");
});

test("writing files: all or none, refused paths, generated files regenerated, the drops listed", async () => {
  const id = await newSystem();
  const ev = await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "README.md": "Will not land", "node_modules/x.js": "x" } });
  assert.equal(ev.status, 400);
  assert.match(ev.error, /node_modules/);
  for (const [files, re] of [
    [{ "package.json": "{}" }, /toolchain/], [{ ".env": "x" }, /dot files/], [{ "index.html": "x" }, /type's own/], [{ "tokens.json": "{bad" }, /not JSON/],
    [{ "fonts/fake.woff2": "plain text" }, /not a font/], [{ "components/bad-name/preview.html": "x" }, /JS identifier.*components\/BadName\/, not bad-name/], [{ "README.md": 5 }, /a file is text/],
  ]) {
    const r = await call("POST", `/api/artifacts/${id}/ds/files`, { files });
    assert.equal(r.status, 400, JSON.stringify(files));
    assert.match(r.error, re);
  }
  let d = await call("GET", `/api/artifacts/${id}/ds`);
  assert.doesNotMatch(d.files.find((f) => f.path === "README.md").text, /Will not land/, "nothing written when one file is refused");
  const w = await call("POST", `/api/artifacts/${id}/ds/files`, { as: "agent", name: "Builder", note: "First cut", files: {
    "tokens.json": JSON.stringify(TOKENS), "README.md": "Harbor is calm.\n\n## Content\n- Plain words.",
    "components/Button/preview.html": '<!-- @dsCard group="Actions" height=88 -->\n<button class="b">Save</button>',
    "components/Button/README.md": "A button starts one action. Use one per screen.",
    "components/bundle.css": ".b{background:var(--harbor);color:#fff;border-radius:6px}",
    "fonts/Brand.woff2": { base64: FONT.toString("base64") },
    "tokens.css": "/* mine */", "manifest.json": "{}",
  } });
  assert.equal(w.status, 200, w.error);
  assert.deepEqual(w.wrote, ["tokens.json", "README.md", "components/Button/preview.html", "components/Button/README.md", "components/bundle.css", "fonts/Brand.woff2"]);
  assert.deepEqual(w.skipped.map((s) => s.path), ["tokens.css", "manifest.json"]);
  assert.deepEqual(w.drops.map((x) => x.name), ["oops"]);
  assert.match(w.drops[0].reason, /named colour/);
  d = await call("GET", `/api/artifacts/${id}/ds`);
  const text = (p) => d.files.find((f) => f.path === p)?.text;
  assert.match(text("tokens.css"), /--harbor: #1f5fa8;/);
  assert.match(text("README.md"), /^Harbor is calm\.[\s\S]*## Consuming this system[\s\S]*`api\/components\/Button\.md`: A button starts one action\./);
  assert.match(text("api/components/Button.md"), /# Button/);
  const man = JSON.parse(text("manifest.json"));
  assert.deepEqual(man.components, [{ name: "Button", group: "Actions", summary: "A button starts one action." }]);
  assert.equal(d.index.lastChange.by, "Builder");
  assert.equal(d.index.lastChange.note, "First cut");
  assert.deepEqual(d.drops.map((x) => x.name), ["oops"]);
  // removing a file, and the stale card goes with it
  const rm = await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "components/Button/preview.html": null, "components/Button/README.md": null } });
  assert.deepEqual(rm.removed, ["components/Button/preview.html", "components/Button/README.md"]);
  d = await call("GET", `/api/artifacts/${id}/ds`);
  assert.ok(!d.files.some((f) => f.path.startsWith("api/components/")));
  // the summary agents read: README first, then the parts and the drops
  const sum = (await call("GET", `/api/artifacts/${id}/ds/summary`, null, { raw: true })).buf.toString();
  assert.match(sum, /^Harbor is calm\./);
  assert.match(sum, /Colors: 3 \(harbor, surface, ink\)/);
  assert.match(sum, /1 value skipped:\n- color oops \(light\): a named colour/);
});

test("uploads: a font joins type.fonts, an asset its group; the index title renames", async () => {
  const id = await newSystem("Uploads");
  const u = await call("POST", `/api/artifacts/${id}/ds/upload?path=${encodeURIComponent("fonts/SourceSans3-Bold.woff2")}`, FONT, { type: "application/octet-stream" });
  assert.equal(u.status, 201, u.error);
  let t = JSON.parse((await call("GET", `/api/artifacts/${id}/ds/file?path=tokens.json`, null, { raw: true })).buf.toString());
  assert.deepEqual(t.type.fonts, [{ family: "Source Sans 3", file: "fonts/SourceSans3-Bold.woff2", weight: "700", style: "normal" }]);
  const notFont = await call("POST", `/api/artifacts/${id}/ds/upload?path=fonts/x.woff2`, Buffer.from("hello"), { type: "application/octet-stream" });
  assert.equal(notFont.status, 400);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>');
  await call("POST", `/api/artifacts/${id}/ds/upload?path=${encodeURIComponent("assets/Logos/mark.svg")}`, svg, { type: "application/octet-stream" });
  const d = await call("GET", `/api/artifacts/${id}/ds`);
  assert.deepEqual(d.index.groups, ["Logos"]);
  assert.ok(d.files.some((f) => f.path === "api/assets/Logos.md"));
  const css = (await call("GET", `/a/${id}/files/project/tokens.css`, null, { raw: true })).buf.toString();
  assert.match(css, /@font-face \{ font-family: "Source Sans 3"; src: url\("fonts\/SourceSans3-Bold\.woff2"\)/);
  // a title in the index renames the artifact
  const idx = { ...d.index, title: "Renamed" };
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "design-system.json": JSON.stringify(idx) } });
  assert.equal((await call("GET", `/api/artifacts/${id}`)).title, "Renamed");
  // and renaming the artifact changes the index
  await call("PATCH", `/api/artifacts/${id}`, { title: "Again" });
  t = JSON.parse((await call("GET", `/api/artifacts/${id}/ds/file?path=design-system.json`, null, { raw: true })).buf.toString());
  assert.equal(t.title, "Again");
});

test("a new capital in a file's name keeps the file, whichever of the two is named first; so does going back", async () => {
  const id = await newSystem("Capitals");
  const A = { base64: Buffer.from("one").toString("base64") };
  const at = async () => (await call("GET", `/api/artifacts/${id}/ds`)).files.map((f) => f.path).filter((p) => p.startsWith("assets/"));
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "assets/Logos/logo.png": A } });
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "assets/Logos/Logo.png": A, "assets/Logos/logo.png": null } });
  assert.deepEqual(await at(), ["assets/Logos/Logo.png"]);
  ageVersion(id);
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "assets/Logos/Logo.png": null, "assets/Logos/LOGO.png": A } });
  assert.deepEqual(await at(), ["assets/Logos/LOGO.png"]);
  const vs = (await call("GET", `/api/artifacts/${id}/ds/versions`)).list;
  await call("POST", `/api/artifacts/${id}/ds/versions/${vs.at(-1).id}/restore`, {});
  assert.deepEqual(await at(), ["assets/Logos/Logo.png"]);
});

test("a slip in tokens.json or design-system.json on disk: the next save leaves the file as it is and says so", async () => {
  const id = await newSystem("Slips");
  const file = (p) => path.join(S.dataDir, "artifacts", id, "project", p);
  const read = (p) => fs.readFileSync(file(p), "utf8");
  const idx = { title: "Slips", namespace: "SL", groups: ["Logos"], assetGroups: { Logos: { tile: "l", order: ["a.svg"] } } };
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "tokens.json": JSON.stringify(TOKENS, null, 2), "design-system.json": JSON.stringify(idx, null, 2) } });
  const tokens = read("tokens.json").replace("],", "],,");
  fs.writeFileSync(file("tokens.json"), tokens);
  const up = await call("POST", `/api/artifacts/${id}/ds/upload?path=fonts/Brand.woff2`, FONT, { type: "application/octet-stream" });
  assert.equal(up.status, 201);
  assert.equal(read("tokens.json"), tokens);
  assert.match(up.drops[0].reason, /tokens\.json is not JSON/);
  assert.match(read("tokens.css"), /--harbor: #1f5fa8;/, "what was made from it stays");
  assert.match(read("api/tokens.md"), /`harbor`/);
  const index = read("design-system.json").replace("\"groups\"", "\"groups\",");
  fs.writeFileSync(file("design-system.json"), index);
  const w = await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "README.md": "Hi.\n" } });
  assert.match(w.notes.join(), /design-system\.json is not a JSON object/);
  await call("POST", `/api/artifacts/${id}/ds/upload?path=assets/Icons/a.svg`, Buffer.from("<svg/>"), { type: "application/octet-stream" });
  await call("PATCH", `/api/artifacts/${id}`, { title: "Slipped" });
  assert.equal(read("design-system.json"), index);
  // put right, the next save lists things again
  fs.writeFileSync(file("design-system.json"), JSON.stringify(idx));
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "README.md": "Hi again.\n" } });
  const now = JSON.parse(read("design-system.json"));
  assert.deepEqual(now.assetGroups, idx.assetGroups);
  assert.ok(now.lastChange);
});

test("a README too long to show is kept whole on a save", async () => {
  const id = await newSystem("Long");
  const f = path.join(S.dataDir, "artifacts", id, "project", "README.md");
  fs.writeFileSync(f, `# Long\n\n${"words ".repeat(110000)}end.\n`);
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "tokens.json": JSON.stringify(TOKENS) } });
  assert.match(fs.readFileSync(f, "utf8"), /^# Long\n\nwords [\s\S]*end\.\n\n---\n\n## Consuming/);
});

test("a font's family, weight and style from its file's name", () => {
  for (const [name, family, weight, style = "normal"] of [
    ["Inter-Thin", "Inter", "100"], ["Inter-ExtraLight", "Inter", "200"], ["Inter-Light", "Inter", "300"], ["Inter-Regular", "Inter", "400"], ["Inter-Medium", "Inter", "500"],
    ["Inter-SemiBold", "Inter", "600"], ["Inter-DemiBoldItalic", "Inter", "600", "italic"], ["Inter-Bold", "Inter", "700"], ["Inter-ExtraBold", "Inter", "800"], ["Inter-Black", "Inter", "900"],
    ["SourceSans3-Semi-Bold", "Source Sans 3", "600"], ["inter-700italic", "inter", "700", "italic"], ["Inter_18pt-Regular", "Inter", "400"],
    ["Inter-Variable", "Inter", "100 900"], ["Inter[wght]", "Inter", "100 900"], ["Roboto-Italic-VariableFont_wdth,wght", "Roboto", "100 900", "italic"],
    ["ArchivoBlack-Regular", "Archivo Black", "400"], ["Spotlight", "Spotlight", "400"], ["Bold", "Bold", "400"],
  ]) assert.deepEqual(fontFromName(name), { family, weight, style }, name);
});

test("a font whose name holds a # is found; base64 with a data: address in front is the file, and other text is refused", async () => {
  const id = await newSystem("Names");
  const r = await call("POST", `/api/artifacts/${id}/ds/files`, { files: {
    "fonts/No#1 50%.woff2": { base64: `data:font/woff2;base64,${FONT.toString("base64")}` },
    "tokens.json": JSON.stringify({ type: { fonts: [{ family: "No 1", file: "fonts/No#1 50%.woff2" }] } }),
  } });
  assert.equal(r.status, 200, r.error);
  const css = (await call("GET", `/api/artifacts/${id}/ds/tokens.css`, null, { raw: true })).buf.toString();
  const got = await call("GET", /url\("([^"]+)"\)/.exec(css)[1], null, { raw: true });
  assert.equal(got.status, 200);
  assert.deepEqual(got.buf, FONT);
  const bad = await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "assets/Logos/a.png": { base64: "https://example.invalid/a.png" } } });
  assert.equal(bad.status, 400);
  assert.match(bad.error, /isn't base64/);
});

test("files changed straight on disk: what is generated follows, the person's own files aren't touched, and it ends there", async () => {
  const s = await startServer({ browser: null });
  try {
    const api = async (method, p, body) => (await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const { id } = await api("POST", "/api/artifacts", { type: "design-system", title: "On disk" });
    await api("POST", `/api/artifacts/${id}/ds/files`, { files: { "tokens.json": JSON.stringify(TOKENS), "README.md": "Calm." } });
    const file = (p) => path.join(s.dataDir, "artifacts", id, "project", p);
    const read = (p) => fs.readFileSync(file(p), "utf8");
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    await wait(1300);                       // past the moment a write counts as the server's own
    const readme = "Calm, by hand.\n", tokens = JSON.stringify({ ...TOKENS, color: { tokens: [{ name: "harbor", value: "#ff0000" }] } });
    const index = read("design-system.json");
    const told = await collectEvents(s.url, () => false, 3000);
    fs.writeFileSync(file("README.md"), readme);
    fs.writeFileSync(file("tokens.json"), tokens);
    for (let i = 0; i < 50 && !/#ff0000/.test(read("tokens.css")); i++) await wait(100);
    assert.match(read("tokens.css"), /--harbor: #ff0000;/);
    assert.match(read("api/tokens.md"), /`harbor` \| #ff0000/);
    assert.deepEqual([read("README.md"), read("tokens.json"), read("design-system.json")], [readme, tokens, index]);
    const made = (await told.events).filter((e) => e.id === id && e.paths?.includes("project/tokens.css"));
    assert.equal(made.length, 1, "told once, and no round after it");
  } finally { await s.stop(); }
});

test("the frame a preview runs in, the cover on the gallery card", async () => {
  const id = await newSystem("Framed");
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: {
    "tokens.json": JSON.stringify(TOKENS),
    "design-system.json": JSON.stringify({ title: "Framed", namespace: "Framed", libraries: [{ name: "tiny", version: "1.0.0", global: "Tiny", file: "components/lib/tiny.js" }, { name: "react", version: "18.3.1", global: "React" }] }),
    "components/lib/tiny.js": "window.Tiny = {};",
    "components/bundle.js": "window.Framed = { Button: function () {} };",
    "components/bundle.css": ".b{}",
    "components/Button/preview.html": '<!-- @dsCard group="Actions" height=88 -->\n<!doctype html><html lang="en" data-theme="x"><head><title>B</title></head><body><button>Save</button></body></html>',
    "components/Cover/preview.html": "<!-- @dsCard height=300 -->\n<div>cover</div>",
  } });
  const r = await call("GET", `/a/${id}/files/project/components/Button/preview.html?frame=dark`, null, { raw: true });
  const html = r.buf.toString();
  assert.match(r.headers.get("content-security-policy"), /^sandbox allow-scripts [a-z -]*; script-src 'unsafe-inline' 'unsafe-eval' http:\/\/127\.0\.0\.1:\d+$/);
  assert.match(html, /<html lang="en" data-theme="dark" class="oa-dark"/);
  assert.match(html, /<style id="oa-ds-tokens">[\s\S]*\[data-theme="dark"\][\s\S]*<\/style>/);
  // the ground under a preview is the system's own, so a frame taller than its preview shows no band
  assert.match(html, /html\{color-scheme:light;background:var\(--surface, transparent\)\}html\.oa-dark\{color-scheme:dark;background:var\(--surface, #1d1e21\)\}/);
  assert.match(html, /<link rel="stylesheet" href="\.\.\/\.\.\/components\/bundle\.css">/);
  assert.ok(html.indexOf("components/lib/tiny.js") < html.indexOf("components/bundle.js"), "libraries before the bundle");
  assert.doesNotMatch(html, /react|cdn|jsdelivr|unpkg/i, "a library the system doesn't carry is never fetched");
  const d = await call("GET", `/api/artifacts/${id}/ds`);
  assert.match(d.static, /lists react 18\.3\.1 but doesn't carry it/);
  const raw = await call("GET", `/a/${id}/files/project/components/Button/preview.html`, null, { raw: true });
  assert.match(raw.buf.toString(), /^<!-- @dsCard/, "without ?frame the file itself");
  const card = (await call("GET", "/api/artifacts")).list.find((x) => x.id === id);
  assert.deepEqual({ ...card.thumbnail, src: card.thumbnail.src.replace(id, "ID") }, { board: "Cover", w: 960, h: 300, src: "/a/ID/files/project/components/Cover/preview.html?frame=light&cover=1" });
  const tc = (await call("GET", `/api/artifacts/${id}/ds/tokens.css`, null, { raw: true }));
  assert.equal(tc.headers.get("access-control-allow-origin"), "null");
});

test("versions: one a minute, authors named, restore brings the files back", async () => {
  const id = await newSystem("Versions");
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "README.md": "First words.", "fonts/A.woff2": { base64: FONT.toString("base64") } } });
  // make the version look older than a minute, so the next write starts another
  const hist = path.join(S.dataDir, "artifacts", id, ".ds-history", "index.json");
  const idx = JSON.parse(fs.readFileSync(hist, "utf8"));
  idx.at(-1).startedAt = idx.at(-1).at = new Date(Date.now() - 120000).toISOString();
  fs.writeFileSync(hist, JSON.stringify(idx));
  await call("POST", `/api/artifacts/${id}/ds/files`, { as: "agent", name: "Bot", files: { "README.md": "Second words.", "fonts/A.woff2": null } });
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "guides/x.md": "# X" } });
  const vs = (await call("GET", `/api/artifacts/${id}/ds/versions`)).list;
  assert.equal(vs.length, 2);
  assert.equal(vs[0].current, true);
  assert.deepEqual(vs[0].authors.map((a) => a.name).sort(), ["Bot", "You"]);
  const old = await call("GET", `/api/artifacts/${id}/ds/versions/${vs[1].id}`);
  assert.match(old.files["README.md"], /^First words\./);
  assert.deepEqual(old.files["fonts/A.woff2"], { blob: old.files["fonts/A.woff2"].blob, size: FONT.length });
  const r = await call("POST", `/api/artifacts/${id}/ds/versions/${vs[1].id}/restore`, {});
  assert.equal(r.restored, vs[1].id);
  const d = await call("GET", `/api/artifacts/${id}/ds`);
  assert.match(d.files.find((f) => f.path === "README.md").text, /^First words\./);
  assert.ok(d.files.some((f) => f.path === "fonts/A.woff2"), "the font came back");
  assert.ok(!d.files.some((f) => f.path === "guides/x.md"), "a file made later went");
  const after = (await call("GET", `/api/artifacts/${id}/ds/versions`)).list;
  assert.equal(after[0].restoredFrom, vs[1].id);
});

test("export: the files as a .zip, tokens.css alone", async () => {
  const id = await newSystem("Export me");
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "tokens.json": JSON.stringify(TOKENS), "assets/Logos/a.svg": "<svg/>" } });
  const z = await call("GET", `/api/artifacts/${id}/ds/export?format=zip`, null, { raw: true });
  assert.match(z.headers.get("content-disposition"), /Export me\.zip/);
  const names = Object.keys(unzip(z.buf)).sort();
  for (const p of ["README.md", "assets/Logos/a.svg", "design-system.json", "manifest.json", "tokens.css", "tokens.json"]) assert.ok(names.includes(p), p);
  assert.ok(!names.some((n) => n.startsWith(".ds-history")));
  const css = await call("GET", `/api/artifacts/${id}/ds/export?format=css`, null, { raw: true });
  assert.match(css.buf.toString(), /--harbor: #1f5fa8;/);
});

test("a design or a deck uses a system: its tokens.css first in every board; a dashboard's look from it", async () => {
  const sys = await newSystem("Used");
  await call("POST", `/api/artifacts/${sys}/ds/files`, { files: { "tokens.json": JSON.stringify(TOKENS) } });
  const design = (await call("POST", "/api/artifacts", { type: "design" })).id;
  const deck = (await call("POST", "/api/artifacts", { type: "slides" })).id;
  const dash = (await call("POST", "/api/artifacts", { type: "data" })).id;
  assert.equal((await call("PATCH", `/api/artifacts/${design}`, { designSystem: sys })).designSystem, sys);
  await call("PATCH", `/api/artifacts/${deck}`, { designSystem: sys });
  // a dashboard's is in its look: put there, and taken out, with what the person picked in its Properties kept
  await call("POST", `/api/artifacts/${dash}/dash/write`, { writes: [{ op: "set", path: "dash/look", data: { system: { name: "Sky" }, tweaks: { corners: 4 } } }] });
  assert.equal((await call("PATCH", `/api/artifacts/${dash}`, { designSystem: "nope" })).status, 400);
  assert.equal((await call("PATCH", `/api/artifacts/${dash}`, { designSystem: sys, title: "Numbers" })).designSystem, sys);
  const seen = await call("GET", `/api/artifacts/${dash}`), dashLook = async () => (await call("GET", `/api/artifacts/${dash}/dash`)).look;
  assert.deepEqual([seen.title, seen.uses.id], ["Numbers", sys]);
  assert.deepEqual([(await dashLook()).system.designSystem, (await dashLook()).tweaks, (await dashLook()).names.light["ink"]], [sys, { corners: 4 }, "#14202e"]);
  await call("PATCH", `/api/artifacts/${dash}`, { designSystem: null });
  assert.deepEqual(await dashLook(), { system: { name: "Default look" }, tweaks: { corners: 4 } });
  const born = await call("POST", "/api/artifacts", { type: "data", title: "Born on it", designSystem: sys });
  assert.equal((await call("GET", `/api/artifacts/${born.id}`)).uses.id, sys);
  assert.equal((await call("PATCH", `/api/artifacts/${design}`, { designSystem: design })).status, 400, "only a design system");
  const shim = (await call("GET", `/a/${design}/files/project/support.js`, null, { raw: true })).buf.toString();
  assert.match(shim, new RegExp(`/api/artifacts/${sys}/ds/tokens\\.css`));
  const dshim = (await call("GET", `/a/${deck}/files/project/support.js`, null, { raw: true })).buf.toString();
  assert.match(dshim, /"ink":"#14202e"/);
  assert.match(dshim, /"accent":"#1f5fa8"/);
  const look = await call("GET", `/api/artifacts/${sys}/ds/look`);
  assert.equal(look.system.designSystem, sys);
  assert.equal(look.light.text, "#14202e");
  await call("PATCH", `/api/artifacts/${design}`, { designSystem: null });
  assert.doesNotMatch((await call("GET", `/a/${design}/files/project/support.js`, null, { raw: true })).buf.toString(), /ds\/tokens\.css/);
});

test("a copy keeps its design system, and its own name after an edit", async () => {
  const sys = await newSystem("Shared");
  for (const type of ["design", "slides"]) {
    const a = (await call("POST", "/api/artifacts", { type })).id;
    await call("PATCH", `/api/artifacts/${a}`, { designSystem: sys });
    const c = await call("POST", `/api/artifacts/${a}/duplicate`, {});
    assert.equal(c.designSystem, sys);
    assert.equal((await call("GET", `/api/artifacts/${c.id}/system`)).designSystem, sys);
  }
  const copy = await call("POST", `/api/artifacts/${sys}/duplicate`, {});
  await call("POST", `/api/artifacts/${copy.id}/ds/upload?path=assets/Logos/a.svg`, Buffer.from("<svg/>"), { type: "application/octet-stream" });
  assert.equal((await call("GET", `/api/artifacts/${copy.id}`)).title, "Shared (copy)");
  const dash = (await call("POST", "/api/artifacts", { type: "data", title: "Sales" })).id;
  const dc = (await call("POST", `/api/artifacts/${dash}/duplicate`, {})).id;
  assert.equal((await call("POST", `/api/artifacts/${dc}/dash/write`, { writes: [{ op: "update", path: "dash/meta", data: { lang: "de" } }] })).status, 200);
  assert.equal((await call("GET", `/api/artifacts/${dc}`)).title, "Sales (copy)");
});

test("a deck keeps the system's own --accent, --soft and --ink, and takes the look's for the rest", async () => {
  const vars = async (colors) => {
    const sys = await newSystem("Own names");
    await call("POST", `/api/artifacts/${sys}/ds/files`, { files: { "tokens.json": JSON.stringify({ color: { tokens: Object.entries(colors).map(([name, value]) => ({ name, value })) } }) } });
    const deck = (await call("POST", "/api/artifacts", { type: "slides" })).id;
    await call("PATCH", `/api/artifacts/${deck}`, { designSystem: sys });
    return (await call("GET", `/api/artifacts/${deck}/system`)).vars;
  };
  const v = await vars({ foreground: "#111111", ink: "#7a1f1f", paper: "#ffe9c7", primary: "#2563eb", accent: "#ff5500", soft: "#ffd0d0", card: "#ffffff", line: "#00aa00" });
  assert.deepEqual([v.ink, v.accent, v.soft, v.line, v["slide-bg"]], ["#7a1f1f", "#ff5500", "#ffd0d0", "#00aa00", "#ffe9c7"]);
  // an accent that is a hover fill, nearly the ground itself, is not the colour of a deck's marks
  assert.equal((await vars({ background: "#ffffff", foreground: "#09090b", primary: "#2563eb", accent: "#f4f4f5" })).accent, "#2563eb");
});

test("a design's or a deck's system as its open boards take it: /system, and tokens.css never cached", async () => {
  const sys = await newSystem("Followed");
  await call("POST", `/api/artifacts/${sys}/ds/files`, { files: { "tokens.json": JSON.stringify(TOKENS) } });
  const design = (await call("POST", "/api/artifacts", { type: "design" })).id;
  const deck = (await call("POST", "/api/artifacts", { type: "slides" })).id;
  assert.deepEqual(await call("GET", `/api/artifacts/${design}/system`), { status: 200, designSystem: null, href: null, vars: null });
  await call("PATCH", `/api/artifacts/${design}`, { designSystem: sys });
  await call("PATCH", `/api/artifacts/${deck}`, { designSystem: sys });
  const d = await call("GET", `/api/artifacts/${design}/system`);
  assert.equal(d.designSystem, sys);
  assert.equal(d.href, `/api/artifacts/${sys}/ds/tokens.css`);
  assert.equal(d.vars, null);
  const k = await call("GET", `/api/artifacts/${deck}/system`);
  assert.equal(k.vars.ink, "#14202e");
  assert.equal(k.vars.accent, "#1f5fa8");
  // a change to the system: the next read has it (what the page sends its boards and slides)
  const t2 = { ...TOKENS, color: { ...TOKENS.color, tokens: TOKENS.color.tokens.map((x) => (x.name === "harbor" ? { ...x, value: { light: "#c0392b", dark: "#f08a7e" } } : x)) } };
  await call("POST", `/api/artifacts/${sys}/ds/files`, { files: { "tokens.json": JSON.stringify(t2) } });
  assert.equal((await call("GET", `/api/artifacts/${deck}/system`)).vars.accent, "#c0392b");
  const css = await call("GET", d.href, null, { raw: true });
  assert.equal(css.headers.get("cache-control"), "no-cache");
  assert.match(css.buf.toString(), /--harbor: #c0392b;/);
  // none again: every name the deck mapped comes back null, so a slide can let go of it
  await call("PATCH", `/api/artifacts/${deck}`, { designSystem: null });
  const none = await call("GET", `/api/artifacts/${deck}/system`);
  assert.equal(none.href, null);
  assert.equal(none.vars.ink, null);
  assert.equal(none.vars.accent, null);
  // the shim swaps the link when told to
  const shimSrc = fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "..", "viewer", "dc-shim.js"), "utf8");
  assert.match(shimSrc, /case "ds": setSystem\(m\.href \|\| null\); if \(m\.vars\) setTweaks\(\{ vars: m\.vars \}\)/);
});

test("an upload over its limit gets 413 and a plain sentence, by its length or as it runs over", async () => {
  const id = await newSystem("Big");
  const big = Buffer.alloc((12 << 20) + 10, 1);
  const r = await call("POST", `/api/artifacts/${id}/ds/upload?path=assets/Logos/big.png`, big, { type: "application/octet-stream" });
  assert.equal(r.status, 413);
  assert.equal(r.error, "A file can be at most 12 MB.");
  // no length said: refused as soon as it runs over (a font may be 15 MB)
  const http = await import("node:http");
  const res = await new Promise((resolve, reject) => {
    const q = http.request(`${S.url}/api/artifacts/${id}/ds/upload?path=fonts/Huge.woff2`, { method: "POST", headers: { "content-type": "application/octet-stream", "transfer-encoding": "chunked" } }, (rs) => {
      let b = ""; rs.on("data", (c) => (b += c)); rs.on("end", () => resolve({ status: rs.statusCode, body: b, conn: rs.headers.connection }));
    });
    q.on("error", reject);
    const chunk = Buffer.alloc(1 << 20, 0);
    let sent = 0;
    const more = () => { while (sent < 20) { sent++; if (!q.write(chunk)) { q.once("drain", more); return; } } q.end(); };
    q.write(Buffer.concat([Buffer.from("wOF2"), Buffer.alloc(60)]));
    more();
  });
  assert.equal(res.status, 413);
  assert.equal(JSON.parse(res.body).error, "A file can be at most 15 MB.");
  // under the limit still works, and the system is as it was
  const ok = await call("POST", `/api/artifacts/${id}/ds/upload?path=assets/Logos/small.svg`, Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"), { type: "application/octet-stream" });
  assert.equal(ok.status, 201);
  const files = (await call("GET", `/api/artifacts/${id}/ds`)).files.map((f) => f.path);
  assert.ok(!files.includes("assets/Logos/big.png") && !files.includes("fonts/Huge.woff2"));
});

test("a comment on a row of a design system says where it sits", async () => {
  const id = await newSystem("Commented");
  const t = await call("POST", `/api/artifacts/${id}/comments`, { text: "Darker please", anchor: { ds: "colors", name: "harbor", theme: "dark", what: "Color" } });
  assert.equal(t.status, 201);
  const list = (await call("GET", `/api/comments?id=${id}&as=agent`)).list;
  assert.deepEqual(list[0].anchor, { system: "Commented", section: "colors", name: "harbor", what: "Color", theme: "dark" });
});

test("a list of the author's right under the generated one stays theirs", () => {
  const sys = { title: "T", components: [], fonts: [], sections: [{ path: "voice.md", title: "Voice" }], assets: [{ name: "L", files: ["x"] }] };
  const made = withGenerated("Mine.", sys);
  assert.equal(authorPart(made), "Mine.");
  assert.equal(authorPart(`${made}- my own point\n- and one more\n`), "Mine.\n\n- my own point\n- and one more");
  assert.equal(authorPart(made.replace(/(- Read a thing's card.*\n)/, "$1- use it well\n")), "Mine.\n\n- use it well");
});

test("a look given by name only is the one of ours with that name", async () => {
  const { lookCss, LOOKS } = await import("../viewer/dash-looks.js");
  assert.equal(lookCss({ system: { name: "iris" } }), lookCss(LOOKS.find((l) => l.system.name === "Iris")));
  assert.equal(lookCss({ system: { name: "Nobody's" } }), lookCss(null));
});

test("the words' face of a system is the one it calls body, also when its display face comes first", async () => {
  const { lookFromSystem, parseTokens } = await import("../viewer/ds-compile.js");
  const look = (families) => lookFromSystem(parseTokens({ type: { families } })).fonts;
  assert.equal(look({ display: '"Bricolage Grotesque", "Arial Black", sans-serif', body: '"Inter", system-ui, sans-serif' }).sans, '"Inter", system-ui, sans-serif');
  assert.equal(look({ heading: '"Fraunces", Georgia, serif', ui: '"Inter", system-ui, sans-serif' }).sans, '"Inter", system-ui, sans-serif');
  assert.equal(look({ display: '"Bricolage Grotesque", sans-serif' }).sans, '"Bricolage Grotesque", sans-serif', "the only one there is");
});
test("a font a system only names comes from Google Fonts, everywhere the system goes; one with its own file doesn't", async () => {
  const type = { families: { display: "\"Bitter\", Georgia, serif", sans: "\"Work Sans\", system-ui, sans-serif", mono: "Menlo, monospace" },
    groups: [{ name: "Text", family: "sans", styles: [{ name: "body", fontSize: 17, fontWeight: 400 }, { name: "light", fontSize: 17, fontWeight: 300 }, { name: "h1", family: "display", fontSize: 52, fontWeight: 700, fontStyle: "italic" }] }] };
  const url = "https://fonts.googleapis.com/css2?family=Bitter:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500;1,600;1,700&family=Work+Sans:wght@300;400;500;600;700&display=swap";
  const css = compileCss(parseTokens(JSON.stringify({ type })));
  assert.equal(css.split("\n")[1], `@import url("${url}");`, "before every rule, or a browser passes it by");
  assert.doesNotMatch(compileCss(parseTokens(JSON.stringify({ type: { families: { sans: "Georgia, serif", mono: "Menlo" } } }))), /@import/, "fonts every computer has");
  assert.doesNotMatch(compileCss(parseTokens(JSON.stringify({ type: { ...type, fonts: [{ family: "Bitter", file: "fonts/a.woff2" }, { family: "Work Sans", file: "fonts/b.woff2" }] } }))), /@import/, "its own files");
  assert.doesNotMatch(compileCss(parseTokens(JSON.stringify({ type: { families: { a: "\"Od'd) & <x>\", serif" } } }))), /@import/, "a name that could be more than a name");
  // the tokens a design, a deck and a web page load, with the components' own @import brought to the top whole (its
  // address holds semicolons) and nothing of it left in the layer
  const id = await newSystem();
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "tokens.json": JSON.stringify({ type }), "components/bundle.css": "@import url(\"https://fonts.googleapis.com/css2?family=Lora:wght@400;700&display=swap\");\n@import url(\"https://evil.example/x.css\");\n@charset \"utf-8\";\n.btn{color:red}\n" } });
  const used = (await call("GET", `/api/artifacts/${id}/ds/tokens.css`, null, { raw: true })).buf.toString();
  assert.match(used, /^@import url\("https:\/\/fonts\.googleapis\.com\/css2\?family=Lora:wght@400;700&display=swap"\);\n\/\*[^\n]*\*\/\n@import url\("https:\/\/fonts\.googleapis\.com\/css2\?family=Bitter/);
  assert.match(used, /@layer components \{\s*\.btn\{color:red\}\s*\}\n$/);
  assert.doesNotMatch(used, /evil/);
  // a dashboard's look, and its styles
  const look = await call("GET", `/api/artifacts/${id}/ds/look`);
  assert.equal(look.fontFaces, `@import url("${url}");`);
  const { lookCss } = await import("../viewer/dash-looks.js");
  assert.ok(lookCss(look).startsWith(`@import url("${url}");\n:root`));
  assert.ok(!lookCss({ ...look, fontFaces: "@import url(\"https://evil.example/x.css\");\n@import url(\"https://fonts.googleapis.com/css2?a\");}body{x:y}" }).includes("@import"));
  const { withFonts } = await import("../viewer/dash-page.js");
  assert.equal((await withFonts(look, async () => null)).fontFaces, look.fontFaces, "a dashboard taken out keeps it");
  // a doc's answer
  const doc = await call("POST", "/api/artifacts", { type: "doc", title: "Letter", designSystem: id });
  assert.equal((await call("GET", `/api/artifacts/${doc.id}/system`)).fontFaces, look.fontFaces);
});

test("a component's card shows its markup, and says its classes come with the system wherever it is used", async () => {
  const id = await newSystem();
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: {
    "components/bundle.css": ".b{background:var(--tide)}", "components/Button/README.md": "Starts one action.",
    "components/Button/preview.html": "<!-- @dsCard group=\"Actions\" height=88 -->\n<button class=\"b\">Save</button>\n<button class=\"b\" disabled>Save</button>",
    "components/Chart/README.md": "A chart.", "components/Chart/preview.html": "<!-- @dsCard height=88 -->\n<div id=\"c\"></div><script>draw()</script>" } });
  const text = async (p) => (await call("GET", `/api/artifacts/${id}/ds/file?path=${p}`, null, { raw: true })).buf.toString();
  assert.match(await text("api/components/Button.md"), /## Markup\n\nIts classes come with the system[^\n]*\n\n```html\n<button class="b">Save<\/button>\n<button class="b" disabled>Save<\/button>\n```/);
  assert.doesNotMatch(await text("api/components/Chart.md"), /## Markup/, "one a script draws has no markup to copy");
  assert.match(await text("README.md"), /The components' styles \(`components\/bundle\.css`\) load there too: copy a component's markup from its card/);
  await call("POST", `/api/artifacts/${id}/ds/files`, { files: { "components/bundle.css": null } });
  assert.match(await text("README.md"), /Components don't load there: write their markup out/);
});
test("a renamed token or style goes on working under its old name; renamed back, nothing is kept of it", async () => {
  const { renameToken, setStyle, addToken } = await import("../viewer/ds-edits.js");
  const raw = { color: { themes: [{ id: "light" }, { id: "dark" }], tokens: [{ name: "tide", value: { light: "#0f7173", dark: "#4fb3b0" } }, { name: "link", value: "{tide}" }] },
    type: { groups: [{ name: "Text", styles: [{ name: "headline", fontSize: 44 }] }] }, spacing: { tokens: [{ name: "gap", value: 8 }] } };
  const was = JSON.stringify(raw);
  renameToken(raw, "color", "tide", "sea");
  renameToken(raw, "spacing", "gap", "space-1");
  setStyle(raw, "headline", "name", "title");
  let m = parseTokens(JSON.stringify(raw));
  assert.deepEqual(m.drops, []);
  const css = compileCss(m);
  assert.equal(css.match(/--tide: var\(--sea\);/g).length, 2, "in each theme, or a part in the dark one would show the light colour");
  assert.match(css, /--gap: var\(--space-1\);/);
  assert.match(css, /\n\.title, \.headline \{ font-size: 44px; \}/);
  assert.match(tokensCard(m), /Old names that still work[^\n]*`tide` is `sea`, `gap` is `space-1`, `\.headline` is `\.title`/);
  // another colour takes the old name: it is that one's
  const taken = JSON.parse(JSON.stringify(raw));
  addToken(taken, "color", { name: "tide", value: "#ff0000" }, "color");
  assert.doesNotMatch(compileCss(parseTokens(JSON.stringify(taken))), /--tide: var/);
  // twice renamed, both old names; and back
  renameToken(raw, "color", "sea", "ocean");
  m = parseTokens(JSON.stringify(raw));
  assert.deepEqual(m.olds.filter((o) => o.kind === "themed"), [{ name: "tide", to: "ocean", kind: "themed" }, { name: "sea", to: "ocean", kind: "themed" }]);
  renameToken(raw, "color", "ocean", "sea"); renameToken(raw, "color", "sea", "tide"); renameToken(raw, "spacing", "space-1", "gap"); setStyle(raw, "title", "name", "headline");
  assert.equal(JSON.stringify(raw), was);
});
