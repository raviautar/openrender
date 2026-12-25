// The example of a dashboard's page that an agent reads when it makes one (mcp/how.mjs) is a page that works: it draws, its
// figures are right and the page's own check passes. Its source is a sheet's range without a last row, as agents write it.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { loadFrame } from "./dash-ears.mjs";
import { HOW } from "../mcp/how.mjs";

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
let srv, app;
before(async () => { srv = await startServer({ watch: false }); app = srv.app; });
after(async () => { await srv?.stop(); });

test("the example in the how-to of a dashboard draws, adds up and passes the check, from a sheet's A1:D", async () => {
  const page = HOW.data.slice(HOW.data.indexOf('<meta name="dash-one-writer">'), HOW.data.indexOf("</script>\n") + 9);
  const sheet = app.store.create({ type: "sheet", title: "Invoices" }).id, id = app.store.create({ type: "data", title: "Chase" }).id;
  app.sheets.ops(sheet, [{ op: "cells.set", at: "A1", values: [["Client", "Amount", "Due", "Paid"], ["Kaya & Sons", 1440, "2026-02-25", null], ["Omar Films", 1620, "2026-04-14", null], ["Kaya & Sons", 1485, "2026-03-20", null], ["Omar Films", 630, "2026-04-30", null], ["Nordlys AS", 675, "2026-01-10", "2026-01-08"]] }]);
  app.dash.write(id, [
    { op: "set", path: "datasets/invoices", data: { title: "Invoices", source: { kind: "sheet", artifact: sheet, range: "A1:D" } } },
    { op: "set", path: "dash/params", data: { today: "2026-04-15" } },
    { op: "set", path: "files/index.html", data: { text: page } },
  ]);
  const d = app.dash.read(id), html = d.files["index.html"];
  const dom = makeWindow({ html: html.replace(/<script[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>|<meta[^>]*>/g, ""), init: { datasets: { invoices: { title: "Invoices" } }, defaults: d.params, params: {} } });
  loadFrame(dom);
  for (const [, text] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) dom.run(text);
  await tick();
  const invoices = await app.dash.run(id, "invoices");
  assert.equal(invoices.status, "ok", invoices.message);
  dom.win.send({ t: "data", results: { invoices } });
  const report = () => dom.posted.filter((m) => m.t === "report" && m.check).at(-1);
  for (const end = Date.now() + 20000; report()?.check.state !== "passed" && Date.now() < end;) await tick();
  assert.equal(report()?.check.state, "passed", JSON.stringify(report()?.check));
  const said = (s) => [...dom.document.querySelectorAll(s)].map((e) => e.textContent);
  // by hand: 1,440 + 1,485 = 2,925 and 1,620; the one of 30 April isn't late yet, the one of January is paid
  assert.deepEqual(said("b"), ["€4,545"]);
  assert.deepEqual(said("td"), ["Kaya & Sons", "€2,925", "Omar Films", "€1,620"]);
});
