// A plain text file (.txt) is a doc of its words wherever it comes in: on the home page, through an agent, sent in the
// call, and on the command line. Only one whose lines are plainly a table is a sheet, or one that goes into a sheet.
// Made-up content.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { tableText } from "../lib/sheet-in.mjs";

let S, T, dir;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  dir = path.join(S.base, "files");
  fs.mkdirSync(dir);
  const client = {
    async call(method, p, body, { type } = {}) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
      return res.json();
    },
  };
  T = makeTools({ client, link: (p) => p, agent: () => "Importer" });
});
after(async () => { await S.stop(); });

const put = (name, data) => { const p = path.join(dir, name); fs.writeFileSync(p, data); return p; };
const get = async (p) => (await fetch(S.url + p)).json();
const idIn = (s) => /\(([\w-]{8,})\)/.exec(s)[1];
const typeOf = async (id) => (await get(`/api/artifacts/${id}`)).type;
const home = async (name, data) => (await (await fetch(`${S.url}/api/artifacts/import?file=${encodeURIComponent(name)}`, { method: "POST", headers: { "content-type": "application/zip" }, body: data })).json()).type;
const cli = (...args) => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...args], { env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "", OPENRENDER_AGENT: "Shell" } });
  let out = "", err = "";
  p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
  p.on("close", (code) => resolve({ code, out, err }));
  p.stdin.end();
});

const WORDS = "Notes from the workshop\n\nTea, bread and two bikes, all paid.\nCall Ann, she knows the way.\n";
const FILES = [
  ["Notes.txt", WORDS, "doc"],
  ["Letter.txt", "Hello Bo,\nSee you soon,\nAnn,\n", "doc"],
  ["Prices.txt", "3,50\n4,25\n7,10\n", "doc"],
  ["Tabs.txt", "Item\tCost\nTea\t3\nJam\t9\n", "sheet"],
  ["Commas.txt", "Item,Cost,Note\nTea,3,\"green, loose\"\nJam,9,\n", "sheet"],
  ["Dutch.txt", "Datum;Bedrag\n03-01-2026;1.250,00\n18-01-2026;12,50\n", "sheet"],
];

test("a .txt is a doc of its words, a sheet when its lines are plainly a table: on the home page, through an agent, sent in the call and on the command line", async () => {
  for (const [name, text, want] of FILES) {
    assert.equal(await home(name, text), want, `home: ${name}`);
    const file = put(name, text), said = await T.call("import_file", { path: file });
    assert.match(said, new RegExp(`^Made the ${want} "${name.slice(0, -4)}"`), name);
    assert.equal(await typeOf(idIn(said)), want, `agent: ${name}`);
    const sent = await T.call("import_file", { name, content: text });
    assert.equal(await typeOf(idIn(sent)), want, `sent: ${name}`);
    const r = await cli("import", file);
    assert.equal(r.code, 0, r.err);
    assert.equal(await typeOf(idIn(r.out)), want, `command line: ${name}`);
  }
  // the table's cells are its own, whatever stands between them
  const id = idIn(await T.call("import_file", { path: path.join(dir, "Commas.txt") }));
  assert.deepEqual((await get(`/api/artifacts/${id}/sheet/values`)).rows.map((r) => r.slice(0, 3)), [["Item", "Cost", "Note"], ["Tea", "3", "green, loose"], ["Jam", "9", ""]]);
});

test("a .txt that goes into a sheet stays one, and one whose name says it holds keys isn't read", async () => {
  const { id } = JSON.parse(await T.call("create_artifact", { type: "sheet", title: "Book" })), file = put("List.txt", "Tea\nJam\n");
  assert.match(await T.call("import_file", { path: file, id }), /^Added to "Book"/);
  const r = await cli("import", file, "--into", id);
  assert.match(r.out, /^Added to "Book"/, r.err);
  const n = (await get("/api/artifacts")).length, keys = put("passwords.txt", "Tea\n");
  await assert.rejects(T.call("import_file", { path: keys }), /looks like it holds keys or passwords/);
  const no = await cli("import", keys);
  assert.notEqual(no.code, 0);
  assert.match(no.err, /looks like it holds keys or passwords/);
  assert.equal((await get("/api/artifacts")).length, n);
});

test("what counts as plainly a table", () => {
  const t = (s) => tableText(Buffer.from(s));
  assert.ok(!t("Item\tCost\n"), "one line");
  assert.ok(!t("Name,Town\nAnn,Utrecht\n"), "two lines with a comma are no proof");
  assert.ok(!t("Ann, Utrecht\nBo, Delft\nCas, Breda\n"), "a list with a space behind its commas");
  assert.ok(!t("Item,Cost\nTea,3\nJam,9,sweet\n"), "not the same number in every line");
  assert.ok(t("Item,Cost\r\nTea,3\r\n\r\nJam,9\r\n"), "an empty line between");
  // a long file is judged by its start, not by the line that is cut there
  assert.ok(t(`Item\tCost\n${`${"x".repeat(9000)}\t1\n`.repeat(20)}`));
});
