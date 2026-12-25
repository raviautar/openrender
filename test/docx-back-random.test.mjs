// A Word file of a doc comes back after a random Word session (fixed seed): figures changed inside a word without
// tracking (1.250 to 12.50, -500 to 500), words changed with and without tracking, a line split or joined, a table's cell
// changed both ways, a reply under his own comment, his comment marked done, a new comment, a word in the footer; and
// sometimes his own edits in the doc since it went out. Each case: nothing is dropped without a word (each change is a
// suggestion, a reply, a comment or a note), accepting every suggestion that isn't held for a look works and brings her
// words in, and his own words since stay. FULL=1 for 3,000 (once, by itself). Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { readZip, zip } from "../lib/zip.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });
const j = async (method, p, body, raw = false) => { const r = await fetch(S.url + p, { method, headers: body && !raw ? { "content-type": "application/json" } : {}, body: raw ? body : body ? JSON.stringify(body) : undefined }); const t = await r.json().catch(() => null); return { status: r.status, body: t }; };

const LINES = {
  rent: "The rent is 1.250 a month.",
  owe: "We owe -500 to the mill.",
  open: "We open the second spot in June 2027.",
  shop: "The shop gives a discount on drills.",
  bread: "Bread sells best on Saturday mornings.",
};
const MD = `## Plan\n\n${LINES.rent}\n\n${LINES.owe}\n\n${LINES.open}\n\n${LINES.shop}\n\n${LINES.bread}\n\n| Item | Amount |\n| --- | --- |\n| Rent | 1250 |\n| Power | 200 |\n\n- Rye\n- Spelt\n`;
const A = (who) => `w:author="${who}" w:date="2026-12-20T10:00:00Z"`;
const xmlText = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

// The Word session's moves: each changes the files' XML and says what must be found after (want).
const MOVES = {
  figure: (w, r) => { const [k, from, to] = r.pick([["rent", "1.250", "12.50"], ["owe", "-500", "500"], ["rent", "1.250", "1,250"]]); return w.untracked(k, from, to); },
  word: (w, r) => { const [k, from, to] = r.pick([["open", "June", "July"], ["shop", "drills", "saws"], ["bread", "Saturday", "Friday"]]); return r.n(2) ? w.untracked(k, from, to) : w.tracked(k, from, to); },
  split: (w, r) => { const [k, at] = r.pick([["open", " in June"], ["shop", " a discount"], ["rent", " a month"]]); return w.split(k, at); },
  join: (w) => w.join("shop", "bread"),
  cell: (w, r) => (r.n(2) ? w.cell("1250", "1450", true) : w.cell("200", "240", false)),
  reply: (w) => w.reply("No, the permit comes in July."),
  done: (w) => w.done(),
  comment: (w, r) => w.comment(r.pick(["drills", "mill", "Saturday"]), "Say which one."),
  footer: (w) => w.footer("Draft for the members"),
};

function rng(seed) {
  let s = seed >>> 0;
  const next = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  return { n: (k) => Math.floor(next() * k), pick: (list) => list[Math.floor(next() * list.length)] };
}

