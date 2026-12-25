// An agent's suggestion taken after the person wrote right beside it since: the person's words stay. "12 " struck is the
// figure 12 (not 12 and the word after it, which they changed), and where the suggestion's own words still stand whole
// among the words they wrote round them, only those change. Where they changed the very word or figure it changes (900
// they made 870), it isn't put in over theirs unasked: refused, saying what is there now, and taken over theirs only with
// over (the card that showed it); then the figure stands whole (21%, never 121%), and the 12 they made 14 is the one
// changed, not the 12 further on. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });
const j = async (method, p, body, headers = {}) => { const r = await fetch(S.url + p, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json().catch(() => null) }; };
const md = async (id) => (await j("GET", `/api/artifacts/${id}/doc/tabs/t1`)).body.markdown;

const cases = [
  ["Order 12 lamps for the kitchen.", "12 ", "", "Order 12 chandeliers for the kitchen.", "Order chandeliers for the kitchen."],
  ["The 2025 budget covers rent.", "2025 ", "", "The 2025 forecast covers rent.", "The forecast covers rent."],
  ["We need 40 new chairs for the hall.", "40 ", "", "We need 40 chairs for the hall.", "We need chairs for the hall."],
  ["Rent is 900 euro a month.", "900 ", "", "Rent is 900 pounds a month.", "Rent is pounds a month."],
  ["We open on Monday and close at noon.", "Monday", "Tuesday", "We open on the first Monday after Easter and close at noon.", "We open on the first Tuesday after Easter and close at noon."],
  ["VAT 9% on all of it.", "9%", "21%", "VAT 19% on all of it.", "VAT 21% on all of it.", "19"],
  ["Order 12 lamps and 12 bulbs.", "12 lamps", "20 lamps", "Order 14 lamps and 12 bulbs.", "Order 20 lamps and 12 bulbs.", "14"],
  ["The rent is 900 a month.", "900", "950", "The rent is 870 a month.", "The rent is 950 a month.", "870"],
  ["Please order the lamps by Friday.", "order", "buy", "Please rent the lamps by Friday.", "Please buy the lamps by Friday.", "rent"],
  ["the red lamps", "red ", "", "the green lamps", "the lamps", "green"],
  ["We open at 9:30 on Monday.", "9:30", "9:45", "We open at 10:30 on Monday.", "We open at 9:45 on Monday.", "10:30"],
  ["Back on 12/5 at noon.", "12/5", "12/6", "Back on 11/5 at noon.", "Back on 12/6 at noon.", "11/5"],
  ["The roof costs 1 250 euro.", "1 250", "1 300", "The roof costs 2 250 euro.", "The roof costs 1 300 euro.", "2 250"],
  ["We start at 9:30 am on Monday.", "9:30", "9:45", "We start at 9:30 pm on Monday.", "We start at 9:45 am on Monday.", "9:30 pm"],
  ["The hall is ours on 25 Dec 2026 only.", "25 Dec", "28 Dec", "The hall is ours on 25 Jan 2027 only.", "The hall is ours on 28 Dec 2026 only.", "25 Jan 2027"],
  ["The hall is ours on December 25 only.", "25", "28", "The hall is ours on January 25 only.", "The hall is ours on December 28 only.", "January 25"],
  ["Order 12 marble tables.", "12", "15", "Order 12 oak tables.", "Order 15 oak tables."],
];

test("Word tracked only the minutes (9:30 to 9:45), he made it 10:30: hers waits, never 10:45", async () => {
  const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Plan" });
  const tab = `/api/artifacts/${a.id}/doc/tabs/t1`; await j("PUT", tab, { markdown: "We open at 10:30 on Monday.\n" });
  const s = (await j("POST", `/api/artifacts/${a.id}/doc/suggestions`, { tab: "t1", kind: "text", hint: 0, before: "We open at 9:", quote: "30", after: " on Monday.", blockText: "We open at 9:30 on Monday.", text: "45" })).body;
  const no = await j("POST", `/api/artifacts/${a.id}/doc/suggestions/${s.id}/accept`, {});
  assert.equal(no.status, 409, JSON.stringify([s, no.body])); assert.equal(await md(a.id), "We open at 10:30 on Monday.\n");
});

