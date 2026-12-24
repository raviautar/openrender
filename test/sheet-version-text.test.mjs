// An older version of a sheet is read once and kept as text (lib/sheets.mjs versionText): a big one takes a second or
// more to work out, and nobody else on the server is answered meanwhile. What the page gets is what it got before; the
// version shown now is never kept; a version file that changes is read again. Made-up figures.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { people } from "./over-cases.mjs";

let S, P;
before(async () => { S = await startServer({ watch: false, browser: null }); P = people(S); });
after(async () => { await S.stop(); });
const real = Date.now;
let ahead = 0;
const later = () => { ahead += 2 * 60 * 1000; Date.now = () => real() + ahead; };
after(() => { Date.now = real; });

const find = (dir, name) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isFile() && e.name === name) return p;
    if (e.isDirectory()) { const f = find(p, name); if (f) return f; }
  }
  return null;
};

test("an older version reads the same from memory as from its file, the current one is never kept, a changed file is read again", async () => {
  const { me } = P, id = await me.make("sheet", "Stock");
  await me.sheet(id, { op: "cells.set", at: "A1", values: [["Item", "Qty"], ["Pens", 59], ["Pads", 36]] });
  later();
  await me.sheet(id, { op: "cells.set", at: "B3", values: [[20]] });
  later();
  await me.sheet(id, { op: "cells.set", at: "B2", values: [[61]] });
  const list = await me.call("GET", `${me.at(id)}/sheet/versions`);
  assert.ok(list.length >= 3, JSON.stringify(list.map((v) => v.id)));
  const old = list[list.length - 2], now = list[0];
  const read = (v) => me.call("GET", `${me.at(id)}/sheet/versions/${v}`);

  // (its file's time in whole seconds, so it can be put back exactly)
  const f = find(path.dirname(S.canvasesDir), `${old.id}.json`);
  assert.ok(f, "the version's file");
  const T = Math.floor(Date.now() / 1000) - 600;
  fs.utimesSync(f, T, T);
  // the same as sheets.version gave, the first time and when kept
  const first = await read(old.id), again = await read(old.id);
  assert.deepEqual(again, first);
  assert.equal(first.id, old.id);
  assert.equal(first.current, false);
  const B3 = (x) => x.sheets[x.book.sheets[0].id].cells.B3.v, X = B3(first);
  assert.ok(X === 36 || X === 20, String(X));
  const direct = S.app.sheets ? S.app.sheets.version(id, old.id) : null;
  if (direct) assert.deepEqual(JSON.parse(JSON.stringify(direct)), first);

  // kept: its file changed under it with the same size and time is not read again
  const was = fs.readFileSync(f, "utf8");
  const swapped = was.replace(`"v":${X}`, `"v":${X + 1}`);
  assert.notEqual(swapped, was);
  assert.equal(swapped.length, was.length);
  fs.writeFileSync(f, swapped);
  fs.utimesSync(f, T, T);
  assert.equal(B3(await read(old.id)), X, "served from memory");
  // a file that changed (its time) is read again
  fs.utimesSync(f, T, T + 5);
  assert.equal(B3(await read(old.id)), X + 1, "read again");
  fs.writeFileSync(f, was);

  // the current version follows every edit
  const cur = await read(now.id);
  assert.equal(cur.current, true);
  await me.sheet(id, { op: "cells.set", at: "B2", values: [[62]] });
  const list2 = await me.call("GET", `${me.at(id)}/sheet/versions`);
  if (list2[0].id === now.id) assert.equal((await read(now.id)).sheets[cur.book.sheets[0].id].cells.B2.v, 62);
  else assert.equal((await read(list2[0].id)).sheets[cur.book.sheets[0].id].cells.B2.v, 62);
});
