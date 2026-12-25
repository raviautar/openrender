// The longest common subsequence of two key lists: [[i, j], ...]; weigh(key): what a match is worth

export function lcs(a, b, weigh = null) {
  const pairs = [];
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) { pairs.push([s, s]); s++; }
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const A = a.slice(s, a.length - e), B = b.slice(s, b.length - e);
  const n = A.length, m = B.length;
  if (n && m) {
    if (n * m > 4e6) {
      // Too big to compare every pair: match equal keys in order (each key's next place in B looked up, not searched for,
      // so a list whose keys all changed takes n + m steps and not n x m).
      const at = new Map();
      for (let k = 0; k < m; k++) { const l = at.get(B[k]); if (l) l.push(k); else at.set(B[k], [k]); }
      const next = new Map();
      let j = 0;
      for (let i = 0; i < n && j < m; i++) {
        const l = at.get(A[i]);
        if (!l) continue;
        let c = next.get(A[i]) || 0;
        while (c < l.length && l[c] < j) c++;
        next.set(A[i], c);
        if (c < l.length) { pairs.push([s + i, s + l[c]]); j = l[c] + 1; }
      }
    } else {
      const W = m + 1;
      const t = new Uint32Array((n + 1) * W), w = weigh && A.map(weigh);
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
        t[i * W + j] = A[i] === B[j] ? t[(i + 1) * W + j + 1] + (w ? w[i] : 1) : Math.max(t[(i + 1) * W + j], t[i * W + j + 1]);
      }
      let i = 0, j = 0;
      while (i < n && j < m) {
        if (A[i] === B[j]) { pairs.push([s + i, s + j]); i++; j++; }
        else if (t[(i + 1) * W + j] >= t[i * W + j + 1]) i++;
        else j++;
      }
    }
  }
  for (let k = 0; k < e; k++) pairs.push([a.length - e + k, b.length - e + k]);
  return pairs;
}
