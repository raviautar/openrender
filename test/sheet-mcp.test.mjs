// The MCP sheet tools over stdio: create a sheet, write and read cells, format, edit with ops, errors that leave the
// sheet as it was, a person and the agent writing at once, a comment on a cell, versions and restore.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT, ageLastVersion } from "./helpers.mjs";

function mcp(env) {
  const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], {
    env: { ...process.env, OPENRENDER_PUBLIC_URL: "", ...env }, stdio: ["pipe", "pipe", "pipe"],
  });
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
    async tool(name, args) {
      const m = await request("tools/call", { name, arguments: args });
      assert.ok(m.result, JSON.stringify(m));
      return { isError: m.result.isError, text: m.result.content[0].text };
    },
    async ok(name, args) {
      const r = await this.tool(name, args);
      assert.equal(r.isError, false, `${name}: ${r.text}`);
      try { return JSON.parse(r.text); } catch { return r.text; }
    },
    async err(name, args) {
      const r = await this.tool(name, args);
      assert.equal(r.isError, true, `${name}: ${r.text}`);
      return r.text;
    },
    end() { p.stdin.end(); return exited; },
  };
}

let S, C;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  C = mcp({ OPENRENDER_URL: S.url, OPENRENDER_DATA: S.dataDir, OPENRENDER_AGENT_NAME: "Test agent" });
  await C.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  C.notify("notifications/initialized");
});
after(async () => { await C.end(); await S.stop(); });

const api = async (method, p, body) => {
  const res = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json() };
};

test("the sheet tools are listed, and create_artifact makes a sheet", async () => {
  const tools = (await C.request("tools/list")).result.tools;
  for (const n of ["get_sheet", "set_cells", "edit_sheet"]) assert.ok(tools.some((t) => t.name === n), n);
  assert.ok(JSON.stringify(tools.find((t) => t.name === "create_artifact").inputSchema).includes("sheet"));
  const a = await C.ok("create_artifact", { type: "sheet", title: "Agent sheet" });
  // A file goes into the sheet just made (a small model made a second one beside it, and the first stayed empty), in
  // the place of its untouched first tab.
  assert.match(a.tell, new RegExp(`import_file with id ${a.id}`));
  const f = await C.ok("create_artifact", { type: "sheet", title: "From a file" }), csv = path.join(S.dataDir, "expenses.csv");
  fs.writeFileSync(csv, "Date,Amount\n2026-01-02,12.50\n");
  await C.request("tools/call", { name: "import_file", arguments: { path: csv, id: f.id } });
  assert.deepEqual((await (await fetch(`${S.url}/api/artifacts/${f.id}/sheet`)).json()).book.sheets.map((x) => x.name), ["expenses"]);
  assert.equal(a.type, "sheet");
});

test("set_cells writes values and formulas; get_sheet shows the numbers and the formulas", async () => {
  const a = await C.ok("create_artifact", { type: "sheet", title: "Costs" });
  const set = await C.ok("set_cells", { id: a.id, at: "A1", values: [["Item", "Cost"], ["Tea", 3.5], ["Cake", "$4"], ["Total", "=SUM(B2:B3)"]] });
  assert.match(set, /Set A1:B4/);
  assert.match(set, /Total\s*\|\s*\$?7\.5/);
  const got = await C.ok("get_sheet", { id: a.id, formulas: true });
  assert.match(got, /Used A1:B4/);
  assert.match(got, /B4 =SUM\(B2:B3\)/);
  const v = (await api("GET", `/api/artifacts/${a.id}/sheet/values`)).data;
  assert.match(v.rows[3][1], /^\$?7\.50?$/);
  assert.match(got, new RegExp(v.rows[3][1].replace(/[$.]/g, "\\$&")));
});

