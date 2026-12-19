// Comparing two texts line by line: the changes between versions of a code render, and the merge of two people's
// edits to the same text. Runs in Node and in the browser. No dependencies.

const linesOf = (t) => { const a = String(t ?? "").replace(/\r\n/g, "\n").split("\n"); if (a.length && a[a.length - 1] === "") a.pop(); return a; };

// The matching runs between two lists: [{a, b, n}] in order, ending with {a: a.length, b: b.length, n: 0}.
// Myers' shortest edit, on lines, after the same start and end are taken off. A pair too far apart to compare in
// reasonable time (maxD) counts as replaced whole between those.
export function matches(a, b, maxD = 2500) {
  const out = [];
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let ea = a.length, eb = b.length;
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; }
  if (s) out.push({ a: 0, b: 0, n: s });
  const N = ea - s, M = eb - s;
  if (N && M) {
    const limit = Math.min(N + M, maxD);
    const off = limit + 1;
    let V = new Int32Array(2 * limit + 3);
    const trace = [];
    let found = -1;
    outer: for (let d = 0; d <= limit; d++) {
      trace.push(V.slice(off - d - 1, off + d + 2));
      for (let k = -d; k <= d; k += 2) {
        let x = k === -d || (k !== d && V[off + k - 1] < V[off + k + 1]) ? V[off + k + 1] : V[off + k - 1] + 1;
        let y = x - k;
        while (x < N && y < M && a[s + x] === b[s + y]) { x++; y++; }
        V[off + k] = x;
        if (x >= N && y >= M) { found = d; break outer; }
      }
    }
    if (found >= 0) {
      const runs = [];
      let x = N, y = M;
      for (let d = found; d > 0; d--) {
        const row = trace[d], at = (k) => row[k + d + 1];
        const k = x - y;
        const pk = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
        const px = at(pk), py = px - pk;
        const sx = pk === k + 1 ? px : px + 1;      // after the one insert or delete
        if (x > sx) runs.push({ a: s + sx, b: s + sx - k, n: x - sx });
        x = px; y = py;
      }
      if (x > 0) runs.push({ a: s, b: s, n: x });
      out.push(...runs.reverse());
    }
  }
  if (a.length - ea) out.push({ a: ea, b: eb, n: a.length - ea });
  out.push({ a: a.length, b: b.length, n: 0 });
  // Runs that touch are one.
  const joined = [];
  for (const r of out) {
    const l = joined[joined.length - 1];
    if (l && r.n && l.a + l.n === r.a && l.b + l.n === r.b) l.n += r.n;
    else joined.push({ ...r });
  }
  return joined;
}

// Every line of both texts in reading order: [{op: " " | "-" | "+", text, a?, b?}], a and b its line number (from 1)
// in the old and the new text.
export function diffLines(oldText, newText) {
  const a = linesOf(oldText), b = linesOf(newText);
  const out = [];
  let i = 0, j = 0;
  for (const m of matches(a, b)) {
    while (i < m.a) { out.push({ op: "-", text: a[i], a: i + 1 }); i++; }
    while (j < m.b) { out.push({ op: "+", text: b[j], b: j + 1 }); j++; }
    for (let k = 0; k < m.n; k++) { out.push({ op: " ", text: a[i], a: i + 1, b: j + 1 }); i++; j++; }
  }
  return out;
}

export function countChanges(oldText, newText) {
  let added = 0, removed = 0;
  for (const l of diffLines(oldText, newText)) { if (l.op === "+") added++; else if (l.op === "-") removed++; }
  return { added, removed };
}

// The diff in parts, each with a few unchanged lines around it: [{a, b, lines}], a and b the first line numbers.
export function hunks(lines, around = 3) {
  const out = [];
  let cur = null, quiet = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.op !== " ") {
      if (!cur) { cur = { from: Math.max(out.length ? out[out.length - 1].to : 0, i - around), to: 0 }; out.push(cur); }
      quiet = 0;
      cur.to = i + 1;
    } else if (cur && ++quiet > 2 * around) { cur.to = Math.min(lines.length, cur.to + around); cur = null; quiet = 0; }
  }
  if (cur) cur.to = Math.min(lines.length, cur.to + around);
  return out.map((h) => {
    const part = lines.slice(h.from, h.to);
    return { a: part.find((l) => l.a)?.a ?? 1, b: part.find((l) => l.b)?.b ?? 1, lines: part, from: h.from, to: h.to };
  });
}

// As text, the way `diff -u` writes it.
export function unified(oldText, newText, { from = "before", to = "after" } = {}) {
  const hs = hunks(diffLines(oldText, newText));
  if (!hs.length) return "";
  const out = [`--- ${from}`, `+++ ${to}`];
  for (const h of hs) {
    const na = h.lines.filter((l) => l.op !== "+").length, nb = h.lines.filter((l) => l.op !== "-").length;
    out.push(`@@ -${na ? h.a : 0},${na} +${nb ? h.b : 0},${nb} @@`, ...h.lines.map((l) => l.op + l.text));
  }
  return out.join("\n") + "\n";
}

// Two edits of the same text put together: {text} when they touch different lines, {conflict: true} when both
// changed the same ones (or lines right beside each other).
export function merge3(base, mine, theirs) {
  if (mine === theirs || theirs === base) return { text: mine };
  if (mine === base) return { text: theirs };
  const split = (t) => String(t).split("\n");
  const o = split(base), m = split(mine), t = split(theirs);
  const edits = (x) => {
    const out = [];
    let i = 0, j = 0;
    for (const r of matches(o, x)) {
      if (r.a > i || r.b > j) out.push({ a: i, b: r.a, lines: x.slice(j, r.b) });
      i = r.a + r.n; j = r.b + r.n;
    }
    return out;
  };
  const em = edits(m), et = edits(t);
  const all = [];
  let i = 0, k = 0;
  while (i < em.length || k < et.length) {
    const x = em[i], y = et[k];
    if (x && y) {
      if (x.a === y.a && x.b === y.b && x.lines.join("\n") === y.lines.join("\n")) { all.push(x); i++; k++; continue; }
      if (x.a <= y.b && y.a <= x.b) return { conflict: true };
    }
    if (!y || (x && x.a < y.a)) { all.push(x); i++; } else { all.push(y); k++; }
  }
  const out = [];
  let at = 0;
  for (const e of all) { out.push(...o.slice(at, e.a), ...e.lines); at = e.b; }
  out.push(...o.slice(at));
  return { text: out.join("\n") };
}
