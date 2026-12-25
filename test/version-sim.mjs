// Version history, by seeded chance, for version-random.test.mjs: on the real server, two people and an agent change a
// render of each kind over hours and days, put versions back, and put the version from before that back again. Each
// version in the list, whenever it is looked at or restored, is the render exactly as it was then, and what was there
// before a restore is always in the list. The clock is ours.
//
//   node test/version-sim.mjs whiteboard 1 500           runs seeds 1 to 500 of a kind (all: every kind)
//   node test/version-sim.mjs whiteboard 1 500 hosted    the same on the hosted site's code, two instances in turn
process.env.OPENRENDER_FSYNC ??= "0";
import { mock } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { KINDS as STEPS, MD, NAMES, WORDS, chance, clone, difference } from "./undo-sim.mjs";
import { normalize as normalizeBoard } from "../viewer/board-ops.js";
import { normalize as normalizeCanvas } from "../viewer/canvas-ops.js";
import { normalizeDeck } from "../viewer/deck-ops.js";

export const TYPES = ["whiteboard", "design", "slides", "sheet", "doc", "motion", "code", "data", "design-system"];
export const HOSTED = TYPES.filter((t) => !["motion", "code"].includes(t));
const START = Date.parse("2026-03-02T09:00:00Z"), MIN = 60000;

export async function world({ hosted = false } = {}) {
  mock.timers.enable({ apis: ["Date"], now: START });
  // Hosted: every request goes to the other one of two instances, one in forty to one just started.
  let ask, stop;
  if (hosted) {
    const said = console.log; console.log = (...a) => { if (!/^renders: /.test(a[0])) said(...a); };   // what it says of each load
    const { hosted: setup } = await import("./fake-supabase.mjs"), ends = [], h = setup({ after: (f) => ends.push(f) }), ann = h.person("ann"), two = [h.host(), h.newHost()];
    let n = 0;
    ask = async (p, body, method) => { const at = ++n % 40 ? n % 2 : (two[0] = h.newHost(), 0), r = await ann.call(method || (body ? "POST" : "GET"), p, body, two[at]); return { status: r.status, body: r.body, text: Buffer.isBuffer(r.body) ? r.body.toString() : typeof r.body === "string" ? r.body : JSON.stringify(r.body) }; };
    stop = async () => { console.log = said; for (const f of ends) await f(); };
  } else {
    const S = await startServer({ watch: false, browser: null });
    ask = async (p, body, method) => {
      const r = await fetch(S.url + p, { method: method || (body ? "POST" : "GET"), headers: { "content-type": "application/json", connection: "close" }, ...(body ? { body: JSON.stringify(body) } : {}) }), text = await r.text();
      let j = null; try { j = JSON.parse(text); } catch {}
      return { status: r.status, body: j, text };
    };
    stop = () => S.stop();
  }
  const good = async (p, body, method) => { const r = await ask(p, body, method); if (r.status >= 300) throw new Error(`${method || (body ? "POST" : "GET")} ${p}: ${r.status} ${JSON.stringify(r.body)?.slice(0, 300)}`); return r.body; };
  const text = async (p) => { const r = await ask(p); return r.status < 300 ? r.text : null; };
  return { hosted, call: ask, good, text, async stop() { mock.timers.reset(); await stop(); } };
}

