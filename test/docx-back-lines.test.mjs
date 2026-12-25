// A Word file that comes back: each change on its own line, as the doc is now. Not on the first line that has its words
// ("Rent" changed, not "Rent in Leiden" above it), not on the other of two lines that read the same (that waits apart,
// saying which two), and a line taken out beside one reworded is two changes, so his edit in the second isn't doubled.
// Also an agent's suggestion on "Rent". Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { readZip, zip } from "../lib/zip.mjs";
import { locate } from "../viewer/doc-edits.js";
import { parseDoc } from "../viewer/doc-md.js";
import { besides } from "../lib/docx-in.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });
const j = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
const A = 'w:id="9%" w:author="Mila Okafor" w:date="2026-12-20T10:00:00Z"';
let n = 0;
const at = () => A.replace("%", String(++n));
// The exported file with fn over its document.xml.
const out = async (id) => Buffer.from(await (await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=docx`)).arrayBuffer());
const edit = (buf, fn) => { const files = readZip(buf), d = files.find((f) => f.name === "word/document.xml"); d.data = Buffer.from(fn(d.data.toString("utf8"))); return zip(files); };
const run = (line) => new RegExp(`<w:r>((?:<w:rPr>(?:(?!</w:rPr>).)*</w:rPr>)?)<w:t xml:space="preserve">${line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</w:t></w:r>`);
// A line's words changed with tracking (was in it becomes now), in the nth paragraph that reads `line` (0: the first).
const tracked = (x, line, was, now, nth = 0) => {
  let k = -1;
  return x.replace(new RegExp(run(line).source, "g"), (m, rp) => {
    if (++k !== nth) return m;
    const i = line.indexOf(was);
    return `<w:r>${rp}<w:t xml:space="preserve">${line.slice(0, i)}</w:t></w:r><w:del ${at()}><w:r>${rp}<w:delText>${was}</w:delText></w:r></w:del><w:ins ${at()}><w:r>${rp}<w:t>${now}</w:t></w:r></w:ins><w:r>${rp}<w:t xml:space="preserve">${line.slice(i + was.length)}</w:t></w:r>`;
  });
};
// The same, at the kth time `was` stands in the line (0: the first).
const trackedAt = (x, line, was, now, k) => x.replace(run(line), (m, rp) => {
  let i = -1;
  for (let n = 0; n <= k; n++) i = line.indexOf(was, i + 1);
  return `<w:r>${rp}<w:t xml:space="preserve">${line.slice(0, i)}</w:t></w:r><w:del ${at()}><w:r>${rp}<w:delText>${was}</w:delText></w:r></w:del>${now ? `<w:ins ${at()}><w:r>${rp}<w:t>${now}</w:t></w:r></w:ins>` : ""}<w:r>${rp}<w:t xml:space="preserve">${line.slice(i + was.length)}</w:t></w:r>`;
});
const back = async (buf) => (await fetch(`${S.url}/api/artifacts/import?file=back.docx`, { method: "POST", body: buf })).json();
const doc = async (md) => { const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Plan" }); await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: md }); return a.id; };
const md = async (id) => (await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).body.markdown;
const put = async (id, m) => { const { hash } = (await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).body; assert.equal((await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: m, base: hash })).status, 200); };
const acceptAll = async (id) => { const items = (await j("GET", `/api/artifacts/${id}/doc/suggestions`)).body.items; for (const s of items.filter((s) => !s.unsure)) await j("POST", `/api/artifacts/${id}/doc/suggestions/${s.id}/accept`, {}); return items; };

test("she changes the line Rent; he put Rent in Leiden above it since: Rent gets it", async () => {
  const id = await doc("## Costs\n\nThe shop costs 300 a month.\n\n## Rent\n\nWe pay on the first.\n");
  const f = edit(await out(id), (x) => tracked(x, "Rent", "Rent", "Rent and power"));
  await put(id, "## Rent in Leiden\n\nThe shop costs 300 a month.\n\n## Costs\n\nThe shop costs 300 a month.\n\n## Rent\n\nWe pay on the first.\n");
  const r = await back(f);
  assert.equal(r.id, id);
  await acceptAll(id);
  assert.equal(await md(id), "## Rent in Leiden\n\nThe shop costs 300 a month.\n\n## Costs\n\nThe shop costs 300 a month.\n\n## Rent and power\n\nWe pay on the first.\n");
});

test("an agent's suggestion on the line Rent goes to Rent, not to Rent in Leiden at its old place", () => {
  const blocks = parseDoc("## Rent in Leiden\n\nThe shop costs 300.\n\n## Rent\n\nMore.\n");
  assert.equal(locate(blocks, { quote: "Rent", before: "", after: "", hint: 0, blockText: "Rent" }).bi, 2);
  assert.equal(locate(blocks, { quote: "Rent", before: "", after: " in Leiden", hint: 2, blockText: "Rent in Leiden" }).bi, 0);
});

test("two lines read TBD: her change of the second waits apart, saying which two, and Accept all leaves it", async () => {
  const id = await doc("Rent 1.250 a month\n\nTBD\n\nWe hire two people.\n\nTBD\n\nOpen from 9 to 5\n");
  const f = edit(await out(id), (x) => tracked(x, "TBD", "TBD", "Ask the landlord", 1));
  await put(id, "TBD\n\nWe hire two people.\n\nTBD\n\nRent 1.250 a month\n\nOpen from 9 to 5\n");
  const r = await back(f);
  assert.ok(r.suggestions === 1 && r.unsure === 1, JSON.stringify(r));
  const items = await acceptAll(id);
  assert.match(items[0].why, /^Two lines read “TBD”: at the top and after “We hire two people\.”/);
  assert.equal(await md(id), "TBD\n\nWe hire two people.\n\nTBD\n\nRent 1.250 a month\n\nOpen from 9 to 5\n", "nothing taken");
});

test("she takes out a line and rewords the next; he typed in the next since: two changes, his line once with both", async () => {
  const id = await doc("Ask Joris about the permit. It takes 4 weeks.\n\nThe shop in Leiden costs 300 euro a month.\n\nEnd of plan.\n");
  const f = edit(await out(id), (x) => x.replace(run("Ask Joris about the permit. It takes 4 weeks."), "").replace(run("The shop in Leiden costs 300 euro a month."), (m, rp) => `<w:r>${rp}<w:t xml:space="preserve">The shop in Leiden costs 350 euro a month.</w:t></w:r>`));
  await put(id, "Ask Joris about the permit. It takes 4 weeks.\n\nThe shop in Leiden costs 300 euro a month, power included.\n\nEnd of plan.\n");
  const r = await back(f);
  assert.equal(r.untracked, 2, JSON.stringify(r));
  await acceptAll(id);
  assert.equal(await md(id), "The shop in Leiden costs 350 euro a month, power included.\n\nEnd of plan.\n");
});

test("he and she changed the same figure: hers waits apart, and taken by hand it stands whole in place of his (never 121%)", async () => {
  for (const [was, his, hers, from, to] of [["VAT 9% on all of it.", "VAT 19% on all of it.", "VAT 21% on all of it.", "9", "21"], ["Rent 300 a month here.", "Rent 1.300 a month here.", "Rent 350 a month here.", "300", "350"], ["Ask Jan first, then go.", "Ask Janneke first, then go.", "Ask Femke first, then go.", "Jan", "Femke"], ["Rent 12 a month here.", "Rent 112 a month here.", "Rent 12.50 a month here.", "12", "12.50"], ["Rent 1.250 a month here.", "Rent 1.350 a month here.", "Rent 1.250,50 a month here.", "1.250", "1.250,50"]]) {
    const id = await doc(`First line here.\n\n${was}\n\nLast line here.\n`);
    const f = edit(await out(id), (x) => tracked(x, was, from, to));
    await put(id, `First line here.\n\n${his}\n\nLast line here.\n`);
    const r = await back(f);
    assert.equal(r.unsure, 1, `${was}: ${JSON.stringify(r)}`);
    const items = await acceptAll(id);
    assert.equal(await md(id), `First line here.\n\n${his}\n\nLast line here.\n`, `${was}: Accept all leaves it`);
    assert.equal((await j("POST", `/api/artifacts/${id}/doc/suggestions/${items[0].id}/accept`, {})).status, 409, `${was}: not over his unasked`);
    assert.equal((await j("POST", `/api/artifacts/${id}/doc/suggestions/${items[0].id}/accept`, { over: true })).status, 200);
    assert.equal(await md(id), `First line here.\n\n${hers}\n\nLast line here.\n`, `${was}: taken by hand`);
  }
});

test("an agent's suggestion on a figure he changed since: refused unasked; taken over his, its figure stands whole in place of his", async () => {
  const id = await doc("The budget is 1.250 euro for the year.\n");
  const r = await fetch(`${S.url}/api/artifacts/${id}/doc/tabs/t1/edits`, { method: "POST", headers: { "content-type": "application/json", "x-openrender-agent": "Claude", "x-openrender-session": "s-figure" }, body: JSON.stringify({ edits: [{ find: "1.250", replace: "1.500" }], suggest: true, as: "agent", name: "Claude" }) });
  assert.equal(r.status, 200);
  await put(id, "The budget is 11.250 euro for the year.\n");
  const items = (await j("GET", `/api/artifacts/${id}/doc/suggestions`)).body.items;
  const no = await j("POST", `/api/artifacts/${id}/doc/suggestions/${items[0].id}/accept`, {});
  assert.equal(no.status, 409);
  assert.match(no.body.error, /no longer there: it says “11\.250” there now/);
  await j("POST", `/api/artifacts/${id}/doc/suggestions/${items[0].id}/accept`, { over: true });
  assert.equal(await md(id), "The budget is 1.500 euro for the year.\n");
});

test("she changes a line he took out since: it waits apart, saying the line is gone, and never goes onto the line that begins the same", async () => {
  const id = await doc("Drills, saws and paint in Gouda.\n\nThe shop costs 500 a month.\n\nDrills, saws and paint in Leiden.\n\nEnd of plan.\n");
  const f = edit(await out(id), (x) => tracked(x, "Drills, saws and paint in Leiden.", "paint", "glue"));
  await put(id, "Drills, saws and paint in Gouda.\n\nThe shop costs 500 a month.\n\nEnd of plan.\n");
  const r = await back(f);
  assert.ok(r.suggestions === 1 && r.unsure === 1, JSON.stringify(r));
  const items = await acceptAll(id);
  assert.match(items[0].why, /isn't in the doc any more: “Drills, saws and paint in Leiden\.”/);
  assert.equal(await md(id), "Drills, saws and paint in Gouda.\n\nThe shop costs 500 a month.\n\nEnd of plan.\n", "nothing taken");
});

test("words that stand twice in the line: her change waits, saying where they stand, and Accept all leaves it", async () => {
  for (const [line, was, now, k, his, many] of [
    ["We pay 900 for the hall and 900 for the shop.", "900", "950", 0, "We pay 880 for the hall and 900 for the shop.", /“900” stands twice in its line: after “We pay” and after “hall and”/],
    ["Ask Tom for the keys and Tom for the van.", "Tom", "Mila", 0, "Ask Noor for the keys and Tom for the van.", /“Tom” stands twice/],
    ["We pay 900 for the hall and 900 for the shop.", "900 ", "", 0, "We pay 880 for the hall and 900 for the shop.", /“900” stands twice/],
    ["Line1 by the of floor Delft of", "of", "at", 1, "Line1 by the of floor Delft", /“of” stands twice/],
  ]) {
    const id = await doc(`First line here.\n\n${line}\n\nLast line here.\n`);
    const f = edit(await out(id), (x) => trackedAt(x, line, was, now, k));
    await put(id, `First line here.\n\n${his}\n\nLast line here.\n`);
    const r = await back(f);
    assert.equal(r.unsure, 1, `${line}: ${JSON.stringify(r)}`);
    const items = await acceptAll(id);
    assert.match(items[0].why, many);
    assert.equal(await md(id), `First line here.\n\n${his}\n\nLast line here.\n`, `${line}: Accept all leaves it`);
  }
});

test("an agent's suggestion on words that stand twice, where he changed the one it changes: refused unasked, left by Accept all", async () => {
  const id = await doc("Lamps 12, chairs 12, doors 3.\n");
  const r = await fetch(`${S.url}/api/artifacts/${id}/doc/tabs/t1/edits`, { method: "POST", headers: { "content-type": "application/json", "x-openrender-agent": "Claude", "x-openrender-session": "s-twice" }, body: JSON.stringify({ edits: [{ find: "chairs 12", replace: "chairs 14" }], suggest: true, as: "agent", name: "Claude" }) });
  assert.equal(r.status, 200);
  await put(id, "Lamps 12, seats 20, doors 3.\n");
  const items = (await j("GET", `/api/artifacts/${id}/doc/suggestions`)).body.items;
  assert.equal((await j("POST", `/api/artifacts/${id}/doc/suggestions/${items[0].id}/accept`, {})).status, 409);
  assert.equal(await md(id), "Lamps 12, seats 20, doors 3.\n");
});

test("a long Word file of lines that read the same, many taken out and one reworded: looking beside it is quick, and still finds the one it reads like", () => {
  const [open, own] = parseDoc("The shop is open from nine to five on every weekday\n\nThe shop is open from ten to six\n"), other = Array.from({ length: 290 }, (_, i) => parseDoc(`Other line number ${i} of its own\n`)[0]);
  const base = [...other, own, ...Array(90000).fill(open)], out = (hint) => ({ kind: "del", hint }), word = (hint) => ({ kind: "text", hint, before: "The shop is open from ", quote: "ten to six", text: "nine to five on every weekday" });
  const list = [...other.map((_, i) => out(i)), word(290), out(base.length - 1), ...Array.from({ length: 8 }, (_, i) => ({ kind: "text", hint: 400 + i * 1000, before: "The shop is open from nine to ", quote: "five", text: "six" }))];
  const t0 = process.cpuUsage().user, found = besides(list, base), ms = (process.cpuUsage().user - t0) / 1000;
  assert.ok(found.some(([x, y, line, gone, reads]) => x === list[290] && y === list[291] && line === 290 && gone === base.length - 1 && reads), JSON.stringify(found.slice(0, 3)));
  assert.ok(ms < 700, `${Math.round(ms)} ms`);
});
