// A year kept a month a tab (a bank's export beside each month's own columns, read from it with formulas), turned into
// a dashboard: one table of all the months, led by it and counted by month, the exports said to stay out. It led with
// the month that had the most rows (November's -170.26) and gave each month two parts, the export and its columns.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { loadFrame } from "./dash-ears.mjs";
import { makeTurnInto } from "../lib/turn-into.mjs";
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
let srv, T, app;
before(async () => { srv = await startServer({ watch: false }); app = srv.app; T = makeTurnInto({ store: app.store, docs: app.docs, sheets: app.sheets, dash: app.dash }); });
after(async () => { await srv?.stop(); });
async function read({ title, ops }) {
  const id = app.store.create({ type: "sheet", title }).id;
  app.sheets.ops(id, ops);
  const made = T.turnInto(id, "data"), d = app.dash.read(made.id), html = d.files["index.html"];
  const dom = makeWindow({ html: html.replace(/<script[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>|<meta[^>]*>/g, ""), init: { datasets: Object.fromEntries(Object.keys(d.datasets).map((k) => [k, { title: k }])), defaults: d.params, params: {}, user: "you", theme: "light" } });
  loadFrame(dom);
  for (const [, src, text] of html.matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g)) dom.run(src ? d.files[src] : text);
  await tick();
  const results = {};
  for (const k of Object.keys(d.datasets)) results[k] = await app.dash.run(made.id, k);
  const from = dom.posted.length;
  dom.win.send({ t: "data", results });
  const report = () => dom.posted.slice(from).filter((m) => m.t === "report" && m.check).at(-1);
  // drawn: the headline has its numbers, or is hidden as it isn't sure
  const drawn = () => { const l = dom.document.querySelector("#lede"), c = dom.document.querySelector("#counted"); return (l && !l.hidden && !/—/.test(l.textContent)) || (c && /Not sure/.test(c.textContent)) || (!l && report()); };
  for (const end = Date.now() + 20000; !drawn() && Date.now() < end;) await tick(5);
  await tick(5);
  const said = (e) => e.textContent.replace(/\s+/g, " ").trim(), all = (s) => [...dom.document.querySelectorAll(s)].filter((e) => !e.hidden && !e.closest("[hidden]"));
  if (process.env.TOTALS_DEBUG) console.log(JSON.stringify(report()?.check), dom.posted.filter((m) => m.t === "report").map((m) => JSON.stringify(m).slice(0, 600)).join("\n"));
  return { made, html, check: report()?.check, lede: all("#lede").map(said)[0] || "", tiles: all(".tiles section").map(said), notes: all(".note").map(said), text: all(".note").map(said).join(" "), counted: all("#counted").map(said)[0] || "", links: all("#counted a").map((a) => a.getAttribute("href")) };
}

// a month: the export in H:K (Datum, Naam, Af Bij, Bedrag), its own columns in A:D read from it
function month(name, sid, rows, extra = []) {
  // A to D (and a Note in E, when asked), F and G empty, H to K the export
  const vals = [["Date", "Description", "Amount", "Category", extra[0] ?? null, null, null, "Datum", "Naam", "Af Bij", "Bedrag"]];
  rows.forEach(([day, what, af, amount, cat], i) => { const r = i + 2; vals.push([`=H${r}`, `=I${r}`, `=IF(J${r}="Af",-K${r},K${r})`, cat, null, null, null, day, what, af, amount]); });
  return [{ op: "sheet.add", name, id: sid }, { op: "cells.set", sheet: sid, at: "A1", values: vals }, { op: "cells.format", sheet: sid, range: `H2:H${rows.length + 1}`, fmt: "dd-mm-yyyy" }];
}

