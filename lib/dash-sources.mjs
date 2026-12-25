// OpenRender dashboards: where the numbers come from. Each dataset's source runs here, on the server, and gives
// what the page gets: {status, columns, rows, truncated, message, value?}. No dependencies; node:sqlite only when a
// sqlite source runs, and only where Node has it.
//
// Sources (source.kind):
//   file    {url, name, format: csv|tsv|json|text}   an uploaded file (project/blobs/<hash>, named by /_blob/<hash>)
//   sheet   {artifact, sheet?, range?}              live rows from an OpenRender sheet, values worked out
//   url     {url, format?: json|csv, headers?}       fetched here: http and https only, 15 s, 5 MB, private
//                                                  addresses refused unless the host is in OPENRENDER_DATA_HOSTS
//   sqlite  {file, query}                           a read-only query on a file under OPENRENDER_DATA_SQL_DIR
//   store   {path}                                  saved rows (lib/dash.mjs keeps them)
//
// Filters: {{name}} in a url, a sheet's range or a sqlite query is filled with the view's value, after source.rules
// (one small JSON Schema per name) said yes. A value a rule refuses never runs. In sqlite a value is a bound
// parameter, never text: a list is one for each item, as IN ({{name}}) takes it, and null is NULL. In a url it is
// percent-encoded.

import fs from "./files.mjs";
import path from "node:path";
import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import { isUtf8 } from "node:buffer";
import { oldLetters } from "../viewer/old-letters.js";
import { parseDelimited, guardCell, unguardCell } from "../viewer/sheet-io.js";
import { own } from "../viewer/own.js";
import { isPrivateAddress, resolvePublic, lookupOf } from "./net-guard.mjs";
export { isPrivateAddress };

export const KINDS = ["file", "sheet", "url", "sqlite", "store"];
export const DATASET_ID = /^(?!__proto__$)[A-Za-z0-9_-]{1,64}$/;
export const FILTER_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const BLANK = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
export const MAX_ROWS = 50000;
// A file source's later files (source.more): how many, and how many bytes all its files come to
export const MORE_FILES = 1000, MORE_BYTES = 16 << 20;
const URL_TIMEOUT = 15000;
const URL_MAX = 5 << 20;

export class SourceError extends Error {
  constructor(message, status = "error") { super(message); this.status = status; }
}

// ---------- bytes as text

const CP1252 = "€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ";
const charsetOf = (name) => { try { return new TextDecoder(name); } catch { return null; } };

// A file's or an answer's bytes as text, without its byte order mark. UTF-16 goes by its mark, or by every other byte
// being zero; UTF-8 is what reads as UTF-8, a stray broken byte aside; then the charset that came with it, if any;
// else it is what a spreadsheet saves as plain CSV: Japanese, Chinese, Korean or Russian where it looks like it
// (viewer/old-letters.js), Mac Roman where lines end in CR alone, else Windows-1252.
export function decodeText(bytes, charset = "") {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  const head = Math.min(b.length, 4096), zeros = [0, 0];
  for (let i = 0; i < head; i++) if (!b[i]) zeros[i % 2]++;
  const wide = (z, other) => z > head / 8 && z > other * 4;
  if ((b[0] === 0xff && b[1] === 0xfe) || wide(zeros[1], zeros[0])) return new TextDecoder("utf-16le").decode(b);
  if ((b[0] === 0xfe && b[1] === 0xff) || wide(zeros[0], zeros[1])) return new TextDecoder("utf-16be").decode(b);
  const t = new TextDecoder().decode(b);
  if (isUtf8(b)) return t;
  let good = 0, bad = 0;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); if (c === 0xfffd) bad++; else if (c > 127) good++; }
  if (good > bad) return t;
  const said = charset ? charsetOf(charset) : null;
  if (said && said.encoding !== "utf-8" && said.encoding !== "windows-1252") return said.decode(b);
  const old = said ? null : oldLetters(b);
  if (old) return new TextDecoder(old).decode(b);
  if (!said && b.includes(13) && !b.includes(10)) return new TextDecoder("macintosh").decode(b);
  // By hand: some versions of Node read 0x80 to 0x9f, the euro sign among them, as control characters.
  return b.toString("latin1").replace(/[\x80-\x9f]/g, (c) => CP1252[c.charCodeAt(0) - 0x80]);
}

// ---------- CSV

// Excel's own first line, sep=; says what separates the cells and is no row.
const SEP_LINE = /^\s*"?sep=([^\w\s"]|\t)"?[,;\t ]*(?:\r\n?|\n|$)/i;

// The delimiter: what a sep= line says, else whichever of comma, semicolon or tab the header has most of (outside
// quotes, which may hold line breaks); comma on a tie. Blank lines above the header don't count. A comma may also be in a
// heading ("Amount, EUR") or an amount of a semicolon file: where the header has both and every row has as many cells on
// the semicolon, it is the semicolon if the rows don't split as evenly on the comma, or if the header's commas all have a
// space behind them and the rows' all stand between digits.
export function sniffDelimiter(text) {
  const s = String(text).replace(/^\uFEFF/, "");
  const sep = SEP_LINE.exec(s);
  if (sep) return sep[1];
  const n = { ",": 0, ";": 0, "\t": 0 };
  let q = false, start = true, any = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') i++; else q = false; } continue; }
    if (ch === "\r" || ch === "\n") { if (any) break; start = true; continue; }
    if (ch === '"' && start) q = true;
    start = ch in n;
    if (start) n[ch]++;
    if (start || ch.trim()) any = true;
  }
  let best = ",";
  for (const d of [";", "\t"]) if (n[d] > n[best]) best = d;
  if (best !== "," || !n[";"] || !n[","]) return best;
  const part = s.length > 200000 ? s.slice(0, s.lastIndexOf("\n", 200000) + 1 || 200000) : s;
  const even = (d) => { const c = parseDelimited(part, d).filter((r) => r.some((x) => x.trim())).map((r) => r.length); return c[0] > 1 && c.length > 1 && c.every((x) => x === c[0]); };
  if (!even(";")) return best;
  const [head, ...rows] = part.replace(/"[^"]*"/g, "").split(/\r\n?|\n/).filter((l) => l.trim());
  return !even(",") || (!/,(?! )/.test(head) && !rows.some((l) => /(?<!\d),|,(?!\d)/.test(l))) ? ";" : best;
}