test("format_cells and edit_sheet: formats, a table, a sort, a chart, a frozen row", async () => {
  const a = await C.ok("create_artifact", { type: "sheet", title: "Runs" });
  await C.ok("set_cells", { id: a.id, at: "A1", values: [["Day", "km"], ["Mon", 3], ["Tue", 8], ["Wed", 5]] });
  assert.match(await C.ok("format_cells", { id: a.id, range: "A1:B1", bold: true, fill: "#e8f0fe", borders: "bottom" }), /Formatted A1:B1/);
  await C.ok("format_cells", { id: a.id, range: "B2:B4", fmt: "0.0" });
  const r = await C.ok("edit_sheet", { id: a.id, ops: [
    { op: "table.add", range: "A1:B4", name: "Runs" },
    { op: "freeze", rows: 1 },
    { op: "chart.add", type: "line", range: "A1:B4", title: "Distance" },
  ] });
  assert.equal(r.applied, 3);
  const tableId = r.made.find((x) => x.startsWith("table.add")).split(" ")[1];
  await C.ok("edit_sheet", { id: a.id, ops: [{ op: "sort", table: tableId, by: [{ col: "B", desc: true }] }] });
  const got = await C.ok("get_sheet", { id: a.id, formats: true });
  assert.match(got, /2 \| Tue\s*\| 8\.0/);
  assert.match(got, /Tables: .*Runs.*A1:B4/);
  assert.match(got, /Charts: .* line of A1:B4 “Distance”/);
  assert.match(got, /Frozen: 1 row/);
  assert.match(got, /A1:B1 .*"b":true/);
});

test("a bad op list changes nothing and says why", async () => {
  const a = await C.ok("create_artifact", { type: "sheet", title: "Safe" });
  await C.ok("set_cells", { id: a.id, at: "A1", values: [[1, 2]] });
  const bad = await C.tool("edit_sheet", { id: a.id, ops: [{ op: "cells.set", at: "A1", values: [[99]] }, { op: "merge", range: "C1" }] });
  assert.equal(bad.isError, true);
  assert.match(bad.text, /merge two or more cells/);
  const v = (await api("GET", `/api/artifacts/${a.id}/sheet/values`)).data;
  assert.deepEqual(v.rows, [["1", "2"]]);
  const notSheet = await C.tool("get_sheet", { id: (await C.ok("create_artifact", { type: "doc", title: "D" })).id });
  assert.equal(notSheet.isError, true);
});

test("a person and the agent write different cells at the same time and neither loses work", async () => {
  const a = await C.ok("create_artifact", { type: "sheet", title: "Together" });
  const person = (async () => {
    for (let i = 1; i <= 20; i++) await api("POST", `/api/artifacts/${a.id}/sheet/ops`, { ops: [{ op: "cells.set", at: `A${i}`, values: [[i]] }], client: "page" });
  })();
  const agent = (async () => {
    for (let i = 1; i <= 20; i++) await C.ok("set_cells", { id: a.id, at: `C${i}`, values: [[`=A${i}*10`]] });
  })();
  await Promise.all([person, agent]);
  const v = (await api("GET", `/api/artifacts/${a.id}/sheet/values?range=A1:C20`)).data;
  for (let i = 1; i <= 20; i++) assert.deepEqual([v.rows[i - 1][0], v.rows[i - 1][2]], [String(i), String(i * 10)], `row ${i}`);
  const got = await C.ok("get_sheet", { id: a.id, range: "A20:C20" });
  assert.match(got, /20 \| 20\s*\|\s*\| 200/);
  // all of it within a minute: one version, naming both
  const vs = (await api("GET", `/api/artifacts/${a.id}/sheet/versions`)).data;
  assert.equal(vs.length, 1);
  assert.deepEqual(vs[0].authors.map((x) => x.kind).sort(), ["agent", "person"]);
  const listed = (await C.ok("list_versions", { id: a.id }))[0], by = listed.by;
  assert.deepEqual(by.split(", ").map((x) => /\(agent\)$/.test(x)).sort(), [false, true], by);
  // and its kind says both, so an agent that looks for the person's changes by kind finds this one (it said "agent")
  assert.deepEqual(listed.kind.split(", ").sort(), ["agent", "person"]);
});

test("the agent writes over a cell the person just filled: what they had is in the history, and its other cells share their version", async () => {
  const a = await C.ok("create_artifact", { type: "sheet", title: "Mine" }), url = `/api/artifacts/${a.id}/sheet`;
  const type = (at, v) => api("POST", `${url}/ops`, { ops: [{ op: "cells.set", at, values: [[v]] }], client: "page" });
  const count = async () => (await api("GET", `${url}/versions`)).data.length;
  await type("B2", "rent 1200");
  await C.ok("set_cells", { id: a.id, at: "C2", values: [["checked"]] });
  assert.equal(await count(), 1);
  const over = { id: a.id, at: "A1", values: [["x", "y"], ["z", "rent 1300"]] }, no = await C.tool("set_cells", over);
  assert.equal(no.isError, true, "it hasn't seen the rent");
  assert.match(no.text, /B2: “rent 1200”/);
  assert.equal(await count(), 1);
  await C.ok("set_cells", { ...over, confirm: /confirm: "(\w+)"/.exec(no.text)[1] });
  assert.equal(await count(), 2);
  const past = (await api("GET", `${url}/versions`)).data[1];
  const then = (await api("GET", `${url}/versions/${past.id}`)).data;
  assert.equal(then.sheets.s1.cells.B2.v, "rent 1200");
  // Its own cells, and cells it only wrote beside, go on in that version.
  await C.ok("set_cells", { id: a.id, at: "B2", values: [["rent 1400"]] });
  assert.equal(await count(), 2);
  // Rows put in above: the person's cell isn't where it was, so any write on that sheet counts.
  await type("D5", "mine");
  await C.ok("edit_sheet", { id: a.id, ops: [{ op: "rows.insert", sheet: "s1", at: 1, count: 1 }] });
  assert.equal(await count(), 3);
});

