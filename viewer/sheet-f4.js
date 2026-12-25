// F4 on a formula: the reference at caret p goes A1, $A$1, A$1, $A1 and back -> {value, at}, or null when none is
// there. A sheet's name that looks like a cell (Q1 in =Q1!A1) is a name, not a reference, so it's left as it is.
export function cycleRef(v, p) {
  const re = /(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\w(!'])/gi;
  let m;
  while ((m = re.exec(v))) {
    if (p < m.index || p > m.index + m[0].length) continue;
    if (m.index > 0 && /[\w.']/.test(v[m.index - 1]) && v[m.index - 1] !== "$") continue;
    const st = (m[1] ? 2 : 0) + (m[3] ? 1 : 0);   // 0 A1, 3 $A$1, 1 A$1, 2 $A1
    const next = { 0: 3, 3: 1, 1: 2, 2: 0 }[st];
    const ref = `${next & 2 ? "$" : ""}${m[2]}${next & 1 ? "$" : ""}${m[4]}`;
    return { value: v.slice(0, m.index) + ref + v.slice(m.index + m[0].length), at: m.index + ref.length };
  }
  return null;
}
