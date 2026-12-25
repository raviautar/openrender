// Paragraph ids in the Word file that goes out (w14:paraId): when it comes back, her change to one of two lines that
// read the same, or alike but for a figure, goes to its own line, or waits; never to the other one. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { readZip, zip } from "../lib/zip.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });
const j = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
let n = 200;
const at = () => `w:id="${++n}" w:author="Mila Okafor" w:date="2026-12-20T10:00:00Z"`;
const out = async (id) => Buffer.from(await (await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=docx`)).arrayBuffer());
const edit = (buf, fn) => { const files = readZip(buf), d = files.find((f) => f.name === "word/document.xml"); d.data = Buffer.from(fn(d.data.toString("utf8"))); return zip(files); };
const back = async (buf) => (await fetch(`${S.url}/api/artifacts/import?file=back.docx`, { method: "POST", body: buf })).json();
const doc = async (md) => { const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Plan" }); await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: md }); return a.id; };
const md = async (id) => (await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).body.markdown;
const put = async (id, m) => { const { hash } = (await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).body; assert.equal((await j("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: m, base: hash })).status, 200); };
const items = async (id) => (await j("GET", `/api/artifacts/${id}/doc/suggestions`)).body.items;
const acceptAll = async (id) => { const all = await items(id); for (const s of all.filter((s) => !s.unsure)) await j("POST", `/api/artifacts/${id}/doc/suggestions/${s.id}/accept`, {}); return all; };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// The nth paragraph that reads `line` (0: the first): `was` in it tracked out, `now` tracked in.
const tracked = (x, line, was, now, nth = 0) => {
  let k = -1;
  return x.replace(new RegExp(`(<w:p[^>]*>(?:<w:pPr>(?:(?!</w:pPr>).)*</w:pPr>)?)<w:r>((?:<w:rPr>(?:(?!</w:rPr>).)*</w:rPr>)?)<w:t xml:space="preserve">${esc(line)}</w:t></w:r>`, "g"), (m, p, rp) => {
    if (++k !== nth) return m;
    const i = line.indexOf(was);
    return `${p}<w:r>${rp}<w:t xml:space="preserve">${line.slice(0, i)}</w:t></w:r><w:del ${at()}><w:r>${rp}<w:delText>${was}</w:delText></w:r></w:del><w:ins ${at()}><w:r>${rp}<w:t>${now}</w:t></w:r></w:ins><w:r>${rp}<w:t xml:space="preserve">${line.slice(i + was.length)}</w:t></w:r>`;
  });
};

test("the file that goes out: each paragraph its own id, apart from the comments' ids", async () => {
  const id = await doc("TBD\n\nRent 300.\n\nTBD\n");
  const x = readZip(await out(id)).find((f) => f.name === "word/document.xml").data.toString("utf8");
  const ids = [...x.matchAll(/w14:paraId="([0-9A-F]{8})"/g)].map((m) => m[1]);
  assert.ok(ids.length >= 3);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every((v) => parseInt(v, 16) >= 0x10000000 && parseInt(v, 16) < 0x80000000));
  assert.match(x, /mc:Ignorable="w14"/);
});

test("two lines read TBD, she changes the second, nothing changed here: it is the second, taken by Accept all", async () => {
  const MD = "Rent 1.250 a month\n\nTBD\n\nWe hire two people.\n\nTBD\n\nOpen from 9 to 5\n";
  const id = await doc(MD);
  const r = await back(edit(await out(id), (x) => tracked(x, "TBD", "TBD", "Ask the landlord", 1)));
  assert.ok(r.suggestions === 1 && !r.unsure, JSON.stringify(r));
  await acceptAll(id);
  assert.equal(await md(id), MD.replace(/TBD\n\nOpen/, "Ask the landlord\n\nOpen"));
});

test("an id twice (a line copied with its id): it waits as before", async () => {
  const MD = "TBD\n\nWe hire two people.\n\nTBD\n\nOpen from 9 to 5\n";
  const id = await doc(MD);
  const f = edit(await out(id), (x) => { const ids = [...x.matchAll(/w14:paraId="([0-9A-F]{8})"/g)].map((m) => m[1]); return tracked(x.replace(`w14:paraId="${ids[3]}"`, `w14:paraId="${ids[1]}"`), "TBD", "TBD", "Ask the landlord", 1); });
  const r = await back(f);
  assert.ok(r.suggestions === 1 && r.unsure === 1, JSON.stringify(r));
});

test("ids all gone or all new (another program saved it): it waits as before", async () => {
  const MD = "TBD\n\nWe hire two people.\n\nTBD\n\nOpen from 9 to 5\n";
  for (const fix of [(x) => x.replace(/ w14:paraId="[0-9A-F]{8}"/g, ""), (x) => { let k = 0x3000; return x.replace(/w14:paraId="[0-9A-F]{8}"/g, () => `w14:paraId="${(k++).toString(16).toUpperCase().padStart(8, "0")}"`); }]) {
    const id = await doc(MD);
    const r = await back(edit(await out(id), (x) => tracked(fix(x), "TBD", "TBD", "Ask the landlord", 1)));
    assert.ok(r.suggestions === 1 && r.unsure === 1, JSON.stringify(r));
  }
});

test("he split the line since it went out: it waits as before", async () => {
  const MD = "TBD\n\nWe hire two people.\n\nTBD\n\nOpen from 9 to 5\n";
  const id = await doc(MD);
  const f = edit(await out(id), (x) => tracked(x, "TBD", "TBD", "Ask the landlord", 1));
  await put(id, "TBD\n\nWe hire two people.\n\nTB\n\nD\n\nOpen from 9 to 5\n");
  const r = await back(f);
  assert.ok(r.unsure === 1, JSON.stringify(r));
});

test("two lines alike but for a figure: she changes a word in the first, he another word in it since: hers goes to the first or waits", async () => {
  const L1 = "Ask Noor about the permit. It takes 7 weeks.", L2 = "Ask Noor about the permit. It takes 1 weeks.";
  for (const [was, now, his] of [["Noor", "Sam", "permit. It takes 7 weeks.|licence. It takes 7 weeks."], ["permit", "licence", "Ask Noor|Tell Noor"], ["weeks", "days", "Ask Noor|Mail Noor"]]) {
    const MD = `Intro.\n\n${L1}\n\n${L2}\n\nEnd.\n`;
    const id = await doc(MD);
    const f = edit(await out(id), (x) => tracked(x, L1, was, now, 0));
    const [a, b] = his.split("|");
    await put(id, MD.replace(L1, L1.replace(a, b)));
    const r = await back(f);
    await acceptAll(id);
    const got = await md(id);
    assert.ok(got.includes(L2 + "\n"), `${was}: the second line stays: ${got}`);
  }
});

test("two lines read the same at the top, she changes the second, he moved one of them to the end: it waits, as without ids", async () => {
  const MD = "To be agreed.\n\nTo be agreed.\n\nAsk Femke about the permit.\n\nDrills and paint in Gouda.\n";
  const id = await doc(MD);
  const file = edit(await out(id), (x) => tracked(x, "To be agreed.", "agreed", "signed", 1));
  await put(id, "To be agreed.\n\nAsk Femke about the permit.\n\nDrills and paint in Gouda.\n\nTo be agreed.\n");
  const r = await back(file);
  assert.equal(r.suggestions, 1, JSON.stringify(r));
  const all = await acceptAll(id);
  assert.ok(all.every((s) => s.unsure), JSON.stringify(all));
  assert.equal(await md(id), "To be agreed.\n\nAsk Femke about the permit.\n\nDrills and paint in Gouda.\n\nTo be agreed.\n");
});