// Per kind: read(w, at, id) the render as it is, all of it; write(R, w, at, id, state, who, next) one change.
const files = async (w, id, names) => Object.fromEntries(await Promise.all(names.map(async (f) => [f, await w.text(`/a/${id}/files/project/${f}`)])));
const ops = (step, route) => async (R, w, at, s, who, next) => { const l = step.step(R, s, next); if (!l?.length) return false; return (await w.call(`${at}/${route}`, { ops: l, ...who })).status < 300; };
const TYPE = {
  whiteboard: {
    async read(w, at) { return { b: normalizeBoard((await w.good(`${at}/board`)).board) }; }, shown: (s) => STEPS.board.shown(s), write: ops(STEPS.board, "board/ops"),
  },
  design: {
    async read(w, at, id) { const c = normalizeCanvas((await w.good(`${at}/canvas`)).canvas); return { c, files: await files(w, id, Object.keys(c.boards)) }; }, shown: (s) => STEPS.design.shown(s), write: ops(STEPS.design, "canvas/ops"),
  },
  slides: {
    async read(w, at, id) { const d = normalizeDeck((await w.good(`${at}/deck`)).deck); return { d, files: await files(w, id, [...d.slides.map((x) => x.file), "theme.css"]) }; }, shown: (s) => STEPS.deck.shown(s), write: ops(STEPS.deck, "deck/ops"),
  },
  sheet: { async read(w, at) { const m = await w.good(`${at}/sheet`); return { m: { book: m.book, sheets: m.sheets } }; }, shown: (s) => STEPS.sheet.shown(s), write: ops(STEPS.sheet, "sheet/ops") },
  motion: { async read(w, at) { return { m: (await w.good(`${at}/motion`)).motion }; }, shown: (s) => STEPS.motion.shown(s), write: ops(STEPS.motion, "motion/ops") },
  doc: {
    async read(w, at) { const d = await w.good(`${at}/doc`), tabs = []; for (const t of d.tabs) tabs.push({ id: t.id, name: t.name ?? t.title, emoji: t.emoji ?? null, md: (await w.good(`${at}/doc/tabs/${t.id}`)).markdown }); return { tabs }; },
    shown: (s) => s,
    async write(R, w, at, s, who, next) {
      const t = R.pick(s.tabs), x = R.n(10);
      if (x === 0) return (await w.call(`${at}/doc/tabs`, { title: R.pick(NAMES), name: R.pick(NAMES) })).status < 300;
      if (x === 1 && s.tabs.length > 1) return (await w.call(`${at}/doc/tabs/${t.id}`, null, "DELETE")).status < 300;
      const { hash } = await w.good(`${at}/doc/tabs/${t.id}`), list = t.md.split("\n\n");
      if (R.p(0.3) && list.length > 1) list.splice(R.n(list.length), 1); else list.splice(R.n(list.length + 1), 0, R.p(0.5) ? R.pick(MD) : `${R.pick(WORDS)} ${next("w")}`);
      return (await w.call(`${at}/doc/tabs/${t.id}`, { markdown: list.join("\n\n"), base: hash, ...who }, "PUT")).status < 300;
    },
  },
  code: {
    make: { kind: "html" },
    async read(w, at) { const c = await w.good(`${at}/code`); return { kind: c.kind, language: c.language, file: c.file, text: c.text }; }, shown: (s) => s,
    async write(R, w, at, s, who, next) { return (await w.call(`${at}/code`, { text: `<!doctype html>\n<title>${R.pick(NAMES)}</title>\n<p>${R.pick(WORDS)} ${next("w")}</p>\n`, ...who }, "PUT")).status < 300; },
  },
  data: {
    async read(w, at) { const d = await w.good(`${at}/dash`); return { meta: d.meta, params: d.params, look: d.look, settings: d.settings, datasets: d.datasets, files: d.files }; }, shown: (s) => { const o = clone(s); return o; },
    async write(R, w, at, s, who, next) {
      const writes = R.pick([
        () => [{ op: "set", path: "files/index.html", data: { text: `<h1>${R.pick(NAMES)}</h1><p id="p">${next("w")}</p>` } }],
        () => [{ op: "update", path: "dash/params", data: { [R.pick(["region", "year"])]: next("w") } }],
        () => [{ op: "set", path: `datasets/${R.pick(["sales", "stock"])}`, data: { rows: [{ a: R.n(100), b: next("w") }] } }],
        () => [{ op: "delete", path: `datasets/${R.pick(["sales", "stock"])}` }],
        () => [{ op: "set", path: `files/${R.pick(["a.css", "b.js"])}`, data: { text: `/* ${next("w")} */` } }],
      ])();
      return (await w.call(`${at}/dash/write`, { writes, ...who })).status < 300;
    },
  },
  "design-system": {
    async read(w, at) { const d = await w.good(`${at}/ds`); return { files: Object.fromEntries(d.files.filter((f) => typeof f.text === "string").map((f) => [f.path, f.text])), notes: d.notes }; },
    shown(s) { const o = clone(s); for (const f of ["design-system.json", "manifest.json"]) if (o.files[f]) { const j = JSON.parse(o.files[f]); delete j.lastChange; o.files[f] = j; } return o; }, // who wrote last, and when
    async write(R, w, at, s, who, next) {
      const f = R.pick(["guides/voice.md", "guides/type.md", "tokens/colors.css", "styles.css"]);
      return (await w.call(`${at}/ds/files`, { files: { [f]: R.p(0.2) && s.files[f] ? null : f.endsWith(".css") ? `:root{--c-${next("w")}:#${100 + R.n(800)}}\n` : `# ${R.pick(NAMES)}\n${next("w")}\n` }, ...who })).status < 300;
    },
  },
};
const ROUTE = { doc: "doc/versions", sheet: "sheet/versions", data: "dash/versions", "design-system": "ds/versions" };