// Names for columns, each its own: a repeated one gets _2, _3 and so on, whichever no other column is called.
function uniqueNames(names) {
  const given = new Set(names), used = new Set();
  return names.map((name) => {
    let out = name;
    for (let k = 2; used.has(out) || (out !== name && given.has(out)); k++) out = `${name}_${k}`;
    used.add(out);
    return out;
  });
}

// Whether a quote that opens a cell is never closed, by parseDelimited's rules.
function quoteLeftOpen(s, delim) {
  for (let i = s.indexOf('"'); i >= 0; i = s.indexOf('"', i + 1)) {
    if (i && s[i - 1] !== delim && s[i - 1] !== "\r" && s[i - 1] !== "\n") continue;
    for (i = s.indexOf('"', i + 1); i >= 0 && s[i + 1] === '"'; i = s.indexOf('"', i + 2));
    if (i < 0) return true;
  }
  return false;
}

// {columns, rows, message?}: the header line, the first with something in it, names the columns; cells are text, an
// empty one, or one of only blanks, is null. A line with nothing in any of its cells is no row, unless there is only the one column. message says
// what of the file isn't in the rows as it was meant: cells past the last column, what follows a quote left open.
export function parseCsv(text, delim = sniffDelimiter(text)) {
  let s = String(text ?? "").replace(/^\uFEFF/, "");
  const sep = SEP_LINE.exec(s);
  if (sep) { s = s.slice(sep[0].length); delim = sep[1]; }
  const all = parseDelimited(s, delim).filter((r, i, a) => !(i === a.length - 1 && r.length === 1 && r[0] === "")).map((r) => r.map(unguardCell));
  const top = all.findIndex((r) => r.some((c) => c.trim()));
  if (top < 0) return { columns: [], rows: [] };
  const columns = uniqueNames(all[top].map((h, i) => h.trim() || `column${i + 1}`));
  const rows = [], at = (r) => r + (sep ? 2 : 1), said = [];   // at: the row's number in the file, as a spreadsheet counts
  let wide = 0, firstWide = 0;
  for (let r = top + 1; r < all.length; r++) {
    const line = all[r];
    if (line.length > columns.length && line.slice(columns.length).some((c) => c.trim())) { if (!wide++) firstWide = at(r); }
    if (columns.length > 1 && line.every((c) => !c.trim())) continue;
    rows.push(Object.fromEntries(columns.map((c, i) => [c, line[i]?.trim() ? line[i] : null])));
  }
  if (wide) said.push(wide === 1 ? `row ${firstWide} has more cells than the header has columns, and the extra ones are left out` : `${wide} rows have more cells than the header has columns, and the extra ones are left out (the first is row ${firstWide})`);
  if (quoteLeftOpen(s, delim)) said.push(`a quote in row ${at(all.length - 1)} is never closed, so all that follows it is in one cell`);
  return { columns, rows, ...(said.length ? { message: said.join("; ") } : {}) };
}

// Rows from a parsed JSON answer: a list of objects whose values are cells (text, number, true/false, null), bare or
// under rows, data or results. null when it isn't rows (it then loads as it came, for a loader). truncated: the answer
// says it goes on (has_more, or a next page); a total beside the rows says nothing, it may be their sum.
export function rowsOfJson(v) {
  const isCell = (x) => x == null || typeof x === "string" || typeof x === "number" || typeof x === "boolean";
  const isRow = (o) => o && typeof o === "object" && !Array.isArray(o) && Object.values(o).every(isCell);
  let list = null;
  if (Array.isArray(v)) list = v;
  else if (v && typeof v === "object") for (const k of ["rows", "data", "results"]) if (Array.isArray(v[k])) { list = v[k]; break; }
  if (!list || !list.every(isRow)) return null;
  const columns = [];
  const seen = new Set();
  for (const o of list) for (const k of Object.keys(o)) if (!seen.has(k)) { seen.add(k); columns.push(k); }
  return { columns, rows: list.map((o) => ({ ...o })), truncated: list !== v && goesOn(v) };
}
const goesOn = (v) => v.has_more === true || v.hasMore === true || ["next", "next_page", "next_cursor", "nextCursor", "nextPage", "nextPageToken", "next_page_token"].some((k) => (typeof v[k] === "string" && v[k] !== "") || (typeof v[k] === "number" && v[k] > 0));

// ---------- rules: a small JSON Schema per filter

const RULE_KEYS = new Set(["type", "enum", "pattern", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "items", "minItems", "maxItems", "minLength", "maxLength", "description", "format", "title", "default"]);