test("a comment on a cell reaches the agent with its value and formula; the agent answers and resolves it", async () => {
  const a = await C.ok("create_artifact", { type: "sheet", title: "Checked" });
  await C.ok("set_cells", { id: a.id, at: "A1", values: [[2], [3], ["=SUM(A1:A2)"]] });
  const cm = await api("POST", `/api/artifacts/${a.id}/comments`, { text: "Is this right?", anchor: { sheet: "s1", cell: "A3" }, page: "s1" });
  assert.equal(cm.status, 201, JSON.stringify(cm.data));
  const w = await C.ok("list_comments", { id: a.id });
  const t = w.find((x) => x.thread === cm.data.id);
  assert.deepEqual([t.anchor.cell, t.anchor.sheetName, t.anchor.value, t.anchor.formula], ["A3", "Sheet1", "5", "=SUM(A1:A2)"]);
  await C.ok("reply_to_comment", { id: a.id, thread: t.thread, text: "Yes: 2 + 3.", resolve: true });
  const list = (await api("GET", `/api/artifacts/${a.id}/comments`)).data;
  const thread = (Array.isArray(list) ? list : list.threads).find((x) => x.id === cm.data.id);
  assert.equal(thread.resolved, true);
  assert.equal(thread.messages.at(-1).text, "Yes: 2 + 3.");
  const bad = await api("POST", `/api/artifacts/${a.id}/comments`, { text: "x", anchor: { sheet: "s1", cell: "not a cell" } });
  assert.equal(bad.status, 400);
});