// -> null, or what went wrong with the steps to it
export async function play(w, type, seed) {
  const K = TYPE[type], R = chance(seed), log = [];
  let made = 0;
  const next = (p) => `${p}${seed}x${++made}`;
  const { id } = await w.good("/api/artifacts", { type, title: "T", ...(K.make || {}) }), at = `/api/artifacts/${id}`, V = `${at}/${ROUTE[type] || "versions"}`;
  const list = async () => { const v = await w.good(V); return Array.isArray(v) ? v : v.versions || v.list; };
  const now = async () => K.read(w, at, id), shown = (s) => clone(K.shown(s));
  const was = new Map();                  // version id -> the render as it was when that version was the newest
  const same = (a, b, why) => { const d = difference(b, a); if (d.length) assert.fail(`${why}\n${d.slice(0, 8).join("\n")}`); };
  let who = {};
  const note = async (what) => { const l = await list(); if (l[0]) was.set(l[0].id, shown(await now())); log.push(`${new Date().toISOString()} ${what} -> ${l.length} versions, ${l[0]?.id}`); return l; };
  try {
    await note("made");
    for (let i = 8 + R.n(22); i > 0; i--) {
      if (R.p(0.6)) mock.timers.setTime(Date.now() + (R.p(0.1) ? R.n(60 * 24 * 9) * MIN : R.p(0.5) ? R.n(50) * 1000 : MIN + R.n(120) * MIN));
      const x = R.next();
      if (x < 0.75) {
        who = R.pick([{}, {}, { as: "agent", name: "Claude" }, { as: "agent", name: "Other" }]);
        if (await K.write(R, w, at, await now(), who, next)) await note(`${who.name || "person"} writes`);
        continue;
      }
      const l = await list(), v = R.pick(l);
      if (!v || !was.has(v.id)) continue;
      const before = shown(await now()), top = l[0];
      same(before, was.get(top.id), "the newest version is what is there now");
      const r = await w.call(`${V}/${v.id}/restore`, {});
      if (r.status >= 300) assert.fail(`restoring ${v.id}: ${r.status} ${JSON.stringify(r.body)}`);
      same(shown(await now()), was.get(v.id), `restored ${v.id}, and it isn't as it was`);
      const after = await note(`restored ${v.id}`);
      if (v.id === top.id) continue;
      assert.ok(after.some((q) => q.id === top.id), `the version from before the restore (${top.id}) is gone from the list`);
      if (R.p(0.6)) {
        if (R.p(0.5)) mock.timers.setTime(Date.now() + R.n(90) * 1000);
        const u = await w.call(`${V}/${top.id}/restore`, {});
        if (u.status >= 300) assert.fail(`undoing the restore: ${u.status} ${JSON.stringify(u.body)}`);
        same(shown(await now()), before, `the restore of ${v.id} undone, and it isn't as it was`);
        await note(`put ${top.id} back`);
      }
    }
    // every version still in the list, one after the other (a write days later may thin out the old ones, never what
    // was there just now)
    const done = new Set();
    for (let i = 0; i < 12; i++) {
      const v = (await list()).find((x) => was.has(x.id) && !done.has(x.id));
      if (!v) break;
      done.add(v.id);
      const want = was.get(v.id), r = await w.call(`${V}/${v.id}/restore`, {});
      if (r.status >= 300) assert.fail(`restoring ${v.id} at the end: ${r.status} ${JSON.stringify(r.body)}`);
      same(shown(await now()), want, `version ${v.id}, restored at the end, isn't as it was`);
      const l = await note(`restored ${v.id} at the end`);
      if (l[0].id !== v.id) done.add(l[0].id);
      mock.timers.setTime(Date.now() + 2 * MIN);
    }
    return null;
  } catch (e) {
    if (e.name !== "AssertionError") throw e;
    return `${type} seed ${seed}: ${e.message}\n${log.join("\n")}`;
  } finally { await w.call(at, null, "DELETE"); }
}

if (process.argv[1]?.endsWith("version-sim.mjs")) {
  const [which, from, to = from, where] = process.argv.slice(2), hosted = where === "hosted";
  for (const type of which !== "all" ? [which] : hosted ? HOSTED : TYPES) {
    const w = await world({ hosted });
    let bad = 0;
    const t0 = performance.now();
    for (let seed = Number(from); seed <= Number(to); seed++) { let f; try { f = await play(w, type, seed); } catch (e) { f = `${type} seed ${seed} broke: ${e.stack}`; } if (f) { bad++; if (bad < 4) console.log(f.slice(0, 2500) + "\n"); } }
    console.log(`${type}${hosted ? ", hosted" : ""}: ${bad} of ${Number(to) - Number(from) + 1} went wrong, ${Math.round((performance.now() - t0) / 1000)} s`);
    await w.stop();
  }
}
