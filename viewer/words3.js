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
    if (x > i || y > j) out.push({ from: i, to: x, put: b.slice(j, y).join("") });
    i = x + 1; j = y + 1;
  }
  return out;
}

export function words3(base, mine, theirs) {
  base = String(base ?? ""); mine = String(mine ?? ""); theirs = String(theirs ?? "");
  if (mine === theirs || theirs === base) return mine;
  if (mine === base) return theirs;
  const B = tokens(base), a = hunks(B, mine), b = hunks(B, theirs);
  if (!a || !b) return null;
  const all = [...a.map((h) => ({ ...h, mine: true })), ...b];
  for (const x of a) for (const y of b) {
    if (x.from === y.from && x.to === y.to && x.put === y.put) { all.splice(all.indexOf(y), 1); continue; }
    const inserts = x.from === x.to && y.from === y.to;
    if (inserts) continue;
    if (x.from < y.to && y.from < x.to) return null;            // the same words, changed both ways
    if (x.from === y.from && (x.from === x.to || y.from === y.to)) return null;
  }
  all.sort((x, y) => x.from - y.from || x.to - y.to || (x.mine ? 1 : 0) - (y.mine ? 1 : 0));
  let out = "", at = 0;
  for (const h of all) { out += B.slice(at, h.from).join("") + h.put; at = Math.max(at, h.to); }
  out += B.slice(at).join("");
  // (no space at an end that neither side has there)
  if (!/^\s/.test(mine) && !/^\s/.test(theirs)) out = out.replace(/^\s+/, "");
  if (!/\s$/.test(mine) && !/\s$/.test(theirs)) out = out.replace(/\s+$/, "");
  return out;
}
