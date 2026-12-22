// kept() as lib/turn-sheet.mjs wrote it into a dashboard's parts.js before 22 Dec 2026, for test/dash-remake.test.mjs.
function kept(rows, { cols, words, totals = [], maybe = [], fill = [], join, every = false }, places = []) {
  const nums = cols.filter((c) => !words.includes(c)), out = [];
  const zero = () => Object.fromEntries(nums.map((c) => [c, { n: 0, sum: 0, size: 0, top: -Infinity }]));
  const all = zero();
  let since = zero();      // since the last total
  const near = (s, size, x) => Math.abs(s - x) <= 1e-9 * Math.max(size, Math.abs(x));
  const isTotal = (r, at, last) => {
    const id = who(r, { cols, words });
    if (totals.includes(id) && (id || last())) return true;
    const said = words.map((c) => r[c]).filter((v) => typeof v === "string"), text = said.join(" ").toLowerCase();
    const bare = (re) => said.some((t) => ALL.test(t) || (re.test(t) && !/[\p{L}\d]/u.test(t.replace(re, " ").replace(/(19|20)\d\d/, ""))));
    const alone = bare(TOTAL), word = alone || TOTAL.test(text), mean = AVERAGE.test(text);
    if (!word && !mean && !(maybe.includes(id) && last())) return false;
    return nums.some((c) => {
      const x = r[c], a = all[c], b = since[c];
      if (typeof x !== "number") return false;
      // a total over its rows
      if (!at && alone) { const under = rows.slice(1).map((o) => o[c]).filter((v) => typeof v === "number"); if (under.length > 1 && near(under.reduce((p, q) => p + q, 0), under.reduce((p, q) => p + Math.abs(q), 0), x)) return true; }
      if (!a.n) return false;
      const half = 0.5 * 10 ** -(String(x).split(".")[1] || "").length;
      if (mean) {
        const v = out.map((o) => o[c]).filter((y) => typeof y === "number").sort((p, q) => p - q), mid = (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2;
        if ([a.sum / a.n, b.sum / b.n, mid].some((m) => Math.abs(m - x) <= Math.max(1e-9 * Math.abs(x), !last() ? 0 : bare(AVERAGE) ? Math.max(half, 0.05 * Math.abs(x)) : half))) return true;
      }
      if (!word && !maybe.includes(id)) return false;
      // of all the rows, or of those since the last total; typed, so maybe rounded
      if ([a, b].some((s) => s.n > 1 && (near(s.sum, s.size, x) || Math.abs(s.sum - x) <= Math.min((s.n + 1) * half, 0.02 * Math.abs(x))))) return true;
      if (a.n === 1 && alone && near(a.sum, a.size, x)) return true;
      // typed under the rows, and the rows changed since
      if (alone && a.n > 1 && x >= a.top && Math.abs(a.sum - x) <= 0.2 * a.sum && last()) return true;
      if (!word || !x) return false;
      for (let i = out.length - 1, n = 0, sum = 0, size = 0; i >= 0 && n < 5000; i--) {
        const o = out[i], v = o[c];
        if (typeof v !== "number") continue;
        n++; sum += v; size += Math.abs(v);
        if (near(sum, size, x) && (n > 1 || words.some((w) => typeof o[w] === "string" && o[w].length > 1 && text.includes(o[w].toLowerCase())))) return true;
      }
      return false;
    });
  };
  rows.forEach((row, i) => {
    const r = Object.fromEntries(cols.map((c) => [c, typeof row[c] === "string" ? row[c].trim() || null : row[c] ?? null]));
    if (cols.every((c) => r[c] == null)) return;
    const last = () => { for (let k = i + 1; k < rows.length; k++) { const x = who(rows[k], { cols, words }); if (!TOTAL.test(x) && !AVERAGE.test(x)) return false; } return true; };
    if (!every && isTotal(r, i, last)) { since = zero(); return; }
    for (const c of nums) if (typeof r[c] === "number") for (const s of [all[c], since[c]]) { s.n++; s.sum += r[c]; s.size += Math.abs(r[c]); s.top = Math.max(s.top, r[c]); }
    out.push(r); places.push(i);
  });
  for (const c of fill) { let was = null; for (const r of out) if (r[c] == null) r[c] = was; else was = r[c]; }
  if (join) for (const r of out) r[join[2]] = r[join[0]] == null ? null : [r[join[0]], r[join[1]]].filter((v) => v != null).join(" ");
  return out;
}