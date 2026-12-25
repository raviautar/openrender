// Your renders: what the list shows and in which order. Plain JavaScript, so the tests run it in Node.

export const KIND_LABEL = {
  design: "Design", doc: "Doc", whiteboard: "Whiteboard", slides: "Slides", sheet: "Sheet", data: "Dashboard", "design-system": "Design system",
};
const KIND_MANY = {
  design: "designs", doc: "docs", whiteboard: "whiteboards", slides: "slides", sheet: "sheets", data: "dashboards", "design-system": "design systems",
};
// The kinds in one order everywhere (the laptop's home uses it too), whatever order the renders came in.
const KIND_ORDER = ["doc", "slides", "sheet", "design", "data", "whiteboard", "design-system"];

// A kind this page doesn't know yet goes by its own name: "code" is Code.
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : undefined);
export const kindLabel = (type) => own(KIND_LABEL, type) || (type ? type[0].toUpperCase() + type.slice(1).replaceAll("-", " ") : "Render");
export const kindsOf = (items) => [...new Set(items.map((r) => r.type))].sort((a, b) => (KIND_ORDER.indexOf(a) + 1 || 99) - (KIND_ORDER.indexOf(b) + 1 || 99));

export const SORTS = { recent: "Last edited", opened: "Last opened", made: "Newest made", name: "Name", oldest: "Oldest first" };
export const CHANGED = { any: "Any time", today: "Today", week: "Last 7 days", month: "Last 30 days" };
export const VIEWS = { grid: "Grid", list: "List" };
const DAY = 86400000;

// What's picked: types ([]: all), only pinned ones, changed within, the order, and grid or list (null: whichever suits
// the screen).
export const FRESH = { types: [], pinned: false, agent: false, asks: false, maker: null, changed: "any", sort: "recent", view: null };

// What this browser kept last time, as JSON; anything unreadable falls back to the default.
export function readChoice(text, oldSort = null) {
  let c = null;
  try { c = JSON.parse(text || "null"); } catch {}
  if (!c || typeof c !== "object") c = { sort: oldSort };
  const one = (map, v, or) => (typeof v === "string" && Object.hasOwn(map, v) ? v : or);
  return {
    types: Array.isArray(c.types) ? [...new Set(c.types.filter((t) => typeof t === "string"))] : [],
    pinned: c.pinned === true,
    agent: c.agent === true,
    asks: c.asks === true,
    maker: typeof c.maker === "string" && c.maker.length <= 60 ? c.maker : null,
    changed: one(CHANGED, c.changed, "any"),
    sort: one(SORTS, c.sort, "recent"),
    view: one(VIEWS, c.view, null),
  };
}

export const toggleType = (types, t) => (types.includes(t) ? types.filter((x) => x !== t) : [...types, t]);
// The picked types that are still among the renders: one whose last render went hides nothing.
export const typesOn = (choice, kinds) => choice.types.filter((t) => kinds.includes(t));
// How many filters narrow the list (order and view don't).
export const filtersOn = (choice, kinds) => typesOn(choice, kinds).length + Number(choice.pinned) + Number(!!choice.agent) + Number(!!choice.asks) + Number(choice.maker != null) + Number(choice.changed !== "any");

// The filters in words: "docs and sheets, pinned, changed in the last 7 days".
export function inWords(choice, kinds) {
  const names = kinds.filter((k) => choice.types.includes(k)).map((k) => own(KIND_MANY, k) || kindLabel(k).toLowerCase());
  const types = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  const changed = { today: "changed today", week: "changed in the last 7 days", month: "changed in the last 30 days" }[choice.changed];
  return [types, choice.pinned && "pinned", choice.agent && "changed last by an agent", choice.asks && "where an agent asks you something", choice.maker != null && (choice.maker ? `made by ${choice.maker}` : "made by you"), changed].filter(Boolean).join(", ");
}

// Case and accents aside, as the search inside renders does.
const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const time = (iso) => new Date(iso || 0).getTime() || 0;
// Who made it: the agent's name ("Agent" when it gave none), "" when the person did, null when the card doesn't say yet
// (host.mjs puts it in the card, from the render's artifact.json; an old card gets it the next time the list is read).
export const makerOf = (r) => (typeof r.card?.maker === "string" ? r.card.maker : null);
// The makers to pick from, the person first, then the agents by how many they made; none when there's only one.
export function makersOf(items) {
  const n = new Map();
  for (const r of items) { const m = makerOf(r); if (m != null) n.set(m, (n.get(m) || 0) + 1); }
  if (n.size < 2) return [];
  return [...n.keys()].sort((a, b) => Number(a !== "") - Number(b !== "") || n.get(b) - n.get(a) || a.localeCompare(b));
}
// Changed last by an agent: its change is the render's last write. host.mjs puts it in the card, which every save
// writes again, so a person's edit after it takes it off.
export const byAgent = (r) => !!r.card?.by?.name;
// An agent asks him something there and waits for his answer (host.mjs: the card's asks, gone once he answers).
export const asksYou = (r) => (r.card?.asks?.n || 0) > 0;

// Within the week, a time as the day is said ("what did I do on Tuesday"), in this computer's days: "yesterday" or the
// day's name ("Tuesday"); null before yesterday's day began, or a week or more back. The laptop's viewer/ui.js relTime
// says the same.
export function dayWord(iso, now = Date.now()) {
  const d = new Date(iso), n = new Date(now);
  if (Number.isNaN(+d)) return null;
  const days = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / DAY);
  return days === 1 ? "yesterday" : days > 1 && days < 7 ? d.toLocaleDateString("en-US", { weekday: "long" }) : null;
}