for (const [line, find, replace, his, want, now] of cases) {
  test(`agent: “${find.trim()}” to “${replace}”, he wrote “${his}”: ${now ? `refused unasked (“${now}” there now), over it: ` : "taken, "}${want}`, async () => {
    const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Plan" });
    await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: `First line here.\n\n${line}\n` });
    const r = await j("POST", `/api/artifacts/${a.id}/doc/tabs/t1/edits`, { edits: [{ find, replace }], suggest: true, as: "agent", name: "Claude" }, { "x-openrender-agent": "Claude", "x-openrender-session": "s-beside" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const { hash } = (await j("GET", `/api/artifacts/${a.id}/doc/tabs/t1`)).body;
    assert.equal((await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: `First line here.\n\n${his}\n`, base: hash })).status, 200);
    const items = (await j("GET", `/api/artifacts/${a.id}/doc/suggestions`)).body.items;
    assert.equal(items.length, 1);
    if (now) {
      const no = await j("POST", `/api/artifacts/${a.id}/doc/suggestions/${items[0].id}/accept`, {});
      assert.equal(no.status, 409);
      assert.ok(no.body.error.includes(`it says “${now}” there now`), no.body.error);
      assert.equal(await md(a.id), `First line here.\n\n${his}\n`, "his stays");
    }
    assert.equal((await j("POST", `/api/artifacts/${a.id}/doc/suggestions/${items[0].id}/accept`, now ? { over: true } : {})).status, 200);
    assert.equal(await md(a.id), `First line here.\n\n${want}\n`);
  });
}

// Random: a line of made-up words and figures; the agent changes or strikes one, the person then changes or strikes
// another (often the one right beside it); taking the agent's leaves the person's change and makes the agent's.
test("random: the agent's change taken beside the person's own, both stand (fixed seed)", async () => {
  let seed = 20261225;
  const rnd = (n) => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
  const WORDS = ["lamps", "chairs", "budget", "rent", "kitchen", "hall", "garden", "tables", "paint", "doors", "stock", "plan", "costs", "fees", "staff", "rooms"];
  const FIGS = ["12", "40", "900", "2025", "9%", "1.250", "3,5", "70"];
  const NEW = ["chandeliers", "forecast", "pounds", "benches", "attic", "porch", "glue", "windows"];
  const AGENT = ["sofas", "cellar", "wages", "15", "33%", "2.400", "loans", "desks"];
  const N = process.env.FULL ? 3000 : 300, bad = [];
  for (let i = 0; i < N; i++) {
    const pool = [...WORDS, ...FIGS], toks = [];
    for (let n = 5 + rnd(5); toks.length < n;) { const t = pool.splice(rnd(pool.length), 1)[0]; toks.push(t); }
    const ai = 1 + rnd(toks.length - 1), d = [-1, 1, -2, 2][rnd(4)], pi = Math.min(toks.length - 1, Math.max(0, ai + d === ai ? ai + 1 : ai + d));
    if (pi === ai) continue;
    const aDel = rnd(3) === 0, pDel = rnd(4) === 0, aTo = AGENT[rnd(AGENT.length)], pTo = NEW[rnd(NEW.length)];
    const line = `${toks.join(" ")}.`;
    const find = aDel ? `${toks[ai]} ` : toks[ai], replace = aDel ? "" : aTo;
    if (aDel && ai === toks.length - 1) continue;
    const hisToks = toks.map((t, k) => (k === pi ? (pDel ? null : pTo) : t)).filter((t) => t != null);
    const his = `${hisToks.join(" ")}.`;
    const want = `${toks.map((t, k) => (k === pi ? (pDel ? null : pTo) : k === ai ? (aDel ? null : aTo) : t)).filter((t) => t != null).join(" ")}.`;
    const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Plan" });
    await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: `First line here.\n\n${line}\n` });
    const r = await j("POST", `/api/artifacts/${a.id}/doc/tabs/t1/edits`, { edits: [{ find, replace }], suggest: true, as: "agent", name: "Claude" }, { "x-openrender-agent": "Claude", "x-openrender-session": "s-beside" });
    if (r.status !== 200) continue;
    const { hash } = (await j("GET", `/api/artifacts/${a.id}/doc/tabs/t1`)).body;
    await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: `First line here.\n\n${his}\n`, base: hash });
    const items = (await j("GET", `/api/artifacts/${a.id}/doc/suggestions`)).body.items;
    if (items.length !== 1) { bad.push({ i, line, find, replace, his, items: items.length }); continue; }
    await j("POST", `/api/artifacts/${a.id}/doc/suggestions/${items[0].id}/accept`, {});
    const got = (await md(a.id)).replace(/^First line here\.\n\n/, "").trim();
    // taken as asked, or not taken at all (its place gone): never his word lost or the agent's put in the wrong place
    if (got !== want && got !== his) bad.push({ i, line, find, replace, his, want, got });
  }
  assert.equal(bad.length, 0, JSON.stringify(bad.slice(0, 5), null, 1));
});