// The exported file, and a session on it.
function session(buf) {
  const files = readZip(buf), get = (n) => files.find((f) => f.name === n), text = (n) => get(n)?.data.toString("utf8");
  let doc = text("word/document.xml"), comments = text("word/comments.xml"), ext = text("word/commentsExtended.xml"), footer = text("word/footer1.xml");
  const used = new Set();
  const runOf = (line) => new RegExp(`<w:r>((?:<w:rPr>(?:(?!</w:rPr>).)*</w:rPr>)?)<w:t xml:space="preserve">${line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}</w:t></w:r>`);
  const lines = { ...LINES };
  const w = {
    untracked(k, from, to) {
      if (used.has(k)) return null; used.add(k);
      const was = lines[k], now = was.replace(from, to);
      if (!runOf(was).test(doc)) return null;
      doc = doc.replace(runOf(was), (m, rp) => `<w:r>${rp}<w:t xml:space="preserve">${now}</w:t></w:r>`);
      lines[k] = now;
      return { kind: "untracked", k, from, to, now, want: (x) => x.sgs.some((s) => [s, ...(s.parts || [])].some((p) => JSON.stringify(p).includes(to) || p.blockText === was)) };
    },
    tracked(k, from, to) {
      if (used.has(k)) return null; used.add(k);
      const was = lines[k], i = was.indexOf(from);
      if (!runOf(was).test(doc)) return null;
      doc = doc.replace(runOf(was), (m, rp) => `<w:r>${rp}<w:t xml:space="preserve">${was.slice(0, i)}</w:t></w:r><w:del w:id="9${i}1" ${A("Mila Okafor")}><w:r>${rp}<w:delText>${from}</w:delText></w:r></w:del><w:ins w:id="9${i}2" ${A("Mila Okafor")}><w:r>${rp}<w:t>${to}</w:t></w:r></w:ins><w:r>${rp}<w:t xml:space="preserve">${was.slice(i + from.length)}</w:t></w:r>`);
      lines[k] = was.replace(from, to);
      return { kind: "tracked", k, from, to, now: lines[k], want: (x) => x.sgs.some((s) => s.text?.includes(to) && s.author?.name === "Mila Okafor") };
    },
    split(k, at) {
      if (used.has(k)) return null; used.add(k);
      const was = lines[k], i = was.indexOf(at);
      if (i < 0 || !runOf(was).test(doc)) return null;
      doc = doc.replace(runOf(was), (m, rp) => `<w:r>${rp}<w:t xml:space="preserve">${was.slice(0, i)}</w:t></w:r></w:p><w:p><w:r>${rp}<w:t xml:space="preserve">${was.slice(i + 1)}</w:t></w:r>`);
      const tail = was.slice(i + 1);
      return { kind: "split", k, now: null, tail, head: was.slice(0, i), want: (x) => x.sgs.some((s) => JSON.stringify(s).includes(tail.slice(0, 12))) };
    },
    join(a, b) {
      if (used.has(a) || used.has(b)) return null; used.add(a); used.add(b);
      const re = new RegExp(`(<w:t xml:space="preserve">${lines[a].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})</w:t></w:r></w:p><w:p(?: [^>]*)?>(?:<w:pPr>(?:(?!</w:pPr>).)*</w:pPr>)?<w:r>(?:<w:rPr>(?:(?!</w:rPr>).)*</w:rPr>)?<w:t xml:space="preserve">${lines[b].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
      if (!re.test(doc)) return null;
      doc = doc.replace(re, `$1 ${lines[b]}`);
      return { kind: "join", now: `${lines[a]} ${lines[b]}`, want: (x) => x.sgs.length > 0 };
    },
    cell(from, to, trackedOne) {
      if (used.has("cell" + from)) return null; used.add("cell" + from);
      const re = new RegExp(`<w:r>((?:<w:rPr>(?:(?!</w:rPr>).)*</w:rPr>)?)<w:t xml:space="preserve">${from}</w:t></w:r>`);
      if (!re.test(doc)) return null;
      doc = doc.replace(re, (m, rp) => (trackedOne ? `<w:del w:id="95${from}" ${A("Tom Reyes")}><w:r>${rp}<w:delText>${from}</w:delText></w:r></w:del><w:ins w:id="96${from}" ${A("Tom Reyes")}><w:r>${rp}<w:t>${to}</w:t></w:r></w:ins>` : `<w:r>${rp}<w:t xml:space="preserve">${to}</w:t></w:r>`));
      return { kind: trackedOne ? "tracked" : "untracked", cell: true, from, to, now: `| ${to} |`, want: (x) => x.sgs.some((s) => s.text === to && s.quote === from) };
    },
    reply(said) {
      if (used.has("reply") || !comments || !ext) return null; used.add("reply");
      const pid = /w14:paraId="([0-9A-F]+)"/.exec(comments)?.[1], cid = /<w:comment w:id="(\d+)"/.exec(comments)?.[1];
      if (!pid) return null;
      comments = comments.replace("</w:comments>", `<w:comment w:id="77" ${A("Mila Okafor")} w:initials="MO"><w:p w14:paraId="0A0B0C0D"><w:r><w:t>${said}</w:t></w:r></w:p></w:comment></w:comments>`);
      ext = ext.replace("</w15:commentsEx>", `<w15:commentEx w15:paraId="0A0B0C0D" w15:paraIdParent="${pid}" w15:done="0"/></w15:commentsEx>`);
      doc = doc.replace(`<w:commentRangeStart w:id="${cid}"/>`, `<w:commentRangeStart w:id="${cid}"/><w:commentRangeStart w:id="77"/>`).replace(`<w:commentRangeEnd w:id="${cid}"/>`, `<w:commentRangeEnd w:id="${cid}"/><w:commentRangeEnd w:id="77"/>`).replace(new RegExp(`(<w:r>(?:(?!</w:r>).)*<w:commentReference w:id="${cid}"/></w:r>)`), '$1<w:r><w:commentReference w:id="77"/></w:r>');
      return { kind: "reply", want: (x) => x.threads.some((t) => t.messages.length > 1 && t.messages.some((m) => m.text.includes(said))) };
    },
    done() {
      if (used.has("done") || !ext) return null; used.add("done");
      ext = ext.replace(/(<w15:commentEx w15:paraId="[0-9A-F]+") w15:done="0"\/>/, '$1 w15:done="1"/>');
      return { kind: "done", want: (x) => x.threads.some((t) => t.messages.some((m) => /Marked as resolved in Word/.test(m.text))) };
    },
    comment(word, said) {
      if (used.has("comment")) return null; used.add("comment");
      const k = Object.keys(lines).find((q) => lines[q].includes(word) && !used.has(q));
      if (!k) return null;
      const was = lines[k], i = was.indexOf(word);
      if (!runOf(was).test(doc)) return null;
      doc = doc.replace(runOf(was), (m, rp) => `<w:r>${rp}<w:t xml:space="preserve">${was.slice(0, i)}</w:t></w:r><w:commentRangeStart w:id="88"/><w:r>${rp}<w:t xml:space="preserve">${word}</w:t></w:r><w:commentRangeEnd w:id="88"/><w:r><w:commentReference w:id="88"/></w:r><w:r>${rp}<w:t xml:space="preserve">${was.slice(i + word.length)}</w:t></w:r>`);
      used.add(k);
      const c = `<w:comment w:id="88" ${A("Mila Okafor")} w:initials="MO"><w:p><w:r><w:t>${said}</w:t></w:r></w:p></w:comment>`;
      if (comments) comments = comments.replace("</w:comments>", `${c}</w:comments>`);
      else {
        comments = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${c}</w:comments>`;
        const ct = get("[Content_Types].xml"), rels = get("word/_rels/document.xml.rels");
        ct.data = Buffer.from(ct.data.toString("utf8").replace("</Types>", '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/></Types>'));
        rels.data = Buffer.from(rels.data.toString("utf8").replace("</Relationships>", '<Relationship Id="rIdC9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/></Relationships>'));
        files.push({ name: "word/comments.xml", data: Buffer.from(comments) });
      }
      return { kind: "comment", want: (x) => x.threads.some((t) => t.messages[0].text.includes(said)) };
    },
    footer(words) {
      if (used.has("footer") || !footer) return null; used.add("footer");
      footer = footer.replace(/<\/w:p>/, `<w:r><w:t xml:space="preserve"> ${xmlText(words)}</w:t></w:r></w:p>`);
      return { kind: "footer", want: (x) => x.notes.some((n) => /header or footer/.test(n)) };
    },
    file() {
      for (const [n, v] of [["word/document.xml", doc], ["word/comments.xml", comments], ["word/commentsExtended.xml", ext], ["word/footer1.xml", footer]]) if (v != null && get(n)) get(n).data = Buffer.from(v);
      return zip(files);
    },
  };
  return w;
}

