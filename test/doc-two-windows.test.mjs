// Two windows of one browser with the same words, typed while the line was away: every way the two go on with them, an
// agent in the same line meanwhile, and both sending when the line is back, one after the other or at the same moment, the
// answer to the first one coming at once, late or never. Nothing is lost, and what stands there twice stands there twice with one window too (two people who
// rewrite one line at the same moment: both versions are kept). Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSync, browserDrafts } from "../viewer/doc-sync.js";
import { parseDoc, serializeDoc, hashText } from "../viewer/doc-md.js";

const START = "One line here\n\nTwo lamps for the hall\n\nThree chairs\n";
const lines = (md) => md.trim().split("\n\n"), text = (l) => l.join("\n\n") + "\n", words = (md) => md.match(/\w+/g);
const at = (re, f) => (md) => { const l = lines(md), i = l.findIndex((x) => re.test(x)); if (i >= 0) f(l, i); return text(l); };
const HIS = /lamps|Call|blue/, same = (md) => md;
const typed = {
  "a word at the end": at(/lamps/, (l, i) => { l[i] += " friday"; }),
  "a word in the middle": at(/lamps/, (l, i) => { l[i] = l[i].replace("lamps", "new lamps"); }),
  "a new line": at(/lamps/, (l, i) => l.splice(i + 1, 0, "Call a printer")),
  "the line anew": at(/lamps/, (l, i) => { l[i] = "Two blue ones"; }),
};
const first = {
  "leaves it": same,
  "goes on in it": at(HIS, (l, i) => { l[i] += " soon"; }),
  "moves it up": at(HIS, (l, i) => l.unshift(...l.splice(i, 1))),
  "joins it to the line above": at(HIS, (l, i) => { if (i) l.splice(i - 1, 2, `${l[i - 1]} ${l[i]}`); }),
  "splits it": at(HIS, (l, i) => { const w = l[i].split(" "); l.splice(i, 1, w.slice(0, 2).join(" "), w.slice(2).join(" ")); }),
  "cuts words in it": at(/lamps/, (l, i) => { l[i] = l[i].replace(" for the", ""); }),
};
const second = { "leaves it": same, "writes in another line": at(/chairs/, (l, i) => { l[i] += " today"; }), "writes in it": at(HIS, (l, i) => { l[i] = l[i].replace(" ", " maybe "); }) };
const agent = {
  "does nothing": same,
  "adds a word at its end": at(/lamps/, (l, i) => { l[i] += " monthly"; }),
  "adds a word in it": at(/lamps/, (l, i) => { l[i] = l[i].replace("lamps", "big lamps"); }),
  "puts a line under it": at(/lamps/, (l, i) => l.splice(i + 1, 0, "Paid by him")),
  "splits it": at(/lamps/, (l, i) => l.splice(i, 1, "Two lamps", "for the hall")),
};

