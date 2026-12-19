import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";

let S;
before(async () => { S = await startServer({ watch: false }); });
after(async () => { await S.stop(); });

function cli(args, { input, url, pub = "" } = {}) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...args], { env: { ...process.env, OPENRENDER_URL: url || S.url, OPENRENDER_PUBLIC_URL: pub } });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => resolve({ code, out, err }));
    if (input != null) p.stdin.end(input); else p.stdin.end();
  });
}

test("help", async () => {
  const r = await cli(["help"]);
  assert.equal(r.code, 0);
  assert.match(r.out, /openrender new <design\|whiteboard\|doc\|slides\|sheet\|dashboard>/);
  assert.match(r.out, /openrender dash-write <id>/);
});

test("ops: canvas edits from a shell", async () => {
  const id = (await cli(["new", "design"])).out.trim().split("\n")[0];
  const r = await cli(["ops", id, "-"], { input: JSON.stringify([{ op: "note.add", id: "hi", note: { x: 0, y: 0, text: "Hi" } }]) });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /1 op applied\t\[\{"id":"hi"\}\]/);
  const bad = await cli(["ops", id, "-"], { input: JSON.stringify({ ops: [{ op: "note.remove", id: "nope" }] }) });
  assert.equal(bad.code, 1);
  assert.match(bad.err, /no note "nope"/);
});

test("board, board-ops: a whiteboard from a shell", async () => {
  const id = (await cli(["new", "whiteboard"])).out.trim().split("\n")[0];
  const ops = [
    { op: "item.add", id: "a", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "Plan" } },
    { op: "item.add", id: "b", item: { kind: "shape", shape: "diamond", x: 300, y: 0, w: 180, h: 120, text: "Go?" } },
    { op: "item.add", id: "c", item: { kind: "connector", from: { item: "a" }, to: { item: "b", side: "left" } } },
  ];
  const r = await cli(["board-ops", id, "-"], { input: JSON.stringify({ ops }) });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /3 ops applied/);
  const list = await cli(["board", id]);
  assert.match(list.out, /^p1 {2}Page 1 {2}\(3 items\)/);
  assert.match(list.out, /a\tsticky\t0,0 180x180\t"Plan"/);
  assert.match(list.out, /b\tshape:diamond\t300,0 180x120\t"Go\?"/);
  assert.match(list.out, /c\tconnector\ta -> b:left/);
  assert.equal(JSON.parse((await cli(["board", id, "--json"])).out).items.a.text, "Plan");
  const bad = await cli(["board-ops", id, "-"], { input: JSON.stringify([{ op: "item.remove", id: "nope" }]) });
  assert.equal(bad.code, 1);
  assert.match(bad.err, /no item "nope"/);
  assert.match((await cli(["show", id])).out, /board {5}whiteboard\.json: 1 page, 3 items/);
});