test("a month a tab, each with the export it is read from: one table of the months leads, counted by month, the exports stay out and say so", async () => {
  // Jan: salary 3,000 in, rent 1,200 and food 300 out: 1,500; Feb: 3,000 - 1,200 - 450 = 1,350; Mar: 3,000 - 1,200 - 250 - 80 = 1,470; Apr: 3,000 - 1,200 - 610 = 1,190
  const d = (m, day) => 45658 + [0, 31, 59, 90][m] + day - 1;
  const ops = [
    ...month("Jan", "m1", [[d(0, 1), "Huur", "Af", 1200, "Rent"], [d(0, 5), "Super", "Af", 300, "Food"], [d(0, 24), "Salaris", "Bij", 3000, "Salary"]]),
    ...month("Feb", "m2", [[d(1, 1), "Huur", "Af", 1200, "Rent"], [d(1, 8), "Super", "Af", 450, "Food"], [d(1, 24), "Salaris", "Bij", 3000, "Salary"]]),
    ...month("Mar", "m3", [[d(2, 1), "Huur", "Af", 1200, "Rent"], [d(2, 9), "Super", "Af", 250, "Food"], [d(2, 14), "Garage", "Af", 80, "Car"], [d(2, 24), "Salaris", "Bij", 3000, "Salary"]], ["Note"]),
    ...month("Apr", "m4", [[d(3, 1), "Huur", "Af", 1200, "Rent"], [d(3, 6), "Super", "Af", 610, "Food"], [d(3, 24), "Salaris", "Bij", 3000, "Salary"]]),
  ];
  const r = await read({ title: "Household", ops });
  // by hand: 1,500 + 1,350 + 1,470 + 1,190 = 5,510
  assert.match(r.lede, /Amount comes to 5,510(\.00)? in all/, r.lede);
  // one part (no heading of its own then), said to be the four tabs; the highest month by hand is Jan's 1,500
  assert.deepEqual([...r.html.matchAll(/<h2 id="part\d+">([^<]+)<\/h2>/g)].map((m) => m[1]), []);
  assert.ok(r.notes.includes("The 4 tabs Jan to Apr, one under the other."), JSON.stringify(r.notes));
  assert.match(r.lede, /The highest is Jan 2025, with 1,500\./);
  assert.ok(r.made.left.some((x) => /^4 tables that the table beside each is made from with formulas \(H1:K4 on “Jan”, H1:K4 on “Feb” and 2 more\)$/.test(x)), JSON.stringify(r.made.left));
  // counted by month: a month's sum each (the stacked rows go through monthly())
  assert.match(r.html, /_months", \{inputs: \["jan_to_apr_rows"/);
});

test("an amount typed as text and a refund among a category's costs are said under the headline, each with a link to its cell in the sheet", async () => {
  const d = (m, day) => 45658 + [0, 31, 59, 90][m] + day - 1;
  const mar = month("Mar", "m3", [[d(2, 1), "Huur", "Af", 1200, "Rent"], [d(2, 9), "Super", "Af", 250, "Food"], [d(2, 12), "Super retour", "Bij", 40, "Food"], [d(2, 24), "Salaris", "Bij", 3000, "Salary"]]);
  const ops = [
    ...month("Jan", "m1", [[d(0, 1), "Huur", "Af", 1200, "Rent"], [d(0, 5), "Super", "Af", 300, "Food"], [d(0, 24), "Salaris", "Bij", 3000, "Salary"]]),
    ...month("Feb", "m2", [[d(1, 1), "Huur", "Af", 1200, "Rent"], [d(1, 8), "Super", "Af", 450, "Food"], [d(1, 24), "Salaris", "Bij", 3000, "Salary"]]),
    ...mar, { op: "cells.set", sheet: "m3", at: "A6", values: [["14-03-2025", "Garage, cash", "85 cash", "Car"]] },
    ...month("Apr", "m4", [[d(3, 1), "Huur", "Af", 1200, "Rent"], [d(3, 6), "Super", "Af", 610, "Food"], [d(3, 24), "Salaris", "Bij", 3000, "Salary"]]),
  ];
  const r = await read({ title: "Household", ops });
  // by hand: 1,500 + 1,350 + (3,000 - 1,200 - 250 + 40 = 1,590) + 1,190 = 5,630; the garage's “85 cash” isn't counted
  assert.match(r.lede, /Amount comes to 5,630(\.00)? in all/, r.lede);
  assert.match(r.counted, /1 amount isn't a number, so it isn't counted: “85 cash” \(14-03-2025 Garage, cash Car\)\. Show it in the sheet/, r.counted);
  assert.match(r.counted, /1 amount goes the other way from the rest of its category, so it is netted: Food \+40 \(a refund, or income without a rule\?\)\. Show it in the sheet/, r.counted);
  assert.equal(r.links.length, 2);
  const at = r.links.map((h) => Object.fromEntries(new URLSearchParams(h.split("#")[1])));
  assert.deepEqual(at, [{ sheet: "m3", look: "85 cash" }, { sheet: "m3", look: "40" }]);
  assert.ok(r.links.every((h) => h.startsWith("/a/")), JSON.stringify(r.links));
});