const CASES = Number(process.env.CASES || (process.env.FULL === "1" ? 3000 : 160));
test(`a Word file back after ${CASES} random sessions: nothing dropped without a word, Accept all safe, his own words kept`, { timeout: Math.max(120000, CASES * 600) }, async () => {
  const r = rng(20261225);
  const seen = {};
  for (let c = 0; c < CASES; c++) {
    const { body: a } = await j("POST", "/api/artifacts", { type: "doc", title: `Case ${c}` });
    await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: MD });
    if (r.n(2)) await j("POST", `/api/artifacts/${a.id}/comments`, { text: "Is June right?", anchor: { tab: "t1", quote: "June 2027" }, page: "t1" });
    const out = Buffer.from(await (await fetch(`${S.url}/api/artifacts/${a.id}/doc/export?format=docx`)).arrayBuffer());
    const w = session(out), moves = [];
    for (let k = 1 + r.n(3); k > 0; k--) { const name = r.pick(Object.keys(MOVES)), m = MOVES[name](w, r); if (m) moves.push({ name, ...m }); }
    if (!moves.length) continue;
    // His own edit since it went out: somewhere else, or in a line she changed too.
    let mine = null;
    if (r.n(3) === 0) {
      const md = (await j("GET", `/api/artifacts/${a.id}/doc/tabs/t1`)).body.markdown;
      mine = r.pick(["Our bakers start at five.", "The mill delivers on Mondays."]);
      const at = r.pick([LINES.bread, LINES.open, "- Spelt"]);
      await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: at.startsWith("- ") ? md.replace(at, `${at}\n- ${mine}`) : md.replace(at, `${at} ${mine}`) });
    }
    const res = await j("POST", `/api/artifacts/${a.id}/doc/word?back=1`, w.file(), true);
    const label = `case ${c}: ${moves.map((m) => `${m.name}${m.from ? ` ${m.from}->${m.to}` : ""}`).join(", ")}${mine ? ` + his "${mine}"` : ""}`;
    assert.equal(res.status, 200, `${label}: ${JSON.stringify(res.body)}`);
    assert.ok(res.body.back, `${label}: back onto its doc (${JSON.stringify(res.body).slice(0, 200)})`);
    const sgs = (await j("GET", `/api/artifacts/${a.id}/doc/suggestions`)).body.items;
    const threads = (await j("GET", `/api/artifacts/${a.id}/comments`)).body.threads;
    const x = { sgs, threads, notes: res.body.notes || [] };
    for (const m of moves) { assert.ok(m.want(x), `${label}: ${m.name} isn't anywhere (suggestions ${JSON.stringify(sgs.map((s) => [s.kind, s.quote, s.text, s.unsure]))}, notes ${JSON.stringify(x.notes)})`); seen[m.name] = (seen[m.name] || 0) + 1; }
    // Accept all: every one not held for a look goes in.
    for (const s of sgs.filter((s) => !s.unsure)) {
      const ok = await j("POST", `/api/artifacts/${a.id}/doc/suggestions/${s.id}/accept`, {});
      if (ok.status !== 200) {
        // (one whose place another one's acceptance took: the page leaves it for a look, as here)
        assert.equal(ok.status, 409, `${label}: accepting ${JSON.stringify([s.kind, s.quote, s.text])}: ${JSON.stringify(ok.body)}`);
        seen.left = (seen.left || 0) + 1;
      }
    }
    const md = (await j("GET", `/api/artifacts/${a.id}/doc/tabs/t1`)).body.markdown;
    if (mine) assert.ok(md.includes(mine), `${label}: his own words since are gone: ${JSON.stringify(md)}`);
    for (const m of moves) {
      const held = sgs.some((s) => s.unsure && (JSON.stringify(s).includes(m.to || "\u0000") || (m.tail && JSON.stringify(s).includes(m.tail.slice(0, 12)))));
      if (held) { seen.held = (seen.held || 0) + 1; continue; }
      if (m.now) assert.ok(md.replace(/\s+/g, " ").includes(m.now.replace(/\s+/g, " ")), `${label}: after Accept all, ${m.name} "${m.now}" isn't in: ${JSON.stringify(md)}`);
      if (m.kind === "split") assert.ok(md.includes(`${m.head}\n\n${m.tail}`) || md.includes(m.tail), `${label}: the split isn't in: ${JSON.stringify(md)}`);
    }
  }
  for (const k of Object.keys(MOVES)) assert.ok(seen[k] > 0, `the random sessions never did ${k}`);
});
