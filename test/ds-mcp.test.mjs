// Design systems over MCP (stdio) and the CLI: create one, write a small complete system in one call, read it README
// first, read a card, upload a font, the drops listed in the answer, a refused write that leaves it as it was, a
// design that uses it named in get_canvas, a comment on a row reaching wait_for_comments, and openrender ds / ds-write /
// ds-upload.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";

function mcp(env) {
  const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], { env: { ...process.env, OPENRENDER_PUBLIC_URL: "", ...env }, stdio: ["pipe", "pipe", "pipe"] });
  let buf = "", next = 1, stderr = "";
  const waiting = new Map();
  p.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const msg = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      waiting.get(msg.id)?.(msg);
      waiting.delete(msg.id);
    }
  });
  p.stderr.on("data", (d) => (stderr += d));
  const exited = new Promise((r) => p.on("exit", r));
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = next++;
    const t = setTimeout(() => reject(new Error(`no answer to ${method}; stderr: ${stderr}`)), 15000);
    waiting.set(id, (m) => { clearTimeout(t); resolve(m); });
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }) + "\n");
  });
  return {
    request,
    notify(method) { p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method }) + "\n"); },
    async tool(name, args) { const m = await request("tools/call", { name, arguments: args }); assert.ok(m.result, JSON.stringify(m)); return { isError: m.result.isError, text: m.result.content[0].text }; },
    async ok(name, args) { const r = await this.tool(name, args); assert.equal(r.isError, false, `${name}: ${r.text}`); try { return JSON.parse(r.text); } catch { return r.text; } },
    end() { p.stdin.end(); return exited; },
  };
}

function oa(args, { input } = {}) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...args], { env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "" } });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => resolve({ code, out, err }));
    if (input != null) p.stdin.end(input); else p.stdin.end();
  });
}

let S, C, id;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  C = mcp({ OPENRENDER_URL: S.url, OPENRENDER_DATA: S.dataDir });
  await C.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  C.notify("notifications/initialized");
});
after(async () => { await C.end(); await S.stop(); });
const api = async (method, p, body) => (await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })).json();

const FONT = Buffer.concat([Buffer.from("wOF2"), Buffer.alloc(40)]).toString("base64");
const SYSTEM = {
  "README.md": "Harbor is a calm, plain system for tools people use every day.\n\n## Visual foundations\n- Set body copy in `body` with `ink` on `surface`.",
  "tokens.json": JSON.stringify({
    name: "Harbor",
    color: { themes: [{ id: "light", name: "Light" }, { id: "dark", name: "Dark" }], tokens: [
      { name: "harbor", value: { light: "#1f5fa8", dark: "#6aa5ea" }, usage: "One primary action per screen" },
      { name: "surface", value: { light: "#ffffff", dark: "#10151c" }, usage: "The page" },
      { name: "ink", value: { light: "#14202e", dark: "#eef2f7" }, usage: "Body copy on `surface`." },
      { name: "glow", value: "var(--harbor)" },
    ] },
    type: { families: { sans: '"Brand Sans", system-ui, sans-serif' }, fonts: [{ family: "Brand Sans", file: "Brand.woff2", weight: "400" }],
      groups: [{ name: "Text", family: "sans", styles: [{ name: "body", fontSize: 15, lineHeight: 1.5 }, { name: "label", fontSize: 13, fontWeight: 600 }] }] },
    spacing: { tokens: [{ name: "space-1", value: 4 }, { name: "space-2", value: 8 }] },
    radius: { tokens: [{ name: "radius-md", value: 8 }] },
    shadow: { tokens: [{ name: "shadow-1", value: "0 1px 2px #0000001f" }, { name: "shadow-2", value: "0 4px 12px #00000029" }] },
  }),
  "fonts/Brand.woff2": { base64: FONT },
  "components/Button/README.md": "A button starts one action; use one primary button per screen.",
  "components/Button/preview.html": '<!-- @dsCard group="Actions" height=88 -->\n<button class="hb-btn">Save trip</button>',
  "components/bundle.css": ".hb-btn{background:var(--harbor);color:#fff;border:0;border-radius:var(--radius-md);padding:8px 14px}",
  "components/Cover/preview.html": "<!-- @dsCard height=288 -->\n<div style=\"height:288px;background:var(--surface)\"><h1 class=\"body\">Harbor</h1></div>",
  "assets/Logos/mark.svg": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="5"/></svg>',
};

test("the tools are listed; create_artifact makes a design system; list_artifacts shows it", async () => {
  const list = (await C.request("tools/list")).result.tools.map((t) => t.name);
  for (const n of ["get_design_system", "read_design_system_file", "write_design_system", "upload_design_system_asset", "use_design_system"]) assert.ok(list.includes(n), n);
  const made = await C.ok("create_artifact", { type: "design-system", title: "Harbor" });
  id = made.id;
  assert.equal(made.type, "design-system");
  const all = await C.ok("list_artifacts", {});
  assert.ok(all.some((a) => a.id === id && a.type === "design-system"));
});

