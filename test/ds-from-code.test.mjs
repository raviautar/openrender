// A design system read from a code folder (lib/ds-from-code.mjs): Tailwind v3 with shadcn, Tailwind v4, plain CSS and SCSS
// with W3C tokens, and a folder made to do harm. Nothing in a folder runs, no link is followed, every value passes the
// tokens.json grammar, and the same folder gives the same bytes. Then the whole way: the files written into a real system.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readCodeFolder, svgProblem } from "../lib/ds-from-code.mjs";
import { openStore } from "../lib/store.mjs";
import { openDs } from "../lib/ds.mjs";
import { checkPath, parseTokens, sizeCap } from "../viewer/ds-compile.js";
import { tempDirs } from "./helpers.mjs";

const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "ds-code");
const fix = (name) => path.join(FIX, name);
const tokensOf = (r) => JSON.parse(r.files["tokens.json"]);
const valueOf = (t, family, name) => t[family]?.tokens.find((x) => x.name === name)?.value;
const styleOf = (t, name) => t.type.groups.flatMap((g) => g.styles).find((s) => s.name === name);

// A folder from {path: text | Buffer}, read and gone again.
function folder(t, files) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-code-"));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  for (const [f, data] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), data); }
  return d;
}

// What ds.write asks of every file, and that the grammar takes every value.
function sound(r) {
  for (const [p, data] of Object.entries(r.files)) {
    assert.equal(checkPath(p).reason, undefined, p);
    assert.ok(typeof data === "string" || Buffer.isBuffer(data), p);
    assert.ok(Buffer.byteLength(data) <= sizeCap(p).max, p);
  }
  const m = parseTokens(r.files["tokens.json"]);
  assert.equal(m.error, null);
  assert.deepEqual(m.drops, []);
  assert.deepEqual([m.colors.length, m.spacing.length, m.radius.length, m.type.fonts.length], [r.found.colors, r.found.spacing, r.found.radius, r.found.fonts]);
  for (const s of r.found.sources) assert.ok(!path.isAbsolute(s), s);
  return m;
}

