// The hosted site, a doc with suggestions waiting, on two instances at the same moment: he writes in lines and puts lines
// in, she accepts one, an agent adds one, somebody answers one. Every save also carries the lines the suggestions wait on
// (lib/doc-lines.mjs), so none of it may take away what the other did. Random rounds with a fixed seed; made-up words.
import test from "node:test";
import assert from "node:assert/strict";
const { hosted } = await import("./fake-supabase.mjs");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function rng(seed) { let h = seed | 0; const n = () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; return { n: (k) => Math.floor(n() * k), p: (x) => n() < x }; }

test("saves, an accept, a new suggestion and a reply at the same moment on two instances: all of it is there", { timeout: 120000 }, async (t) => {
  const w = hosted(t), a = w.person("ann"), hosts = [w.newHost(), w.newHost()];
  let busy = 0;
  for (let seed = 1; seed <= (process.env.FULL ? 60 : 5); seed++) {
    const R = rng(seed * 7919), id = await a.make("doc", "Plan"), at = `/api/artifacts/${id}/doc`, tab = `${at}/tabs/t1`, host = () => hosts[R.n(2)];
    const L = Array.from({ length: 6 }, (_, i) => `Room ${i} costs price${i} a month in all.`), read = async (h) => (await a.call("GET", tab, null, h)).body;
    assert.ok((await a.call("PUT", tab, { markdown: L.join("\n\n") + "\n" }, hosts[0])).status < 300);
    const suggest = (i, by) => a.call("POST", `${at}/suggestions`, { tab: "t1", kind: "text", before: `Room ${i} costs `, quote: `price${i}`, after: " a month", text: `new${i}`, hint: i, blockText: L[i], author: { name: by, kind: "agent" } }, host());
    const sids = new Map();
    for (const i of [0, 2, 4]) { const r = await suggest(i, "Claude"); assert.ok(r.status < 300, JSON.stringify(r.body)); sids.set(i, (r.body.suggestion || r.body).id); }
    const said = [], typed = [], taken = new Set();
    // his page: the text it has, saved again on top of what came when it is refused
    const write = async (n) => {
      const h = host(), i = R.n(6), put = R.p(0.4);
      for (let k = 0; k < 12; k++) {
        const now = await read(h); if (typeof now.markdown !== "string") { await sleep(5); continue; }          // (busy: his page asks again)
        const { markdown, hash } = now, l = markdown.trim().split("\n\n"), q = l.findIndex((x) => x.startsWith(`Room ${i} `));
        if (put) l.splice(q, 0, `Put in t${seed}n${n}.`); else l[q] += ` t${seed}n${n}.`;
        const r = await a.call("PUT", tab, { markdown: l.join("\n\n") + "\n", base: hash }, h);
        if (r.status < 300) { typed.push(`t${seed}n${n}.`); return; }
        assert.equal(r.status, 409, JSON.stringify(r.body)); busy++;
      }
    };
    const accept = async (i) => { for (let k = 0; k < 8; k++) { const r = await a.call("POST", `${at}/suggestions/${sids.get(i)}/accept`, {}, host()); if (r.status < 300) { taken.add(i); return; } if (r.status === 404) return; await sleep(5); } };
    const reply = async (i, n) => { const r = await a.call("POST", `${at}/suggestions/${sids.get(i)}/replies`, { text: `r${n}` }, host()); if (r.status < 300) said.push([i, `r${n}`]); };
    const add = async (i) => { const r = await suggest(i, "Agent"); if (r.status < 300) sids.set(i, (r.body.suggestion || r.body).id); };
    const quick = w.db.H.wait;
    w.db.H.wait = () => sleep(R.n(4));
    for (let round = 0; round < 4; round++) await Promise.all([write(round * 2), write(round * 2 + 1), ...(round === 1 ? [accept(2)] : []), ...(round === 2 ? [add(5), accept(0)] : []), reply(4, round)]);
    w.db.H.wait = quick;
    const text = (await read(hosts[0])).markdown, items = (await a.call("GET", `${at}/suggestions`, null, hosts[1])).body.items;
    for (const x of typed) assert.equal(text.split(x).length, 2, `seed ${seed}: ${x} once in\n${text}`);
    assert.deepEqual([...taken].sort(), [0, 2], `seed ${seed}: both are taken`);
    for (const i of taken) { assert.ok(new RegExp(`Room ${i} costs new${i} a month`).test(text), `seed ${seed}: ${i} is in\n${text}`); assert.ok(!items.some((s) => s.id === sids.get(i)), "and waits no more"); }
    for (const [i, r] of said) assert.ok(items.find((s) => s.id === sids.get(i))?.replies.some((x) => x.text === r), `seed ${seed}: reply ${r}`);
    const l = text.trim().split("\n\n");
    for (const i of [4, 5]) { const s = items.find((x) => x.id === sids.get(i)); assert.ok(s, `seed ${seed}: ${i} still waits`); const r = await a.call("POST", `${at}/suggestions/${s.id}/accept`, {}, host()); assert.ok(r.status < 300, `seed ${seed}: ${JSON.stringify(r.body)} ${JSON.stringify(s)}`); }
    const end = (await read(hosts[1])).markdown.trim().split("\n\n");
    assert.deepEqual(end, l.map((x) => x.replace(/^(Room [45] costs )price([45])/, "$1new$2")), `seed ${seed}`);
  }
  if (process.env.SHOW) console.log("saves refused and made again:", busy);
});
