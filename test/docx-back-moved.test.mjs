// A whole line moved in Word (cut and pasted with tracking on, Word's own move, or without tracking) comes back as a move:
// after Accept all it stands in its new place alone, or all of it waits; never in both places. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { readZip, zip } from "../lib/zip.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });
const j = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
let n = 300;
const at = () => `w:id="${++n}" w:author="Mila Okafor" w:date="2026-12-20T10:00:00Z"`;
const L = ["Rent goes up in May.", "The shop opens at nine.", "Paint comes from Leiden.", "Ask Noor about the permit.", "We close on Sundays."];
const run = (t, tag = "w:t") => `<w:r><${tag} xml:space="preserve">${t}</${tag}></w:r>`, para = (mark, inner) => `<w:p><w:pPr><w:rPr>${mark}</w:rPr></w:pPr>${inner}</w:p>`;
const HOW = {
  "cut and pasted, tracked": (t) => [para(`<w:del ${at()}/>`, `<w:del ${at()}>${run(t, "w:delText")}</w:del>`), para(`<w:ins ${at()}/>`, `<w:ins ${at()}>${run(t)}</w:ins>`)],
  "moved, tracked as a move": (t) => [para(`<w:moveFrom ${at()}/>`, `<w:moveFromRangeStart w:id="900" w:author="Mila Okafor" w:date="2026-12-20T10:00:00Z" w:name="m1"/><w:moveFrom ${at()}>${run(t)}</w:moveFrom><w:moveFromRangeEnd w:id="900"/>`), para(`<w:moveTo ${at()}/>`, `<w:moveToRangeStart w:id="901" w:author="Mila Okafor" w:date="2026-12-20T10:00:00Z" w:name="m1"/><w:moveTo ${at()}>${run(t)}</w:moveTo><w:moveToRangeEnd w:id="901"/>`)],
  "moved without tracking": (t, p) => ["", p],
};
// The line `from` goes to the place of `to`, in Word; `his`: the doc's lines meanwhile. What the doc reads after Accept all.
async function moved(how, from, to, his = L) {
  const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Plan" }), tab = `/api/artifacts/${a.id}/doc/tabs/t1`;
  await j("PUT", tab, { markdown: `${L.join("\n\n")}\n` });
  const files = readZip(Buffer.from(await (await fetch(`${S.url}/api/artifacts/${a.id}/doc/export?format=docx`)).arrayBuffer())), d = files.find((f) => f.name === "word/document.xml"), x = d.data.toString("utf8");
  const all = x.match(/<w:p[ >](?:(?!<w:p[ >])[\s\S])*?<\/w:p>/g), mine = L.map((t) => all.find((p) => p.includes(t))), [gone, come] = HOW[how](L[from], mine[from]);
  const list = mine.map((p, i) => (i === from ? gone : p)), k = list.indexOf(mine[to]);
  list.splice(to > from ? k + 1 : k, 0, come);
  d.data = Buffer.from(x.slice(0, x.indexOf(mine[0])) + list.join("") + x.slice(x.indexOf(mine.at(-1)) + mine.at(-1).length));
  if (his !== L) await j("PUT", tab, { markdown: `${his.join("\n\n")}\n`, base: (await j("GET", tab)).body.hash });
  const r = await (await fetch(`${S.url}/api/artifacts/import?file=back.docx`, { method: "POST", body: zip(files) })).json();
  assert.equal(r.id, a.id);
  const items = (await j("GET", `/api/artifacts/${a.id}/doc/suggestions`)).body.items;
  for (const s of items) if (!s.unsure) assert.equal((await j("POST", `/api/artifacts/${a.id}/doc/suggestions/${s.id}/accept`, {})).status, 200);
  return { now: (await j("GET", tab)).body.markdown.trim().split("\n\n"), waits: items.filter((s) => s.unsure).length };
}
const put = (lines, from, to) => { const t = L[from], l = lines.filter((v) => v !== t), i = l.indexOf(L[to]); l.splice(to > from ? i + 1 : i, 0, t); return l; };

for (const how of Object.keys(HOW)) test(`a line ${how}: in its new place alone after Accept all, also when another line changed here`, async () => {
  for (const [from, to] of [[3, 0], [0, 3], [1, 2]]) for (const his of [L, L.with(4, "We close on Mondays."), L.toSpliced(2, 0, "Mind the step.")]) {
    const { now, waits } = await moved(how, from, to, his);
    assert.deepEqual(now, put(his, from, to), `${from} to ${to}`);
    assert.equal(waits, 0);
  }
});

test("a line she moved and he changed meanwhile: it stands once, his words stay, and her move waits", async () => {
  for (const how of Object.keys(HOW)) {
    const his = L.with(3, "Ask Noor about the new permit."), { now, waits } = await moved(how, 3, 0, his);
    assert.deepEqual(now, his, how);
    assert.ok(waits >= 1);
  }
});
