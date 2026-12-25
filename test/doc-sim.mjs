// Two people and an agent in one doc tab, for doc-fuzz.test.mjs: each person is a page (viewer/doc-sync.js, its merge
// and its Undo, on an editor with no DOM), the server is the rules of lib/docs.mjs in memory, the clock is ours, and the
// network is late, fails, loses an answer or delivers twice. Every word typed is a word of its own (m12x), so at the end
// each can be looked for. run(seed) -> what went wrong, as a list; ROOT=<another copy of the repo> runs its code instead.
//
//   node test/doc-sim.mjs 1 5000          runs seeds 1 to 5000 and counts what went wrong
//   node test/doc-sim.mjs 42              one seed, step by step
//   WINDOWS=1 node test/doc-sim.mjs 1 5000   with more windows of each, and lines that drop

const ROOT = process.env.ROOT || new URL("..", import.meta.url).pathname;
const { parseDoc, serializeDoc, plainOf, hashText } = await import(ROOT + "/viewer/doc-md.js");
const { createSync, browserDrafts } = await import(ROOT + "/viewer/doc-sync.js");
const { createHistory } = await import(ROOT + "/viewer/doc-history.js");
const { cloneBlock } = await import(ROOT + "/viewer/doc-merge.js");
const { spliceRuns, sliceRuns, concatRuns } = await import(ROOT + "/viewer/doc-edits.js");

function random(seed) {
  let s = (seed * 2654435761) >>> 0;
  const next = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, n: (k) => Math.floor(next() * k), pick: (a) => a[Math.floor(next() * a.length)], p: (x) => next() < x };
}
const storage = (m = new Map()) => ({ get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k), all: () => [...m].map((x) => x.join(" = ")).join("\n      ") || "nothing" });
const settled = async () => { for (let i = 0; i < 40; i++) await null; };
const WORD = /[bmna]\d+x/g;
const marked = (s) => s.match(WORD) || [];

