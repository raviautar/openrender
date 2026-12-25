// A deck sent out as a PowerPoint, changed by her in PowerPoint and by him on the deck meanwhile, and her file brought
// back: the whole way through a server (a computer's, or the hosted site's over instances), and what must come out,
// judged from the two of them alone, not from how OpenRender decides:
//   - what she changed: her file alone (test/fixtures/deck-fuzz.mjs makeCase: each line known by who it is)
//   - what he changed: the deck alone (here: cards moved, rows sorted, words changed, lines put in or taken out, the
//     same words written on another line)
//   - what must come out:
//       right after it came back, each line she changed to something he doesn't have there waits (nothing dropped
//       before he opens the deck), and each line she put in, unless he has it as often already;
//       after Take it on each slide, a line she left alone is as he has it; a line he changed or took out is as he has
//       it (never written over, never back); a line only she changed has her words, or his and it says so on the line;
//       nothing else on the slide changed.
import assert from "node:assert/strict";
import { rng, makeCase, herFile } from "./deck-fuzz.mjs";
import { edited } from "../../viewer/deck-back.js";
import * as B from "../../viewer/board-source.js";
import { wordsOf } from "../../viewer/slide-units.js";

const VOCAB = ["12%", "15%", "Q1", "Q2", "Growth", "Plan", "0", "Open in June", "North", "South", "€9,000", "Close in May"];
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

// His changes on the deck after it went out: [{q, t}] lines in his deck, by who they are (q null: a line of his own).
function his(rand, c) {
  const pick = (l) => l[Math.floor(rand() * l.length)];
  const shapes = c.model.shapes.map((s) => (s.table ? { ...s, rows: s.rows.map((r) => r.map((x) => ({ ...x }))) } : { ...s, paras: s.paras.map((p) => ({ ...p })) }));
  const ops = [];
  for (let n = Math.floor(rand() * 3); n > 0; n--) {
    const op = pick(["move", "sort", "edit", "del", "ins", "same"]);
    const bx = shapes.filter((s) => !s.table && s.paras.length), b = bx.length ? pick(bx) : null, tb = shapes.find((s) => s.table);
    ops.push(op);
    if (op === "move" && shapes.length > 1) { const i = Math.floor(rand() * shapes.length); const [s] = shapes.splice(i, 1); shapes.splice(Math.floor(rand() * (shapes.length + 1)), 0, s); }
    else if (op === "sort" && tb) tb.rows.reverse();
    else if (op === "edit" && b) { const p = pick(b.paras); p.t = `${p.t} (his)`; }
    else if (op === "del" && b) b.paras.splice(Math.floor(rand() * b.paras.length), 1);
    else if (op === "ins" && b) b.paras.splice(Math.floor(rand() * (b.paras.length + 1)), 0, { t: pick(VOCAB), q: null });
    else if (op === "same" && bx.length > 1) { const [x, y] = [pick(bx), pick(bx)]; const p = pick(x.paras), o = pick(y.paras); if (p !== o) p.t = o.t; }
  }
  const section = `<section>${shapes.map((s) => (s.table ? `<table>${s.rows.map((r) => `<tr>${r.map((x) => `<td${x.q != null ? ` data-q="${x.q}"` : ""}>${esc(x.t)}</td>`).join("")}</tr>`).join("")}</table>` : `<div>${s.paras.map((p) => `<p${p.q != null ? ` data-q="${p.q}"` : ""}>${esc(p.t)}</p>`).join("")}</div>`)).join("")}</section>`;
  const H = new Map([...c.model.orig.keys()].map((k) => [k, null]));
  for (const s of shapes) for (const p of s.table ? s.rows.flat() : s.paras) if (p.q != null) H.set(p.q, p.t || null);
  const lines = shapes.flatMap((s) => (s.table ? s.rows.flat() : s.paras)).map((p) => p.t).filter(Boolean);
  // a box of hers he left exactly as it was (the same lines in it, in order): there one of her lines taken out and another
  // put in its place reads the same as one changed, and either is right
  const untouched = new Set(c.model.shapes.filter((s) => !s.table && JSON.stringify(shapes.find((x) => x.id === s.id)?.paras.map((p) => [p.q, p.t])) === JSON.stringify(s.paras.map((p) => [p.q, p.t]))).flatMap((s) => s.paras.map((p) => p.q)));
  return { section, H, lines, ops, untouched };
}

const count = (l, t) => l.filter((x) => x === t).length;