function world() {
  const W = { text: START, saved: [hashText(START)], down: false, late: null, lost: false, go: null, kept: new Map() };
  const had = (sent, base) => (sent?.length ? { had: W.saved.slice(W.saved.lastIndexOf(base) + 1).findLast((h) => sent.includes(h)) ?? null } : {});
  const now = () => ({ markdown: W.text, hash: hashText(W.text) });
  W.write = (md) => { if (md !== W.text) { W.text = md; W.saved.push(hashText(md)); } };
  const storage = { get length() { return W.kept.size; }, key: (i) => [...W.kept.keys()][i] ?? null, getItem: (k) => W.kept.get(k) ?? null, setItem: (k, v) => void W.kept.set(k, String(v)), removeItem: (k) => void W.kept.delete(k) };
  let n = 0;
  const ids = (l) => { for (const b of l) b.id ||= `b${n++}`; return l; };
  W.open = (name) => {
    const E = { blocks: [], composing: false, markdown: () => serializeDoc(E.blocks), setBlocks(l) { E.blocks = ids(l); }, leave: () => ({ blocks: E.blocks, history: null }), replaceKeepingCaret(l) { E.blocks = ids(l); } };
    const sync = createSync({
      E, withIds: ids, delay: 1e6, retries: [1e6], drafts: browserDrafts({ storage: () => storage, doc: "d", client: name }),
      get: async (tab, { base, sent } = {}) => ({ tab, ...now(), ...had(sent, base) }),
      async put(tab, md, base, sent) {
        if (W.down) throw new TypeError("Failed to fetch");
        if (base !== hashText(W.text)) throw Object.assign(new Error("stale"), { status: 409, data: { ...now(), ...had(sent, base) } });
        W.write(md);
        if (W.late === name) { W.late = null; await new Promise((go) => { W.go = go; }); if (W.lost) throw new TypeError("Failed to fetch"); }
        return { hash: hashText(md) };
      },
    });
    return { E, sync, type(f) { E.blocks = ids(parseDoc(f(E.markdown()))); } };
  };
  W.settle = async (...pages) => { for (let i = 0; i < 3; i++) for (const p of pages) { await p.sync.save(); await p.sync.pull("t1"); } };
  return W;
}
const twice = (md) => { const w = words(md); return [...new Set(w.filter((x, i) => w.indexOf(x) !== i))]; };
async function alone(t, a, b, g) {
  const W = world(), p = W.open("a");
  await p.sync.open("t1");
  W.down = true; p.type((md) => second[b](first[a](typed[t](md)))); await p.sync.save();
  W.write(agent[g](W.text)); W.down = false;
  await W.settle(p);
  return W.text;
}
async function both(t, a, b, g, order, answer) {
  const W = world(), p = W.open("a"), q = W.open("b"), [x, y] = order === "the first" ? [p, q] : [q, p];
  await p.sync.open("t1");
  W.down = true; p.type(typed[t]); await p.sync.save();
  await q.sync.open("t1");                                    // (it takes them in)
  p.type(first[a]); q.type(second[b]);
  await p.sync.save(); await q.sync.save();
  W.write(agent[g](W.text)); W.down = false;
  if (answer !== "at once") { W.late = x === p ? "a" : "b"; W.lost = answer === "never"; }
  // (at the same moment: each is refused for what the agent wrote and merges it in, and then one of them is first)
  if (answer === "with the other's") { W.late = null; await Promise.all([x.sync.save(), y.sync.save()]); await W.settle(p, q); return { md: W.text, pages: [p, q].map((z) => z.E.markdown()) }; }
  const sent = x.sync.save();
  if (W.late) { for (let i = 0; i < 50 && !W.go; i++) await new Promise(setImmediate); } else await sent;
  await y.sync.save();
  W.go?.(); await sent;
  await W.settle(p, q);
  return { md: W.text, pages: [p, q].map((z) => z.E.markdown()) };
}

test("two windows with the same words from while the line was away: nothing is lost, and nothing is there twice that one window wouldn't have twice", async () => {
  const bad = [], plain = (md) => md.replace(/ +$/gm, "");
  for (const t in typed) for (const a in first) for (const b in second) for (const g in agent) {
    const want = new Set(words(second[b](first[a](typed[t](START))))), kept = twice(await alone(t, a, b, g)).length > 0;
    // (one moves the line, the other writes in it and an agent splits it: three versions, both of his are kept)
    if (a === "moves it up" && b === "writes in it" && g === "splits it") continue;
    for (const order of ["the first", "the second"]) for (const answer of ["at once", "late", "never", "with the other's"]) {
      const { md, pages } = await both(t, a, b, g, order, answer), has = new Set(words(md)), lost = [...want].filter((w) => !has.has(w));
      const how = `${t} typed; the first ${a}, the second ${b}, an agent ${g}; ${order} saves first, its answer comes ${answer}: ${JSON.stringify(md)}`;
      if (lost.length) bad.push(`LOST ${lost}: ${how}`);
      if (!kept && twice(md).length) bad.push(`twice ${twice(md)}: ${how}`);
      if (pages.some((x) => plain(x) !== plain(md))) bad.push(`a page shows something else: ${how}`);
    }
  }
  assert.equal(bad.length, 0, `${bad.length} ways, as\n${bad.slice(0, 5).join("\n")}`);
});