test("write_design_system writes a small complete system and lists what it skipped", async () => {
  const text = await C.ok("write_design_system", { id, files: SYSTEM, note: "First cut" });
  assert.match(text, /^Wrote 8 files/);
  assert.match(text, /1 value skipped \(fix them in tokens\.json\):\n- color glow \(light\): var\(\) is not a value/);
  const sum = await C.ok("get_design_system", { id });
  assert.match(sum, /^Design system “Harbor”/);
  assert.match(sum, /Harbor is a calm, plain system/);
  assert.ok(sum.indexOf("Harbor is a calm") < sum.indexOf("Themes:"), "README first");
  assert.match(sum, /Type: 2 styles in 1 group \(body, label\)/);
  assert.match(sum, /- Button \[Actions\]: A button starts one action; use one primary button per screen\./);
  assert.match(sum, /Asset groups: Logos \(1\)/);
  const card = await C.ok("read_design_system_file", { id, path: "api/components/Button.md" });
  assert.match(card, /^# Button/);
  const font = await C.ok("read_design_system_file", { id, path: "project/fonts/Brand.woff2" });
  assert.match(font, /^\(binary, 44 bytes, base64\)/);
  const a = await api("GET", `/api/artifacts/${id}/ds`);
  assert.equal(a.index.lastChange.note, "First cut");
  assert.equal(a.index.lastChange.via, "agent");
});

test("a refused path leaves the system as it was; the wrong type is refused", async () => {
  const r = await C.tool("write_design_system", { id, files: { "README.md": "gone", "CLAUDE.md": "x" } });
  assert.equal(r.isError, true);
  assert.match(r.text, /CLAUDE\.md is a toolchain or agent file/);
  assert.match(await C.ok("read_design_system_file", { id, path: "README.md" }), /^Harbor is a calm/);
  const doc = (await C.ok("create_artifact", { type: "doc" })).id;
  const w = await C.tool("get_design_system", { id: doc });
  assert.match(w.text, /is a doc; this tool works on design systems/);
});

test("upload_design_system_asset adds a font to type.fonts", async () => {
  const t = await C.ok("upload_design_system_asset", { id, path: "fonts/Brand-Bold.woff2", base64: FONT, family: "Brand Sans" });
  assert.match(t, /Stored fonts\/Brand-Bold\.woff2 \(44 bytes\)/);
  assert.match(t, /Added to tokens\.json type\.fonts/);
  const tokens = JSON.parse(await C.ok("read_design_system_file", { id, path: "tokens.json" }).then((x) => (typeof x === "string" ? x : JSON.stringify(x))));
  assert.deepEqual(tokens.type.fonts.at(-1), { family: "Brand Sans", file: "fonts/Brand-Bold.woff2", weight: "700", style: "normal" });
});

test("use_design_system: get_canvas and get_deck name the system; a dashboard's look does too", async () => {
  const design = (await C.ok("create_artifact", { type: "design" })).id;
  const deck = (await C.ok("create_artifact", { type: "slides" })).id;
  assert.match(await C.ok("use_design_system", { id: design, system: id }), /uses the design system/);
  await C.ok("use_design_system", { id: deck, system: id });
  const c = await C.ok("get_canvas", { id: design });
  assert.match(String(c), /^Uses the design system “Harbor” \(\w+\): http:\/\/[^ ]+\/a\/\w+\. Its tokens\.css loads first in every board/);
  const d = await C.ok("get_deck", { id: deck });
  assert.equal(d.designSystem.id, id);
  const dash = (await C.ok("create_artifact", { type: "dashboard" })).id;
  await C.ok("edit_dashboard", { id: dash, writes: [{ op: "set", path: "dash/look", data: { system: { name: "Harbor", designSystem: id } } }] });
  assert.match(await C.ok("get_dashboard", { id: dash }), new RegExp(`Uses the design system Harbor \\(${id}\\)`));
  const off = await C.tool("use_design_system", { id: design, system: dash });
  assert.equal(off.isError, true);
});

test("a comment on a row reaches the agent with the system, the section and the row", async () => {
  const t = await api("POST", `/api/artifacts/${id}/comments`, { text: "A deeper blue", anchor: { ds: "colors", name: "harbor", what: "Color" } });
  await api("POST", `/api/artifacts/${id}/comments/${t.id}/send`, {});
  const got = await C.ok("wait_for_comments", { timeout_s: 5 });
  const th = got.threads.find((x) => x.thread === t.id);
  assert.deepEqual(th.anchor, { system: "Harbor", section: "colors", name: "harbor", what: "Color" });
  assert.match(got.next, /in a design system anchor\.section/);
});

test("the CLI: openrender ds, openrender ds-write, openrender ds-upload", async () => {
  const sum = await oa(["ds", id]);
  assert.equal(sum.code, 0, sum.err);
  assert.match(sum.out, /^Harbor \(\w+\) · http:\/\/[^\n]+\n\nHarbor is a calm/);
  const file = await oa(["ds", id, "api/tokens.md"]);
  assert.match(file.out, /^# Tokens: Harbor/);
  const w = await oa(["ds-write", id, "-"], { input: JSON.stringify({ files: { "guides/voice.md": "# Voice\n\nPlain words." }, note: "voice" }) });
  assert.equal(w.code, 0, w.err);
  assert.match(w.out, /^wrote 1, removed 0\n1 value skipped:\n  color glow \(light\): var\(\)/);
  const bad = await oa(["ds-write", id, "-"], { input: JSON.stringify({ "../x.md": "x" }) });
  assert.equal(bad.code, 1);
  assert.match(bad.err, /no empty, \. or \.\. parts/);
  const f = path.join(S.base, "logo.svg");
  fs.writeFileSync(f, "<svg xmlns='http://www.w3.org/2000/svg'/>");
  const up = await oa(["ds-upload", id, f, "assets/Logos/logo.svg"]);
  assert.equal(up.code, 0, up.err);
  assert.match(up.out, /^assets\/Logos\/logo\.svg\t\d+ bytes/);
  const help = await oa(["help"]);
  assert.match(help.out, /openrender ds <id> \[path\]/);
  const json = JSON.parse((await oa(["ds", id, "--json"])).out);
  assert.ok(json.files.some((x) => x.path === "guides/voice.md"));
});