test("an agent's suggestion on a line whose whole words also start another line: after he changed its line, Accept never changes the other one", async () => {
  const L = ["Intro.", "Rent 1.250 a month", "Staff.", "Rent 1.250 a month without heating"];
  for (const [his, after, said] of [["Rent 1.2500 a month", null, "1.2500"], ["Rent 1.300 a month", null, "1.300"], ["Rent is 1.250 a month", "Rent is 1.400 a month", null], ["Rent for May", null, ""]]) {
    const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Plan" }), tab = `/api/artifacts/${a.id}/doc/tabs/t1`;
    await j("PUT", tab, { markdown: `${L.join("\n\n")}\n` });
    const s = (await j("POST", `/api/artifacts/${a.id}/doc/suggestions`, { tab: "t1", kind: "text", before: "Rent ", quote: "1.250", after: " a month", text: "1.400", hint: 1, blockText: L[1] })).body;
    await j("PUT", tab, { markdown: `${L.with(1, his).join("\n\n")}\n`, base: (await j("GET", tab)).body.hash });
    const r = await j("POST", `/api/artifacts/${a.id}/doc/suggestions/${(s.suggestion || s).id}/accept`, {});
    const now = (await md(a.id)).trim().split("\n\n");
    assert.equal(now[3], L[3], `the other line stays, after ${his}`);
    if (after) { assert.equal(r.status, 200); assert.equal(now[1], after); }
    else { assert.equal(r.status, 409, JSON.stringify(r.body)); if (said) assert.match(r.body.error, new RegExp(`says “${said.replace(".", "\\.")}” there now`)); assert.equal(now[1], his); }
  }
});

test("lines he put in above an agent's suggestion since: it finds its own line, also when he changed that line too", async () => {
  const L = ["Intro.", "Rent 1.250 a month", "Staff.", "Rent 1.250 a month without heating"];
  for (const [line, status, want] of [[L[1], 200, "Rent 1.400 a month"], ["Rent 1.300 a month", 409, "Rent 1.300 a month"], ["Rent for May", 409, "Rent for May"]]) {
    const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Plan" }), tab = `/api/artifacts/${a.id}/doc/tabs/t1`;
    await j("PUT", tab, { markdown: `${L.join("\n\n")}\n` });
    const s = (await j("POST", `/api/artifacts/${a.id}/doc/suggestions`, { tab: "t1", kind: "text", before: "Rent ", quote: "1.250", after: " a month", text: "1.400", hint: 1, blockText: L[1] })).body;
    const his = ["A new first line.", "Another one.", L[0], line, L[2], L[3]];
    await j("PUT", tab, { markdown: `${his.join("\n\n")}\n`, base: (await j("GET", tab)).body.hash });
    const r = await j("POST", `/api/artifacts/${a.id}/doc/suggestions/${(s.suggestion || s).id}/accept`, {});
    const now = (await md(a.id)).trim().split("\n\n");
    assert.equal(r.status, status, `${line}: ${JSON.stringify(r.body)}`);
    assert.deepEqual(now, his.with(3, want), line);
  }
});

