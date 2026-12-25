// A doc in random orders: two people, two windows and an agent in the same lines of two tabs, with everything
// test/random-world.mjs lets go wrong, on a computer's server and on the hosted one's two instances. (test/doc-sim.mjs
// has the same people on one tab over a copy of the server's rules, much faster.) Saving and merging is
// viewer/doc-sync.js with doc-merge.js and doc-history.js; the page around it does what viewer/doc.js does (openTab,
// lookAgain, goOn, deleteTab, drafts, onChange, refreshIfChanged, its opening and closing).
//   SEEDS=2000 FROM=1 node --test test/doc-random.test.mjs       more of them
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createSync } from "../viewer/doc-sync.js";
import { createHistory } from "../viewer/doc-history.js";
import { cloneBlock } from "../viewer/doc-merge.js";
import { concatRuns, sliceRuns, spliceRuns } from "../viewer/doc-edits.js";
import { hashText, parseDoc, plainOf, serializeDoc } from "../viewer/doc-md.js";
import { seeds, wordsOf, same } from "./random-world.mjs";

const FAR = 2 ** 30;
const seen = (md) => parseDoc(md).map((b) => plainOf(b).replace(/\s+/g, " ").trim()).filter(Boolean);

export const DOC = {
  type: "doc", whole: true,
  start(R, w) {
    const some = (n) => Array.from({ length: n }, () => { const x = w.word(); w.typed.set(x, "there from the start"); return x; }).join(" ");
    const block = () => { const k = R.int(12), n = 2 + R.int(5); return k < 7 ? some(n) : k === 7 ? `## ${some(2)}` : k < 10 ? `- ${some(n)}` : k === 10 ? `> ${some(n)}` : `| ${some(1)} | ${some(2)} |\n| --- | --- |\n| ${some(2)} | ${some(1)} |`; };
    const text = () => Array.from({ length: 1 + R.int(4) }, block).join("\n\n") + "\n";
    Object.assign(w, { gone: new Set(), told: new Set(), owed: [], edits: 0 });
    return { calls: [["PUT", "doc/tabs/t1", { markdown: text() }], ["POST", "doc/tabs", { title: "Second" }], ["PUT", "doc/tabs/t2", { markdown: text() }]] };
  },
  parse: (files) => ({ meta: JSON.parse(files["doc.json"] || "{}"), tabs: Object.fromEntries(Object.entries(files).filter(([f]) => /^doc\/[^/]+\.md$/.test(f)).map(([f, t]) => [f.slice(4, -3), t])) }),
  check({ meta, tabs }) {
    const ids = (meta.tabs || []).map((t) => t.id);
    return [...ids.filter((t) => tabs[t] == null).map((t) => `the tab ${t} has no text`), ...Object.keys(tabs).filter((t) => !ids.includes(t)).map((t) => `the text of ${t} is on no tab`)];
  },
  alike(shown, now) {
    const ids = now.meta.tabs.map((t) => t.id);
    if (!same(shown.tabs, ids)) return `tabs ${shown.tabs} | ${ids}`;
    for (const [t, md] of Object.entries(shown.texts)) if (now.tabs[t] == null) return `a tab ${t} that is gone`; else if (!same(seen(md), seen(now.tabs[t]))) return `${t} ${JSON.stringify(md)} | ${JSON.stringify(now.tabs[t])}`;
    return null;
  },
  end(w, { state }) {
    const bad = [...(w.unsaid || [])], n = new Map(), twiceTold = w.told.size > 0, lines = Object.values(state.tabs).flatMap(seen);
    for (const t of Object.values(state.tabs)) for (const x of wordsOf(t)) n.set(x, (n.get(x) || 0) + 1);
    // A new line of one or two words, taken in by a second window and written on in the first, is two lines: too short to
    // say they are one (doc-merge.js starts).
    const short = (x) => { const on = lines.filter((l) => wordsOf(l).includes(x)).sort((a, b) => a.length - b.length); return on.length > 1 && wordsOf(on[0]).length < 3 && on.slice(1).every((l) => l.startsWith(on[0])); };
    for (const [x, who] of w.typed) {
      if (!n.get(x) && !w.gone.has(x)) bad.push(`${x} (${who}) is lost`);
      if (n.get(x) > 1 && !twiceTold && !w.gone.has(x) && !w.both?.has(x) && !short(x)) bad.push(`${x} (${who}) is there ${n.get(x)} times`);
    }
    if (w.badUndo) bad.push(w.badUndo);
    return bad;
  },

  // Alone: what is said of a tab the person deleted, its answer lost or typed in again before it went.
  fine: (w, m) => !!w.askedAway && /deleted|no tab|so it's still here/.test(m),

  // ---------- a page

  open(w, p) {
    const store = () => { if (p.storage.keeps === false) throw new Error("no storage"); return p.storage; };
    const base = `/api/artifacts/${w.id}/doc`, D = { info: null }, titles = new Map(), deletedHere = new Set();
    let blocks = [], hist = createHistory(), n = 0, stopped = false, readAt = null, failedOnce = false, seenAt = null;
    const req = async (method, url, body) => { const r = await p.fetch(url, { method, body: body == null ? null : JSON.stringify(body) }), j = await r.json().catch(() => null); if (stopped) return new Promise(() => {}); if (!r.ok || !j) throw Object.assign(new Error(j?.error || String(r.status)), { status: r.status, data: j }); return j; };
    const ids = (l) => { for (const b of l) if (!b.id) b.id = `${p.name}b${n++}`; return l; };
    const some = (l) => ids(l.length ? l : [{ type: "p", inl: [], indent: 0, attrs: {} }]), snap = () => hist.capture(ids(blocks), null);
    const E = {
      get blocks() { return blocks; }, composing: false, markdown: () => serializeDoc(blocks),
      setBlocks(b, { history = null } = {}) { blocks = some(b); hist = history || createHistory(); if (history) history.absorb(snap(), snap()); else hist.settle(snap()); },
      leave() { hist.leave(snap()); return { blocks, history: hist }; },
      replaceKeepingCaret(b, { own = false } = {}) { const was = snap(); if (own) { hist.settle(was); hist.begin(snap, null); } blocks = some(b); if (own) hist.settle(snap()); else hist.absorb(was, snap()); },
    };
    const key = (tab) => `oa-doc-draft-${w.id}-${tab}`, texts = () => { const out = {}; if (sync.tab) out[sync.tab] = E.markdown(); return out; };
    const sync = createSync({
      E, withIds: ids, delay: FAR, most: FAR, retries: [FAR],
      get: (tab, { base: from, sent = [] } = {}) => req("GET", `${base}/tabs/${tab}${sent.length ? `?base=${from}&sent=${sent.join(",")}` : ""}`),
      put: (tab, markdown, hash, sent = []) => req("PUT", `${base}/tabs/${tab}`, { markdown, base: hash, client: p.client, exact: true, ...(sent.length ? { sent } : {}) }),
      failed: () => { failedOnce = true; },
      gone: () => { reloadInfo(); },
      merged: (conflicts, back) => { if (conflicts.length || back.length) { w.told.add(p.name); p.toast(`both changed: ${[...conflicts, ...back.map((x) => x.b)].map(plainOf).join(" / ")}`); } },
      drafts: {
        all() {
          const out = [];
          for (let i = 0; i < p.storage.length; i++) { const k = p.storage.key(i), tab = k.startsWith(key("")) && k.slice(key("").length).split("~")[0]; if (!tab) continue; const raw = p.storage.getItem(k); let d = null; try { d = JSON.parse(raw); } catch {} if (typeof d?.md === "string" && typeof d.baseMd === "string") out.push({ tab, key: k, raw, d }); }
          return out.sort((a, b) => (a.d.at || 0) - (b.d.at || 0));
        },
        set(tab, d) { if (stopped) return false; const k = `${key(tab)}~${p.client}`; try { if (d) store().setItem(k, JSON.stringify({ ...d, at: ++w.clock, title: titles.get(tab) })); else p.storage.removeItem(k); return true; } catch { return false; } },
        drop(f, saved) { if (stopped || p.storage.getItem(f.key) !== f.raw) return; p.storage.removeItem(f.key); if (saved) try { store().setItem(f.key, JSON.stringify({ went: hashText(f.d.md) })); } catch {} },
        went(tab) { return JSON.parse(p.storage.getItem(`${key(tab)}~${p.client}`))?.went ?? null; },
      },
    });
    w.clock ||= 0;
    let looking = Promise.resolve(), infoFailed = false;
    const reloadInfo = () => (looking = looking.then(lookAgain, lookAgain));
    async function goOn(title, say) { try { const r = await req("POST", `${base}/tabs`, { title: title || "Tab" }); D.info.tabs.push({ id: r.tab, title: r.title }); p.toast(say); return r.tab; } catch { return null; } }
    async function lookAgain() {
      if (!D.info) return;
      for (const t of D.info.tabs) titles.set(t.id, t.title);
      try { D.info = await req("GET", base); infoFailed = false; } catch { infoFailed = true; return; }
      await sync.keepTabs(D.info.tabs.map((t) => t.id), (tid) => goOn(titles.get(tid), "It was deleted while you wrote in it. Your text is in a new tab."));
      if (!D.info.tabs.some((t) => t.id === sync.tab)) {
        const gone = sync.tab;
        await openTab(D.info.tabs[0].id);
        if (!deletedHere.delete(gone)) p.toast("The tab was deleted somewhere else. Version history has it.");
      }
    }
    async function openTab(tid) {
      const t = D.info.tabs.find((x) => x.id === tid) || D.info.tabs[0];
      try { return await sync.open(t.id); } catch (e) { if (!sync.tab) throw e; p.toast(`Couldn't open the tab: ${e.message}`); return null; }
    }
    let doing = 0, back = null;          // back: the tab deleted last here, which Undo brings back
    const slowly = (q) => { doing++; Promise.resolve(q).catch((e) => { if (!stopped) p.toast(e.message); }).finally(() => { doing--; }); };
    // Words of this person: typed here, or in another window of theirs (its draft is taken in as their own step).
    (w.owner ||= new Map()).set(p.name, p.storage);
    const mine = (x) => w.owner.get((w.typed.get(x) || "").split(",")[0]) === p.storage;
    const written = [];          // [tab, word]
    const word = (what) => { const x = w.word(); w.typed.set(x, `${p.name}, ${what}`); if (deletedHere.has(sync.tab)) w.gone.add(x); written.push([sync.tab, x]); return x; };      // (typed in a tab on its way out: goes with it)

    // What a person does in the text (test/doc-sim.mjs person).
    function change(R) {
      const i = R.int(blocks.length), b = blocks[i], op = R.pick(["type", "type", "type", "type", "cut", "split", "join", "add", "delete", "move", "replace"]);
      const line = () => (b.type === "code" ? b.text : plainOf(b)), textual = b.inl || b.type === "code", touched = () => { b.raw = null; b.dirty = true; };
      const put = (a, z, t) => { if (b.type === "code") b.text = b.text.slice(0, a) + t + b.text.slice(z); else b.inl = spliceRuns(b.inl, a, z, t); touched(); };
      const gaps = (t) => [0, ...[...t].flatMap((c, k) => (c === " " ? [k] : [])), t.length], each = (t) => t.split(" ").filter(Boolean), gone = (t) => { for (const x of wordsOf(t)) w.gone.add(x); };
      const before = E.markdown();
      hist.begin(snap, null);
      if (op === "type" && b.rows) {
        const r = R.int(b.rows.length), c = R.int(b.rows[r].length), t = `${b.rows[r][c].map((x) => x.text).join("")} ${word("in a cell")}`.trim();
        b.rows = b.rows.map((row, k) => (k === r ? row.map((x, q) => (q === c ? [{ text: t }] : x)) : row)); touched();
      } else if (op === "type" && textual) { const t = line(), at = R() < 0.4 ? t.length : R.pick(gaps(t)), x = word("in a line"); put(at, at, !at ? x + (t ? " " : "") : " " + x); }
      else if (op === "cut" && textual) { const l = each(line()), a = R.int(l.length), out = l.slice(a, a + 1 + R.int(3)).join(" "), at = line().indexOf(out); if (l.length >= 2 && at >= 0) { gone(out); put(at, at + out.length + (line()[at + out.length] === " " ? 1 : 0), ""); } }
      else if (op === "replace" && textual) { const x = R.pick(each(line())) || "", at = line().indexOf(x); if (x && !x.includes("\n")) { gone(x); put(at, at + x.length, word("over another")); } }
      else if (op === "split" && b.inl) { const at = R.pick(gaps(line()).filter((k) => k > 0 && k < line().length)); if (at) { const rest = sliceRuns(b.inl, R() < 0.7 ? at + 1 : at); b.inl = sliceRuns(b.inl, 0, at); touched(); blocks.splice(i + 1, 0, ids([{ type: /^h/.test(b.type) ? "p" : b.type, inl: rest, indent: 0, attrs: {} }])[0]); } }
      else if (op === "join" && b.inl && i && blocks[i - 1].inl) { const up = blocks[i - 1]; up.inl = /\S$/.test(plainOf(up)) && /^\S/.test(line()) ? concatRuns(up.inl, concatRuns([{ text: " " }], b.inl)) : concatRuns(up.inl, b.inl); up.raw = null; up.dirty = true; blocks.splice(i, 1); }
      else if (op === "add") blocks.splice(i + 1, 0, ids([{ type: "p", inl: [{ text: Array.from({ length: 1 + R.int(3) }, () => word("in a new line")).join(" ") }], indent: 0, attrs: {} }])[0]);
      else if (op === "delete" && blocks.length > 1) { gone(b.rows ? JSON.stringify(b.rows) : line()); blocks.splice(i, 1); }
      else if (op === "move" && blocks.length > 1) blocks.splice(R.int(blocks.length), 0, ...blocks.splice(i, 1));
      blocks = some(blocks);
      if (R() < 0.5) hist.settle(snap());
      sync.schedule();
      if (E.markdown() === before) return null;
      w.edits++;
      return `${op} in line ${i} of ${sync.tab} -> ${JSON.stringify(E.markdown())}`;
    }
    function step(which) {
      const md = E.markdown(), was = new Set(wordsOf(md)), at = snap(), live = new Map(at.blocks.map((b, i) => [b, blocks[i]])), to = hist[which](at);
      if (!to) return null;
      blocks = some(to.blocks.map((b) => live.get(b) || cloneBlock(b)));
      to.done(snap()); sync.schedule();
      const now = new Set(wordsOf(E.markdown()));
      for (const x of was) if (!now.has(x)) { if (which === "undo" && !mine(x) && !w.gone.has(x)) w.badUndo = `${p.name}'s Undo took ${x} (${w.typed.get(x)}) away: ${md} -> ${E.markdown()}`; w.gone.add(x); }
      for (const x of now) if (!was.has(x)) w.gone.add(x);        // (it may go again)
      w.edits++;
      return `${which}es -> ${JSON.stringify(E.markdown())}`;
    }
    return {
      sync, D,
      async start() {
        D.info = await req("GET", base);
        for (const t of D.info.tabs) titles.set(t.id, t.title);
        await openTab(D.info.tabs[0].id);
        await sync.strays(D.info.tabs.map((t) => t.id), (tid, d) => {
          // (Its window may still be there without a connection: it puts them in a new tab of its own.)
          for (const x of wordsOf(d.md)) (w.both ||= new Set()).add(x);
          return goOn(d.title, "It was deleted before words you wrote in it were saved. They are in a new tab.");
        });
      },
      shown: () => ({ tabs: D.info.tabs.map((t) => t.id), texts: texts() }),
      busy: () => sync.dirty || doing > 0,
      edit(R) {
        const x = R(), tabs = D.info.tabs;
        if (w.alone && (deletedHere.has(sync.tab) || !tabs.some((t) => t.id === sync.tab))) return null;          // (alone, nobody writes in a tab they have just deleted)
        if (x < 0.08 && tabs.length > 1) { const t = R.pick(tabs.filter((o) => o.id !== sync.tab)); if (!t) return null; slowly(openTab(t.id)); return `goes to ${t.id}`; }
        if (x < 0.10) { slowly((async () => { const r = await req("POST", `${base}/tabs`, { title: w.name() }); await reloadInfo(); return r; })()); return "adds a tab"; }
        if (x < 0.12 && tabs.length > 1) { const t = R.pick(tabs).id; slowly(removeTab(t)); return `deletes ${t}`; }
        if (x < 0.14 && back) { const t = back; back = null; slowly(bringBack(t)); return `Undo: ${t} is back`; }
        if (x < 0.25) { slowly(sync.save()); return null; }        // (its timer: half a second after the last change)
        return change(R);
      },
      undo: () => step("undo"), redo: () => step("redo"),
      again() { if (infoFailed) reloadInfo(); if (failedOnce) { failedOnce = false; sync.retry(); } else if (sync.dirty) slowly(sync.save()); },
      async hear(events) {
        for (const e of events) {
          if (e.type !== "changed") continue;
          if (e.path === "doc.json" || !e.path) { reloadInfo(); continue; }
          const m = /^doc\/([^/]+)\.md$/.exec(e.path);
          if (!m) continue;
          const tab = e.tab || m[1];
          if (tab !== sync.tab) { reloadInfo(); continue; }
          if (e.client === p.client || (e.hash && e.hash === sync.baseHash)) continue;
          sync.pull(tab);
        }
      },
      async poll(at) { if (at != null && at === seenAt) return; if (await refresh()) seenAt = at ?? null; },
      refresh() { slowly(refresh()); },
      // Every tab in turn: words an earlier visit couldn't save wait in the browser for their tab to be opened.
      look() { slowly((async () => { for (const t of D.info.tabs.map((x) => x.id)) { await openTab(t); await sync.save(); } })()); },
      // (What a merge kept twice in a tab off screen is said when that tab is shown.)
      finish() { this.look(); },
      leave() { if (sync.dirty) sync.save(); sync.keep(); noteLoss(); }, kill() { sync.save(); sync.keep(); noteLoss(); },
      stop() { stopped = true; },
    };
    async function refresh() { await reloadInfo(); return (!sync.tab || await sync.pull(sync.tab) !== false) && !infoFailed; }
    // A window whose browser keeps nothing takes what isn't saved with it (it asks before it goes).
    function noteLoss() { if (p.storage.keeps === false && sync.dirty) for (const [x, who] of w.typed) if (who.startsWith(p.name)) w.gone.add(x); }
    async function bringBack(tid) {
      if (D.info.tabs.some((t) => t.id === tid)) return;
      await req("POST", `${base}/tabs?restore=${tid}`, {});
      await reloadInfo();
      const t = D.info.tabs.some((x) => x.id === tid) && await openTab(tid);
      // (A window that went on in a new tab when this one went has its words there too.)
      if (t) for (const x of wordsOf(E.markdown())) (w.both ||= new Set()).add(x);
    }
    async function removeTab(tid) {
      w.askedAway = true;
      const here = sync.tab === tid ? E.markdown() : null, s = sync.deleting(tid);
      for (const x of wordsOf(here)) w.gone.add(x);
      const go = async (again) => {
        if (here != null) { sync.deleting(tid); await sync.save(); }
        const shown = here != null && sync.tab === tid, same = () => sync.tab === tid && E.markdown() === here;
        w.removing = { tid, shown: here, p };
        if (!shown || same()) try { return await req("DELETE", `${base}/tabs/${tid}${here != null ? `?base=${s.baseHash}` : ""}`); } catch (e) {
          if (e.status !== 409 || here == null) throw e;
          sync.deleting(tid, false);
          await sync.pull(tid);
          if (!again && same()) return go(true);
        }
        throw new Error("Someone wrote in this tab a moment ago, so it's still here.");
      };
      deletedHere.add(tid);
      try { await go(); for (const [t, x] of written) if (t === tid) w.gone.add(x); await reloadInfo(); if (sync.tab === tid) sync.deleting(tid, false); deletedHere.delete(tid); back = tid; p.toast("Tab deleted"); } catch (e) { sync.deleting(tid, false); deletedHere.delete(tid); p.toast(e.message); }
    }
  },
  // Words that went with a deleted tab: the one who deleted it saw them, or it is said.
  wrote(w, was, now, req) {
    if (req.method !== "DELETE") return;
    const a = this.parse(was).tabs, b = this.parse(now).tabs, r = w.removing?.p.name === req.page ? w.removing : null;
    for (const t of Object.keys(a)) if (b[t] == null) for (const x of wordsOf(a[t])) {
      const elsewhere = Object.values(b).some((o) => wordsOf(o).includes(x));
      if (elsewhere) continue;
      if (r?.shown != null && !r.shown.includes(x) && !w.gone.has(x)) (w.unsaid ||= []).push(`${x} (${w.typed.get(x)}) went with the tab ${t}, which ${r.p.name} deleted without having seen it`);
      w.gone.add(x);
    }
  },

  // ---------- an agent

  async agent(w, R) {
    const headers = { "x-openrender-session": "agent-session-1", "x-openrender-agent": "Bot" };
    const info = await w.direct("GET", "doc", null, headers);
    if (info.status !== 200) return null;
    const tab = R.pick(info.body.tabs).id, r = await w.direct("GET", `doc/tabs/${tab}?read=1`, null, headers);
    if (r.status !== 200) return null;
    const words = wordsOf(r.body.markdown), x = R.pick(words), word = () => { const y = w.word(); w.typed.set(y, "an agent"); return y; }, how = R();
    let edits = null, whole = null;
    if (how < 0.35 && x) edits = [{ find: x, replace: R() < 0.5 ? `${x} ${word()}` : `${word()} ${x}` }];
    else if (how < 0.5 && x) { w.gone.add(x); edits = [{ find: x, replace: word() }]; }
    else if (how < 0.7) edits = [{ append: `${word()} ${word()}` }];
    else {
      const bs = parseDoc(r.body.markdown), i = R.int(Math.max(1, bs.length));
      if (how < 0.8 && bs.length > 1) { for (const y of wordsOf(serializeDoc([bs[i]]))) w.gone.add(y); bs.splice(i, 1); } else bs.splice(i, 0, { type: "p", inl: [{ text: `${word()} ${word()}` }], indent: 0, attrs: {} });
      whole = serializeDoc(bs);
    }
    const s = whole != null ? await w.direct("PUT", `doc/tabs/${tab}`, { markdown: whole, base: r.body.hash, as: "agent", name: "Bot" }, headers) : await w.direct("POST", `doc/tabs/${tab}/edits`, { edits, as: "agent", name: "Bot" }, headers);
    if (s.status >= 300) for (const y of wordsOf(whole ?? JSON.stringify(edits))) if (w.typed.get(y) === "an agent") w.gone.add(y);      // (told)
    w.edits++;
    return `${edits ? JSON.stringify(edits) : "writes all"} in ${tab}${s.status < 300 ? "" : `: refused (${s.body?.error?.slice(0, 120)})`}`;
  },
};

if (process.argv[1]?.endsWith("doc-random.test.mjs")) {
  after(() => setTimeout(() => process.exit(), 100));       // (what a closed page still waits for)
  // (before the hosted ones: a hosted server keeps this whole process to its own folders)
  test("a doc with one page at a time and nobody else: nothing is refused, put beside or said to have changed", async () => {
    const { runs, bad } = await seeds(DOC, { count: 4, alone: true });
    assert.equal(bad.length, 0, `${bad.length} of ${runs} went wrong\n${bad[0]}`);
  });
  for (const hosted of [false, true]) test(`a doc${hosted ? " on the hosted site, two instances" : ""}: everybody ends up with the same, and nothing typed is gone unsaid`, async () => {
    const { runs, edits, bad } = await seeds(DOC, { count: hosted ? 3 : 12, hosted });
    assert.ok(edits > runs * 5, `${edits} edits`);
    assert.equal(bad.length, 0, `${bad.length} of ${runs} went wrong\n${bad.map((m) => m.split("\n").slice(0, 2).join(" ")).join("\n").slice(0, 6000)}\n\n${bad[0]}`);
  });
}