test("Tailwind v3 and shadcn: channels become colours, the dark theme, the config's own values, fonts, components, logos", () => {
  const r = readCodeFolder(fix("tw3-shadcn"));
  sound(r);
  const t = tokensOf(r);
  assert.equal(r.title, "Harbor Web");
  assert.deepEqual(t.color.themes.map((x) => x.id), ["light", "dark"]);
  assert.deepEqual(valueOf(t, "color", "primary"), { light: "hsl(212 69% 39%)", dark: "hsl(212 80% 66%)" });
  assert.equal(valueOf(t, "color", "ring"), "{primary}");
  assert.equal(valueOf(t, "color", "action"), "{primary}", "a config name for a variable is an alias of it");
  assert.equal(valueOf(t, "color", "brand"), "#1f5fa8", "a plain constant of the config is followed");
  assert.equal(valueOf(t, "color", "brand-soft"), "#dbe8f6");
  assert.equal(valueOf(t, "color", "brand-strong"), "#1f5fa8");
  assert.equal(valueOf(t, "color", "buoy-500"), "#f97316");
  assert.equal(t.color.tokens.filter((x) => x.name === "primary").length, 1, "hsl(var(--primary)) in the config is the same token");
  assert.ok(!t.color.tokens.some((x) => /card-shade|warn|sky/.test(x.name)), "not a component's own variable, not an imported value");
  assert.equal(t.color.tokens.find((x) => x.name === "primary-foreground").usage, "Text on primary");
  assert.deepEqual(t.radius.tokens.map((x) => [x.name, x.value]), [["radius", "0.5rem"], ["radius-lg", "0.5rem"], ["radius-md", "6px"], ["radius-sm", "4px"]]);
  assert.deepEqual(t.spacing.tokens.map((x) => [x.name, x.value]), [["spacing-18", "4.5rem"], ["spacing-gutter", "24px"]]);
  assert.deepEqual(valueOf(t, "shadow", "shadow-card"), { light: "0 1px 2px hsl(222 47% 11% / 0.08)", dark: "0 1px 2px hsl(210 40% 98% / 0.08)" });
  assert.equal(valueOf(t, "size", "header-height"), "64px", "not the wide window's value");
  assert.deepEqual(styleOf(t, "text-hero"), { name: "text-hero", fontSize: "3.5rem", lineHeight: 1.05, fontWeight: 700, letterSpacing: "-0.02em" });
  assert.equal(styleOf(t, "text-fluid").fontSize, "2.5rem");
  assert.match(styleOf(t, "text-fluid").usage, /largest/);
  assert.equal(t.type.families.sans, "Inter, sans-serif", "next/font's variable leads to its family");
  assert.equal(t.type.families.display, "\"Brand Display\", serif");
  assert.deepEqual(t.type.fonts, [{ family: "Brand Display", file: "fonts/BrandDisplay-Bold.woff2", weight: "700", style: "normal" }]);
  assert.ok(Buffer.isBuffer(r.files["fonts/BrandDisplay-Bold.woff2"]));

  const b = r.files["components/Button/README.md"];
  assert.match(b, /^Starts one action\. Use one primary button per screen\. A React component/);
  assert.match(b, /<Button variant="destructive" size="sm">Button<\/Button>/);
  assert.match(b, /- `variant`: `default` \(the default\), `destructive`, `outline`/);
  assert.match(b, /- `block`: on or off/);
  assert.match(b, /\| `asChild` \| `boolean` \| `false` \| Draws the child instead of a button\. \|/);
  assert.match(b, /\| `onPress` \| `\(event: \{ x: number; y: number \}\) => void` \|/);
  assert.match(b, /what the HTML `button` element takes/);
  assert.equal(r.files["components/src/Button.tsx"], fs.readFileSync(fix("tw3-shadcn/components/ui/button.tsx"), "utf8"), "the source is kept as it is");
  const c = r.files["components/Card/README.md"];
  assert.match(c, /<Card title=\{title\}>/);
  assert.match(c, /\| `tone` \| `"plain" \\\| "raised"` \| `"plain"` \|/);
  assert.match(c, /also gives: `CardHeader`\./);
  assert.equal(r.found.components, 2, "no hooks, no tests, no page parts");
  assert.ok(!Object.keys(r.files).some((p) => /preview\.html$|bundle/.test(p)), "nothing that would run the folder's code");
  assert.deepEqual(Object.keys(r.files).filter((p) => p.startsWith("assets/")), ["assets/Logos/favicon.png", "assets/Logos/logo.svg"]);
  assert.ok(r.found.sources.includes("app/globals.css") && r.found.sources.includes("tailwind.config.ts"));
  assert.ok(r.notes.some((n) => /tailwind\.config\.ts: 2 entries are code/.test(n)), r.notes.join("\n"));
  assert.ok(r.notes.some((n) => /Inter, JetBrains Mono are loaded from the web/.test(n)));
  assert.match(r.files["README.md"], /Text on `primary` is `primary-foreground`\./);
  assert.match(r.files["README.md"], /`app\/globals\.css`: colors/);
});

