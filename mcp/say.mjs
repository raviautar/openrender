// What a tool answers, as JSON an agent reads: anything short on one line, the rest a line per part. A list of forty
// slides costs half the tokens it does with every field on a line of its own.
const WIDE = 140;

export function say(v, at = "") {
  const one = flat(v);
  if (one == null || at.length + one.length <= WIDE || v == null || typeof v !== "object") return one ?? "null";
  const inner = at + " ";
  const list = Array.isArray(v) ? v.map((x) => say(x ?? null, inner))
    : Object.entries(plain(v)).filter(([, x]) => flat(x) != null).map(([k, x]) => `${JSON.stringify(k)}: ${say(x, inner)}`);
  const [a, b] = Array.isArray(v) ? "[]" : "{}";
  return `${a}\n${list.map((x) => inner + x).join(",\n")}\n${at}${b}`;
}

const plain = (v) => (typeof v.toJSON === "function" ? v.toJSON() : v);
// On one line, with a space after each colon and comma; undefined for what JSON leaves out.
function flat(v) {
  if (v == null || typeof v !== "object") return JSON.stringify(v);
  const x = plain(v);
  if (x == null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map((y) => flat(y) ?? "null").join(", ")}]`;
  return `{${Object.entries(x).map(([k, y]) => [k, flat(y)]).filter(([, y]) => y !== undefined).map(([k, y]) => `${JSON.stringify(k)}: ${y}`).join(", ")}}`;
}