// The words a rule can't read (an unknown keyword spoils every rule of the source), or null.
export function ruleProblem(rule, name = "") {
  if (!rule || typeof rule !== "object" || Array.isArray(rule)) return `the rule for ${name} is not an object`;
  for (const k of Object.keys(rule)) if (!RULE_KEYS.has(k)) return `the rule for ${name} has a keyword this can't read: ${k}`;
  if (rule.pattern != null) {
    if (typeof rule.pattern !== "string") return `the pattern for ${name} is not text`;
    try { new RegExp(rule.pattern, "u"); } catch { return `the pattern for ${name} can't be read: ${rule.pattern}`; }
  }
  if (rule.items != null) return ruleProblem(rule.items, `${name}'s items`);
  return null;
}

// Whether a value passes its rule: null when it does, else why not.
export function checkRule(value, rule, name = "value") {
  const bad = ruleProblem(rule, name);
  if (bad) return bad;
  const t = rule.type;
  const types = Array.isArray(t) ? t : t ? [t] : null;
  const kind = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
  if (Array.isArray(value)) {
    if (types && !types.includes("array")) return `${name} takes one value, not a list`;
    if (!rule.items && !rule.enum && !types?.includes("array")) return `${name} takes one value, not a list`;
    if (rule.items) {
      if (rule.minItems == null) return `${name}'s rule needs minItems to say whether the list may be empty`;
      for (const x of value) { const e = checkRule(x, rule.items, `an item of ${name}`); if (e) return e; }
    } else if (rule.enum) {
      for (const x of value) if (!rule.enum.some((e) => e === x)) return `${name}: ${JSON.stringify(x)} is not one of ${rule.enum.map((e) => JSON.stringify(e)).join(", ")}`;
    }
    if (rule.minItems != null && value.length < rule.minItems) return `${name} needs at least ${rule.minItems} item${rule.minItems === 1 ? "" : "s"}`;
    if (rule.maxItems != null && value.length > rule.maxItems) return `${name} takes at most ${rule.maxItems} items`;
    return null;
  }
  if (rule.items && !types) return `${name} takes a list`;
  if (types) {
    const ok = types.some((ty) => ty === kind || (ty === "integer" && kind === "number" && Number.isInteger(value)) || (ty === "number" && kind === "number" && Number.isFinite(value)));
    if (!ok) return `${name} must be ${types.join(" or ")}, not ${kind === "string" ? "text" : kind}`;
  }
  if (rule.enum && !rule.enum.some((e) => e === value)) return `${name}: ${JSON.stringify(value)} is not one of ${rule.enum.map((e) => JSON.stringify(e)).join(", ")}`;
  if (rule.pattern != null) {
    if (typeof value !== "string") return `${name} must be text to match its pattern`;
    const re = new RegExp(`^(?:${rule.pattern})$`, "u");
    if (!re.test(value)) return `${name}: ${JSON.stringify(value)} doesn't match ${rule.pattern}`;
  }
  if (typeof value === "number") {
    if (rule.minimum != null && value < rule.minimum) return `${name} must be at least ${rule.minimum}`;
    if (rule.maximum != null && value > rule.maximum) return `${name} must be at most ${rule.maximum}`;
    if (rule.exclusiveMinimum != null && value <= rule.exclusiveMinimum) return `${name} must be more than ${rule.exclusiveMinimum}`;
    if (rule.exclusiveMaximum != null && value >= rule.exclusiveMaximum) return `${name} must be less than ${rule.exclusiveMaximum}`;
  } else if ((rule.minimum != null || rule.maximum != null) && !types) return `${name} must be a number`;
  if (typeof value === "string") {
    if (rule.minLength != null && value.length < rule.minLength) return `${name} is shorter than ${rule.minLength}`;
    if (rule.maxLength != null && value.length > rule.maxLength) return `${name} is longer than ${rule.maxLength}`;
  }
  return null;
}

// The {{names}} a source fills, in the fields that take them.
export function blanksOf(source) {
  const out = new Set();
  const scan = (s) => { if (typeof s === "string") for (const m of s.matchAll(BLANK)) out.add(m[1]); };
  if (!source || typeof source !== "object") return [];
  if (source.kind === "url") { scan(source.url); for (const v of Object.values(source.headers || {})) scan(v); }
  else if (source.kind === "sheet") { scan(source.range); scan(source.sheet); }
  else if (source.kind === "sqlite") scan(source.query);
  return [...out];
}

