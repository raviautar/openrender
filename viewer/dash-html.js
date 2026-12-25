// OpenRender dashboards: a page's HTML as the sandboxed frame runs it, and hand edits written back into the
// stored HTML. Plain JavaScript on viewer/board-source.js's tokenizer; shared by the page and the server (and tested
// in Node).
//
//   preparePage(html, files) -> {html, nodes, scripts, dropped}
//     html     what goes inside <div id="dash-root">: the page with every element numbered (data-oa-n, in the order
//              the stored text has them), the dashboard's own .js and .css files put in place of the <script src>
//              and <link> that name them, and what Claude drops dropped: type="module" scripts, on…= attributes,
//              iframes, objects, embeds, base, and scripts or links that name anything but the dashboard's files
//     nodes    the parsed elements, by number (each {tag, start, openEnd, innerEnd, end} in the stored text)
//     scripts  each script's first line in html and in the stored text, for an error's line number
//   pencilEdits(text, edits, page?) -> {text, outers}   edits: [{n, old, inner, at?, around?, nums?}]
//     old      the element's stored text as the page had it; the edit is placed by it, so an agent's change to other
//              words since then is kept
//     at       where it stood, and around, the text just before and just after it: they tell old apart when the page
//              has it more than once
//     nums     the page's numbers of the elements in old, in order, null for a mark the person put there (a new <b>);
//              the answer's outers give them for what the element holds now
//     inner    the element's new contents as the page serialized them: text, b, i, strong, em, u, s and br, with
//              <oa-keep n> for a drawing (its stored text goes back) and <oa-el n>…</oa-el> for an element that stays
//              (its own start tag goes back round its edited words); a comment stays, and what isn't words (a script,
//              a list of options, a picture) goes back as it is stored, whatever the page made of it
//     page     the whole stored text the person was looking at. With it, an edit whose words changed since is put on
//              the new ones: the same element is found again and the person's words go in beside the other change.
//              Where both changed the same words, or the element is gone, nothing is written and the error's lost
//              says so: [{n, mine, now, hash}], the words as text, now null when it's gone. over: that hash in the next
//              try says the person's words win.

import { parse, textHash, badUrl } from "./board-source.js";
import { runsScript } from "./links.js";
import { lcs } from "./lcs.js";

const DROP = new Set(["iframe", "object", "embed", "base", "frame", "frameset", "applet", "portal"]);
const UNWRAP = new Set(["html", "head", "body"]);
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

export class PencilError extends Error {}

const attr = (node, name) => node.attrs?.find((a) => a.name === name) || null;
const attrVal = (node, name) => attr(node, name)?.value ?? null;

// Every element in document order: the numbering the page and the server share.
export function numbered(root) {
  const out = [];
  const walk = (n) => { for (const c of n.children) if (!c.text) { out.push(c); walk(c); } };
  walk(root);
  return out;
}

