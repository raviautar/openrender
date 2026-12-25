// Two people's changes to the same short words (a sticky, a note, a label), from the words both began with: both kept
// when they are in different places, or both put in at the same place (theirs first). null when they change the same
// words differently: then one has to win and the other be told. No dependencies; runs in Node and in browsers.
//
//   words3(base, mine, theirs) -> the words with both changes, or null

const tokens = (s) => String(s ?? "").match(/\s+|[^\s]+/g) || [];

// The longest run of tokens both have, as pairs of places [i in a, j in b].
function lcs(a, b) {
  if (a.length * b.length > 4e6) return null;
  const n = a.length, m = b.length, t = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[i] === b[j]) { out.push([i, j]); i++; j++; } else if (t[i + 1][j] >= t[i][j + 1]) i++; else j++;
  }
  return out;
}
// What other did to base: [{from, to, put}] in base's tokens.
function hunks(base, other) {
  const b = tokens(other), pairs = lcs(base, b);
  if (!pairs) return null;
  const out = [];
  let i = 0, j = 0;
  for (const [x, y] of [...pairs, [base.length, b.length]]) {
    if (x > i || y > j) out.push({ from: i, to: x, put: b.slice(j, y).join(""), toks: b.slice(j, y) });
    i = x + 1; j = y + 1;
  }
  return out;
}

// Words put in beside the same token (a space, say) can be told to stand before it or after it: told where they are clear
// of what the other changed, when there is such a place.
function clearOf(ins, other, B) {
  const { mine } = ins, inside = (f) => other.from < f && f < other.to;
  for (const step of [-1, 1]) {
    let f = ins.from, toks = ins.toks;
    while (inside(f) && (step < 0 ? B[f - 1] === toks.at(-1) : B[f] === toks[0])) { toks = step < 0 ? [toks.at(-1), ...toks.slice(0, -1)] : [...toks.slice(1), toks[0]]; f += step; }
    if (!inside(f)) return { from: f, to: f, put: toks.join(""), toks, ...(mine ? { mine } : {}) };
  }
  return ins;
}

export function words3(base, mine, theirs) {
  base = String(base ?? ""); mine = String(mine ?? ""); theirs = String(theirs ?? "");
  if (mine === theirs || theirs === base) return mine;
  if (mine === base) return theirs;
  const B = tokens(base), a = hunks(B, mine), b = hunks(B, theirs);
  if (!a || !b) return null;
  a.forEach((x, i) => b.forEach((y, k) => {
    if (x.from === x.to && y.from < y.to) a[i] = clearOf(a[i], y, B);
    if (y.from === y.to && x.from < x.to) b[k] = clearOf(b[k], x, B);
  }));
  const all = [...a.map((h) => ({ ...h, mine: true })), ...b];
  const both = new Set();
  for (const x of a) for (const y of b) {
    if (x.from === y.from && x.to === y.to && x.put === y.put) { all.splice(all.indexOf(y), 1); continue; }
    const inserts = x.from === x.to && y.from === y.to;
    if (inserts) continue;
    if (x.from < y.to && y.from < x.to) {
      if (x.put || y.put) return null;                          // the same words, changed both ways
      both.add(x.from).add(y.from);                             // (both only took words out: all of those go)
      continue;
    }
    // (put in right before words the other only took out: both hold)
    if (x.from === y.from && (x.from === x.to ? y.put : y.from === y.to && x.put)) return null;
  }
  all.sort((x, y) => x.from - y.from || x.to - y.to || (x.mine ? 1 : 0) - (y.mine ? 1 : 0));
  let out = "", at = 0, last = null;
  for (const h of all) {
    // (both wrote in the same empty place: two words, not one)
    if (last && last.to === h.from && h.from === h.to && last.put && h.put && !/\s$/.test(last.put) && !/^\s/.test(h.put)) out += " ";
    out += B.slice(at, h.from).join("") + h.put; at = Math.max(at, h.to);
    if (both.has(h.from) && /\S$/.test(out) && /^\S/.test(B[at] || "") && !all.some((o) => o.from > h.from && o.from < at)) out += " ";
    last = h;
  }
  out += B.slice(at).join("");
  // (no space twice, or at an end, that neither side has there)
  if (!/ {2}/.test(mine) && !/ {2}/.test(theirs)) out = out.replace(/ {2,}/g, " ");
  if (!/^\s/.test(mine) && !/^\s/.test(theirs)) out = out.replace(/^\s+/, "");
  if (!/\s$/.test(mine) && !/\s$/.test(theirs)) out = out.replace(/\s+$/, "");
  return out;
}
