// A whole line moved in Word (cut and pasted with tracking on, Word's own move, or without tracking) comes back as a move:
// after Accept all it stands in its new place alone, or all of it waits; never in both places. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { readZip, zip } from "../lib/zip.mjs";
import { parseDoc } from "../viewer/doc-md.js";
import { keyFor } from "../viewer/doc-edits.js";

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

// Her Word session as a list of lines: what the paragraphs read after it (new lines by their words, untracked; tracked:
// a line she takes out struck, one she puts in marked). After Accept all: her lines, or what waits leaves no line twice
// and none of his lost.
async function session(lines, hers, { tracked = false, his = lines } = {}) {
  const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Plan" }), tab = `/api/artifacts/${a.id}/doc/tabs/t1`;
  await j("PUT", tab, { markdown: `${lines.join("\n\n")}\n` });
  const files = readZip(Buffer.from(await (await fetch(`${S.url}/api/artifacts/${a.id}/doc/export?format=docx`)).arrayBuffer())), d = files.find((f) => f.name === "word/document.xml"), x = d.data.toString("utf8");
  const all = x.match(/<w:p[ >](?:(?!<w:p[ >])[\s\S])*?<\/w:p>/g), mine = lines.map((t) => all.find((p) => p.includes(`>${t.replace(/^## /, "")}<`)));
  const fresh = (t) => (/^## /.test(t) ? `<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr>${run(t.slice(3))}</w:p>` : `<w:p>${run(t)}</w:p>`);
  let body;
  if (!tracked) body = hers.map((t) => (lines.includes(t) ? mine[lines.indexOf(t)] : fresh(t))).join("");
  else {
    // (the lines she kept in their order stay; one she takes out is struck where it was; hers come marked where she put them)
    const L2 = Array.from({ length: lines.length + 1 }, () => Array(hers.length + 1).fill(0));
    for (let i = lines.length - 1; i >= 0; i--) for (let k = hers.length - 1; k >= 0; k--) L2[i][k] = lines[i] === hers[k] ? L2[i + 1][k + 1] + 1 : Math.max(L2[i + 1][k], L2[i][k + 1]);
    const out = [];
    const marked = (t) => fresh(t).replace(/^<w:p>(<w:pPr>(?:(?!<\/w:pPr>).)*<\/w:pPr>)?/, (m, pp) => `<w:p>${pp ? pp.replace("</w:pPr>", `<w:rPr><w:ins ${at()}/></w:rPr></w:pPr>`) : `<w:pPr><w:rPr><w:ins ${at()}/></w:rPr></w:pPr>`}`).replace(/(<w:r>(?:(?!<\/w:p>).)*<\/w:r>)<\/w:p>$/, `<w:ins ${at()}>$1</w:ins></w:p>`);
    let i = 0, k = 0;
    while (i < lines.length || k < hers.length) {
      if (i < lines.length && k < hers.length && lines[i] === hers[k]) { out.push(mine[i]); i++; k++; }
      else if (k < hers.length && (i === lines.length || L2[i][k + 1] >= L2[i + 1][k])) out.push(marked(hers[k++]));
      else { const m = mine[i++]; out.push(m.replace(/(<w:pPr>(?:(?!<\/w:pPr>).)*)<\/w:pPr>/, `$1<w:rPr><w:del ${at()}/></w:rPr></w:pPr>`).replace(/^(<w:p[^>]*>)(?!<w:pPr>)/, `$1<w:pPr><w:rPr><w:del ${at()}/></w:rPr></w:pPr>`).replace(/(<w:r>(?:(?!<\/w:p>).)*<\/w:r>)/, (r) => `<w:del ${at()}>${r.replace(/<w:t( [^>]*)?>/g, "<w:delText$1>").replace(/<\/w:t>/g, "</w:delText>")}</w:del>`)); }
    }
    body = out.join("");
  }
  d.data = Buffer.from(x.slice(0, x.indexOf(mine[0])) + body + x.slice(x.indexOf(mine.at(-1)) + mine.at(-1).length));
  if (his !== lines) await j("PUT", tab, { markdown: `${his.join("\n\n")}\n`, base: (await j("GET", tab)).body.hash });
  const r = await (await fetch(`${S.url}/api/artifacts/import?file=back.docx`, { method: "POST", body: zip(files) })).json();
  assert.equal(r.id, a.id, JSON.stringify(r));
  const items = (await j("GET", `/api/artifacts/${a.id}/doc/suggestions`)).body.items;
  // (as the page does: what puts a line in first, viewer/doc-side.js decideAllNow)
  const rank = (x) => (x.kind === "group" ? Math.min(...x.parts.map(rank), 1) : x.kind === "add" || (x.kind === "text" && !x.quote) ? 0 : x.kind === "text" && x.text ? 1 : 2);
  for (const s of items.filter((x) => !x.unsure).sort((x, y) => rank(x) - rank(y))) assert.equal((await j("POST", `/api/artifacts/${a.id}/doc/suggestions/${s.id}/accept`, {})).status, 200);
  return { now: (await j("GET", tab)).body.markdown.trim().split("\n\n"), waits: items.filter((s) => s.unsure).length };
}
const safe = ({ now, waits }, lines, hers, label) => {
  for (const t of new Set(now)) assert.equal(now.filter((v) => v === t).length, 1, `${label}: “${t}” stands once: ${JSON.stringify(now)}`);
  if (!waits) assert.deepEqual(now, hers, label);
  else for (const t of lines.filter((t) => hers.includes(t))) assert.ok(now.includes(t), `${label}: “${t}” kept: ${JSON.stringify(now)}`);
};

test("a section moved whole (its heading and two lines), tracked or not: once, in its new place, or all of it waits", async () => {
  const lines = ["## Costs", "Rent goes up in May.", "Power is 200 a month.", "## People", "We hire two bakers.", "Noor starts in June."];
  const hers = ["## People", "We hire two bakers.", "Noor starts in June.", "## Costs", "Rent goes up in May.", "Power is 200 a month."];
  for (const tracked of [false, true]) safe(await session(lines, hers, { tracked }), lines, hers, `tracked ${tracked}`);
});

test("a line moved beside a line she adds, or where she took one out: once, or all of it waits", async () => {
  const A = ["Rent goes up in May.", "The shop opens at nine.", "Paint comes from Leiden.", "We close on Sundays."];
  for (const tracked of [false, true]) {
    const h1 = [A[0], "Order flour on Mondays.", A[3], A[1], A[2]];
    safe(await session(A, h1, { tracked }), A, h1, `beside a new line, tracked ${tracked}`);
    const B = [...A, "Ask Noor about the permit."], h2 = [B[0], B[1], B[4], B[3]];
    safe(await session(B, h2, { tracked }), B, h2, `where one went, tracked ${tracked}`);
  }
});

test("moved without tracking under a line she changes: nothing taken out without its new form, nothing twice", async () => {
  const lines = ["Intro.", "Ask Noor about the permit. It takes 2 weeks.", "The shop in Gouda costs -500 a month.", "End."];
  const hers = ["Intro.", "The shop in Gouda costs -500 a week.", "Ask Noor about the permit. It takes 2 weeks.", "End."];
  const { now, waits } = await session(lines, hers);
  for (const t of new Set(now)) assert.equal(now.filter((v) => v === t).length, 1, JSON.stringify(now));
  assert.ok(now.some((t) => /The shop in Gouda/.test(t)), `the shop line stays in some form: ${JSON.stringify(now)}`);
  if (!waits) assert.deepEqual(now, hers);
});

test("a line moved right beside a line she rewrote (TBD to Budget): never both, never neither", async () => {
  const lines = ["Intro.", "TBD", "Rent goes up in May.", "Ask Noor about the permit.", "End."];
  for (const tracked of [false, true]) for (const hers of [["Intro.", "Ask Noor about the permit.", "Budget", "Rent goes up in May.", "End."], ["Intro.", "Budget", "Ask Noor about the permit.", "Rent goes up in May.", "End."]]) {
    const { now, waits } = await session(lines, hers, { tracked });
    for (const t of new Set(now)) assert.equal(now.filter((v) => v === t).length, 1, JSON.stringify(now));
    assert.ok(now.filter((t) => t === "TBD" || t === "Budget").length === 1, `TBD or Budget, once: ${JSON.stringify(now)} (tracked ${tracked})`);
    if (!waits) assert.deepEqual(now, hers);
  }
});

test("the same when lines around it changed here since: what belongs together is told by the file as it went out", async () => {
  const lines = ["Costs", "Rent in Delft", "TBD", "We hire 4 people.", "Rent 1.250 a month", "Drills and paint."], hers = ["Costs", "Rent in Delft", "TBD", "Budget 1.250 a month", "We hire 4 people.", "Drills and paint."];
  for (const tracked of [false, true]) for (const his of [lines.with(2, "Noor does it"), ["Costs", "TBD", "His own line.", "We hire 4 people.", "Rent in Delft", "Rent 1.250 a month", "Drills and paint."], lines.toSpliced(3, 0, "His own line.").with(2, "Noor does it")]) {
    const { now } = await session(lines, hers, { tracked, his });
    for (const t of ["We hire 4 people.", "Drills and paint.", ...his.filter((v) => !lines.includes(v))]) assert.equal(now.filter((v) => v === t).length, 1, `${t}: ${JSON.stringify(now)} (tracked ${tracked})`);
    assert.equal(now.filter((t) => / 1\.250 a month$/.test(t)).length, 1, `the rent once, in his form or hers: ${JSON.stringify(now)} (tracked ${tracked})`);
  }
});

test("the same with paragraphs of more than 200 and more than 300 characters", async () => {
  const long = (n, w) => `${w} ${Array.from({ length: n }, (_, i) => `${w.toLowerCase()}${i}`).join(" ")}.`, moved = long(60, "Harbour"), kept = long(45, "Orchard"), was = long(40, "Lantern"), now0 = was.replace("lantern2 ", "copper ");
  const lines = ["Costs", "TBD", kept, moved, was, "End."], hers = ["Costs", "TBD", kept, now0, moved, "End."];
  for (const tracked of [false, true]) for (const his of [lines, lines.with(1, "Noor does it"), ["Costs", kept, "His own line.", moved, "TBD", was, "End."]]) {
    const { now } = await session(lines, hers, { tracked, his });
    assert.equal(now.filter((t) => t === moved).length, 1, `the moved one once (tracked ${tracked}): ${JSON.stringify(now.map((t) => t.slice(0, 20)))}`);
    assert.equal(now.filter((t) => t === was || t === now0).length, 1, `the reworded one once (tracked ${tracked}): ${JSON.stringify(now.map((t) => t.slice(0, 20)))}`);
  }
});

test("two paragraphs of more than 200 characters, both moved, one to where the other stood: neither is out of the text while its new place waits", async () => {
  const PAIRS = {
    shops: ["The shop in Leiden opened in 2019 and has four people. Most customers come for paint and drills, and on Saturdays the queue runs out of the door. Rent is 2.400 euro a month and goes up in May. We want a second till there before the summer.", "The shop in Gouda opened in 2022 and has two people. Most customers come for garden tools and seeds, and on Mondays it is closed. Rent is 1.250 euro a month and stays the same until 2028. We want a bigger window there before the winter."],
    people: ["Femke runs the shop in Leiden and orders the paint. She is there from Tuesday to Saturday, and on Mondays she does the books at home. Ask her about colours, about the supplier in Delft and about the alarm, because she has the only spare key of the back door.", "Joris drives the van and brings the orders round. He is there on Monday and Thursday, and on Fridays he helps in Gouda with the timber. Ask him about the route, about parking in the centre and about the lift, because he knows the man who comes to mend it."],
    unlike: ["Paint sells best in spring. People do up a room, change their mind about the colour and come back for a second tin, so we keep the mixing machine free on Saturdays and put the brushes next to the till, where everybody sees them while they wait for their turn.", "Our van broke down twice in November. The garage wants 1.900 euro for a new gearbox, which is more than it is worth, and leasing one costs 340 a month with insurance. I'd rather lease until we know whether the second shop stays open after the summer."],
  };
  for (const [name, [a, b]] of Object.entries(PAIRS)) {
    const lines = ["Intro.", "Paint and drills.", "We hire three people.", a, "Rent goes up in May.", "Open from nine.", b, "Ask Noor.", "End."], hers = ["Intro.", "Paint and drills.", b, "We hire three people.", "Rent goes up in May.", "Open from nine.", a, "Ask Noor.", "End."];
    for (const tracked of [false, true]) for (const his of [lines, [...lines.filter((v) => v !== b), b], lines.with(5, "Open from ten.")]) {
      const { now } = await session(lines, hers, { tracked, his });
      for (const t of [a, b]) assert.equal(now.filter((v) => v === t).length, 1, `${name}, tracked ${tracked}: ${t.slice(0, 20)} once in ${JSON.stringify(now.map((v) => v.slice(0, 20)))}`);
      assert.equal(now.length, his.length, `${name}, tracked ${tracked}: no line more or less`);
    }
  }
});

test("a paragraph she moved to where she took another one out, with a word changed in it, and he changed it here too: it stands once", async () => {
  const PAIRS = [["The shop in Leiden costs 500 euro a month.", "The shop in Gouda costs 1.250 euro a month.", "costs", "asks", "month", "week"],
    ["The shop in Leiden opened in 2019 and has four people. Most customers come for paint and drills, and on Saturdays the queue runs out of the door. Rent is 2.400 euro a month and goes up in May. We want a second till there before the summer.", "The shop in Gouda opened in 2022 and has two people. Most customers come for garden tools and seeds, and on Mondays it is closed. Rent is 1.250 euro a month and stays the same until 2028. We want a bigger window there before the winter.", "seeds", "plants", "bigger", "wider"]];
  for (const [a, b, was, hersWord, his1, his2] of PAIRS) {
    const lines = ["Intro.", "Paint and drills.", a, "Rent goes up in May.", "Open from nine.", b, "End."], moved = b.replace(was, hersWord), hers = ["Intro.", "Paint and drills.", moved, "Rent goes up in May.", "Open from nine.", "End."], here = b.replace(his1, his2);
    for (const tracked of [false, true]) {
      const { now } = await session(lines, hers, { tracked, his: lines.with(5, here) }), said = `tracked ${tracked}: ${JSON.stringify(now.map((v) => v.slice(0, 44)))}`;
      assert.equal(now.filter((v) => v === here || v === moved || v === moved.replace(his1, his2)).length, 1, said);
      assert.ok(now.some((v) => v.includes(his2)), `his word stays, ${said}`);
    }
  }
});

test("she takes a line out and rewords the one beside it into much what it said, and he changed one of the two here: nothing nobody wrote, both wait", async () => {
  const CASES = [
    [["Monday open nine to five.", "Tuesday open nine to five.", "Wednesday closed all day."], ["Monday open nine to five.", "Wednesday open nine to five."], ["Tuesday open nine to six.", "Wednesday closed this week."]],
    [["Ask Noor about the permit.", "Femke orders the paint in May.", "Joris drives the van."], ["Ask Noor about the permit.", "Joris orders the paint in May."], ["Femke orders the paint in June.", "Joris drives the new van."]],
    // (a word that is in both lines, and the line over it)
    [["Paint and drills.", "Ask Joris about the permit. It takes 9 weeks.", "The shop in Gouda costs 1.250 euro a month."], ["Paint and drills.", "The Joris about the permit. It takes 9 weeks."], ["Ask Joris about the permit. It takes 4 weeks."]],
  ];
  for (const [[a, one, two], [, reworded], [one2, two2]] of CASES) for (const tracked of [false, true]) {
    const lines = ["Intro.", a, one, two, "End."], hers = ["Intro.", a, reworded, "End."];
    for (const his of [lines.with(2, one2), ...(two2 ? [lines.with(3, two2)] : [])]) {
      const { now, waits } = await session(lines, hers, { tracked, his });
      assert.deepEqual(now, his, `${reworded} (tracked ${tracked})`);
      assert.ok(waits >= 1);
    }
    const { now, waits } = await session(lines, hers, { tracked });
    assert.deepEqual([now, waits], [hers, 0], "nothing changed here: hers, without a question");
  }
  // figures of a price list: her new price goes in, only the line she took out waits
  const lines = ["Paint costs 20 euro.", "The drill costs 45 euro.", "The saw costs 30 euro.", "End."];
  const { now, waits } = await session(lines, [lines[0], "The saw costs 45 euro.", lines[3]], { his: lines.with(1, "The drill costs 50 euro.") });
  assert.ok(now.includes("The drill costs 50 euro.") && !now.some((v) => /saw costs 50/.test(v)), JSON.stringify(now));
  assert.ok(waits >= 1);
  // two lines that only begin with the same short word: hers goes in
  const shop = ["Intro.", "The shop opens at nine.", "A bakery sells bread.", "End."], r = await session(shop, ["Intro.", "The bakery sells bread.", "End."], { his: shop.with(1, "The shop opens at ten.") });
  assert.deepEqual([r.now, r.waits], [["Intro.", "The shop opens at ten.", "The bakery sells bread.", "End."], 1]);
});

test("a line she made into another one by adding words, that other one taken out, where which line is meant can't be told: nothing is gone while the new waits", async () => {
  const lines = ["Intro.", "Rent", "Paint and drills.", "Rent", "We hire three people.", "Rent in Delft", "End."];
  for (const tracked of [false, true]) for (const hers of [["Intro.", "Rent in Delft", "Paint and drills.", "Rent", "We hire three people.", "End."], ["Intro.", "Rent", "Paint and drills.", "Rent in Delft", "We hire three people.", "End."]]) {
    const { now } = await session(lines, hers, { tracked });
    assert.equal(now.filter((v) => v === "Rent in Delft").length, 1, `tracked ${tracked}: ${JSON.stringify(now)}`);
  }
  // and beside it: the line taken out waits when her new words for the other do
  const two = ["Intro.", "Rent 1.250 a month", "Paint and drills.", "Ask Femke about the permit.", "Rent 1.250 a month", "End."], r = await session(two, ["Intro.", "Rent 1.250 a month", "Paint and drills.", "Ask 1.250 a month", "End."]);
  assert.ok(r.waits >= 2 ? r.now.includes("Ask Femke about the permit.") : r.waits === 0, JSON.stringify(r));
});

test("a figure she changed in a line he changed too: it waits, and never goes into another line that begins the same", async () => {
  const lines = ["Intro.", "Rent 1.250 a month", "Staff.", "Rent 1.250 a month without heating", "End."], hers = lines.with(1, "Rent 1.400 a month");
  for (const tracked of [false, true]) for (const his of ["Rent 1.2500 a month", "Rent is 1.250 a month"]) {
    const { now } = await session(lines, hers, { tracked, his: lines.with(1, his) });
    assert.equal(now[3], lines[3], `his ${his}, tracked ${tracked}: ${JSON.stringify(now)}`);
  }
});

test("a line Accept moves past another: what waits on that other one goes along with it, not onto the line that came there", async () => {
  const three = "Ask Joris about the permit. It takes 3 weeks.", one = "Ask Joris about the permit. It takes 1 weeks.", docs = S.app.docs, key = (t) => keyFor(parseDoc(t)[0]);
  const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Plan" }), tab = `/api/artifacts/${a.id}/doc/tabs/t1`, sg = `/api/artifacts/${a.id}/doc/suggestions`;
  await j("PUT", tab, { markdown: `Intro.\n\n${three}\n\n${one}\n\nEnd.\n` });
  // (as they come from a Word file: lib/docx-in.mjs)
  assert.equal(docs.importSuggestions(a.id, "t1", [
    { kind: "group", parts: [{ kind: "del", key: key(three), blockText: three, hint: 1 }, { kind: "add", after: { key: key(one), text: one, hint: 2 }, markdown: `${three}\n` }] },
    { kind: "text", before: "", quote: "Ask", after: " Joris about the permit. It takes ", text: "Call", hint: 2, blockText: one }]), 2);
  for (const s of (await j("GET", sg)).body.items) assert.equal((await j("POST", `${sg}/${s.id}/accept`, {})).status, 200);
  assert.deepEqual((await j("GET", tab)).body.markdown.trim().split("\n\n"), ["Intro.", one.replace("Ask", "Call"), three, "End."]);
});

test("two lines that differ in a figure change places: both figures stay, or it waits", async () => {
  const lines = ["Intro.", "The shop in Delft costs 900 a month.", "The shop in Gouda costs 1.250 a month.", "Paint.", "The shop in Gouda costs 1.250 a month.", "The shop in Gouda costs 500 a month."], hers = [lines[0], lines[1], lines[5], lines[3], lines[4], lines[2]];
  for (const tracked of [false, true]) {
    const { now } = await session(lines, hers, { tracked });
    assert.equal(now.filter((t) => / 500 /.test(t)).length, 1, `${JSON.stringify(now)} (tracked ${tracked})`);
    assert.equal(now.filter((t) => / 1\.250 /.test(t)).length, 2, `${JSON.stringify(now)} (tracked ${tracked})`);
  }
});