// A value as it goes into text: digits, true or false, a list joined by commas, an unset one as nothing.
export const textOf = (v) => (v == null ? "" : Array.isArray(v) ? v.map(textOf).join(",") : String(v));
const PLAIN = /^[^'"`\\‘’“”ʼ`´]*$/u;

// A picker gives every value as text. Where the rule or the default says the filter is a number, "10" is 10: in a query
// text and numbers don't compare. Only when no digit is lost, so 007 and 1e3 stay as they are.
function asNumber(v, rule, fallback) {
  if (Array.isArray(v)) return v.map((x) => asNumber(x, rule?.items || (rule?.enum ? { enum: rule.enum } : null), Array.isArray(fallback) ? fallback[0] : fallback));
  if (typeof v !== "string" || !/^-?\d+(?:\.\d+)?$/.test(v) || String(Number(v)) !== v) return v;
  const types = [].concat(rule?.type || []);
  const number = rule && (types.length || rule.enum || rule.pattern != null) ? (types.length ? !types.includes("string") && types.some((t) => t === "number" || t === "integer") : !!rule.enum && rule.enum.every((e) => typeof e === "number")) : typeof fallback === "number";
  return number ? Number(v) : v;
}

// The values for a source's blanks: the view's values over dash/params, each checked against its rule. Throws a
// SourceError (status "refused") on the first one refused, before anything runs.
export function valuesFor(source, params = {}, defaults = {}) {
  const names = blanksOf(source);
  const rules = source.rules && typeof source.rules === "object" ? source.rules : {};
  for (const [k, r] of Object.entries(rules)) { const e = ruleProblem(r, k); if (e) throw new SourceError(`${e}, so this source doesn't run`, "refused"); }
  const vals = [];
  for (const n of names) {
    const given = Object.prototype.hasOwnProperty.call(params, n) && params[n] !== undefined ? params[n] : Object.prototype.hasOwnProperty.call(defaults, n) ? defaults[n] : "";
    const v = asNumber(given, own(rules, n), own(defaults, n));
    if (own(rules, n)) {
      const e = checkRule(v, rules[n], n);
      if (e) throw new SourceError(`refused: ${e}`, "refused");
    } else if (!PLAIN.test(textOf(v))) {
      throw new SourceError(`refused: ${n} has no rule, so it takes only plain values (no quotes or backslashes)`, "refused");
    }
    vals.push([n, v]);
  }
  return Object.fromEntries(vals);
}

export function fill(text, vals, encode = (s) => s) {
  return String(text ?? "").replace(BLANK, (_, n) => encode(textOf(vals[n]), vals[n]));
}

// ---------- the network: refuse private addresses unless OPENRENDER_DATA_HOSTS lists the host

export function allowedHosts(env = process.env) {
  return String(env.OPENRENDER_DATA_HOSTS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

// The addresses a url's host may be reached at, checked: null when the host is listed, and goes unchecked.
async function checkHost(u, env, lookup) {
  const host = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  const listed = allowedHosts(env);
  if (listed.includes(host) || listed.includes(`${host}:${u.port}`)) return null;
  try { return await resolvePublic(host, lookup ? { lookup } : {}); } catch (e) {
    if (e.code !== "EPRIVATE") throw new SourceError(`couldn't find ${host}: ${e.code || e.message}`);
    throw new SourceError(e.address ? `refused: ${host} is a private or local address (${e.address}); add it to OPENRENDER_DATA_HOSTS to allow it` : `refused: ${host} is this computer; add it to OPENRENDER_DATA_HOSTS to allow it`, "refused");
  }
}

// One GET over a connection to one of `addresses` (the checked ones; null: look the name up as usual), never followed
// further. Answers a Response.
function get(url, { headers, signal, addresses }) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = (u.protocol === "https:" ? https : http).request(u, {
      headers: { accept: "*/*", "user-agent": "OpenRender", "accept-encoding": "gzip, deflate, br", ...headers }, signal, agent: false,
      ...(addresses ? { lookup: lookupOf(addresses) } : {}),
    }, (res) => {
      const h = new Headers();
      for (let i = 0; i < res.rawHeaders.length; i += 2) { try { h.append(res.rawHeaders[i], res.rawHeaders[i + 1]); } catch {} }
      const unzip = { gzip: zlib.createGunzip, "x-gzip": zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }[String(h.get("content-encoding") || "").trim().toLowerCase()];
      let body = res;
      if (unzip) { body = unzip(); res.on("error", (e) => body.destroy(e)); body.on("close", () => res.destroy()); res.pipe(body); }
      // Read piece by piece below, so what it unpacks to is held to the same size.
      const stream = new ReadableStream({
        start(c) { body.on("data", (d) => { c.enqueue(new Uint8Array(d)); if (c.desiredSize <= 0) body.pause(); }); body.on("end", () => { try { c.close(); } catch {} }); body.on("error", (e) => { try { c.error(e); } catch {} }); },
        pull() { body.resume(); },
        cancel() { body.destroy(); res.destroy(); },
      });
      resolve({ status: res.statusCode, statusText: res.statusMessage, ok: res.statusCode >= 200 && res.statusCode < 300, headers: h, body: stream, drop: () => res.destroy() });
    });
    req.on("error", reject);
    req.on("upgrade", (_res, socket) => { socket.destroy(); reject(new Error("it wants to switch protocols")); });
    req.end();
  });
}

// A source's own headers, less the ones that belong to the connection and the name it goes to.
const NOT_YOURS = /^(host|connection|content-length|transfer-encoding|te|trailer|upgrade|expect|keep-alive|proxy-.*)$/i;
const ownHeaders = (h) => Object.fromEntries(Object.entries(h || {}).filter(([k]) => !NOT_YOURS.test(k.trim())));