test("a round trip: new, put, get, show, rename, pin, dup, list, rm", async () => {
  const made = await cli(["new", "design", "CLI", "design"]);
  assert.equal(made.code, 0, made.err);
  const [id, url] = made.out.trim().split("\n");
  assert.match(id, /^[1-9A-HJ-NP-Za-km-z]{12}$/);
  assert.equal(url, `${S.url.replace("127.0.0.1", "localhost")}/a/${id}`);

  const canvas = JSON.stringify({ title: "CLI design", pages: [{ id: "p1", name: "One" }], boards: { "x.dc.html": { page: "p1", x: 0, y: 0, w: 100, h: 100, title: "X" } }, notes: {} });
  const base = /\(base (\w+):/.exec((await cli(["get", id, "project/canvas.json"])).err)[1];
  assert.equal((await cli(["put", id, "project/canvas.json", "-", "--base", base], { input: canvas })).code, 0);
  const file = path.join(S.base, "x.html");
  fs.writeFileSync(file, "<x-dc>X</x-dc>");
  assert.equal((await cli(["put", id, "project/x.dc.html", file])).code, 0);
  assert.equal((await cli(["get", id, "project/x.dc.html"])).out, "<x-dc>X</x-dc>");
  assert.equal(JSON.parse((await cli(["get", id, "project/canvas.json"])).out).title, "CLI design");

  const show = await cli(["show", id]);
  assert.match(show.out, /title\s+CLI design/);
  assert.match(show.out, /1 pages, 1 boards, 0 notes/);
  assert.match(show.out, /project\/x\.dc\.html/);

  assert.match((await cli(["rename", id, "Renamed", "here"])).out, /Renamed here/);
  assert.match((await cli(["pin", id])).out, /pinned/);
  const js = JSON.parse((await cli(["show", id, "--json"])).out);
  assert.equal(js.pinned, true);
  assert.equal(js.title, "Renamed here");
  assert.match((await cli(["unpin", id])).out, /unpinned/);
  assert.equal((await cli(["url", id])).out.trim(), `${S.url.replace("127.0.0.1", "localhost")}/a/${id}`);

  const dup = await cli(["dup", "demo"]);
  assert.equal(dup.code, 0);
  const dupId = dup.out.split("\n")[0];

  const list = JSON.parse((await cli(["list", "--json"])).out);
  assert.ok(list.some((a) => a.id === id));
  assert.ok(list.some((a) => a.id === dupId && !a.readOnly));
  assert.ok(list.some((a) => a.id === "demo" && a.readOnly));
  assert.match((await cli(["list"])).out, /demo\tdesign\t.*Demo canvas \(read-only\)/);

  assert.equal((await cli(["rm", dupId])).code, 0);
  assert.ok(!JSON.parse((await cli(["list", "--json"])).out).some((a) => a.id === dupId));
});

test("errors go to stderr with a non-zero exit", async () => {
  for (const args of [["rename", "demo", "x"], ["show", "nope"], ["new", "spreadsheet-of-doom"], ["frobnicate"], ["get"], ["put", "demo", "project/x", "/no/such/file"]]) {
    const r = await cli(args);
    assert.notEqual(r.code, 0, args.join(" "));
    assert.equal(r.out, "", args.join(" "));
    assert.match(r.err, /^openrender: /, args.join(" "));
  }
  const down = await cli(["list"], { url: "http://127.0.0.1:9" });
  assert.notEqual(down.code, 0);
  assert.match(down.err, /cannot reach OpenRender/);
});

test("OPENRENDER_PUBLIC_URL sets the base of every link", async () => {
  const pub = "https://artifacts.example.test";
  const made = await cli(["new", "design", "Behind a proxy"], { pub: pub + "/" });
  const [id, url] = made.out.trim().split("\n");
  assert.equal(url, `${pub}/a/${id}`);
  assert.equal((await cli(["url", id], { pub })).out.trim(), `${pub}/a/${id}`);
  assert.equal(JSON.parse((await cli(["show", id, "--json"], { pub })).out).url, `${pub}/a/${id}`);
});

test("comments from a shell: list, reply, resolve", async () => {
  const id = (await cli(["new", "design"])).out.trim().split("\n")[0];
  const post = (p, body) => fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) }).then((r) => r.json());
  const t = await post(`/api/artifacts/${id}/comments`, { text: "Bigger title", anchor: { x: 10, y: 10 }, page: "p1" });
  assert.match((await cli(["comments", id])).out, /Bigger title/);
  const listed = await cli(["comments", id, "--json"]);
  assert.equal(listed.code, 0, listed.err);
  assert.equal(JSON.parse(listed.out)[0].thread, t.id);
  const gone = await cli(["wait"]);
  assert.notEqual(gone.code, 0, "there is no wait any more");
  const r = await cli(["reply", id, t.id, "Made", "it", "bigger.", "--resolve"]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /replied and resolved/);
  const all = JSON.parse((await cli(["comments", id, "--status", "all", "--json"])).out);
  assert.equal(all[0].messages[1].text, "Made it bigger.");
  assert.equal(all[0].messages[1].from, "Agent");
  const u = await post(`/api/artifacts/${id}/comments`, { text: "Another", anchor: { x: 0, y: 0 } });
  const res = await cli(["resolve", id, u.id]);
  assert.equal(res.code, 0, res.err);
  assert.match(res.out, /resolved/);
});

test("dash, dash-write, dash-upload: a dashboard from a shell", async () => {
  const made = await cli(["new", "dashboard", "Club"]);
  assert.equal(made.code, 0, made.err);
  const id = made.out.trim().split("\n")[0];
  const csv = path.join(S.base, "rides.csv");
  fs.writeFileSync(csv, "sport,km\nRun,10\n");
  const up = await cli(["dash-upload", id, csv]);
  assert.equal(up.code, 0, up.err);
  const url = up.out.match(/^(\/_blob\/[0-9a-f]+)\t/)[1];
  assert.match(up.out, /rides\.csv\tcsv\t16 bytes/);
  const w = await cli(["dash-write", id, "-"], { input: JSON.stringify([
    { op: "set", path: "dash/meta", data: { title: "Club rides" } },
    { op: "set", path: "datasets/rides", data: { title: "Rides", source: { kind: "file", url, name: "rides.csv", format: "csv" } } },
  ]) });
  assert.equal(w.code, 0, w.err);
  assert.match(w.out, /2 written: dash\/meta, datasets\/rides/);
  const d = await cli(["dash", id]);
  assert.equal(d.code, 0, d.err);
  assert.match(d.out, /^Club rides \(/);
  assert.match(d.out, /rides\tfile\tRides\tupdated .* by Agent/);
  assert.match(d.out, /files: index\.html/);
  const bad = await cli(["dash-write", id, "-"], { input: JSON.stringify({ writes: [{ op: "set", path: "datasets/x", data: { title: "x", source: { kind: "ftp" } } }] }) });
  assert.equal(bad.code, 1);
  assert.match(bad.err, /ftp/);
  const j = JSON.parse((await cli(["dash", id, "--json"])).out);
  assert.equal(j.datasets.rides.title, "Rides");
});