function judge(c, h, waitingEdits, finalHtml, left) {
  const { orig, truth: S, added, inPlace } = c.model, bad = [];
  const shown = (l, o, s) => l.some((e) => (o && e.was === o) || (s && e.now === s));
  // right after it came back
  for (const [q, o] of orig) {
    const s = S.get(q), m = h.H.get(q);
    if (s !== o && s !== m && m != null && !(h.untouched.has(q) && inPlace.get(q) === m) && !shown(waitingEdits, o, s)) bad.push(`dropped before he looked: "${o}" -> "${s}" (his "${m}")`);
  }
  for (const t of new Set(added)) if (count(h.lines, t) < count(added, t) + [...S.values()].filter((x) => x === t).length && !waitingEdits.some((e) => e.now === t)) bad.push(`her line "${t}" dropped before he looked`);
  // after Take it
  const finals = new Map(), root = B.parse(finalHtml);
  const walk = (n) => { for (const k of B.kids(n)) { const qa = B.attrOf(k, "data-q"); if (qa != null) finals.set(+qa, wordsOf(k, finalHtml) || null); walk(k); } };
  walk(B.nodeAt(root, []));
  for (const [q, o] of orig) {
    const s = S.get(q), m = h.H.get(q), f = finals.has(q) ? finals.get(q) : null;
    const theSame = h.untouched.has(q) && (f === inPlace.get(q));
    if (m == null) { if (f != null) bad.push(`"${o}": he took it out, it is back as "${f}"`); continue; }
    if (m !== o) { if (f !== m) bad.push(`"${o}": he made it "${m}", now "${f}" (hers "${s}")`); else if (s !== o && s !== m && !shown(left, o, s) && !shown(left, m, s)) bad.push(`"${o}": both changed it (his "${m}", hers "${s}") and nothing says so`); continue; }
    if (s === o) { if (f !== o && !theSame) bad.push(`"${o}": nobody changed it, now "${f}"`); continue; }
    if (theSame) continue;
    if (f !== s && f !== o) bad.push(`"${o}": she made it "${s}", now "${f}"`);
    else if (f === o && !shown(left, o, s)) bad.push(`"${o}": she made it "${s}", it isn't taken and nothing says so`);
  }
  return bad;
}

// The whole way, on a server: api {call(method, path, body) -> {status, body}, sent(id, json)}: puts back.json where the
// export would have. slides: how many; seed; modes: one per slide. -> {bad, taken, apart, waited}
export async function deckTwo(api, { seed, modes, title = "Two of them" }) {
  const rand = rng(seed);
  const cases = modes.map((m) => makeCase(rand, m)), hs = cases.map((c) => his(rand, c));
  const id = (await api.call("POST", "/api/artifacts", { type: "slides", title })).body.id;
  for (let i = 0; i < cases.length; i += 50) {
    const r = await api.call("POST", `/api/artifacts/${id}/deck/ops`, { ops: cases.slice(i, i + 50).map((c, k) => ({ op: "slide.add", id: `s${i + k}`, html: c.section })) });
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
  }
  // it went out as a PowerPoint (as the export keeps it), then he changed slides on the deck
  const sent = cases.map((c, i) => (modes[i] === "old" ? { id: `s${i}`, paras: c.sent.paras } : { id: `s${i}`, paras: c.sent.paras, keys: c.sent.keys, dom: c.sent.dom }));
  await api.sent(id, { v: 1, sent: [{ stamp: "k1", at: new Date().toISOString(), slides: sent }], waiting: [] });
  const path = (i) => `/api/artifacts/${id}/files/project/slide-s${i}.html`;
  for (let i = 0; i < cases.length; i++) {
    if (!hs[i].ops.length) continue;
    const html = String((await api.call("GET", path(i))).body);
    const put = await api.call("PUT", path(i), Buffer.from(html.replace(/<section>[\s\S]*<\/section>/, hs[i].section)));
    assert.ok(put.status < 300, `s${i}: ${put.status}`);
  }
  // her copy comes back
  const file = herFile({ source: `${id} k1`, slides: cases.map((c, i) => ({ name: `s${i}`, shapes: c.hers, renumber: modes[i] === "ids lost" })) });
  const got = await api.call("POST", "/api/artifacts/import?file=her-copy.pptx&mid=deck-two-0001", file, "import");
  assert.equal(got.status, 200, JSON.stringify(got.body).slice(0, 300));
  assert.equal(got.body.id, id);
  const waiting = (await api.call("GET", `/api/artifacts/${id}/pptx-back`, null, "look")).body.waiting;
  const bySlide = new Map(waiting.map((x) => [+x.slide.slice(1), x]));
  const bad = [];
  let taken = 0, apart = 0;
  for (let i = 0; i < cases.length; i++) {
    const x = bySlide.get(i), html = String((await api.call("GET", path(i), null, "look")).body);
    let after = html, left = [];
    if (x) {
      const r = edited(html, x.edits);
      left = [...r.apart, ...r.gone.map((e) => ({ ...e, apart: "since" }))];
      if (r.edits.length) { after = B.applyEdits(html, r.edits).text; const put = await api.call("PUT", path(i), Buffer.from(after), "look"); assert.ok(put.status < 300); }
      await api.call("POST", `/api/artifacts/${id}/pptx-back`, { key: x.key, ...(left.length ? { left } : {}) }, "look");
      taken += r.edits.length; apart += left.length;
    }
    for (const b of judge(cases[i], hs[i], x ? x.edits : [], after, left)) bad.push(`s${i} (${modes[i]}; hers: ${cases[i].ops.join(", ")}; his: ${hs[i].ops.join(", ") || "none"}): ${b}`
      + (process.env.DECK_TWO_SAY ? `\n   sent ${JSON.stringify(cases[i].sent.paras)} ${JSON.stringify(cases[i].sent.keys)} her ${JSON.stringify(cases[i].back.paras)} ${JSON.stringify(cases[i].back.keys)}\n   his ${hs[i].section}\n   waits ${JSON.stringify(x?.edits)}\n   left ${JSON.stringify(left)}\n   after ${after.match(/<section>[\s\S]*<\/section>/)?.[0]}` : ""));
  }
  // what stayed apart is still there, read again
  const still = (await api.call("GET", `/api/artifacts/${id}/pptx-back`, null, "again")).body.waiting;
  return { id, bad, taken, apart, waited: waiting.length, still };
}