// Fetch a url as text, by the rules above: http and https, no redirect to another scheme or to a refused host. The
// connection goes to the address that was checked, and a redirect to another site goes without the source's headers (a
// token in them is for the host it was written for). fetchImpl and lookup: for the tests.
export async function fetchText(url, { headers = {}, env = process.env, timeout = URL_TIMEOUT, max = URL_MAX, fetchImpl = get, lookup } = {}) {
  let u;
  try { u = new URL(url); } catch { throw new SourceError(`refused: ${JSON.stringify(url)} is not a url`, "refused"); }
  const scheme = u.protocol;
  if (scheme !== "http:" && scheme !== "https:") throw new SourceError(`refused: only http and https urls, not ${scheme}`, "refused");
  const signal = AbortSignal.timeout(timeout);
  headers = ownHeaders(headers);
  for (let hop = 0; hop < 5; hop++) {
    const addresses = await checkHost(u, env, lookup);
    let res;
    try { res = await fetchImpl(u.href, { headers, redirect: "manual", signal, addresses }); } catch (e) {
      if (e?.name === "TimeoutError" || e?.cause?.name === "TimeoutError" || signal.aborted) throw new SourceError(`no answer from ${u.host} within ${Math.round(timeout / 1000)} s`);
      throw new SourceError(`couldn't reach ${u.host}: ${e.cause?.code || e.message}`);
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      let next;
      try { next = new URL(res.headers.get("location"), u); } catch { throw new SourceError(`${u.host} redirects to something that is no url`); }
      res.drop?.();
      if (next.protocol !== scheme) throw new SourceError(`refused: ${u.host} redirects to another scheme (${next.protocol})`, "refused");
      if (next.origin !== u.origin) headers = {};
      u = next;
      continue;
    }
    if (!res.ok) res.drop?.();
    if (!res.ok) throw new SourceError(`${u.host} answered ${res.status} ${res.statusText || ""}`.trim());
    const chunks = [];
    let size = 0;
    const reader = res.body?.getReader();
    if (reader) {
      for (;;) {
        let r;
        try { r = await reader.read(); } catch (e) { throw new SourceError(signal.aborted ? `no answer from ${u.host} within ${Math.round(timeout / 1000)} s` : `the answer broke off: ${e.message}`); }
        if (r.done) break;
        size += r.value.length;
        if (size > max) { try { await reader.cancel(); } catch {} throw new SourceError(`the answer is larger than ${Math.round(max / 1048576)} MB`); }
        chunks.push(r.value);
      }
    }
    const type = res.headers.get("content-type") || "";
    return { text: decodeText(Buffer.concat(chunks.map((c) => Buffer.from(c))), /charset\s*=\s*"?([^\s";]+)/i.exec(type)?.[1]), type };
  }
  throw new SourceError("too many redirects");
}

// ---------- sqlite

let sqliteMod;
export async function loadSqlite() {
  if (sqliteMod !== undefined) return sqliteMod;
  try {
    const emit = process.emitWarning;
    process.emitWarning = (w, ...a) => { if (String(w?.message || w).includes("SQLite")) return; return emit.call(process, w, ...a); };
    try { sqliteMod = await import("node:sqlite"); } finally { process.emitWarning = emit; }
  } catch { sqliteMod = null; }
  return sqliteMod;
}

// The file under OPENRENDER_DATA_SQL_DIR, or a refusal.
export function sqlitePath(file, env = process.env) {
  const dir = env.OPENRENDER_DATA_SQL_DIR ? path.resolve(env.OPENRENDER_DATA_SQL_DIR) : null;
  if (!dir) throw new SourceError("refused: sqlite sources read files under OPENRENDER_DATA_SQL_DIR, and it isn't set", "refused");
  if (typeof file !== "string" || !file || file.includes("\0")) throw new SourceError("refused: file is a path under OPENRENDER_DATA_SQL_DIR", "refused");
  const p = path.resolve(dir, file);
  let real;
  try { real = fs.realpathSync(p); } catch { throw new SourceError(`no file ${file} under OPENRENDER_DATA_SQL_DIR`); }
  let realDir = dir;
  try { realDir = fs.realpathSync(dir); } catch {}
  if (real !== realDir && !real.startsWith(realDir + path.sep)) throw new SourceError(`refused: ${file} is outside OPENRENDER_DATA_SQL_DIR`, "refused");
  return real;
}