test("an agent's suggestion in a list or beside lines alike: lines put in above, swapped or changed since, it goes to its own line, never the neighbour", async () => {
  const L3 = ["Rent Leiden 300 a month", "Rent Gouda 300 a month", "Staff"], cases = [
    [true, L3, "Rent Gouda ", "300", " a month", ["Rent Delft 250 a month", "Rent Leiden 300 a month", "Rent Gouda 300 a month net", "Staff"], 2],
    [true, L3, "Rent Gouda ", "300", " a month", ["Rent Delft 250 a month", "Rent Leiden 300 a month", "New rent Gouda 300 a month", "Staff"], 2],
    [true, L3, "Rent Gouda ", "300", " a month", ["Rent Delft 250 a month", "Rent Leiden 300 a month", "Rent Gouda 300 a month", "Staff"], 2],
    [true, L3, "Rent Gouda ", "300", " a month", ["Rent Gouda 300 a month net", "Rent Leiden 300 a month", "Staff"], 0],
    [false, L3, "Rent Gouda ", "300", " a month", ["Rent Gouda 300 a month net", "Rent Leiden 300 a month", "Staff"], 0],
    [false, L3, "Rent Gouda ", "300", " a month", ["Rent Delft 250 a month", "Rent Leiden 300 a month", "Rent Gouda 300 a month net", "Staff"], 2],
    [true, ["300 Leiden", "300 Gouda", "Staff"], "", "300", " Gouda", ["250 Delft", "300 Leiden", "300 Gouda net", "Staff"], 2],
  ];
  for (const [list, L, before, quote, aft, his, at] of cases) {
    const join = (ls) => (list ? ls.map((x) => `- ${x}`).join("\n") : ls.join("\n\n")) + "\n";
    const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Plan" }), tab = `/api/artifacts/${a.id}/doc/tabs/t1`;
    await j("PUT", tab, { markdown: join(L) });
    const s = (await j("POST", `/api/artifacts/${a.id}/doc/suggestions`, { tab: "t1", kind: "text", before, quote, after: aft, text: "400", hint: 1, blockText: L[1] })).body;
    await j("PUT", tab, { markdown: join(his), base: (await j("GET", tab)).body.hash });
    const r = await j("POST", `/api/artifacts/${a.id}/doc/suggestions/${(s.suggestion || s).id}/accept`, {});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await md(a.id), join(his.with(at, his[at].replace("300", "400"))), JSON.stringify(his));
  }
});

test("his line taken out while another reads much as it did: an agent's change, a line it takes out and one it adds after wait, and never go to the other; his Undo brings them back", async () => {
  const L = ["Rent Leiden 300 a month", "Rent Gouda 300 a month", "Staff", "To be agreed.", "Heating", "To be agreed."], join = (l) => l.join("\n\n") + "\n";
  const asks = [[{ find: "Rent Gouda 300", replace: "Rent Gouda 400" }, 1, (l) => l.with(1, "Rent Gouda 400 a month")], [{ find: "Staff\n\nTo be agreed.", replace: "Staff" }, 3, (l) => l.toSpliced(3, 1)], [{ find: "Staff\n\nTo be agreed.", replace: "Staff\n\nTo be agreed.\n\nOn Monday." }, 3, (l) => l.toSpliced(4, 0, "On Monday.")]];
  for (const [edit, at, want] of asks) {
    const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Plan" }), tab = `/api/artifacts/${a.id}/doc/tabs/t1`, put = async (l) => assert.equal((await j("PUT", tab, { markdown: join(l), base: (await j("GET", tab)).body.hash })).status, 200);
    await put(L);
    assert.equal((await j("POST", `${tab}/edits`, { edits: [edit], suggest: true, as: "agent", name: "Claude" }, { "x-openrender-agent": "Claude", "x-openrender-session": "s-lost" })).status, 200);
    const [s] = (await j("GET", `/api/artifacts/${a.id}/doc/suggestions`)).body.items, accept = () => j("POST", `/api/artifacts/${a.id}/doc/suggestions/${s.id}/accept`, {});
    const without = L.toSpliced(at, 1);
    await put(without);
    const no = await accept();
    assert.equal(no.status, 409, JSON.stringify(no.body));
    assert.match(no.body.error, /which line this suggestion is for: that line was taken out/);
    assert.equal(await md(a.id), join(without), `${JSON.stringify(edit)}: nothing else is touched`);
    if (at !== 1) continue;          // (another line reads so: which one came back can't be told)
    await put(L);
    assert.equal((await accept()).status, 200);
    assert.equal(await md(a.id), join(want(L)));
  }
});