// windows: more windows of the same people come and go, their browser's drafts shared, and lines drop for a while.
export async function run(seed, { steps = null, trace = null, windows = false } = {}) {
  const R = random(seed), log = (...a) => trace?.push(a.join(" "));

  // ---------- the clock
  let now = 0, made = 1;
  const timers = new Map(), real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  const after = (ms, fn) => { const id = made++; timers.set(id, { at: now + ms, fn, id }); return id; };
  globalThis.setTimeout = (fn, ms = 0) => after(ms, fn);
  globalThis.clearTimeout = (id) => { timers.delete(id); };
  const pass = async (ms) => {
    const end = now + ms;
    for (;;) {
      let t = null;
      for (const x of timers.values()) if (x.at <= end && (!t || x.at < t.at || (x.at === t.at && x.id < t.id))) t = x;
      if (!t) break;
      now = Math.max(now, t.at); timers.delete(t.id); t.fn(); await settled();
    }
    now = end; await settled();
  };

  // ---------- the words
  const W = new Map();          // word -> {by, L, R: what it was put between, gone: somebody took it out}
  const word = (by) => { const w = `${by}${W.size}x`; W.set(w, { by }); return w; };
  const some = (n, by) => Array.from({ length: n }, () => word(by)).join(" ");
  const gone = (s) => { for (const t of marked(s)) if (W.has(t)) W.get(t).gone = true; };
  const placed = (line, w) => { const l = marked(line), i = l.indexOf(w), x = W.get(w); x.L = l[i - 1]; x.R = l[i + 1]; };
  const block = () => {
    const k = R.n(14), n = 2 + R.n(7);
    if (k < 8) return some(n, "b"); if (k === 8) return "## " + some(2, "b"); if (k < 11) return "- " + some(n, "b");
    if (k === 11) return "> " + some(n, "b"); if (k === 12) return "```\n" + some(3, "b") + "\n" + some(2, "b") + "\n```";
    return `| ${some(1, "b")} | ${some(2, "b")} |\n| --- | --- |\n| ${some(2, "b")} | ${some(1, "b")} |`;
  };

  // ---------- the server
  let text = serializeDoc(parseDoc(Array.from({ length: 1 + R.n(6) }, block).join("\n\n"))), calm = false;
  const saved = [], pages = [], H = () => hashText(text);
  const hadOf = (base, sent) => { const since = saved.slice(saved.lastIndexOf(String(base)) + 1), k = Math.max(-1, ...sent.map((h) => since.lastIndexOf(h))); return k < 0 ? null : since[k]; };
  const write = (md, from) => {
    if (md === text) return H();
    const was = H();
    text = md;
    if (saved.at(-1) !== was) saved.push(was);
    saved.push(H());
    if (from) log("  ", from.name, from.window, "saved", JSON.stringify(md));
    for (const p of pages) if (p !== from && (calm || !R.p(0.2))) after(calm ? 1 : R.n(400), () => { if (p.open) p.sync.pull("t1"); });
    return H();
  };
  const answerPut = (page, md, base, sent) => (base === H() ? { r: { hash: write(md, page) } }
    : { e: Object.assign(new Error("stale"), { status: 409, data: { markdown: text, hash: H(), ...(sent.length ? { had: hadOf(base, sent) } : {}) } }) });
  const net = (fn, who, off) => new Promise((res, rej) => {
    const how = calm ? "ok" : off ? "lost" : R.pick(["ok", "ok", "ok", "late", "lost", "no answer", "twice"]), fail = () => rej(new TypeError("Failed to fetch"));
    if (how !== "ok") log("  ", who, "network:", how);
    if (how === "lost") { after(R.n(300), fail); return; }
    after(how === "late" ? 200 + R.n(3000) : R.n(60), () => {
      const { r, e } = fn();
      if (how === "twice") after(R.n(500), fn);
      if (how === "no answer") after(R.n(300), fail);
      else after(how === "late" ? R.n(2000) : R.n(60), () => (e ? rej(e) : res(r)));
    });
  });

  // ---------- a person's page, and what their browser kept from the one before
  class Page {
    constructor(name, of = null) { Object.assign(this, { name, kept: of?.kept || storage(), count: of?.count || { ids: 0, windows: 0 }, conflicts: 0, open: false, off: false }); }
    async start() {
      this.off = false;          // (a page opens once there is a line)
      const self = this, me = this.window = ++this.count.windows, here = () => self.window === me, never = new Promise(() => {});
      let blocks = [], hist = createHistory();
      const ids = (l) => { for (const b of l) if (!b.id) b.id = self.name + self.count.ids++; return l; };
      const some = (l) => ids(l.length ? l : [{ type: "p", inl: [], indent: 0, attrs: {} }]), snap = () => hist.capture(ids(blocks), null);
      this.E = {
        get blocks() { return blocks; }, composing: false, markdown: () => serializeDoc(blocks),
        setBlocks(b, { history = null } = {}) { blocks = some(b); hist = history || createHistory(); if (history) history.absorb(snap(), snap()); else hist.settle(snap()); },
        leave() { hist.leave(snap()); return { blocks, history: hist }; },
        replaceKeepingCaret(b, { own = false } = {}) { const was = snap(); if (own) { hist.settle(was); hist.begin(snap, null); } blocks = some(b); if (own) hist.settle(snap()); else hist.absorb(was, snap()); },
      };
      this.edit = (fn, pause) => { hist.begin(snap, null); fn(blocks, ids); blocks = some(blocks); if (pause) hist.settle(snap()); self.sync.schedule(); };
      this.step = (which) => {
        const at = snap(), live = new Map(at.blocks.map((b, i) => [b, blocks[i]])), to = hist[which](at);
        if (!to) return;
        blocks = some(to.blocks.map((b) => live.get(b) || cloneBlock(b)));
        to.done(snap()); self.sync.schedule();
      };
      this.sync = createSync({
        E: this.E, withIds: ids,
        get: (tab, { base, sent = [] } = {}) => (here() ? net(() => ({ r: { tab: "t1", markdown: text, hash: H(), ...(sent.length ? { had: hadOf(base, sent) } : {}) } }), self.name, self.off) : never),
        put: (tab, md, base, sent = []) => (here() ? net(() => answerPut(self, md, base, sent), self.name, self.off).then((r) => (here() ? r : never), (e) => { if (here()) throw e; return never; }) : never),
        drafts: browserDrafts({ storage: () => { if (!here()) throw new Error("the window is gone"); return self.kept; }, doc: "d", client: `w${me}` }),
        merged: (c) => { self.conflicts += c.length; if (c.length) log("  ", self.name, "told of", c.map(plainOf).join(" / ")); },
      });
      for (let ok = null; !ok;) { ok = null; this.sync.open("t1").then(() => { ok = true; }, () => { ok = false; }); while (ok == null) await pass(50); }
      this.open = true;
    }
    // The page goes, as a browser lets it, and is opened again.
    async reload() {
      if (this.sync.dirty) this.sync.save();
      this.sync.keep?.();
      log(this.name, "reloads, kept:", this.kept.all());
      this.open = false;
      await this.start();
    }
  }
  const people = [new Page("m"), new Page("n")], all = { m: people[0], n: people[1] };
  pages.push(...people);
  for (const p of people) await p.start();

  // ---------- what they do
  const errs = [];
  const person = (p) => {
    const i = R.n(p.E.blocks.length), b = p.E.blocks[i], by = p.name;
    const op = R.pick(["type", "type", "type", "type", "cut", "split", "join", "add", "delete", "move", "replace", "undo", "redo"]);
    if (op === "undo" || op === "redo") {
      const was = marked(p.E.markdown()), before = new Set(was), md = p.E.markdown();
      p.step(op);
      const is = marked(p.E.markdown()), now = new Set(is);
      for (const t of before) if (!now.has(t)) { if (op === "undo" && W.get(t).by !== by && !W.get(t).gone) errs.push(`Undo took ${t} of someone else: ${md}`); W.get(t).gone = true; }
      for (const t of now) if (!before.has(t)) W.get(t).gone = true;          // (it may go again)
      log(by, op, "->", JSON.stringify(p.E.markdown()));
      return;
    }
    const line = () => (b.type === "code" ? b.text : plainOf(b)), words = b.inl || b.type === "code", touched = () => { b.raw = null; b.dirty = true; };
    const put = (a, z, t) => { if (b.type === "code") b.text = b.text.slice(0, a) + t + b.text.slice(z); else b.inl = spliceRuns(b.inl, a, z, t); touched(); };
    const gaps = (t) => [0, ...[...t].flatMap((c, k) => (c === " " ? [k] : [])), t.length], each = (t) => t.split(" ").filter(Boolean);
    p.edit((blocks, ids) => {
      if (op === "type" && b.rows) {
        const r = R.n(b.rows.length), c = R.n(b.rows[r].length), w = word(by), t = `${b.rows[r][c].map((x) => x.text).join("")} ${w}`.trim();
        b.rows = b.rows.map((row, k) => (k === r ? row.map((x, q) => (q === c ? [{ text: t }] : x)) : row)); touched(); placed(t, w);
      } else if (op === "type" && words) {
        const t = line(), at = R.p(0.4) ? t.length : R.pick(gaps(t)), w = word(by);
        put(at, at, !at ? w + (t ? " " : "") : " " + w); placed(line(), w);
      } else if (op === "cut" && words) {
        const l = each(line()), a = R.n(l.length), out = l.slice(a, a + 1 + R.n(3)).join(" "), at = line().indexOf(out);
        if (l.length < 2 || at < 0) return;
        gone(out); put(at, at + out.length + (line()[at + out.length] === " " ? 1 : 0), "");
      } else if (op === "replace" && words) {
        const x = R.pick(each(line())) || "", at = line().indexOf(x);
        if (!x || x.includes("\n")) return;
        const w = word(by);
        gone(x); put(at, at + x.length, w); placed(line(), w);
      } else if (op === "split" && b.inl) {
        const at = R.pick(gaps(line()).filter((k) => k > 0 && k < line().length));
        if (!at) return;
        const rest = sliceRuns(b.inl, R.p(0.7) ? at + 1 : at);
        b.inl = sliceRuns(b.inl, 0, at); touched();
        blocks.splice(i + 1, 0, ids([{ type: /^h/.test(b.type) ? "p" : b.type, inl: rest, indent: 0, attrs: {} }])[0]);
      } else if (op === "join" && b.inl && i && blocks[i - 1].inl) {
        const up = blocks[i - 1];
        up.inl = /\S$/.test(plainOf(up)) && /^\S/.test(line()) ? concatRuns(up.inl, concatRuns([{ text: " " }], b.inl)) : concatRuns(up.inl, b.inl);
        up.raw = null; up.dirty = true; blocks.splice(i, 1);
      } else if (op === "add") blocks.splice(i + 1, 0, ids([{ type: "p", inl: [{ text: some(1 + R.n(4), by) }], indent: 0, attrs: {} }])[0]);
      else if (op === "delete" && blocks.length > 1) { gone(plainOf(b)); blocks.splice(i, 1); }
      else if (op === "move" && blocks.length > 1) blocks.splice(R.n(blocks.length), 0, ...blocks.splice(i, 1));
    }, R.p(0.5));
    log(by, windows ? p.window : "", op, i, "->", JSON.stringify(p.E.markdown()));
  };
  // Its edits go onto the latest text, as edit_doc's do.
  const agent = () => {
    const bs = parseDoc(text), b = R.pick(bs.filter((x) => x.inl && plainOf(x))), k = R.n(8);
    if (!b) return;
    const i = bs.indexOf(b), l = plainOf(b).split(" ").filter(Boolean), say = (t, x = b) => { x.inl = [{ text: t }]; x.raw = null; x.dirty = true; };
    if (k < 3) { const w = word("a"); l.splice(R.n(l.length + 1), 0, w); say(l.join(" ")); placed(l.join(" "), w); }
    else if (k === 3) { const x = R.n(l.length), w = word("a"); gone(l[x]); l[x] = w; say(l.join(" ")); placed(l.join(" "), w); }
    else if (k === 4) bs.splice(i + R.n(2), 0, { type: "p", inl: [{ text: some(1 + R.n(5), "a") }], indent: 0, attrs: {} });
    else if (k === 5 && bs.length > 1) { gone(plainOf(b)); bs.splice(i, 1); }
    else if (k === 6 && l.length > 1) { const x = 1 + R.n(l.length - 1), nb = { ...b }; say(l.slice(0, x).join(" ")); say(l.slice(x).join(" "), nb); bs.splice(i + 1, 0, nb); }
    else if (k === 7 && bs[i + 1]?.inl) { say(`${plainOf(b)} ${plainOf(bs[i + 1])}`); bs.splice(i + 1, 1); }
    write(serializeDoc(bs));
    log("agent", "->", JSON.stringify(text));
  };

  try {
    log("start", JSON.stringify(text));
    for (let s = steps ?? 4 + R.n(14); s > 0; s--) {
      const who = people[R.n(people.length + 1)];
      if (!who) agent();
      else if (windows && R.p(0.12)) { who.off = !who.off; log(who.name, who.window, who.off ? "offline" : "online"); }
      else if (windows && people.length < 5 && R.p(0.12)) { const p = new Page(who.name, who); log(who.name, "opens another window:", p.kept.all()); people.push(p); pages.push(p); await p.start(); }
      else if (windows && people.length > 2 && R.p(0.06)) { if (who.sync.dirty) who.sync.save(); who.sync.keep(); log(who.name, who.window, "closed"); who.window = -1; who.open = false; for (const l of [people, pages]) l.splice(l.indexOf(who), 1); }
      else if (R.p(0.05)) await who.reload(); else person(who);
      await pass(R.pick([0, 5, 100, 700, 1500, 4000]));
    }
    calm = true;
    // (what a closed window kept is taken in by the next one of its person)
    if (windows) for (const name of ["m", "n"]) { const p = new Page(name, all[name]); people.push(p); pages.push(p); await p.start(); }
    for (let i = 0; i < 12; i++) { for (const p of people) { p.sync.retry(); p.sync.pull("t1"); p.sync.save(); } await pass(70000); }
  } finally { Object.assign(globalThis, real); }

  // ---------- everyone's words are there, once, where they were put, on the server and on both pages
  const blocks = parseDoc(text), told = people.some((p) => p.conflicts), count = new Map(), where = new Map();
  const seen = (md) => parseDoc(md).map((b) => plainOf(b).replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
  for (const p of people) {
    if (p.sync.dirty) errs.push(`${p.name} is never saved`);
    if (seen(p.E.markdown()) !== seen(text)) errs.push(`${p.name} shows another text: ${p.E.markdown()}`);
  }
  blocks.forEach((b, i) => marked(plainOf(b)).forEach((t, k) => { count.set(t, (count.get(t) || 0) + 1); where.set(t, { i, k, b }); }));
  for (const [t, x] of W) {
    const n = count.get(t) || 0, at = where.get(t), L = where.get(x.L), N = where.get(x.R);
    if (!n && !x.gone) errs.push(`${t} is lost`);
    // (Both sides of words changed twice are kept, and said so. A paragraph one deleted and two others wrote in comes
    // back as each of them has it.)
    if (n > 1 && !told && !x.gone) errs.push(`${t} is there twice`);
    if (n === 1 && !told && L && N && count.get(x.L) === 1 && count.get(x.R) === 1 && L.i === N.i && !L.b.rows && !(at.i === L.i && at.k > L.k && at.k < N.k)) errs.push(`${t} isn't between ${x.L} and ${x.R}`);
  }
  log("end", JSON.stringify(text));
  return errs;
}

if (process.argv[1]?.endsWith("doc-sim.mjs")) {
  const [a, b] = process.argv.slice(2).map(Number), windows = !!process.env.WINDOWS;
  if (!b) { const trace = []; const errs = await run(a, { trace, windows }); console.log(trace.join("\n"), "\n", errs); } else {
    const kinds = new Map();
    const from = Date.now(); for (let s = a; s <= b; s++) for (const k of new Set((await run(s, { windows })).map((e) => e.replace(WORD, "a word").replace(/: [\s\S]*/, "")))) kinds.set(k, [...(kinds.get(k) || []), s]);
    console.log(`${b - a + 1} seeds`);
    for (const [k, l] of kinds) console.log(`${l.length}  ${k}  (seeds ${l.slice(0, 10).join(", ")})`);
  }
}