// The query with each {{name}} as a bound parameter: outside quotes a ?, for a list one for each item (an empty one
// matches nothing), and NULL for null; inside a quoted text the text is joined round it ('%' || ? || '%'), a list as its
// items with commas. A name in quotes ("Last Update") stays as written. Refuses anything but one SELECT or WITH statement.
export function bindQuery(query, vals) {
  const q = String(query ?? "");
  let out = "", bare = "", i = 0;   // bare: the query with nothing in its quotes, to look for words that write
  const args = [];
  const put = (s, b = s) => { out += s; bare += b; };
  const word = (s) => s.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, " ").trim();
  const one = (v) => (v === null ? null : typeof v === "boolean" ? (v ? 1 : 0) : typeof v === "number" ? v : textOf(v));
  const unclosed = () => new SourceError("refused: the query has a quote that isn't closed", "refused");
  while (i < q.length) {
    const ch = q[i];
    if (ch === "'") {
      let j = i + 1, s = "";
      while (j < q.length) { if (q[j] === "'" && q[j + 1] === "'") { s += "'"; j += 2; continue; } if (q[j] === "'") break; s += q[j++]; }
      if (j >= q.length) throw unclosed();
      if (/\{\{\s*[A-Za-z_][A-Za-z0-9_]*\s*\}\}/.test(s)) {
        const parts = [];
        let last = 0;
        for (const m of s.matchAll(BLANK)) {
          if (m.index > last) parts.push(`'${s.slice(last, m.index).replace(/'/g, "''")}'`);
          parts.push("?");
          args.push(textOf(vals[m[1]]));
          last = m.index + m[0].length;
        }
        if (last < s.length) parts.push(`'${s.slice(last).replace(/'/g, "''")}'`);
        put(parts.length === 1 ? (parts[0] === "?" ? "?" : parts[0]) : `(${parts.join(" || ")})`, "''");
      } else put(q.slice(i, j + 1), "''");
      i = j + 1;
      continue;
    }
    if (ch === '"' || ch === "`" || ch === "[") {
      const end = ch === "[" ? "]" : ch;
      let j = q.indexOf(end, i + 1);
      while (ch !== "[" && j >= 0 && q[j + 1] === end) j = q.indexOf(end, j + 2);
      if (j < 0) throw unclosed();
      put(q.slice(i, j + 1), '""');
      i = j + 1;
      continue;
    }
    if (ch === "-" && q[i + 1] === "-") { const j = q.indexOf("\n", i); put(" "); i = j < 0 ? q.length : j; continue; }
    if (ch === "/" && q[i + 1] === "*") { const j = q.indexOf("*/", i + 2); put(" "); i = j < 0 ? q.length : j + 2; continue; }
    if (ch === "{" && q[i + 1] === "{") {
      const m = /^\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/.exec(q.slice(i));
      if (m) {
        const v = vals[m[1]];
        i += m[0].length;
        const inWord = /[\w$\u0080-\uffff]$/.test(out) || /^[\w$\u0080-\uffff]/.test(q.slice(i, i + 1));
        // Divided by or into, a whole number keeps its decimals: 10 / {{n}} is 2.5 for 4.
        if (Number.isSafeInteger(v) && (/\/\s*$/.test(out) || /^\s*\//.test(q.slice(i)))) { put("CAST(? AS REAL)"); args.push(v); continue; }
        if (!Array.isArray(v) || inWord) { put("?"); args.push(inWord && (v === null || Array.isArray(v)) ? textOf(v) : one(v)); continue; }
        if (v.length) { put(v.map(() => "?").join(", ")); args.push(...v.map(one)); continue; }
        put(/\bIN\s*\(\s*$/i.test(out) && /^\s*\)/.test(q.slice(i)) ? "" : "NULL");
        continue;
      }
    }
    if (ch === ";") {
      if (word(q.slice(i + 1))) throw new SourceError("refused: one statement only", "refused");
      i = q.length;
      continue;
    }
    put(ch);
    i++;
  }
  const first = (word(out).match(/^[A-Za-z]+/) || [""])[0].toUpperCase();
  if (first !== "SELECT" && first !== "WITH") throw new SourceError(`refused: only SELECT and WITH queries, not ${first || "this"}`, "refused");
  // replace(text, from, to) only reads; REPLACE INTO doesn't.
  if (/\b(INSERT|UPDATE|DELETE|CREATE|DROP|ALTER|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX)\b|\bREPLACE\b(?!\s*\()/i.test(bare)) throw new SourceError("refused: the query may only read", "refused");
  return { sql: out, args };
}

// The names of a query's columns in order, a repeated one as often as it is there; null when there is no telling.
function columnNames(db, st, sql, args) {
  if (typeof st.columns === "function") return st.columns().map((c) => c.name);
  // Where Node can't say: the query cut to no rows beside a row of one, which costs nothing and has every column. There
  // a repeated name comes back with a number, name:1.
  let row;
  try { row = db.prepare(`SELECT * FROM (SELECT 1 AS openrender_one) LEFT JOIN (SELECT * FROM (${sql}) LIMIT 0)`).get(...args); } catch { return null; }
  const keys = Object.keys(row).filter((k) => k !== "openrender_one");
  const names = keys.map((k) => { const m = /^([\s\S]*):\d+$/.exec(k); return m && keys.includes(m[1]) ? m[1] : k; });
  // An object lists names that are whole numbers first, so here the order is lost.
  const twice = names.find((n, i) => names.indexOf(n) !== i);
  if (twice !== undefined && names.some((n) => /^\d+$/.test(n))) throw new SourceError(`two columns are called ${twice}; give each its own name with AS`);
  return names;
}

export async function runSqlite(source, vals, env = process.env) {
  const file = sqlitePath(source.file, env);
  const mod = await loadSqlite();
  if (!mod || !mod.DatabaseSync) throw new SourceError("sqlite sources need Node 22.13 or newer");
  const { sql, args } = bindQuery(source.query, vals);
  let db;
  try {
    db = new mod.DatabaseSync(file, { readOnly: true, open: true });
    const st = db.prepare(sql);
    // Whole numbers go in and come out as SQLite's own integers: 2025 is never 2025.0, and one too long for a number here
    // comes back as text.
    const bound = args.map((v) => (Number.isSafeInteger(v) ? BigInt(v) : v));
    const cell = (v) => (typeof v === "bigint" ? (Number.isSafeInteger(Number(v)) ? Number(v) : String(v)) : v instanceof Uint8Array ? `(${v.length} bytes)` : v);
    const all = (x) => { x.setReadBigInts(true); return x.all(...bound); };
    const names = columnNames(db, st, sql, bound) || [];
    const columns = uniqueNames(names);
    // A row holds one value a name, so where names repeat each column is asked for under a name of its own.
    const apart = columns.some((c, k) => c !== names[k]);
    const rows = all(apart ? db.prepare(`WITH openrender_rows(${names.map((_, k) => `c${k}`).join(", ")}) AS (${sql}) SELECT * FROM openrender_rows`) : st);
    const plain = rows.slice(0, MAX_ROWS).map((r) => Object.fromEntries(apart ? columns.map((c, k) => [c, cell(r[`c${k}`])]) : Object.entries(r).map(([k, v]) => [k, cell(v)])));
    return { columns: plain.length && !st.columns ? Object.keys(plain[0]) : columns, rows: plain, truncated: rows.length > MAX_ROWS };
  } catch (e) {
    if (e instanceof SourceError) throw e;
    throw new SourceError(e.message.replace(/^Error: /, ""));
  } finally { try { db?.close(); } catch {} }
}

// What a source reaches outside its dashboard, as text to compare: a url's scheme and host as written, a sheet, a
// sqlite file. "" for a file or saved rows, which are the dashboard's own.
export function reachOf(source) {
  if (!source || typeof source !== "object") return "";
  const t = (v) => String(v ?? "").trim();
  if (source.kind === "url") { 
    // As the address will be read: a tab or a line break in it counts for nothing. A filter in the host is let in by
    // the source's rules, so those are part of it.
    const url = t(source.url).replace(/[\x00-\x1f\x7f]/g, ""), m = /^([a-z][a-z0-9+.-]*):\/\/((?:\{\{[^{}]*\}\}|[^/?#\\])+)/i.exec(url);
    const host = m ? `${m[1]}://${m[2]}`.toLowerCase() : url;
    return `url ${host}${host.includes("{{") ? ` ${JSON.stringify(source.rules || null)}` : ""}`;
  }
  if (source.kind === "sheet") return `sheet ${t(source.artifact)}`;
  if (source.kind === "sqlite") return `sqlite ${t(source.file)}`;
  return "";
}

// ---------- one source

// ctx: {readBlob(url) -> Buffer|null, readText?: override for a file's text (Test in Edit file), sheetRows(artifact,
// {sheet, range, columns?, until?, labels?}) -> {columns, rows, truncated}, storeRows(path) -> {columns, rows, truncated}, env, fetchImpl,
// address(read): runs the reading of a web address, in its turn}
export async function runSource(source, { params = {}, defaults = {}, ...ctx } = {}) {
  const t0 = Date.now();
  const cut = (r) => (r.truncated ? `${(r.rows || []).length.toLocaleString("en-US")} row${r.rows?.length === 1 ? "" : "s"} came and there are more, so a total of them is too low` : null);
  const done = (r) => ({ status: "ok", columns: r.columns || [], rows: r.rows || [], truncated: !!r.truncated, message: [r.message, cut(r)].filter(Boolean).join("; ") || null, ...(r.value !== undefined ? { value: r.value } : {}), ...(r.place ? { place: r.place } : {}), ...(r.format ? { format: r.format } : {}), ...(r.meta ? { meta: r.meta } : {}), ms: Date.now() - t0 });
  try {
    if (!source || typeof source !== "object") throw new SourceError("this dataset has no source");
    if (!KINDS.includes(source.kind)) throw new SourceError(`unknown source kind ${JSON.stringify(source.kind)}; one of ${KINDS.join(", ")}`);
    const vals = valuesFor(source, params, defaults);
    if (source.kind === "file") {
      let text = ctx.readText;
      if (text == null) {
        const buf = ctx.readBlob ? ctx.readBlob(source.url) : null;
        if (!buf) throw new SourceError(`the file ${source.name || source.url || ""} isn't here`.replace(/\s+$/, ""));
        text = decodeText(buf);
      }
      const fmt = String(source.format || formatOfName(source.name) || "csv").toLowerCase();
      const first = { ...parseAs(text, fmt), format: fmt };
      if (!Array.isArray(source.more) || !source.more.length || first.value !== undefined) return done(first);
      // more files of the same rows (the next day's export): their rows after the first file's; with key, a later row
      // takes the place of the earlier one with the same key (a number corrected afterwards), where that one stood
      const key = Array.isArray(source.key) && source.key.length ? source.key.map(String) : null, of = (r) => JSON.stringify(key.map((k) => r[k] ?? null));
      // Bounded, so no dashboard holds the server: each file once, the rows up to MAX_ROWS, MORE_FILES later files and
      // MORE_BYTES read in all; what is left out is said.
      const columns = [...first.columns], rows = [...first.rows], at = new Map(), took = [], seen = new Set([String(source.url || "")]), again = [], left = [];
      let bytes = Buffer.byteLength(String(text)), full = !!first.truncated, why = full ? "rows" : null;
      if (key) rows.forEach((r, i) => at.set(of(r), i));
      source.more.forEach((f, n) => {
        const name = f?.name || f?.url || "";
        if (n >= MORE_FILES) { why ||= "files"; return left.push(name); }
        if (seen.has(String(f?.url || ""))) return again.push(name);
        if (!why && rows.length >= MAX_ROWS) { full = true; why = "rows"; }
        if (why) return left.push(name);
        const buf = ctx.readBlob ? ctx.readBlob(f?.url) : null;
        if (!buf) throw new SourceError(`the later file ${name} isn't here`);
        if (bytes + buf.length > MORE_BYTES) { why = "bytes"; return left.push(name); }
        bytes += buf.length; seen.add(String(f?.url || ""));
        const ffmt = String(f.format || formatOfName(f.name) || fmt).toLowerCase(), part = parseAs(decodeText(buf), ffmt);
        for (const c of part.columns || []) if (!columns.includes(c)) columns.push(c);
        for (const r of part.rows || []) {
          const k = key ? of(r) : null, i = key ? at.get(k) : undefined;
          if (i != null) { rows[i] = r; took.push(key.map((n) => r[n]).join(", ")); continue; }
          if (rows.length >= MAX_ROWS) { full = true; why = "rows"; break; }
          if (key) at.set(k, rows.length);
          rows.push(r);
        }
        if (part.truncated) { full = true; why = "rows"; }
      });
      const names = (l) => `${l.slice(0, 3).join(", ")}${l.length > 3 ? ` and ${(l.length - 3).toLocaleString("en-US")} more` : ""}`;
      const said = [
        took.length ? `${took.length} row${took.length > 1 ? "s" : ""} of a later file took the place of earlier ones: ${took.slice(0, 3).join("; ")}${took.length > 3 ? ` and ${took.length - 3} more` : ""}` : null,
        again.length ? `${again.length.toLocaleString("en-US")} later file${again.length > 1 ? "s name a file" : " names a file"} already read, so ${again.length > 1 ? "their" : "its"} rows came once: ${names(again)}` : null,
        left.length ? `${left.length.toLocaleString("en-US")} later file${left.length > 1 ? "s weren't" : " wasn't"} read, as ${why === "rows" ? `the rows came to ${MAX_ROWS.toLocaleString("en-US")}, the most a source gives` : why === "bytes" ? `the files together would pass ${MORE_BYTES >> 20} MB` : `a source reads ${MORE_FILES.toLocaleString("en-US")} later files at most`}: ${names(left)}` : null,
      ].filter(Boolean).join("; ");
      return done({ columns, rows, truncated: full || left.length > 0, format: fmt, ...(said ? { message: said } : {}) });
    }
    if (source.kind === "sheet") {
      if (!ctx.sheetRows) throw new SourceError("sheets can't be read here");
      const range = source.range ? fill(source.range, vals) : null;
      const sheet = source.sheet ? fill(source.sheet, vals) : null;
      return done(await ctx.sheetRows(String(source.artifact || ""), { sheet, range, ...(source.columns ? { columns: source.columns } : {}), ...(source.until ? { until: source.until } : {}), ...(source.labels ? { labels: source.labels } : {}) }));
    }
    if (source.kind === "store") {
      if (!ctx.storeRows) throw new SourceError("saved rows can't be read here");
      return done(await ctx.storeRows(String(source.path || "")));
    }
    if (source.kind === "url") {
      const url = fill(source.url, vals, (s, raw) => (Array.isArray(raw) ? raw.map((x) => encodeURIComponent(textOf(x))).join(",") : encodeURIComponent(s)));
      const headers = {};
      for (const [k, v] of Object.entries(source.headers && typeof source.headers === "object" ? source.headers : {})) headers[k] = fill(v, vals);
      return await (ctx.address || ((read) => read()))(async () => {
        const { text, type } = await fetchText(url, { headers, env: ctx.env, fetchImpl: ctx.fetchImpl, timeout: ctx.timeout });
        const fmt = String(source.format || (/json/i.test(type) ? "json" : /csv|tab-separated/i.test(type) ? "csv" : /^\s*[[{]/.test(text) ? "json" : "csv")).toLowerCase();
        return done({ ...parseAs(text, fmt), format: fmt });
      });
    }
    if (source.kind === "sqlite") return done(await runSqlite(source, vals, ctx.env));
    throw new SourceError("unknown source");
  } catch (e) {
    const status = e instanceof SourceError ? "error" : "error";
    return { status, columns: [], rows: [], truncated: false, message: e.message, ...(e instanceof SourceError && e.status === "refused" ? { refused: true } : {}), ms: Date.now() - t0 };
  }
}

export function formatOfName(name) {
  const m = /\.([a-z0-9]+)$/i.exec(String(name || ""));
  const ext = m ? m[1].toLowerCase() : "";
  return ext === "tsv" || ext === "tab" ? "tsv" : ext === "json" ? "json" : ext === "txt" || ext === "md" ? "text" : ext === "csv" ? "csv" : null;
}

// A file's text as rows, or as it came for a loader.
export function parseAs(text, fmt) {
  const cut = (r) => ({ ...r, truncated: rowsTruncated(r) || !!r.truncated });
  if (fmt === "csv") return cut(parseCsv(text));
  if (fmt === "tsv") return cut(parseCsv(text, "\t"));
  if (fmt === "json") {
    let v;
    try { v = JSON.parse(String(text).replace(/^﻿/, ""), longIds); } catch (e) { throw new SourceError(`the JSON can't be read: ${e.message}`); }
    if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 1 && "error" in v) throw new SourceError(typeof v.error === "string" ? v.error : v.error?.message || "the answer is an error");
    const r = rowsOfJson(v);
    return r ? cut(r) : { columns: [], rows: [], value: v };
  }
  if (fmt === "text") return { columns: [], rows: [], value: String(text) };
  throw new SourceError(`unknown format ${fmt}; csv, tsv, json or text`);
}
// An id with more digits than a number holds stays itself, as text, or two of them become one. An amount stays a number.
const longIds = (key, v, at) => (typeof v === "number" && !Number.isSafeInteger(v) && /^-?\d+$/.test(at?.source || "") && /^id$|_id$|[a-z]I[dD]$/.test(key) ? at.source : v);
function rowsTruncated(r) { if (r.rows.length > MAX_ROWS) { r.rows.length = MAX_ROWS; return true; } return false; }

// Rows as CSV text, for Download.
export function toCsv(columns, rows) {
  const q = (v) => {
    if (v == null) return "";
    // Adding up leaves dust past the fifteenth digit (-0.24000000000000002), which nobody typed and Excel would round off too.
    if (typeof v === "number" && !Number.isInteger(v)) v = Number(v.toPrecision(15));
    const s = guardCell(typeof v === "object" ? JSON.stringify(v) : String(v));
    return /[",;\t\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const cols = columns?.length ? columns : rows.length ? Object.keys(rows[0]) : [];
  return [cols.map(q).join(","), ...rows.map((r) => cols.map((c) => q(own(r, c))).join(","))].join("\n") + "\n";
}