test("a line with an agent's suggestion taken out, words written since, an earlier version restored: the suggestion is on its line again", async () => {
  const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Plan" }), at = `/api/artifacts/${a.id}/doc`, tab = `${at}/tabs/t1`, put = async (l) => assert.equal((await j("PUT", tab, { markdown: l.join("\n\n") + "\n", base: (await j("GET", tab)).body.hash })).status, 200);
  const L = ["Costs", "Rent Gouda 300 a month", "Heating 90 a month"];
  await put(L);
  await j("POST", `${tab}/edits`, { edits: [{ find: "Gouda 300", replace: "Gouda 400" }], suggest: true, as: "agent", name: "Claude" }, { "x-openrender-agent": "Claude", "x-openrender-session": "s-back" });
  const list = (await j("GET", `${at}/versions`)).body, kept = (Array.isArray(list) ? list : list.versions || list.items)[0].id;          // (newest first)
  assert.equal((await j("PATCH", `${at}/versions/${kept}`, { name: "Before" })).status, 200);
  await put([L[0], L[2]]);
  await put([L[0], L[2], "On Monday."]);
  const s = async () => (await j("GET", `${at}/suggestions`)).body.items[0];
  assert.equal((await s()).lost, "Rent Gouda 300 a month");
  const r = await j("POST", `${at}/versions/${kept}/restore`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await j("POST", `${at}/suggestions/${(await s()).id}/accept`, {})).status, 200);
  assert.equal(await md(a.id), "Costs\n\nRent Gouda 400 a month\n\nHeating 90 a month\n");
});

// Two shops with the same rent; the agent's change is for Leiden's.
const RENT = "Rent 500 a month", LEIDEN = ["## Leiden", RENT, "Heating 90"], GOUDA = ["## Gouda", RENT, "Heating 80"], NEW = ["## Leiden", "Rent 600 a month", "Heating 90"];
const lined = (l) => `${l.join("\n\n")}\n`;
async function rents(start = [...LEIDEN, ...GOUDA]) {
  const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: "Rents" }), tab = `/api/artifacts/${a.id}/doc/tabs/t1`;
  const put = async (l) => { const r = await j("PUT", tab, { markdown: l.length ? lined(l) : "", base: (await j("GET", tab)).body.hash }); assert.equal(r.status, 200, JSON.stringify(r.body)); };
  await put(start);
  const suggest = async (section, to) => { const r = await j("POST", `${tab}/edits`, { edits: [{ replace_section: section, markdown: `Rent ${to} a month\n\nHeating ${section === "Leiden" ? 90 : 80}` }], suggest: true, as: "agent", name: "Claude" }, { "x-openrender-agent": "Claude", "x-openrender-session": "s-rents" }); assert.equal(r.status, 200, JSON.stringify(r.body)); };
  const items = async () => (await j("GET", `/api/artifacts/${a.id}/doc/suggestions`)).body.items, accept = async (s) => (await j("POST", `/api/artifacts/${a.id}/doc/suggestions/${s.id}/accept`, {})).status;
  return { id: a.id, put, suggest, items, accept, file: path.join(S.app.store.rootOf(a.id), "doc", "t1.md") };
}

