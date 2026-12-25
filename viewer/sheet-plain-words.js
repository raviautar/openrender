// A formula typed in plain words ("=total of the north column"), told from one that is a formula: the page offers to ask
// the agent for it, instead of saving #NAME? (viewer/sheet-fix.js).
//
//   plainWords("=total of north", known) -> "total of north" | null     known(name): a name or a table the sheet has

const CELL = /^\$?[A-Z]{1,3}\$?\d+$/i, COLUMN = /^\$?[A-Z]{1,3}$/;
// Two words side by side with only a space between them, one of them nothing the sheet knows: no formula reads like that
// (a space between two ranges is where they cross).
export function plainWords(text, known = () => false) {
  const t = String(text ?? "").trim(), said = t.slice(1).trim();
  if (!t.startsWith("=") || said.length > 300) return null;
  const bare = said.replace(/"(?:[^"]|"")*"?/g, "0").replace(/'(?:[^']|'')*'!/g, "").replace(/\[[^\]]*\]?/g, "");
  const words = [...bare.matchAll(/[\p{L}\p{N}_$.:!]+/gu)].map((m) => ({ w: m[0], at: m.index, end: m.index + m[0].length }));
  const strange = (x) => /^\p{L}/u.test(x.w) && bare[x.end] !== "(" && !/^(true|false)$/i.test(x.w) && !x.w.split(/[:!]/).every((p) => CELL.test(p) || COLUMN.test(p) || known(p));
  return words.some((b, i) => i && /^\s+$/.test(bare.slice(words[i - 1].end, b.at)) && (strange(words[i - 1]) || strange(b))) ? said : null;
}