test("list_versions and restore_version work on a sheet", async () => {
  const a = await C.ok("create_artifact", { type: "sheet", title: "History" });
  await api("POST", `/api/artifacts/${a.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["first"]] }] });
  ageLastVersion(S.dataDir, a.id, ".sheet-history");
  await C.ok("get_sheet", { id: a.id });
  await C.ok("set_cells", { id: a.id, at: "A1", values: [["agent wrote this"]] });
  const vs = await C.ok("list_versions", { id: a.id });
  assert.equal(vs.length, 2);
  assert.equal(vs[0].kind, "agent");
  const r = await C.ok("restore_version", { id: a.id, version: vs[1].version });
  assert.equal(r.restored, vs[1].version);
  const v = (await api("GET", `/api/artifacts/${a.id}/sheet/values`)).data;
  assert.deepEqual(v.rows, [["first"]]);
  assert.equal((await C.ok("list_versions", { id: a.id })).length, 3);
});

test("a view read or exported has totals of its own rows, and says what they are in the sheet", async () => {
  const { id } = await C.ok("create_artifact", { type: "sheet", title: "Costs" });
  await C.tool("set_cells", { id, at: "A1", values: [["Name", "Open", "Cost"], ["a", "yes", 10], ["b", "no", 20], ["c", "yes", 30], [null, null, null], ["Total", null, "=SUBTOTAL(9,C2:C4)"], ["With tax", null, "=C6*2"]] });
  await C.tool("edit_sheet", { id, ops: [{ op: "table.add", range: "A1:C4", id: "t1" }, { op: "view.add", name: "Open", table: "t1", filters: [{ col: "B", values: ["yes"] }] }] });
  const seen = (await C.tool("get_sheet", { id, view: "Open" })).text;
  assert.match(seen, /Total +\| +\| 40/);
  assert.match(seen, /With tax +\| +\| 80/);
  assert.match(seen, /The totals count this view's rows\. In the sheet they count everyone's: C6 60/);
  const all = (await C.tool("get_sheet", { id })).text;
  assert.match(all, /Total +\| +\| 60/);
  assert.doesNotMatch(all, /count/);
  const csv = async (q) => (await (await fetch(`${S.url}/api/artifacts/${id}/sheet/export?format=csv${q}`)).text()).replace(/\r\n/g, " ").trim();
  assert.equal(await csv("&view=Open"), "Name,Open,Cost a,yes,10 c,yes,30 ,, Total,,40 With tax,,80");
  assert.match(await csv(""), /Total,,60 With tax,,120/);
});

test("views, groups, moves and find and replace through the tools; a view read and exported in its own order", async () => {
  const { id } = await C.ok("create_artifact", { type: "sheet", title: "Tasks" });
  const edit = (...ops) => C.tool("edit_sheet", { id, ops });
  await C.tool("set_cells", { id, at: "A1", values: [["Task", "State", "Points"], ["write", "open", 3], ["test", "done", 1], ["ship", "open", 8], ["rest", "done", 2]] });
  let r = await edit({ op: "table.add", range: "A1:C5", id: "t1" }, { op: "view.add", name: "Still open", table: "t1", filters: [{ col: "B", values: ["open"] }], sort: [{ col: "C", desc: true }] });
  assert.ok(!r.isError, r.text);
  const at = (text) => text.split("\n").filter((l) => /^\s*\d+ \| /.test(l)).map((l) => l.trim().split(/\s*\|\s*/).slice(0, 2).join(" "));
  r = await C.tool("get_sheet", { id, view: "still open" });
  assert.deepEqual(at(r.text), ["1 Task", "4 ship", "2 write"], r.text);
  assert.match(r.text, /as the view “Still open” shows it/);
  assert.equal(at((await C.tool("get_sheet", { id })).text).length, 5);
  assert.match((await C.tool("get_sheet", { id, view: "nope" })).text, /no view "nope".*Still open/);
  const csv = async (q) => { const x = await fetch(`${S.url}/api/artifacts/${id}/sheet/export?format=csv${q}`); return [decodeURIComponent(x.headers.get("content-disposition").split("''")[1]), (await x.text()).replace(/\r\n/g, " ").trim()]; };
  assert.deepEqual(await csv("&view=Still%20open"), ["Tasks - Still open.csv", "Task,State,Points ship,open,8 write,open,3"]);
  assert.equal((await csv(""))[1].split(" ").length, 5);
  r = await edit({ op: "rows.move", at: 5, to: 2 }, { op: "rows.group", at: 3, count: 2 }, { op: "rows.fold", at: 3, closed: true }, { op: "cells.replace", find: "open", replace: "todo" });
  assert.ok(!r.isError, r.text);
  r = await C.tool("get_sheet", { id });
  assert.deepEqual(at(r.text), ["1 Task", "2 rest", "3 write", "4 test", "5 ship"]);
  assert.match(r.text, /Groups: 3:4 \(closed\)/);
  assert.match(r.text, /Views .*“Still open”/);
  assert.match((await C.tool("sheet_functions", { search: "XLOOKUP" })).text, /^XLOOKUP\(/);
  assert.match((await C.tool("sheet_functions", { search: "no such thing" })).text, /no function has/);
});

test("an agent fills a range from a file, refreshes it (rows going in over what is under it, nothing written for the same rows), and the CLI does the same", async () => {
  const fs = await import("node:fs"), os = await import("node:os"), { execFile } = await import("node:child_process");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "oa-src-")), file = path.join(dir, "people.csv");
  const { id } = await C.ok("create_artifact", { type: "sheet", title: "Feed" });
  const at = async (a) => (await (await fetch(`${S.url}/api/artifacts/${id}/sheet/values?range=${a}`)).json()).rows[0][0];
  fs.writeFileSync(file, "Name,Amount\nAnn,12\n");
  let r = await C.tool("fill_from_source", { id, path: file, at: "B2" });
  assert.ok(!r.isError, r.text);
  assert.match(r.text, /Filled B2:C3 with 1 row;/);
  const src = /source id is (\S+)\./.exec(r.text)[1];
  assert.match((await C.tool("get_sheet", { id })).text, new RegExp(`Filled from elsewhere.*${src} B2:C3 from the file people.csv, last read 20`));
  await C.tool("set_cells", { id, at: "B4", values: [["mine"]] });
  fs.writeFileSync(file, "Name,Amount\nAnn,12\nBo,13\n");
  // a longer file with something typed right under it: rows go in for the new one, and what was typed goes down
  r = await C.tool("fill_from_source", { id, source: src, path: file });
  assert.ok(!r.isError, r.text);
  assert.match(r.text, /Refreshed B2:C4 with 2 rows/);
  assert.equal(await at("B5"), "mine");
  // the same again: nothing is written
  r = await C.tool("fill_from_source", { id, source: src, path: file });
  assert.match(r.text, /Nothing changed in B2:C4: It gives the same rows/);
  // a file as Excel saves plain CSV, in Windows' letters
  fs.writeFileSync(file, Buffer.from("Name,Amount\nZo\u00eb,5\n", "latin1"));
  const other = await C.ok("create_artifact", { type: "sheet", title: "Names" });
  r = await C.tool("fill_from_source", { id: other.id, path: file, at: "A1" });
  assert.ok(!r.isError, r.text);
  assert.equal((await (await fetch(`${S.url}/api/artifacts/${other.id}/sheet/values?range=A2`)).json()).rows[0][0], "Zo\u00eb");
  for (const [args, why] of [[{ id }, /give url or path/], [{ id, path: path.join(dir, "x.xlsx") }, /import_file brings an Excel file in/], [{ id, path: path.join(dir, "no.csv") }, /there is no file .*no\.csv/], [{ id, url: "http://127.0.0.1:1/" }, /private or local/], [{ id, source: "zz", url: "https://example.invalid" }, /no source "zz"/]]) {
    r = await C.tool("fill_from_source", args);
    assert.ok(r.isError);
    assert.match(r.text, why);
  }
  const cli = (...a) => new Promise((ok) => execFile(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...a], { env: { ...process.env, OPENRENDER_URL: S.url } }, (e, out, err) => ok({ code: e?.code || 0, out, err })));
  fs.writeFileSync(file, "Name,Amount\nCy,1\n");
  let c = await cli("sheet-refresh", id, "--file", file);
  assert.match(c.out, /\tB2:C3\t1 row\t/, c.err);
  assert.equal(await at("B4"), "");
  c = await cli("sheet-fill", id, file, "--at", "H1");
  assert.match(c.out, /\tH1:I2\t1 row\t/, c.err);
  c = await cli("sheet-refresh", id);
  assert.match(c.err, /say which/);
  fs.rmSync(dir, { recursive: true });
});

test("an agent's write after someone moved the rows it read is refused before anything is written, and only then", async () => {
  const a = await C.ok("create_artifact", { type: "sheet", title: "Moved" });
  const rows = async () => (await api("GET", `/api/artifacts/${a.id}/sheet/values`)).data.rows;
  await C.ok("set_cells", { id: a.id, at: "A1", values: [["Tea"], ["Milk"]] });
  const base = /^base: (\S+)$/m.exec(await C.ok("get_sheet", { id: a.id }))[1];
  await C.ok("edit_sheet", { id: a.id, ops: [{ op: "rows.insert", at: 1 }] });
  await C.ok("set_cells", { id: a.id, at: "B2", values: [[3]] });      // its own
  await api("POST", `/api/artifacts/${a.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "C1", values: [["x"]] }], client: "page" });
  await C.ok("set_cells", { id: a.id, at: "B2", values: [[3]] });      // a cell written moves nothing
  await api("POST", `/api/artifacts/${a.id}/sheet/ops`, { ops: [{ op: "rows.insert", at: 2, count: 2 }], client: "page" });
  const was = await rows();
  assert.match(await C.err("set_cells", { id: a.id, at: "B3", values: [[4]] }), /Nothing was written: somebody put in, took out or sorted rows or columns after you read the sheet, so B3 is B5 now\. Read it again/);
  assert.match(await C.err("edit_sheet", { id: a.id, ops: [{ op: "cells.clear", range: "B2:B9" }] }), /Nothing was written/);
  assert.match(await C.err("format_cells", { id: a.id, range: "B3", bold: true }), /Nothing was written/);
  assert.deepEqual(await rows(), was);
  await C.ok("edit_sheet", { id: a.id, ops: [{ op: "sheet.add", name: "More" }] });      // names no cell
  await C.ok("get_sheet", { id: a.id });
  const w = await C.ok("set_cells", { id: a.id, at: "B5", values: [[4]] });
  // Given a base, that one counts: each of an agent's requests stands alone on the hosted site.
  assert.match(await C.err("set_cells", { id: a.id, at: "B5", values: [[5]], base }), /Nothing was written/);
  await C.ok("set_cells", { id: a.id, at: "B5", values: [[5]], base: /^base: (\S+)$/m.exec(w)[1] });
  assert.match(await C.err("set_cells", { id: a.id, at: "B5", values: [[5]], base: "x" }), /base is what get_sheet printed/);
});