test("sections moved, put in or taken out in one save, the same line in each: the suggestion goes with its own section, or waits when that one is gone", async () => {
  const DELFT = ["## Delft", RENT, "Heating 70"];
  for (const [what, now, want] of [
    ["behind the other", [...GOUDA, ...LEIDEN], [...GOUDA, ...NEW]],
    ["one like it put in above", [...DELFT, ...LEIDEN, ...GOUDA], [...DELFT, ...NEW, ...GOUDA]],
    ["one like it put in after", [...LEIDEN, ...GOUDA, ...DELFT], [...NEW, ...GOUDA, ...DELFT]],
    ["its section taken out", GOUDA, null],
    ["its line taken out", ["## Leiden", "Heating 90", ...GOUDA], null],
    ["its line changed", ["## Leiden", "Rent 550 a month", "Heating 90", ...GOUDA], null],
  ]) {
    const d = await rents(); await d.suggest("Leiden", 600); await d.put(now);
    const [s] = await d.items();
    assert.equal(await d.accept(s), want ? 200 : 409, what);
    assert.equal(await md(d.id), lined(want || now), what);
  }
});

test("the doc's file changed by hand (an editor, an agent on this computer): what waits is followed there too, and one made on it since is on its own line", async () => {
  for (const [what, now, want] of [
    ["its line changed", ["## Leiden", "Rent 550 a month", "Heating 90", ...GOUDA], null],
    ["its section taken out", GOUDA, null],
    ["sections swapped", [...GOUDA, ...LEIDEN], [...GOUDA, ...NEW]],
    ["lines put in above", ["Hello", "There", ...LEIDEN, ...GOUDA], ["Hello", "There", ...NEW, ...GOUDA]],
  ]) {
    const d = await rents(); await d.suggest("Leiden", 600);
    assert.equal(await md(d.id), fs.readFileSync(d.file, "utf8"));
    fs.writeFileSync(d.file, lined(now));
    const [s] = await d.items();
    assert.equal(s.lost != null || s.line === "Rent 550 a month", !want, `${what}: ${JSON.stringify(s)}`);
    assert.equal(await d.accept(s), want ? 200 : 409, what);
    assert.equal(await md(d.id), lined(want || now), what);
  }
  // written by hand, then one more suggestion, then saved on the page
  const d = await rents(); await d.suggest("Leiden", 600);
  fs.writeFileSync(d.file, lined([...GOUDA, ...LEIDEN]));
  await d.suggest("Gouda", 700);
  await d.put(["First", ...GOUDA, ...LEIDEN]);
  for (const s of await d.items()) assert.equal(await d.accept(s), 200);
  assert.equal(await md(d.id), lined(["First", "## Gouda", "Rent 700 a month", "Heating 80", ...NEW]));
});

test("a tab emptied, or its line taken out, and the version before restored: the suggestion is on its line again, with one that reads the same further on", async () => {
  for (const [what, steps] of [["emptied", [[]]], ["emptied and typed on", [[], ["Hello"]]], ["its line out", [["## Leiden", "Heating 90", ...GOUDA]]]]) {
    const d = await rents(); await d.suggest("Leiden", 600);
    const vs = (await j("GET", `/api/artifacts/${d.id}/doc/versions`)).body, kept = (vs.versions || vs)[0].id;
    await j("PATCH", `/api/artifacts/${d.id}/doc/versions/${kept}`, { name: "kept" });
    for (const l of steps) await d.put(l);
    assert.equal(await d.accept((await d.items())[0]), 409, `${what}: it waits meanwhile`);
    assert.equal((await j("POST", `/api/artifacts/${d.id}/doc/versions/${kept}/restore`, {})).status, 200);
    assert.equal(await d.accept((await d.items())[0]), 200, what);
    assert.equal(await md(d.id), lined([...NEW, ...GOUDA]), what);
  }
});

test("a paragraph pasted over a long list while an agent's suggestion waits on it: the save is quick", async () => {
  const L = Array.from({ length: 800 }, (_, i) => `Lamp ${i} costs ${i * 7 % 90}`), d = await rents(["## Leiden", RENT, "Heating 90", ...L]);
  await d.suggest("Leiden", 600);
  const t0 = process.cpuUsage().user;
  await d.put([Array.from({ length: 1500 }, (_, i) => `the lamps of room ${i}`).join(" ")]);
  const ms = (process.cpuUsage().user - t0) / 1000;
  assert.ok(ms < 2000, `${Math.round(ms)} ms`);
  assert.equal(await d.accept((await d.items())[0]), 409);
});
