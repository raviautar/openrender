// What the skills say an agent can call is there and takes what they show: each tool named, each argument, and the
// examples themselves, run in the order a skill gives them. A skill that is wrong costs an agent its first try.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer, ROOT } from "./helpers.mjs";
import { makeTools, ToolError, TOOLS } from "../mcp/tools.mjs";
import { downloaded } from "../mcp/file-tools.mjs";

const by = new Map(TOOLS.map((t) => [t.name, t]));
const FILES = [...fs.readdirSync(path.join(ROOT, "skills")).map((d) => `skills/${d}/SKILL.md`).filter((f) => fs.existsSync(path.join(ROOT, f))), "AGENTS.md", "README.md"];
// Names in code ticks that look like a tool and aren't one.
const NOT_TOOLS = new Set(["look_at_times", "not_allowed", "no_file", "others_changed", "too_big", "growth_pct", "revenue_k", "sales_mln", "has_more", "new_draft", "node_modules", "mcp_servers", "signed_out", "no_key", "not_here", "read_only", "left_title", "right_title", "design_system", "copy_of", "theme_css"]);

// The parts between commas at the top level of "{...}", and where it ends.
function parts(s, i) {
  const out = [];
  let depth = 0, quote = null, cur = "", j = i + 1;
  for (; j < s.length; j++) {
    const c = s[j];
    if (quote) { if (c === quote) quote = null; } else if (c === '"') quote = c;
    else if ("{[(".includes(c)) depth++;
    else if ("}])".includes(c)) { if (!depth) break; depth--; }
    if (c === "," && !depth && !quote) { out.push(cur); cur = ""; } else cur += c;
  }
  return [...out, cur].map((p) => p.trim()).filter(Boolean);
}