test("Tailwind v4: @theme, the variables behind it, light-dark(), mixes, calc(), themes, Vue and Svelte", () => {
  const r = readCodeFolder(fix("tw4"));
  sound(r);
  const t = tokensOf(r);
  assert.equal(r.title, "Tidewater Kit");
  assert.deepEqual(t.color.themes.map((x) => x.id), ["light", "dark", "sepia"]);
  assert.deepEqual(valueOf(t, "color", "background"), { light: "oklch(1 0 0)", dark: "oklch(0.145 0 0)", sepia: "#f4ecd8" }, "a theme's own block goes before the media query");
  assert.equal(valueOf(t, "color", "color-background"), undefined, "--color-background: var(--background) is said once");
  assert.equal(valueOf(t, "color", "color-coral"), "#ff6b5e");
  assert.equal(valueOf(t, "color", "primary-foreground"), "#ffffff", "a colour's name as hex");
  assert.deepEqual(valueOf(t, "color", "line"), { light: "#d6dde6", dark: "#2a3442" });
  assert.match(valueOf(t, "color", "veil").light, /^#[0-9a-f]{6}66$/, "40% of it, the rest see-through");
  assert.notEqual(valueOf(t, "color", "veil").light, valueOf(t, "color", "veil").dark, "a mix follows its colour's theme");
  assert.deepEqual(t.radius.tokens.map((x) => [x.name, x.value]), [["radius", "0.625rem"], ["radius-sm", "6px"], ["radius-lg", "0.625rem"], ["radius-full", "9999px"]]);
  assert.deepEqual(styleOf(t, "text-lg"), { name: "text-lg", fontSize: "1.125rem", lineHeight: 1.5556, fontWeight: 500 });
  assert.equal(t.type.families.sans, "\"Tide Sans\", ui-sans-serif, system-ui, sans-serif");
  assert.deepEqual(t.type.fonts, [{ family: "Tide Sans", file: "fonts/TideSans-Variable.woff2", weight: "300 800", style: "normal", unicodeRange: "U+0000-00FF, U+0131" }]);
  assert.equal(valueOf(t, "motion", "ease-out-soft"), "cubic-bezier(0.2, 0.8, 0.2, 1)");
  assert.equal(valueOf(t, "breakpoint", "breakpoint-3xl"), "120rem");
  assert.equal(valueOf(t, "fontWeight", "font-weight-strong"), "650");
  assert.ok(!r.files["tokens.json"].includes("wave-size"));
  assert.match(r.files["components/Badge/README.md"], /\| `label` \(required\) \| `string` \|/);
  assert.match(r.files["components/Badge/README.md"], /\| `tone` \| `'calm' \\\| 'loud'` \| `"calm"` \|/);
  assert.match(r.files["components/Meter/README.md"], /<Meter :value="value">[\s\S]*\| `value` \(required\) \| `number` \|[\s\S]*\| `size` \| `string` \| `"md"` \|/);
  assert.match(r.files["components/Tabs/README.md"], /\| `items` \(required\) \| `string\[\]` \|[\s\S]*\| `active` \| `number` \| `0` \|/);
  assert.match(r.files["components/Note/README.md"], /a Svelte component[\s\S]*\| `text` \(required\) \| `string` \|/);
  assert.ok(r.files["components/src/Badge.vue.txt"]);
  assert.ok(r.files["assets/Icons/arrow.svg"]);
  assert.ok(r.notes.some((n) => /Far Away is loaded from the web/.test(n)));
});

test("plain CSS, SCSS and W3C JSON tokens: types, references, light and dark sets, composites, fonts by their names", () => {
  const r = readCodeFolder(fix("css-w3c"));
  sound(r);
  const t = tokensOf(r);
  assert.equal(r.title, "North Design Tokens", "a scope when the package's own name says little");
  assert.equal(valueOf(t, "color", "palette-blue-500"), "#1f5fa8");
  assert.equal(t.color.tokens.find((x) => x.name === "palette-blue-500").usage, "The brand blue", "tags are not kept");
  assert.equal(valueOf(t, "color", "palette-blue-300"), "color(srgb 0.4 0.65 0.9 / 0.5)");
  assert.equal(valueOf(t, "color", "palette-black"), "#000000");
  assert.equal(valueOf(t, "color", "action-primary"), "{palette-blue-500}");
  assert.deepEqual(valueOf(t, "color", "surface-page"), { light: "#ffffff", dark: "#10151c" });
  assert.deepEqual(valueOf(t, "color", "ink"), { light: "{palette-black}", dark: "{palette-white}" });
  assert.equal(valueOf(t, "color", "accent"), "#c2410c", "--accent: #{$accent}");
  assert.equal(valueOf(t, "color", "accent-hover"), "{accent}");
  assert.deepEqual(valueOf(t, "color", "note-bg"), { light: "rgba(31, 95, 168, 0.1)", dark: "rgba(106, 165, 234, 0.2)" });
  assert.equal(valueOf(t, "shadow", "elevation-low"), "0px 1px 3px 0px #000000");
  assert.equal(valueOf(t, "shadow", "focus-ring"), "0 0 0 3px rgba(31,95,168,.4)");
  assert.deepEqual(t.spacing.tokens.map((x) => [x.name, x.value]), [["gutter-width", "24px"], ["space-1", "4px"], ["space-1.5", "6px"], ["space-page", "4px"], ["spacing-inset-small", "8px"], ["spacing-inset-large", "2rem"]]);
  assert.equal(valueOf(t, "radius", "borderRadius-pill"), "999px");
  assert.deepEqual(styleOf(t, "type-heading"), { name: "type-heading", fontSize: "32px", lineHeight: 1.2, fontWeight: 600, letterSpacing: "-0.01em", family: "body" });
  assert.equal(t.type.families.body, "\"North Sans\", \"Helvetica Neue\", sans-serif");
  assert.deepEqual(t.type.fonts.map((f) => [f.family, f.file, f.weight, f.style]), [["North Sans", "fonts/NorthSans-Regular.ttf", "400", "normal"], ["North Sans", "fonts/NorthSans-BoldItalic.ttf", "700", "italic"]]);
  assert.equal(valueOf(t, "motion", "motion-curve"), "cubic-bezier(0.2, 0, 0, 1)");
  assert.equal(valueOf(t, "zIndex", "z-modal"), "1000");
  assert.ok(!/darker|BBBB/.test(r.files["tokens.json"]));
  assert.ok(r.notes.some((n) => /SCSS map/.test(n)) && r.notes.some((n) => /a border/.test(n)));
});

test("the same folder gives the same bytes, wherever it stands", (t) => {
  for (const name of ["tw3-shadcn", "tw4", "css-w3c", "hostile"]) {
    const d = folder(t, {}), to = path.join(d, name);
    fs.cpSync(fix(name), to, { recursive: true });
    const a = readCodeFolder(fix(name)), b = readCodeFolder(to);
    assert.deepEqual(Object.keys(a.files), Object.keys(b.files));
    for (const p of Object.keys(a.files)) assert.ok(Buffer.from(a.files[p]).equals(Buffer.from(b.files[p])), `${name} ${p}`);
    assert.deepEqual([a.title, a.found, a.notes], [b.title, b.found, b.notes]);
    const said = JSON.stringify([a.found, a.notes, a.files["README.md"], a.files["tokens.json"]]);
    for (const s of [FIX, d, os.homedir(), os.userInfo().username]) assert.ok(!said.includes(s), `${name} says ${s}`);
  }
});

test("a folder made to do harm: nothing runs, nothing gets out of a value, names are only names, secrets stay shut", (t) => {
  const d = folder(t, { "outside/secret.css": ":root{--outside:#abcabc}", "outside/Out.woff2": Buffer.concat([Buffer.from("wOF2"), Buffer.alloc(60)]), "outside/tokens/out.json": "{\"out\":{\"$value\":\"#abcabc\",\"$type\":\"color\"}}" });
  const at = path.join(d, "repo");
  fs.cpSync(fix("hostile"), at, { recursive: true });
  // links out of the folder, to a file and to a folder, and one round in a circle
  fs.symlinkSync(path.join(d, "outside", "secret.css"), path.join(at, "styles", "linked.css"));
  fs.symlinkSync(path.join(d, "outside", "tokens"), path.join(at, "tokens", "linked"));
  fs.symlinkSync(path.join(d, "outside", "Out.woff2"), path.join(at, "fonts", "Out.woff2"));
  fs.symlinkSync(at, path.join(at, "styles", "round"));
  // a secret behind an innocent name
  fs.writeFileSync(path.join(at, ".env"), "--env: #facade;");
  fs.symlinkSync(path.join(at, ".env"), path.join(at, "styles", "env.css"));
  fs.writeFileSync(path.join(at, "tokens", "deep.tokens.json"), "{\"a\":".repeat(100000) + "1" + "}".repeat(100000));
  fs.writeFileSync(path.join(at, "tokens", "deep-list.tokens.json"), "[".repeat(100000) + "]".repeat(100000));
  fs.writeFileSync(path.join(at, "tailwind.preset.js"), `module.exports = { theme: { extend: { colors: ${"{ a: ".repeat(100000)}1${"}".repeat(100000)} } } }`);
  if (process.platform !== "win32") for (const n of ["a\\b.css", "x\ny.css", "</style><script>.css", "NAME~1.css"]) fs.writeFileSync(path.join(at, "styles", n.replace(/\//g, "")), ":root { --odd-name: #010203; }");

  const r = readCodeFolder(at);
  assert.equal(globalThis.__openrenderRan, undefined, "the config did not run");
  sound(r);
  const text = JSON.stringify([r.files["tokens.json"], r.files["README.md"], r.notes, r.found, r.title]);
  assert.doesNotMatch(text, /<\/?(script|style|img)|evil\.example|javascript:|expression\(|url\(|onerror/i);
  assert.doesNotMatch(text, /abcabc|facade|badbad|SECRET|PRIVATE KEY|sk_live|plain text|etc\/passwd/, "nothing from outside, from a secret, or of a file's content");
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.a, undefined);
  const tk = tokensOf(r);
  const names = tk.color.tokens.map((x) => x.name);
  for (const n of ["ok", "last", "good", "shared-fine"]) assert.ok(names.includes(n), n);
  for (const n of ["polluted", "constructor", "__proto__", "css", "bad", "a", "b", "self", "run", "tpl", "call", "background", "shared-polluted"]) assert.ok(!names.includes(n), n);
  assert.deepEqual(tk.color.themes.map((x) => x.id), ["light"]);
  assert.deepEqual(tk.type.fonts, []);
  assert.deepEqual(Object.keys(r.files).filter((p) => p.startsWith("fonts/")), []);
  // of the logos only the one that only draws
  assert.deepEqual(Object.keys(r.files).filter((p) => p.startsWith("assets/")), ["assets/Logos/logo-fine.svg"]);
  // the component's page holds words, not markup; a file with a key in it isn't kept
  const page = r.files["components/Evil/README.md"];
  assert.doesNotMatch(page, /<\/?(script|style)|evil\.example|!\[|__proto__/i);
  assert.ok(r.files["components/Leaky/README.md"]);
  assert.equal(r.files["components/src/Leaky.tsx"], undefined);
  assert.ok(Object.keys(r.files).every((p) => !p.includes("__proto__")));
  // and it is said, by name
  const said = r.notes.join("\n");
  assert.match(said, /3 links lead out of the folder and were not followed: fonts\/Out\.woff2, styles\/linked\.css, tokens\/linked/);
  assert.match(said, /tailwind\.config\.js: \d entries are code/);
  assert.match(said, /in a circle, so left out: [^\n]*loop-a/);
  assert.match(said, /tokens\/broken\.json is not valid JSON/);
  assert.match(said, /Not font files by their first bytes, so left out: fonts\/fake\.woff2/);
  assert.match(said, /holds what looks like a key[^\n]*leaky\.tsx/);
});

test("an SVG comes along only when it just draws", () => {
  const why = (s) => svgProblem(Buffer.from(s));
  const S = "xmlns=\"http://www.w3.org/2000/svg\"";
  for (const ok of [`<svg ${S}><path d="M0 0"/></svg>`, `<?xml version="1.0"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "x.dtd"><svg ${S}><style>.a{fill:url(#g)}</style><g class="a"/></svg>`, `<svg ${S}><image href="data:image/png;base64,AAAA"/></svg>`]) assert.equal(why(ok), null, ok);
  for (const bad of [
    `<svg ${S}><SCRIPT>1</SCRIPT></svg>`, `<svg ${S}/onload=alert(1)>`, `<svg ${S}><path\nonclick='x()'/></svg>`, `<svg ${S}><set attributeName="href"/></svg>`, `<svg ${S}><use href="data:image/svg+xml;base64,AAAA"/></svg>`,
    `<svg ${S}><use href=&#104;ttps://x/a.svg /></svg>`, `<svg ${S}><style>a{background:ur\\6c(x)}</style></svg>`, `<svg ${S}><path style="fill:url( 'https://x/y' )"/></svg>`, `<svg ${S}><h:iframe xmlns:h="http://www.w3.org/1999/xhtml"/></svg>`,
    `<svg ${S}><!--><script>1</script>--></svg>`, `<?xml-stylesheet href="x.css"?><svg ${S}/>`, "<html></html>", "", `<svg ${S}><path d="`,
  ]) assert.ok(why(bad), bad);
  assert.ok(svgProblem(Buffer.from(`\ufeff<svg ${S}><script/></svg>`, "utf16le")), "another encoding");
});

test("themes as projects write them: dark first, media only, one theme, two files, a theme of its own file", (t) => {
  const read = (files) => tokensOf(readCodeFolder(folder(t, files)));
  let k = read({ "a.css": ":root { --bg: #000; --x: #111; } .light { --bg: #fff; }" });
  assert.deepEqual(k.color.themes.map((x) => x.id), ["dark", "light"]);
  assert.deepEqual(valueOf(k, "color", "bg"), { dark: "#000", light: "#fff" });
  k = read({ "a.css": ":root, .light { --bg: #fff; } @media (prefers-color-scheme: dark) { :root { --bg: #000; } } @media print { :root { --bg: #eee; } }" });
  assert.deepEqual(valueOf(k, "color", "bg"), { light: "#fff", dark: "#000" });
  k = read({ "a.css": ":root { --background: #0b0d10; --ink: #fff; }" });
  assert.deepEqual(k.color.themes, [{ id: "dark", name: "Dark" }], "one theme on a dark ground is a dark one");
  k = read({ "a.css": ":root { --bg: #777; } .light { --bg: #fff; } .dark { --ink: #eee; }" });
  assert.deepEqual(valueOf(k, "color", "bg"), { light: "#fff", dark: "#777" }, "dark keeps the value outside the themes");
  k = read({ "tokens/base.css": ":root { --bg: #fff; }", "tokens/dark.css": "html.dark { --bg: #000; }", "z/other.css": ":root { --bg: #abc; } .dark { --bg: #def; }" });
  assert.deepEqual(valueOf(k, "color", "bg"), { light: "#fff", dark: "#000" }, "a theme in a file of its own joins; another app's values don't");
  k = read({ "a.css": ":root { @media (prefers-color-scheme: dark) { --bg: #000; } --bg: #fff; &.theme-sea { --bg: #00f; } } .dark .panel { --bg: #f00; } .a.dark { --bg: #f0f; }" });
  assert.deepEqual(valueOf(k, "color", "bg"), { light: "#fff", dark: "#000", sea: "#00f" });
});

test("Tokens Studio, Style Dictionary and plain maps", (t) => {
  const read = (files) => tokensOf(readCodeFolder(folder(t, files)));
  let k = read({ "tokens.json": JSON.stringify({ $themes: [], $metadata: { tokenSetOrder: [] }, global: { blue: { value: "#1f5fa8", type: "color" }, md: { value: "16", type: "spacing" }, big: { value: "{md} * 2", type: "spacing" }, card: { value: [{ x: 0, y: 2, blur: 4, spread: 0, color: "rgba(0,0,0,0.2)", type: "dropShadow" }, { x: 0, y: 0, blur: 1, spread: 0, color: "{blue}", type: "innerShadow" }], type: "boxShadow" } }, dark: { blue: { value: "#6aa5ea", type: "color" } } }) });
  assert.deepEqual(valueOf(k, "color", "blue"), { light: "#1f5fa8", dark: "#6aa5ea" });
  assert.equal(valueOf(k, "spacing", "md"), "16px");
  assert.equal(valueOf(k, "spacing", "big"), "32px", "a sum is worked out");
  assert.deepEqual(valueOf(k, "shadow", "card"), { light: "0 2px 4px 0 rgba(0,0,0,0.2), inset 0 0 1px 0 #1f5fa8", dark: "0 2px 4px 0 rgba(0,0,0,0.2), inset 0 0 1px 0 #6aa5ea" });
  k = read({ "tokens/color.json": JSON.stringify({ color: { base: { red: { value: "#b42318", comment: "Only for harm" } }, bad: { value: "{color.base.red.value}" } } }) });
  assert.equal(k.color.tokens[0].usage, "Only for harm");
  assert.equal(valueOf(k, "color", "color-bad"), "{color-base-red}");
  k = read({ "theme.json": JSON.stringify({ name: "x", version: "1.0.0", colors: { gray: { light: "#eeeeee", dark: "#333333" }, note: "hello" }, fontSizes: { sm: 14 }, radii: { md: 8 }, fonts: { body: ["Inter", "sans-serif"] } }) });
  assert.deepEqual([valueOf(k, "color", "colors-gray-light"), valueOf(k, "color", "colors-gray-dark")], ["#eeeeee", "#333333"], "light and dark as shades stay names");
  assert.equal(valueOf(k, "radius", "radii-md"), "8px");
  assert.equal(k.type.families.body, "Inter, sans-serif");
});

test("Tailwind's own palette and what Tailwind wrote are left out; limits hold and are said", (t) => {
  const hues = "slate gray zinc neutral stone red orange amber yellow lime green emerald teal cyan sky blue".split(" ");
  const theme = `@theme { ${hues.flatMap((h) => [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((n) => `--color-${h}-${n}: #${String(n).padStart(6, "0")};`)).join(" ")} --color-brand: var(--color-blue-500); --color-sea-500: #0af; }`;
  let r = readCodeFolder(folder(t, { "app.css": theme, "public/out.css": "/*! tailwindcss v4.1.0 | MIT License */ :root { --color-x: #123; }" }));
  assert.deepEqual(tokensOf(r).color.tokens, [{ name: "color-brand", value: "#000500" }, { name: "color-sea-500", value: "#0af" }]);
  assert.ok(r.notes.some((n) => /default palette/.test(n)) && r.notes.some((n) => /Written by Tailwind.*public\/out\.css/.test(n)));

  r = readCodeFolder(folder(t, { "a.css": `:root { ${Array.from({ length: 700 }, (_, i) => `--c${i}: #${String(i).padStart(6, "0")};`).join(" ")} }`, "node_modules/x/b.css": ":root{--dep:#fff}", "dist/c.css": ":root{--built:#fff}", "big.css": `:root{--big:#fff}${" ".repeat(3000)}` }), { limits: { textFile: 2000 + 20 * 700 } });
  assert.equal(r.found.colors, 600);
  assert.ok(r.notes.some((n) => /left out: 10[01] colors/.test(n)), r.notes.join("\n"));
  assert.doesNotMatch(r.files["tokens.json"], /"dep"|"built"/);
  r = readCodeFolder(folder(t, { "a.css": ":root{--a:#fff}", "z/b.css": ":root{--b:#fff}", "z/c.css": ":root{--c:#fff}" }), { limits: { entries: 3 } });
  assert.equal(r.found.colors, 2);
  assert.ok(r.notes.some((n) => /more than 3 files/.test(n)));
  r = readCodeFolder(folder(t, { "a.css": `:root{--a:#fff}${" ".repeat(200)}` }), { limits: { textFile: 100 } });
  assert.ok(r.notes.some((n) => /so not read: a\.css/.test(n)));
});

test("an empty folder, a title of one's own, and what isn't a folder", (t) => {
  const d = folder(t, { "notes.txt": "hi" });
  const r = readCodeFolder(d, { title: " Mine <b> " });
  sound(r);
  assert.equal(r.title, "Mine b");
  assert.deepEqual(Object.keys(r.files), ["README.md", "tokens.json"]);
  assert.ok(r.notes.some((n) => /No design tokens or components were found/.test(n)));
  for (const x of [path.join(d, "notes.txt"), path.join(d, "gone")]) assert.throws(() => readCodeFolder(x), (e) => e.status === 400 && !e.message.includes(d));
});

test("the whole way: written into a design system, nothing is dropped and tokens.css has the variables", (t) => {
  const dirs = tempDirs();
  t.after(() => dirs.cleanup());
  const store = openStore({ dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir });
  const ds = openDs({ store });
  const asWritten = (files) => Object.fromEntries(Object.entries(files).map(([p, v]) => [p, Buffer.isBuffer(v) ? { base64: v.toString("base64") } : v]));
  for (const [name, has] of [
    ["tw3-shadcn", [/:root, \[data-theme="light"\] \{[^}]*--primary: hsl\(212 69% 39%\);/, /\[data-theme="dark"\] \{[^}]*--primary: hsl\(212 80% 66%\);/, /--ring: var\(--primary\);/, /--radius-md: 6px;/, /--font-sans: Inter, sans-serif;/, /\.text-hero \{[^}]*font-size: 3\.5rem/, /url\("fonts\/BrandDisplay-Bold\.woff2"\)/]],
    ["tw4", [/--background: oklch\(1 0 0\);/, /\[data-theme="sepia"\] \{\n {2}--background: #f4ecd8;/, /--radius-sm: 6px;/]],
    ["css-w3c", [/--action-primary: var\(--palette-blue-500\);/, /--space-1\\\.5: 6px;/, /\.type-heading \{/]],
    ["hostile", [/--ok: #1f5fa8;/]],
  ]) {
    const r = readCodeFolder(fix(name));
    const a = store.create({ type: "design-system", title: r.title });
    const w = ds.write(a.id, asWritten(r.files));
    assert.deepEqual(w.drops, []);
    assert.deepEqual(w.skipped, []);
    assert.deepEqual(w.wrote.slice().sort(), Object.keys(r.files).sort());
    const back = ds.read(a.id);
    assert.deepEqual([back.drops, back.notes, back.static], [[], [], null]);
    const css = back.files.find((f) => f.path === "tokens.css").text;
    for (const re of has) assert.match(css, re);
    // the only address in it is the one for the families named without a file
    assert.doesNotMatch(css.replace(/^@import url\("https:\/\/fonts\.googleapis\.com\/css2\?[\w+:;,&=.@-]+"\);$/m, ""), /<|javascript|evil\.example|@import|https?:/i);
    const comps = JSON.parse(back.files.find((f) => f.path === "manifest.json").text).components.map((c) => c.name);
    assert.equal(comps.length, r.found.components);
    // again, with nothing changed: the same tokens, byte for byte
    assert.equal(ds.readOne(a.id, "tokens.json").text, readCodeFolder(fix(name)).files["tokens.json"]);
  }
});

test("a component's own stylesheet comes along in components/bundle.css, and what a board on the system loads has it under its own styles", (t) => {
  const d = folder(t, {
    "src/styles/tokens.css": ":root { --color-primary: #1452a8; --radius-pill: 999px; }",
    "src/app.css": ".page { margin: 0 auto; }",
    "src/components/Button/Button.tsx": "/** The shop's one button. */\nexport function Button({ label, kind = \"primary\" }: { label: string; kind?: \"primary\" | \"ghost\" }) { return <button className={`cl-btn cl-btn--${kind}`}>{label}</button>; }\n",
    "src/components/Button/Button.css": "@import url(\"./reset.css\");\n.cl-btn { border-radius: var(--radius-pill); }\n.cl-btn--primary { background: var(--color-primary); color: #fff; }\n",
    "src/components/Card.tsx": "export function Card({ title }: { title: string }) { return <div className=\"card\">{title}</div>; }\n",
    "src/components/Card.module.css": ".card { padding: 16px; }\n",
    "src/components/Other.css": ".other { color: red; }\n",
  });
  const r = readCodeFolder(d);
  const bundle = r.files["components/bundle.css"];
  assert.ok(bundle, Object.keys(r.files).join(", "));
  assert.match(bundle, /\/\* Button: src\/components\/Button\/Button\.css \*\/\n@import[^\n]*\n\.cl-btn \{/);
  assert.match(bundle, /\/\* Card: src\/components\/Card\.module\.css \*\/\n\.card \{ padding: 16px; \}/);
  assert.doesNotMatch(bundle, /\.page|\.other/, "the app's own styles and a file of no component stay out");
  assert.match(r.files["components/Button/README.md"], /Its own styles \(`src\/components\/Button\/Button\.css`\) are in `components\/bundle\.css`/);
  sound(r);
  // Written into a system: tokens.css stays the tokens; what boards, slides and web pages load has the bundle after
  // them, in a layer, so a board's own styles win, and without the @import a layer can't hold.
  const dirs = tempDirs();
  t.after(() => dirs.cleanup());
  const store = openStore({ dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir });
  const ds = openDs({ store });
  const a = store.create({ type: "design-system", title: r.title });
  ds.write(a.id, r.files);
  assert.doesNotMatch(ds.cssFor(a.id), /cl-btn/);
  const use = ds.useCss(a.id);
  assert.ok(use.startsWith(ds.cssFor(a.id)), "the tokens first");
  assert.match(use, /@layer components \{[\s\S]*\.cl-btn--primary \{ background: var\(--color-primary\); color: #fff; \}[\s\S]*\}\n$/);
  assert.doesNotMatch(use, /@import/);
  const none = store.create({ type: "design-system", title: "Plain" });
  assert.equal(ds.useCss(none.id), ds.cssFor(none.id), "a system without a bundle loads its tokens alone");
  // A bundle of 2 MB of empty lines, or of @import lines without their ;, is read in a moment: the @import is taken out
  // line by line (across lines it took 16 s at 100 KB, holding a hosted instance).
  for (const odd of ["\n".repeat(2e6) + ".x{}", "@import x\n".repeat(2e5) + ".x{}"]) {
    ds.write(a.id, { "components/bundle.css": odd });
    const t0 = Date.now();
    assert.match(ds.useCss(a.id), /\.x\{\}\n\}\n$/);
    assert.ok(Date.now() - t0 < 1000, `${Date.now() - t0} ms`);
  }
});

test("a size a stylesheet puts in another family with @apply comes in with it", (t) => {
  const k = tokensOf(readCodeFolder(folder(t, {
    "tailwind.config.js": `module.exports = { theme: { extend: { fontFamily: { sans: ["Karla", "sans-serif"], serif: ["Charter", "serif"] }, fontSize: { body: ["15px", { lineHeight: "1.6" }], display: ["48px", { lineHeight: "1.1" }], lead: "17px" } } } };`,
    "app/globals.css": "@tailwind base;\n@layer base { body { @apply bg-white font-sans text-body; } h1 { @apply font-serif font-bold text-display; } .lead { @apply font-medium text-lead; } }",
  })));
  assert.equal(styleOf(k, "text-display").family, "serif");
  assert.deepEqual([styleOf(k, "text-body").family, styleOf(k, "text-lead").family], [undefined, undefined], "the family of the group, and a weight is no family");
});