// The dashboard file a src or href names (app.js, ./app.js, files/app.js), or null.
export function ownFile(ref, files) {
  if (typeof ref !== "string") return null;
  let r = ref.trim().split(/[?#]/)[0];
  if (/^[a-z][a-z0-9+.-]*:|^\/\//i.test(r)) return null;
  r = r.replace(/^\.\//, "").replace(/^files\//, "").replace(/^\/+/, "");
  return Object.prototype.hasOwnProperty.call(files || {}, r) && r !== "index.html" ? r : null;
}

const lineOf = (s, at) => { let n = 1; for (let i = s.indexOf("\n"); i >= 0 && i < at; i = s.indexOf("\n", i + 1)) n++; return n; };

export function preparePage(html, files = {}) {
  const s = String(html ?? "");
  const root = parse(s);
  const nodes = numbered(root);
  const num = new Map(nodes.map((n, i) => [n, i]));
  const dropped = [];
  const scripts = [];
  let out = "";

  function startTag(node, extra = "") {
    let t = "";
    let at = node.start;
    for (const a of node.attrs) {
      const kill = /^on/.test(a.name) || (/^(href|xlink:href|src|action|formaction|data)$/.test(a.name) && runsScript(a.value)) || a.name === "data-oa-n";
      if (!kill) continue;
      t += s.slice(at, a.start);
      at = a.end;
    }
    let head = t + s.slice(at, node.openEnd);
    // the number goes in before > or />
    const close = head.endsWith("/>") ? head.length - 2 : head.endsWith(">") ? head.length - 1 : head.length;
    return head.slice(0, close).replace(/\s+$/, "") + ` data-oa-n="${num.get(node)}"` + extra + head.slice(close);
  }

  function emit(node) {
    if (node.text) { out += s.slice(node.start, node.end); return; }
    const tag = node.tag;
    if (DROP.has(tag)) { dropped.push(`<${tag}>`); return; }
    if (UNWRAP.has(tag)) { for (const c of node.children) emit(c); return; }
    if (tag === "script") {
      const type = (attrVal(node, "type") || "").trim().toLowerCase();
      if (type === "module") { dropped.push("a type=\"module\" script"); return; }
      const src = attrVal(node, "src");
      if (src != null) {
        const f = ownFile(src, files);
        if (!f) { dropped.push(`the script ${src}`); return; }
        scripts.push({ n: num.get(node), line: lineOf(out, out.length) + 0, srcLine: 1, file: f });
        out += `<script data-oa-n="${num.get(node)}" data-oa-file="${f.replace(/"/g, "")}">\n${String(files[f]).replace(/<\/script/gi, "<\\/script")}\n</script>`;
        scripts[scripts.length - 1].line += 1;
        return;
      }
      if (type && !/^(text|application)\/(javascript|ecmascript)$|^text\/x-/.test(type) && type !== "application/json" && type !== "text/plain") { /* data blocks stay */ }
      scripts.push({ n: num.get(node), line: lineOf(out, out.length), srcLine: lineOf(s, node.openEnd), file: "index.html" });
      out += startTag(node);
      for (const c of node.children) emit(c);
      out += s.slice(node.innerEnd, node.end);
      return;
    }
    if (tag === "link") {
      const href = attrVal(node, "href");
      const rel = (attrVal(node, "rel") || "").toLowerCase();
      const f = ownFile(href, files);
      if (f && /stylesheet/.test(rel)) { out += `<style data-oa-n="${num.get(node)}" data-oa-file="${f.replace(/"/g, "")}">\n${String(files[f]).replace(/<\/style/gi, "<\\/style")}\n</style>`; return; }
      dropped.push(`the link ${href || ""}`.trim());
      return;
    }
    out += startTag(node);
    if (VOID.has(tag) || node.selfClose) return;
    for (const c of node.children) emit(c);
    out += s.slice(node.innerEnd, node.end);
  }
  for (const c of root.children) emit(c);
  return { html: out, nodes, scripts, dropped };
}

// The text of element n in a stored page.
// What the Sources list shows on a source's right: "Failed" for one that didn't load (whether the page read it or
// the panel did), "…" while it loads or before it has, else the file's age or how many rows came back.
export function sourceRight(ds, r, ago = () => "") {
  if (r && r.status && r.status !== "ok" && r.status !== "loading") return { failed: true, text: "Failed" };
  if (!r || r.status === "loading") return { loading: true, text: "…" };
  const n = Array.isArray(r.rows) ? r.rows.length : 0;
  if (ds?.source?.kind === "file") return { text: ago(ds.updated?.at || r.at) || `${n} row${n === 1 ? "" : "s"}` };
  if (!n && r.value !== undefined) return { text: ago(r.at) || "loaded" };
  return { text: `${n} row${n === 1 ? "" : "s"}` };
}

// A source's error in plain words: "refused: x" reads "Not allowed: x.", anything else "Didn't load: x."
export function plainError(message) {
  let m = String(message || "").trim();
  if (!m) return "Didn't load.";
  let lead = "Didn't load: ";
  const r = /^refused:\s*/i.exec(m);
  if (r) { lead = "Not allowed: "; m = m.slice(r[0].length); }
  if (!/[.!?]$/.test(m)) m += ".";
  return lead + m;
}

export function outerOf(text, n) {
  const nodes = numbered(parse(String(text)));
  const node = nodes[n];
  return node ? String(text).slice(node.start, node.end) : null;
}

const ALLOWED = new Set(["b", "i", "strong", "em", "u", "s", "br"]);
const escText = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Elements whose stored text goes back whole: what is in them isn't words of the page, or a script filled it.
const WHOLE = new Set(["script", "style", "select", "datalist", "textarea", "template", "noscript", "svg", "math", "canvas", "video", "audio", "picture"]);

// A space that doesn't break stays where the stored text has one: between the same two words, or by one of them when the
// page says it is such a space. Others the browser put in while typing, and are plain ones.
const NBSP = /&nbsp;|&#160;|&#xa0;/gi;
function nbspOf(old) {
  const t = String(old).replace(NBSP, "\u00a0"), pairs = new Set();
  for (let i = t.indexOf("\u00a0"); i >= 0; i = t.indexOf("\u00a0", i + 1)) {
    const a = /[^\s<>]*$/.exec(t.slice(Math.max(0, i - 80), i))[0], b = /^[^\s<>]*/.exec(t.slice(i + 1, i + 81))[0];
    if (a && b) pairs.add(`${a} ${b}`);
    if (a) pairs.add(`${a} `);
    if (b) pairs.add(` ${b}`);
  }
  const put = String(old).includes("\u00a0") ? "\u00a0" : "&nbsp;";
  return (text) => text.replace(NBSP, "\u00a0").replace(/[ \u00a0]/g, (c, i, all) => {
    if (!pairs.size) return " ";
    const a = /[^\s<>]*$/.exec(all.slice(Math.max(0, i - 80), i))[0], b = /^[^\s<>]*/.exec(all.slice(i + 1, i + 81))[0];
    const stays = (a && b && pairs.has(`${a} ${b}`)) || (c !== " " && ((a && pairs.has(`${a} `)) || (b && pairs.has(` ${b}`))));
    return stays ? put : " ";
  });
}

// The new inner text of an element: the serialized words with its drawings and kept elements put back from old. nums
// come back for the element with that text in it.
export function expandInner(inner, old, n, nums = null) {
  const o = String(old);
  const list = numbered(parse(o));
  const self = list[0];
  if (!self) throw new PencilError("Those words aren't on the page any more");
  const of = Array.isArray(nums) && nums.length === list.length ? nums : list.map((_, i) => n + i);
  const byN = (k) => list[of.indexOf(k)] || null;
  const numsIn = (node) => { const i = list.indexOf(node); return of.slice(i, i + 1 + numbered(node).length); };
  const spaces = nbspOf(o);
  const out = [], made = [of[0]];
  const whole = (node) => { out.push(o.slice(node.start, node.end)); made.push(...numsIn(node)); };
  const stack = [];
  let skip = 0;     // how deep inside an element that went back whole
  const re = /(<!--[\s\S]*?-->)|<(\/?)([a-zA-Z][\w-]*)((?:\s+[^\s=>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)|(<)/g;
  let m;
  const src = String(inner ?? "");
  while ((m = re.exec(src))) {
    const closing = !!m[2], tag = (m[3] || "").toLowerCase(), attrs = m[4] || "";
    if (skip) { if (tag === "oa-el") skip += closing ? -1 : 1; continue; }
    if (m[1] != null) { if (o.includes(m[1])) out.push(m[1]); continue; }
    if (m[6] != null) { out.push(spaces(m[6]).replace(/&(?![a-zA-Z]+;|#\d+;|#x[0-9a-f]+;)/gi, "&amp;").replace(/>/g, "&gt;")); continue; }
    if (m[7] != null) { out.push("&lt;"); continue; }
    if (tag === "oa-keep") {
      if (closing) continue;
      const node = byN(Number((/\bn="(\d+)"/.exec(attrs) || [])[1]));
      if (node) whole(node);
      continue;
    }
    if (tag === "oa-el") {
      if (closing) { const node = stack.pop(); if (node) out.push(node.end > node.innerEnd ? o.slice(node.innerEnd, node.end) : ""); continue; }
      const k = Number((/\bn="(\d+)"/.exec(attrs) || [])[1]);
      const node = byN(k);
      if (node && WHOLE.has(node.tag)) { whole(node); skip = 1; continue; }
      stack.push(node);
      if (node) { out.push(o.slice(node.start, node.openEnd)); made.push(k); }
      continue;
    }
    if (!ALLOWED.has(tag)) continue;
    if (tag === "br") { if (!closing) { out.push("<br>"); made.push(null); } continue; }
    out.push(closing ? `</${tag}>` : `<${tag}>`);
    if (!closing) made.push(null);
  }
  while (stack.length) { const node = stack.pop(); if (node && node.end > node.innerEnd) out.push(o.slice(node.innerEnd, node.end)); }
  return { inner: out.join(""), self, nums: made };
}

// Where old stands in text now: {at: its offset or -1, like: how much of the text around it is as it was}. With more
// than one, the one that stands between the same text as before (around), then the one nearest `near`.
const sharedEnd = (a, b) => { let k = 0; while (k < a.length && k < b.length && a[a.length - 1 - k] === b[b.length - 1 - k]) k++; return k; };
const sharedStart = (a, b) => { let k = 0; while (k < a.length && k < b.length && a[k] === b[k]) k++; return k; };
export const AROUND = 200;
function locate(text, old, near = 0, around = null) {
  const [was, then] = Array.isArray(around) ? around.map((x) => String(x ?? "").slice(0, AROUND)) : ["", ""];
  let best = -1, like = -1;
  for (let i = text.indexOf(old); i >= 0; i = text.indexOf(old, i + 1)) {
    const end = i + old.length;
    const same = sharedEnd(was, text.slice(Math.max(0, i - was.length), i)) + sharedStart(then || "", text.slice(end, end + (then || "").length));
    if (same > like || (same === like && Math.abs(i - near) < Math.abs(best - near))) { best = i; like = same; }
  }
  return { at: best, like };
}
// Both sides' changes to the same words, as HTML: a word, a tag or a space at a time. Words both only added in the same
// place both stay, theirs first. null when they touch the same ones, or the tags wouldn't close.
const tokens = (s) => String(s).match(/<[^>]*>|\s+|[^\s<]+|</g) || [];
export function mergeWords(old, mine, theirs) {
  const base = tokens(old);
  const hunks = (other) => {
    const b = tokens(other), out = [];
    let i = 0, j = 0;
    for (const [x, y] of [...lcs(base, b), [base.length, b.length]]) {
      if (x > i || y > j) out.push({ from: i, to: x, put: b.slice(j, y).join("") });
      i = x + 1; j = y + 1;
    }
    return out;
  };
  const a = hunks(mine), b = hunks(theirs);
  const all = [...a];
  for (const h of b) {
    if (a.some((x) => x.from === h.from && x.to === h.to && x.put === h.put)) continue;
    const x = h.to === h.from && a.find((y) => y.from === h.from && y.to === h.from), both = x && bothPut(h.put, x.put);
    if (both) { all[all.indexOf(x)] = { ...x, put: both }; continue; }
    if (a.some((x) => (x.from < h.to && h.from < x.to) || (x.from === h.from && (x.to === x.from || h.to === h.from)))) return null;
    all.push(h);
  }
  all.sort((x, y) => x.from - y.from || x.to - y.to);
  let out = "", at = 0;
  for (const h of all) { out += base.slice(at, h.from).join("") + h.put; at = h.to; }
  out += base.slice(at).join("");
  const open = [];
  for (const [, close, tag, self] of out.matchAll(/<(\/?)([a-zA-Z][\w-]*)[^>]*?(\/?)>/g)) {
    if (self || VOID.has(tag.toLowerCase())) continue;
    if (!close) open.push(tag.toLowerCase());
    else if (open.pop() !== tag.toLowerCase()) return null;
  }
  return open.length ? null : out;
}

// (words with the space on the same side of them; one that goes on from the other after a whole word is the longer one.
// One that goes on inside the other's last word, "carpet" and "car", is another word: null)
const bothPut = (theirs, mine) => {
  if (/[<>]/.test(theirs + mine)) return null;
  const [long, short] = theirs.length > mine.length ? [theirs, mine] : [mine, theirs];
  if (long.startsWith(short)) return /[\p{L}\p{N}]$/u.test(short) && /^[\p{L}\p{N}]/u.test(long.slice(short.length)) ? null : long;
  return (/^\s+\S/.test(theirs) && /^\s+\S/.test(mine)) || (/\S\s+$/.test(theirs) && /\S\s+$/.test(mine)) ? theirs + mine : null;
};

export const plain = (html) => String(html).replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const wordsOf = (html) => plain(html).split(" ").filter(Boolean);
const alike = (a, b) => (a.length || b.length ? (2 * lcs(a, b).length) / (a.length + b.length) : 1);

// The element that was number n in page, in the page as it is now (nodes of text): the one with its id, else the one
// with its start tag whose words are most like what it held, when no other is as much.
function findAgain(text, nodes, page, n, old) {
  const was = numbered(parse(page));
  const me = was[n];
  if (!me) return null;
  const id = attrVal(me, "id");
  if (id) {
    const same = nodes.filter((x) => x.tag === me.tag && attrVal(x, "id") === id);
    if (same.length === 1) return same[0];
  }
  const head = page.slice(me.start, me.openEnd);
  const there = nodes.filter((x) => x.tag === me.tag && text.slice(x.start, x.openEnd) === head);
  const before = was.filter((x) => x.tag === me.tag && page.slice(x.start, x.openEnd) === head);
  const words = wordsOf(old);
  const scored = there.map((x) => [alike(words, wordsOf(text.slice(x.start, x.end))), x]).sort((a, b) => b[0] - a[0]);
  if (!scored.length || scored[0][0] < 0.5) return null;
  if (scored[1]?.[0] === scored[0][0]) {
    const twin = there.length === before.length ? there[before.indexOf(me)] : null;
    return scored.find(([s, x]) => s === scored[0][0] && x === twin)?.[1] || null;
  }
  return scored[0][1];
}

export function pencilEdits(text, edits, page = null) {
  let t = String(text ?? "");
  const outers = [], lost = [];
  for (const e of Array.isArray(edits) ? edits : []) {
    if (!e || typeof e.old !== "string" || !e.old || !Number.isInteger(e.n)) throw new PencilError("each edit is {n, old, inner}");
    // a hand edit is words and inline marks: no scripts, frames, styles or on…= handlers of its own
    // (in its tags: "one = two" among the words is only words)
    const tags = String(e.inner ?? "").replace(/<!--[\s\S]*?-->/g, "");
    if ((tags.match(/<[^>]*>?/g) || []).some((tag) => /^<\s*(script|iframe|object|embed|base|link|style|meta)\b|\son[a-z]+\s*=|javascript:/i.test(tag))
      || numbered(parse(tags)).some((n) => n.attrs.some((a) => /^on/i.test(a.name) || badUrl(a.name, a.value ?? "")))) throw new PencilError("a hand edit holds words and inline marks, not scripts or handlers");
    const near = Number(e.at) || 0;
    const { at, like } = locate(t, e.old, near, e.around);
    const { inner, self, nums } = expandInner(e.inner, e.old, e.n, e.nums);
    // what the person's page holds for it now: the next edit there is told apart from that
    const outer = e.old.slice(0, self.openEnd - self.start) + inner + e.old.slice(self.innerEnd - self.start);
    const nodes = numbered(parse(t));
    let node = at < 0 ? null : nodes.find((x) => x.start === at && x.end === at + e.old.length);
    const moved = !node;
    // the same edit sent again, when it arrived and its answer didn't: what it made stands where old stood
    const made = Array.isArray(e.around) && outer !== e.old ? locate(t, outer, near, e.around) : { at: -1 };
    if (made.at >= 0 && (moved ? made.like === e.around.join("").length : made.like > like)
      && nodes.some((x) => x.start === made.at && x.end === made.at + outer.length)) { outers.push({ n: e.n, outer, at: made.at, nums }); continue; }
    if (moved) {
      if (typeof page !== "string") throw new PencilError("those words changed since the page showed them; it shows the newest now");
      node = findAgain(t, nodes, page, e.n, e.old);
      if (!node) { lost.push({ n: e.n, mine: plain(inner), now: null }); continue; }
    }
    // never inside a drawing: the stored page holds a drawing's placeholder, not what its script drew
    for (let p = node; p && p.tag !== "#root"; p = p.parent) if (attr(p, "data-draw")) throw new PencilError("A drawing's words come from its script. Ask your agent to change them.");
    let put = inner;
    const now = t.slice(node.openEnd, node.innerEnd);
    if (moved && e.over !== textHash(now)) {
      put = mergeWords(e.old.slice(self.openEnd - self.start, self.innerEnd - self.start), inner, now);
      if (put == null) { lost.push({ n: e.n, mine: plain(inner), now: plain(now), hash: textHash(now) }); continue; }
    }
    t = t.slice(0, node.openEnd) + put + t.slice(node.innerEnd);
    outers.push({ n: e.n, outer, at: node.start, nums, ...(moved ? { moved } : {}) });
  }
  if (lost.length) throw Object.assign(new PencilError("those words changed since the page showed them, or are gone; nothing was written"), { lost });
  // Words only: every script and style of the page is still what it was.
  const code = (s) => numbered(parse(s)).filter((x) => x.tag === "script" || x.tag === "style").map((x) => s.slice(x.start, x.end)).join("\n");
  if (code(t) !== code(String(text ?? ""))) throw new PencilError("a hand edit changes words, not scripts or styles");
  return { text: t, outers };
}

export { escText };
