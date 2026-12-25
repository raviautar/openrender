// A design system from a tokens file, as a designer's Figma exports it (lib/tokens-in.mjs, lib/ds-from-code.mjs): the
// Tokens Studio plugin's sets, themes, references, sums, see-through and changed colours; Figma's own export of
// variables. Dropped on home, or an agent's import_file; on this computer and on the site.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { hosted } from "./fake-supabase.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { downloaded } from "../mcp/file-tools.mjs";
import { canImport, whyNot } from "../viewer/import-kinds.js";

const t = (value, type, more = {}) => ({ value, type, ...more }), change = (modify) => ({ $extensions: { "studio.tokens": { modify } } });
const STUDIO = {
  core: { violet: { 100: t("#E6DEFF", "color"), 600: t("#5B2BE0", "color"), 900: t("#1E1442", "color") }, white: t("#FFFFFF", "color"),
    space: { base: t("4", "spacing"), sm: t("{space.base} * 3", "spacing"), lg: t("({space.sm} + {space.base}) * 1.5", "spacing") }, corner: { card: t("20", "borderRadius") },
    font: { main: t("Avenir Next", "fontFamilies"), strong: t("Demi Bold", "fontWeights") } },
  "semantic/light": { ground: t("{violet.100}", "color", { description: "Behind everything" }), action: { main: t("{violet.600}", "color"),
    hover: t("{action.main}", "color", change({ type: "darken", value: "0.12", space: "lch" })), soft: t("{action.main}", "color", change({ type: "mix", value: "0.4", space: "srgb", color: "{white}" })),
    pale: t("{action.main}", "color", change({ type: "lighten", value: "0.2", space: "hsl" })), veil: t("{action.main}", "color", change({ type: "alpha", value: "0.4", space: "lch" })) },
    lift: t([{ color: "rgba({violet.900}, 0.06)", type: "dropShadow", x: "0", y: "2", blur: "4", spread: "0" }, { color: "rgba({action.main}, 0.28)", type: "innerShadow", x: "0", y: "6", blur: "16", spread: "0" }], "boxShadow") },
  "semantic/dark": { ground: t("{violet.900}", "color"), action: { main: t("#7B52F0", "color") } },
  type: { title: t({ fontFamily: "{font.main}", fontWeight: "{font.strong}", fontSize: "{space.base} * 4.5", lineHeight: "24", letterSpacing: "-1%" }, "typography") },
  $themes: [{ id: "1", name: "Light", selectedTokenSets: {} }], $metadata: { tokenSetOrder: ["core", "semantic/light", "semantic/dark", "type"] },
};
// what they come to: the changed colours are Chrome's own answer to lch(from …), color-mix() and hsl(from …), within 1 of 255
const near = (a, b) => assert.ok([1, 3, 5].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 1), `${a} is ${b}`);
function right(tokens) {
  const v = (f, n) => tokens[f].tokens.find((x) => x.name === n)?.value;
  assert.deepEqual(v("color", "ground"), { light: "{violet-100}", dark: "{violet-900}" });
  near(v("color", "action-hover").light, "#5128c2"); near(v("color", "action-hover").dark, "#6c48d0");
  near(v("color", "action-soft").light, "#9d80ec"); near(v("color", "action-pale").light, "#7c55e6");
  assert.equal(v("color", "action-veil").light, "#5b2be066");
  assert.deepEqual(["space-base", "space-sm", "space-lg"].map((n) => v("spacing", n)), ["4px", "12px", "24px"]);
  assert.deepEqual(v("shadow", "lift"), { light: "0 2px 4px 0 #1e14420f, inset 0 6px 16px 0 #5b2be047", dark: "0 2px 4px 0 #1e14420f, inset 0 6px 16px 0 #7b52f047" });
  const title = tokens.type.groups.flatMap((g) => g.styles).find((s) => s.name === "title");
  assert.deepEqual([title.fontSize, title.lineHeight, title.fontWeight, title.letterSpacing], ["18px", 24, 600, "-0.01em"]);
}

