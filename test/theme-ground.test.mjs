// A deck's background is the deck's own (deck.json), set over what theme.css says. An agent that gives the theme its
// colours writes --slide-bg there with the others: the deck takes it, or the colour would never show.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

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
