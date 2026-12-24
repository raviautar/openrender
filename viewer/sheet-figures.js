// A number on a slide that comes from a sheet: an element that holds only words, with data-oa-from naming a cell or a sum
// of a range, e.g. <p class="t-display" data-oa-from='{"sheet": "<id>", "cell": "E11"}'></p> or, in a sentence,
// <span data-oa-from='{"sheet": "<id>", "sum": "B2:B11"}'></span>. Written empty, it gets the sheet's number (as the sheet
// shows it; a sum of the values the cells hold, in the look of the cells it adds up). The slide keeps where it came from: when the sheet says otherwise
// the deck says so (staleFigures) and takes the new one in (setFigure). Runs in Node (the MCP tools) and in the browser.
//
// from: {sheet: its id, tab?: a tab's name, cell: "E11"} or {sheet, tab?, sum: "B2:B11"}

const unesc = (s) => String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const escText = (s) => String(s ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const CELL = /^\$?[A-Z]{1,3}\$?\d{1,7}$/i, RANGE = /^\$?[A-Z]{1,3}\$?\d{1,7}:\$?[A-Z]{1,3}\$?\d{1,7}$/i;

// An element with data-oa-from and only words in it: {at, end, open (its opening tag), tag, text (as shown), from}.
export function figureTags(html) {
  const out = [], re = /<([a-z][\w-]*)\b([^>]*?\sdata-oa-from\s*=\s*("[^"]*"|'[^']*')[^>]*)>([^<]*)<\/\1\s*>/gi;
  for (let m; (m = re.exec(html));) {
    let from = null;
    try { from = fromOf(JSON.parse(unesc(m[3].slice(1, -1)))); } catch {}
    out.push({ at: m.index, end: m.index + m[0].length, open: `<${m[1]}${m[2]}>`, tag: m[1], text: unesc(m[4]).replace(/\s+/g, " ").trim(), from });
  }
  return out;
}

export function fromOf(f) {
  if (!f || typeof f !== "object" || typeof f.sheet !== "string" || !f.sheet) return null;
  const tab = typeof f.tab === "string" && f.tab ? { tab: f.tab } : {};
  if (typeof f.cell === "string" && CELL.test(f.cell.trim())) return { sheet: f.sheet, ...tab, cell: f.cell.trim().replace(/\$/g, "").toUpperCase() };
  if (typeof f.sum === "string" && RANGE.test(f.sum.trim())) return { sheet: f.sheet, ...tab, sum: f.sum.trim().replace(/\$/g, "").toUpperCase() };
  return null;
}
const named = (f) => f.cell || `the sum of ${f.sum}`;

// "€ 1,234.5" -> {n: 1234.5, pre: "€ ", post: "", comma: true, dp: 1}; "(300)" and "-€ 300" are below zero (neg). null when it isn't a number.
export function numberIn(s) {
  const m = /^(\D*?)(-?[\d.,]*\d)(\D*)$/.exec(String(s ?? "").trim());
  if (!m) return null;
  const raw = m[2], comma = /,\d{3}(\D|$)/.test(raw), n = Number(raw.replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  const neg = n < 0 || /[-\u2212]/.test(m[1]) || (m[1].includes("(") && m[3].includes(")"));
  return { n: neg ? -Math.abs(n) : n, pre: m[1], post: m[3], comma, dp: (raw.split(".")[1] || "").length, neg };
}
const digitsOf = (n, like) => {
  const dp = Math.min(6, like?.dp || 0);
  return like?.comma ? Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp }) : Math.abs(n).toFixed(dp);
};
// n in the look of the cells: a positive one in the first's, one below zero in the first negative cell's ("(850)", "-€850.00"),
// else with a "-" in front.
const shownAs = (n, like, negLike) => {
  if (n < 0 && negLike) return `${negLike.pre}${digitsOf(n, { ...negLike, dp: like.dp, comma: like.comma })}${negLike.post}`;
  const pos = like?.neg ? { pre: like.pre.replace(/[-\u2212(]/g, "").replace(/^\s+/, ""), post: like.post.replace(/\)/g, "") } : like;
  return `${n < 0 ? "-" : ""}${pos?.pre || ""}${digitsOf(n, like)}${pos?.post || ""}`;
};

// get(sheet, tab, range) -> rows as shown, or {rows, values}: the values the cells hold (numbers as numbers), what a sum adds up.
const read = async (get, from) => {
  const got = await get(from.sheet, from.tab || null, from.cell || from.sum);
  return Array.isArray(got) || !got ? { rows: got || [], values: null } : { rows: got.rows || [], values: got.values || null };
};

// What the sheet says now, as words: a cell as it is shown; a sum of the values the cells hold (never of their look), shown
// in the look of its first number, with as many decimals as the most precise.
export async function valueOf(from, get) {
  const { rows, values } = await read(get, from);
  if (from.cell) {
    const v = rows?.[0]?.[0];
    if (v == null || String(v).trim() === "") throw new Error(`${from.cell} is empty`);
    return String(v);
  }
  let total, used;
  if (values) {
    const cells = values.flatMap((r, i) => (r || []).map((v, k) => ({ v, look: numberIn(rows[i]?.[k]) })));
    used = cells.filter((c) => typeof c.v === "number" && Number.isFinite(c.v));
    total = used.reduce((t, c) => t + c.v, 0);
    used = used.map((c) => c.look || { pre: "", post: "", comma: false, dp: decimals(c.v), neg: c.v < 0 });
    // (a cell shown as 12% holds 0.12)
    if (used.length && /%/.test(used[0].pre + used[0].post)) total *= 100;
  } else {
    used = rows.flat().map(numberIn).filter(Boolean);
    total = used.reduce((t, x) => t + x.n, 0);
  }
  if (!used.length) throw new Error(`nothing in ${from.sum} is a number`);
  const like = { ...used[0], dp: Math.max(...used.map((x) => x.dp)), comma: used.some((x) => x.comma) || Math.abs(total) >= 10000 };
  return shownAs(Math.round(total * 1e6) / 1e6, like, used.find((x) => x.neg && (x.pre || x.post)));
}
const decimals = (v) => Math.min(6, (String(Math.round(v * 1e6) / 1e6).split(".")[1] || "").length);

// Every empty figure in html filled from its sheet: {html, filled, problems}.
export async function fillFigures(html, { get } = {}) {
  const tags = figureTags(html).filter((t) => !t.text);
  if (!tags.length) return { html, filled: 0, problems: [] };
  let out = "", last = 0, filled = 0;
  const problems = [];
  for (const t of tags) {
    if (!t.from) { problems.push(`data-oa-from takes {"sheet": "<its id>", "cell": "E11"} or {"sheet", "sum": "B2:B11"}`); continue; }
    let v;
    try { v = await valueOf(t.from, get); } catch (e) { problems.push(`the number from ${t.from.sheet} ${named(t.from)}: ${e.message}`); continue; }
    out += html.slice(last, t.at) + t.open + escText(v) + `</${t.tag}>`;
    last = t.end;
    filled++;
  }
  return { html: out + html.slice(last), filled, problems };
}

// The figures in html whose sheet now says otherwise: [{index, from, text, now}] (now: null when it can't be read).
export async function staleFigures(html, get) {
  const out = [], tags = figureTags(html);
  for (let i = 0; i < tags.length; i++) {
    const t = tags[i];
    if (!t.from || !t.text) continue;
    let now = null;
    try { now = await valueOf(t.from, get); } catch {}
    if (now == null || now.replace(/\s+/g, " ").trim() !== t.text) out.push({ index: i, from: t.from, text: t.text, now });
  }
  return out;
}

// The index-th figure in html given the words now, its tag and attributes as they were.
export function setFigure(html, index, now) {
  const t = figureTags(html)[index];
  if (!t || now == null) return html;
  return html.slice(0, t.at) + t.open + escText(now) + `</${t.tag}>` + html.slice(t.end);
}

// In a few words, for the slide and for get_deck: "183 (E11) is 190 in the sheet now".
export const sayFigure = (f) => (f.now == null ? `${f.text} (${named(f.from)}) can't be read from the sheet now` : `${f.text} (${named(f.from)}) is ${f.now} in the sheet now`);