let S;
before(async () => { S = await startServer({ watch: false }); });
after(() => S.stop());
const bring = async (name, body) => { const r = await fetch(`${S.url}/api/artifacts/import?file=${encodeURIComponent(name)}`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
const tokensOf = async (id) => (await fetch(`${S.url}/a/${id}/files/project/tokens.json`)).json();

test("a Tokens Studio file dropped on home is a design system: references, sums, themes, shadows and changed colours worked out", async () => {
  const r = await bring("Lumen design-tokens (2).json", STUDIO);
  assert.deepEqual([r.status, r.body.type, r.body.title, r.body.skipped], [201, "design-system", "Lumen", []]);
  assert.deepEqual([r.body.found.colors, r.body.found.spacing, r.body.found.shadow, r.body.found.type], [10, 3, 1, 1]);
  right(await tokensOf(r.body.id));
  assert.match(await (await fetch(`${S.url}/a/${r.body.id}/files/project/tokens.css`)).text(), /--action-hover: #5128c2/);
});

test("Figma's own export of variables, and a plain W3C file", async () => {
  const c = (hex, n) => ({ $type: "color", $value: { colorSpace: "srgb", components: n, alpha: 1, hex } });
  const r = await bring("Brand.tokens.json", { brand: { sea: c("#1F5FA8", [0.1216, 0.3725, 0.6588]) }, page: { $type: "color", $value: "{brand.sea}" }, gap: { $type: "dimension", $value: { value: 12, unit: "px" } } });
  const j = await tokensOf(r.body.id);
  assert.equal(r.body.title, "Brand");
  assert.equal(j.color.tokens.find((x) => x.name === "page").value, "{brand-sea}");
  assert.ok(JSON.stringify(j).includes('"12px"'));
});

test("a JSON file that holds no tokens, or is cut off, makes nothing and says so", async () => {
  const many = async () => (await (await fetch(`${S.url}/api/artifacts`)).json()).length, was = await many();
  const people = await bring("people.json", [{ name: "Ann", age: 4 }]), cut = await bring("lumen.json", '{"core": {');
  assert.deepEqual([people.status, cut.status], [400, 400]);
  assert.match(people.body.error, /no design tokens in people\.json/);
  assert.match(cut.body.error, /lumen\.json isn't valid JSON: it may be cut off/);
  assert.equal(await many(), was);
  assert.ok(canImport({ name: "lumen-tokens.json" }) && canImport({ name: "Light.tokens" }));
  assert.match(whyNot({ name: "book.pdf", size: 3 }), /PDF/);
});

test("an agent's import_file takes one, and hears what is still to do", async () => {
  const client = { async call(method, p, body, { raw = false, type, file = false } = {}) {
    const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
    if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
    if (file) return { body: Buffer.from(await res.arrayBuffer()), ...downloaded(res.headers) };
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
  } };
  const T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
  const said = await T.call("import_file", { name: "lumen-tokens.json", content: JSON.stringify(STUDIO), title: "Lumen two" });
  assert.match(said, /^Made the design system "Lumen two" \([\w-]+\): 10 colours, 1 text style, 3 spacing steps, 1 corner size, 1 shadow/);
  assert.match(said, /write_design_system: README\.md/);
  const made = /\(([\w-]+)\)/.exec(said)[1];
  right(await tokensOf(made));
  // what it made is its own work: the README is written at once, without a read first
  assert.match(await T.call("write_design_system", { id: made, files: { "README.md": "# Lumen\nViolet, and calm.\n" } }), /^Wrote/);
  // where a call remembers nothing of the one before, the answer has what the next one needs
  const site = () => makeTools({ client, link: (p) => p, agent: () => "Tester", platform: "hosted" });
  const there = await site().call("import_file", { name: "lumen-tokens.json", content: JSON.stringify(STUDIO), title: "Lumen three" }), bases = JSON.parse(/^bases, to write them again: (.*)$/m.exec(there)[1]);
  assert.match(await site().call("write_design_system", { id: /\(([\w-]+)\)/.exec(there)[1], files: { "README.md": "# Lumen\nViolet, and calm.\n" }, bases }), /^Wrote/);
  // a file of passwords is still not taken, whatever its ending
  await assert.rejects(T.call("import_file", { name: "api-key-tokens.json", content: "{}" }), /looks like it holds keys or passwords/);
  await assert.rejects(T.call("import_file", { name: "tokens.csv", content: "a,b" }), /looks like it holds keys or passwords/);
});

test("on the site too: kept as the person's own, there on another instance", async (t) => {
  const w = hosted(t), ann = w.person("ann"), r = await ann.call("POST", "/api/artifacts/import?file=lumen-tokens.json", Buffer.from(JSON.stringify(STUDIO)), w.newHost());
  assert.equal(r.status, 201, JSON.stringify(r.body).slice(0, 300));
  const back = (await ann.call("GET", `/a/${r.body.id}/files/project/tokens.json`, null, w.newHost())).body;
  right(Buffer.isBuffer(back) || typeof back === "string" ? JSON.parse(back.toString()) : back);
});