test("every tool a skill names is there, and takes the arguments it shows", () => {
  const wrong = [];
  for (const f of FILES) {
    const s = fs.readFileSync(path.join(ROOT, f), "utf8"), line = (i) => `${f}:${s.slice(0, i).split("\n").length}`;
    for (const m of s.matchAll(/`([a-z]+(?:_[a-z]+)+)\b/g)) if (!by.has(m[1]) && !NOT_TOOLS.has(m[1])) wrong.push(`${line(m.index)} names ${m[1]}, which is no tool`);
    for (const m of s.matchAll(/\b([a-z]+(?:_[a-z]+)+) ?\{/g)) {
      const t = by.get(m[1]);
      if (!t) continue;
      const keys = parts(s, m.index + m[0].length - 1).map((p) => p.split(/[:?]/)[0].replace(/"/g, "").trim()).filter((k) => /^\w+$/.test(k));
      for (const k of keys) if (!Object.hasOwn(t.inputSchema.properties, k)) wrong.push(`${line(m.index)} gives ${m[1]} ${k}, which it doesn't take`);
    }
  }
  assert.deepEqual(wrong, []);
});

let S, T, dir;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-skills-"));
  T = makeTools({ link: (p) => p, agent: () => "Tester", client: { async call(method, p, body, { raw = false, type, file = false } = {}) {
    const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
    if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
    if (file) return { body: Buffer.from(await res.arrayBuffer()), ...downloaded(res.headers) };
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
  } } });
});
after(async () => { await S.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
const call = async (name, args) => { const s = await T.call(name, args); try { return JSON.parse(s); } catch { return s; } };
const make = async (type, title) => (await call("create_artifact", { type, title })).id;
// A skill's own example, word for word: its code block of this language that holds `has`.
function block(skill, lang, has = "") {
  const s = fs.readFileSync(path.join(ROOT, "skills", skill, "SKILL.md"), "utf8");
  const b = [...s.matchAll(/^(`{3,4})(\w*)\n([\s\S]*?)^\1$/gm)].map((m) => ({ lang: m[2], text: m[3] })).find((x) => x.lang === lang && x.text.includes(has));
  assert.ok(b, `the ${skill} skill has no ${lang} example with ${has}`);
  return b.text;
}
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

test("docs: the skill's chart and diagram draw, a placeholder is filled, the page is wide, it goes out", async () => {
  const id = await make("doc", "Plan"), s = fs.readFileSync(path.join(ROOT, "skills/docs/SKILL.md"), "utf8");
  for (const b of s.matchAll(/^```(chart|mermaid)\n[\s\S]*?^```$/gm)) {
    const r = await call("write_doc", { id, markdown: `# Plan\n\n${b[0]}\n` });
    assert.ok(!r.problems?.length, JSON.stringify(r.problems));
  }
  await call("edit_doc", { id, edits: [{ find: "# Plan", replace: "# Plan B" }] });
  await call("set_doc_page", { id, wide: true });
  await call("suggest_doc", { id, edits: [{ find: "Plan B", replace: "Plan C" }] });
  assert.match(await call("get_doc", { id, suggestions: true }), /replace “B” with “C”/);
  assert.match(await call("export_artifact", { id, format: "docx", path: dir + "/" }), /\.docx/);
});

test("slides: a slide from a layout, a look for the whole deck, part of a slide changed, moved, turned into a doc", async () => {
  const id = await make("slides", "Deck");
  await call("add_slide", { id, layout: "title", text: { title: "Churn fell by half" } });
  await call("set_deck", { id, theme_css: ":root{--name:#123456}", background: "var(--name)" });
  const d = (await (await fetch(`${S.url}/api/artifacts/${id}/deck`)).json()).deck, sl = d.slides.at(-1);
  await call("get_deck", { id, slide: sl.id, html: true });
  await call("edit_file", { id, path: `project/${sl.file}`, edits: [{ find: "Churn fell by half", replace: "Churn halved" }] });
  await call("update_slide", { id, slide: sl.id, notes: "Say it slowly", skip: false });
  await call("move_slide", { id, slide: sl.id, to: 1 });
  assert.ok((await call("turn_into", { id, to: "doc" })).id);
});

test("whiteboard: the skill's flow is drawn as it stands", async () => {
  const id = await make("whiteboard", "Flow"), flow = JSON.parse(block("whiteboard", "json", "Sign up"));
  await call("add_items", { ...flow, id });
  const b = (await (await fetch(`${S.url}/api/artifacts/${id}/board`)).json()).board;
  assert.equal(Object.keys(b.items).length, flow.items.length);
  assert.ok((await call("turn_into", { id, to: "doc" })).id);
});

test("design: the skill's board file is taken whole, a picture goes in by its path, tweaks and links work", async () => {
  const id = await make("design", "App"), at = path.join(dir, "mark.png");
  fs.writeFileSync(at, PNG);
  await call("add_board", { id, name: "Home", html: block("design", "html", "Details.dc.html"), w: 390, h: 844 });
  await call("write_file", { id, path: "assets/mark.png", from: at });
  await call("edit_file", { id, path: "project/Home.dc.html", edits: [{ find: "...the screen...", replace: "Hello" }] });
  await call("set_tweaks", { id, tweaks: [{ id: "accent", label: "Accent", type: "color", value: "#2f6bff" }] });
  assert.match(JSON.stringify(await call("get_tweaks", { id })), /accent/);
  assert.match(JSON.stringify(await call("open_url", { id, board: "Home", play: true })), /play/i);
});

test("design system: the skill's tokens.json is used whole, and a deck takes the system", async () => {
  const id = await make("design-system", "Brand"), tokens = block("design-system", "json", "\"Harbor\"");
  const said = await T.call("write_design_system", { id, files: { "tokens.json": tokens }, note: "First cut" });
  assert.match(said, /Nothing skipped/);
  const deck = await call("create_artifact", { type: "slides", title: "D", design_system: id });
  await call("use_design_system", { id: deck.id, system: id });
  assert.match(await call("search_artifacts", { id, query: "#1F5FA8" }).then(JSON.stringify), /tokens\.json/i);
});

test("sheets and data: cells, a sheet's dashboard, a source, the page, a draft", async () => {
  const sheet = await make("sheet", "Budget");
  await call("set_cells", { id: sheet, at: "A1", values: [["Item", "Cost"], ["Rent", 1200], ["Food", 400], ["Sum", "=SUM(B2:B3)"]] });
  await call("format_cells", { id: sheet, range: "A1:B1", bold: true });
  assert.match(await call("get_sheet", { id: sheet, range: "A1:B4", formulas: true }), /1,?600/);
  assert.ok((await call("turn_into", { id: sheet, to: "data" })).id);
  const id = await make("data", "Sales"), csv = path.join(dir, "sales.csv");
  fs.writeFileSync(csv, "month,boats\nJan,12\n");
  const up = await call("upload_dashboard_file", { id, from: csv });
  await call("edit_dashboard", { id, writes: [{ op: "set", path: "datasets/sales", data: { title: "Sales", source: { kind: "file", url: up.url, name: "sales.csv", format: "csv" } } }, { op: "set", path: "files/index.html", data: { text: block("data", "html", "vs-stage") } }] });
  assert.equal((await call("query_source", { id, dataset: "sales" })).rows, 1);
  const d = await call("edit_dashboard", { id, new_draft: { kind: "visual-short" }, writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>Short</h1>" } }] });
  assert.match(await call("get_dashboard", { id, draft: d.draft.split("/")[1] }), /Short/);
});

test("code, saved data, comments, undo: as their skills walk them", async () => {
  const c = await call("create_code", { kind: "code", language: "python", code: "print(1)\n", title: "One" });
  await call("edit_code", { id: c.id, edits: [{ find: "print(1)", replace: "print(2)" }] });
  const hash = /hash: (\w+)/.exec(await call("get_code", { id: c.id }))[1];
  await call("write_code", { id: c.id, code: "print(3)\n", base: hash });
  assert.match(await call("diff_code", { id: c.id }), /\+print\(3\)/);
  assert.match(await call("export_artifact", { id: c.id, path: dir + "/" }), /One\.py/);
  const page = await call("create_code", { kind: "html", code: "<!doctype html><h1>x</h1>", title: "Page" });
  await call("get_render_storage", { id: page.id });
  await call("set_render_storage", { id: page.id, entries: { todos: "[1]" } });
  assert.match(JSON.stringify(await call("get_render_storage", { id: page.id, key: "todos" })), /\[1\]/);
  const t = await call("add_comment", { id: c.id, text: "Why three?", on: { line: 1 } });
  await call("reply_to_comment", { id: c.id, thread: t.thread, text: "It's the third try.", resolve: true });
  await call("resolve_comment", { id: c.id, thread: t.thread, resolved: false });
  await call("undo_change", { id: c.id, writes: 1 });
  assert.ok((await call("list_changes", {})).length);
});

// An agent that opened only the docs or the sheets guide never saw how to answer: 150 to 240 words after a small change.
test("each type's guide sends the agent to the openrender one before it writes, and says how long its answer is", () => {
  for (const s of ["design", "whiteboard", "docs", "slides", "sheets", "data", "design-system", "code", "motion"]) {
    const top = fs.readFileSync(path.join(ROOT, `skills/${s}/SKILL.md`), "utf8").replace(/^---\n[\s\S]*?\n---\n/, "").slice(0, 1200);
    assert.match(top, /Read the openrender skill as well, before the first write/, s);
    assert.match(top, /under 90 words; after a change they asked for, 40 at most/, s);
  }
});

// A brand kit made as a design: its agent read only the general and the design guide, tried to fetch a font and drew the letters by hand.
test("the guide every agent reads says that a logo's name is set in its typeface by the tools, and that a brand kit is a design system", () => {
  const guide = fs.readFileSync(path.join(ROOT, "skills/openrender/SKILL.md"), "utf8");
  assert.match(guide, /A logo's name is set in a typeface, not drawn letter by letter.*<text font-family=.*in `assets\/`, in any kind/);
  for (const g of [guide, fs.readFileSync(path.join(ROOT, "skills/design-system/SKILL.md"), "utf8")]) assert.match(g, /the one thing only they could have.* a letter that is their work .* outline, so it keeps its height, weight and place and still reads as the letter at once/i);
  assert.match(guide, /A brand kit.* is a `design-system`/);
  assert.match(fs.readFileSync(path.join(ROOT, "skills/design-system/SKILL.md"), "utf8"), /^1\. `create_artifact \{type: "design-system", title, about\}` before you gather, decide or look for anything, and give the link/m);
  for (const f of ["mcp/server.mjs", "site/lib/supabase/agent.mjs"]) assert.match(fs.readFileSync(path.join(ROOT, f), "utf8"), /design systems \(a brand kit is one\)/, f);
});

test("a whole product: the plan stands on the canvas first, what screens share is one file; a comments round ends in two lines", () => {
  const read = (n) => fs.readFileSync(path.join(ROOT, `skills/${n}/SKILL.md`), "utf8"), design = read("design");
  assert.match(design, /The plan first, on the canvas.*`board\.add \{name, title, w, h\}` without html.*Not drawn yet/);
  assert.match(design, /What the screens share in one file.*assets\/app\.css/);
  assert.match(design, /leaves no hole/);
  assert.match(read("comments"), /two lines in the chat, 40 words at most.*isn't said again/);
});

// A price page headed "Which course is for you?", a chart whose bars didn't show the number in its heading, and pale grey under all of it: the older version was liked better in 9 of 10.
test("the general guide: the heading is the answer and the chart shows its number; no pale grey ground; the file for others is offered once", () => {
  const guide = fs.readFileSync(path.join(ROOT, "skills/openrender/SKILL.md"), "utf8");
  assert.match(guide, /\*\*The heading is the answer\*\*, true and whole when somebody reads only that/);
  assert.match(guide, /the chart shows the very number the heading names/);
  assert.match(guide, /all they choose between stands in the first view, on a phone too, each as itself with its price on it/);
  assert.match(guide, /a pale grey, grey-green or grey-blue ground .* One colour on it is full and bright/);
  assert.match(guide, /not again after every change, unless they ask/);
});

// Forms made for a pen had boxes to tick of 3 mm and rows to sign in of one line; on slides the words that explain the picture were 32 to 44 of 1,080.
test("a form for a pen has room for a hand, and the words that explain a slide's picture are read from the last row", () => {
  const read = (n) => fs.readFileSync(path.join(ROOT, `skills/${n}/SKILL.md`), "utf8");
  assert.match(read("docs"), /by pen has room for a hand.*signs or describes something gets a `<br>`.*A box to tick is `\[☐\]\{size=18\}`/);
  assert.match(read("slides"), /read from the last row: the words that explain its picture .* `t-h2` at least/);
});

// Every dashboard came with three to five tiles, charts and a table of the same figures, brick red with grey bars on white, and its link after 45 to 58 s of sums.
test("the dashboard guide: the page is there before the sums, nothing says a chart's figures again, and its look is the business's", () => {
  const guide = fs.readFileSync(path.join(ROOT, "skills/data/SKILL.md"), "utf8");
  assert.match(guide, /^1\. `create_artifact \{type: "data", title, about\}` before you work anything out, a script over their file included, and give the link/m);
  assert.match(guide, /Beside them only what neither the sentence nor a chart says.* never the charts' numbers over again\. It ends with what is to be settled or done/);
  assert.match(guide, /The page's heading is one sentence from the rows, large/);
  assert.match(guide, /The amounts stand on its bars or points/);
  assert.match(guide, /the next chart goes into that one .* the average hides it/);
  assert.match(guide, /not a brick or orange red with grey bars on white.*`pageColor` a light tint as #hex, `font` the one that suits them/);
  assert.doesNotMatch(guide, /then the detail table|headline figures, charts, a table/);
});