function changedSince(changed, now) {
  if (changed === "today") { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); }
  return changed === "week" ? now - 7 * DAY : changed === "month" ? now - 30 * DAY : -Infinity;
}

// The renders to show. inside: the ids the server found the words in, or null while it hasn't said; a name that holds
// them counts at once.
export function filterRenders(items, { choice, q = "", inside = null, now = Date.now() }) {
  const types = typesOn(choice, kindsOf(items)), since = changedSince(choice.changed, now);
  // (a maker none of them has any more, their last one gone, narrows nothing, as a type does)
  const maker = choice.maker != null && items.some((r) => makerOf(r) === choice.maker) ? choice.maker : null;
  const words = fold(q).split(/\s+/).filter(Boolean);
  return items.filter((r) => (!types.length || types.includes(r.type)) && (!choice.pinned || r.pinned) && (!choice.agent || byAgent(r)) && (!choice.asks || asksYou(r)) && (maker == null || makerOf(r) === maker) && time(r.updatedAt) >= since
    && (words.every((w) => fold(`${r.title} ${r.summary || ""} ${kindLabel(r.type)}`).includes(w)) || !!inside?.has(r.id)));
}

// A render made without a name ("Untitled", "Untitled doc").
export const titled = (r) => !!r.title?.trim() && !/^Untitled( \w+)?$/.test(r.title.trim());

// Pinned ones first, then the order picked. By name: titled ones A to Z, then the untitled ones ("Doc, 17 Dec 17:34")
// oldest first, as their names read. Last opened: ones never opened come last.
export function sortRenders(items, sort) {
  const made = (r) => time(r.createdAt || r.updatedAt), changed = (a, b) => time(b.updatedAt) - time(a.updatedAt);
  const by = {
    name: (a, b) => Number(!titled(a)) - Number(!titled(b)) || (titled(a) ? a.title.localeCompare(b.title, "en", { sensitivity: "base", numeric: true }) : made(a) - made(b)),
    oldest: (a, b) => made(a) - made(b),
    made: (a, b) => made(b) - made(a),
    opened: (a, b) => time(b.openedAt) - time(a.openedAt) || changed(a, b),
    recent: changed,
  };
  return [...items].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || by[sort](a, b));
}

// A day in the search ("tuesday"): what was made, changed or opened then first (the server marks it then), in the order
// chosen, then what only has the words ("Tuesday staff rota"), which came first when it was changed since.
export function dayFirst(list, hits) {
  const at = (r) => { const h = hits?.get(r.id); return h?.named ? 0 : h?.then ? 1 : 2; };
  return [0, 1, 2].flatMap((n) => list.filter((r) => at(r) === n));
}

// A found text as pieces, matched or not, to show without any markup in it: [{text, match}].
export function segments(text, marks) {
  const out = [];
  let at = 0;
  for (const [from, to] of marks || []) {
    const s = Math.max(at, from), e = Math.min(text.length, to);
    if (!(e > s)) continue;
    if (s > at) out.push({ text: text.slice(at, s), match: false });
    out.push({ text: text.slice(s, e), match: true });
    at = e;
  }
  if (at < text.length) out.push({ text: text.slice(at), match: false });
  return out;
}

// What a found piece is, before its words: a comment says it's one, and whose.
export const hitLabel = (hit) => [{ comment: "Comment", chat: "Chat" }[hit.kind], hit.where].filter(Boolean).join(" · ");

// The time a list in that order goes by: when it was edited, opened or made (null: never opened). Name: none.
export function timeOf(r, sort) {
  if (sort === "name") return null;
  return sort === "opened" ? r.openedAt || null : sort === "oldest" || sort === "made" ? r.createdAt || r.updatedAt : r.updatedAt;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
// The heading a time goes under, in this computer's days, as Drive and claude.ai split a list: Today, Yesterday, Earlier
// this week, Last week, Earlier this month, then the month ("November", with its year when it's another year's). A week
// starts on Monday.
// utc: UTC's days, for the server's page, which the browser's first look must match; then the browser's own.
export function dayHeading(iso, now = Date.now(), utc = false) {
  const d = new Date(iso), n = new Date(now);
  if (Number.isNaN(+d)) return "Earlier";
  const Y = (x) => (utc ? x.getUTCFullYear() : x.getFullYear()), M = (x) => (utc ? x.getUTCMonth() : x.getMonth()), D = (x) => (utc ? x.getUTCDate() : x.getDate());
  const day = (x) => Date.UTC(Y(x), M(x), D(x));
  const days = Math.round((day(n) - day(d)) / DAY);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  const weekday = utc ? n.getUTCDay() : n.getDay(), monday = day(n) - ((weekday + 6) % 7) * DAY;
  if (day(d) >= monday) return "Earlier this week";
  if (day(d) >= monday - 7 * DAY) return "Last week";
  if (Y(d) === Y(n) && M(d) === M(n)) return "Earlier this month";
  return Y(d) === Y(n) ? MONTHS[M(d)] : `${MONTHS[M(d)]} ${Y(d)}`;
}

// The headings of a list as shown: the heading before each render where it changes, else null. Pinned ones are first
// in every order and go under "Pinned"; none for an order by name, or while words are searched (by how well they match).
export function headingsOf(items, sort, now = Date.now(), searching = false, utc = false) {
  if (sort === "name" || searching) return items.map(() => null);
  let last = null;
  return items.map((r) => {
    const t = timeOf(r, sort), h = r.pinned ? "Pinned" : t ? dayHeading(t, now, utc) : "Never opened";
    if (h === last) return null;
    last = h;
    return h;
  });
}
