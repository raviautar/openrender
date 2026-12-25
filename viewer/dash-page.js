// The parts of the dashboard page (dash.js) that need no page, so a test runs them in Node: a file's bytes as text, the
// id of a source added by hand, a look that stands on its own, and what went wrong on the page in a person's words.

import { oldLetters } from "./old-letters.js";

// ---------- a file's text, as Edit file shows it: read the way the server reads it for its rows

const CP1252 = "€\x81‚ƒ„…†‡ˆ‰Š‹Œ\x8dŽ\x8f\x90‘’“”•–—˜™š›œ\x9džŸ";

// UTF-16 goes by its mark, or by every other byte being zero; UTF-8 is what reads as UTF-8, a stray broken byte aside;
// else it is what a spreadsheet saves as plain CSV: Japanese, Chinese, Korean or Russian where it looks like it
// (old-letters.js), Mac Roman where lines end in CR alone, else Windows-1252.
export function decodeText(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const head = Math.min(b.length, 4096), zeros = [0, 0];
  for (let i = 0; i < head; i++) if (!b[i]) zeros[i % 2]++;
  const wide = (z, other) => z > head / 8 && z > other * 4;
  if ((b[0] === 0xff && b[1] === 0xfe) || wide(zeros[1], zeros[0])) return new TextDecoder("utf-16le").decode(b);
  if ((b[0] === 0xfe && b[1] === 0xff) || wide(zeros[0], zeros[1])) return new TextDecoder("utf-16be").decode(b);
  const t = new TextDecoder().decode(b);
  try { new TextDecoder("utf-8", { fatal: true }).decode(b); return t; } catch {}
  let good = 0, bad = 0;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); if (c === 0xfffd) bad++; else if (c > 127) good++; }
  if (good > bad) return t;
  const old = oldLetters(b);
  if (old) return new TextDecoder(old).decode(b);
  if (b.includes(13) && !b.includes(10)) return new TextDecoder("macintosh").decode(b);
  let out = "";
  for (let i = 0; i < b.length; i += 8192) out += String.fromCharCode(...b.subarray(i, i + 8192));
  return out.replace(/[\x80-\x9f]/g, (c) => CP1252[c.charCodeAt(0) - 0x80]);
}

// ---------- a source added by hand

// An id for a file called name that no source in datasets has. Sales and sales are one: on a Mac they are one file.
export function freeId(name, datasets = {}) {
  const stem = String(name).replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 58) || "data";
  const taken = new Set(Object.keys(datasets || {}).map((k) => k.toLowerCase()));
  let id = stem;
  for (let i = 2; taken.has(id); i++) id = `${stem}-${i}`;
  return id;
}

// ---------- the scripts in the page's frame that are the dashboard's own

// chart-say.js and dash-trace.js are modules here; the frame runs plain scripts, so there their exports are one object.
// On the hosted site a file is one long line (site/scripts/copy-viewer.mjs --small): an export starts after a ; or a } too.
const plainScript = (text) => text.replace(/(^|[;}])\s*export (?=(?:async )?function\b|const\b)/gm, "$1\n");
export const frameScript = (say, runtime, read, trace = "") => `${trace ? `window.__oaTrace = (() => {\n${plainScript(trace)}\nreturn { traceOf, runsOf };\n})();\n` : ""}window.__oaSay = (() => {\n${plainScript(say)}\nreturn { chartSays, chartRows, sayNumber, sayShown };\n})();\n${runtime}\n${read}`;

// ---------- a look with its fonts in it, for a page that is opened away from this server

// read(address) -> a data: address, or null when the font can't be read (its rule goes then, and the next font of the
// stack shows).
export async function withFonts(look, read) {
  if (!look?.fontFaces) return look;
  const rules = await Promise.all(String(look.fontFaces).split("\n").map(async (rule) => {
    if (/^@import /.test(rule)) return rule;          // Google Fonts' stylesheet, as the page's own fonts come
    let out = rule;
    for (const [whole, , url] of rule.matchAll(/url\((["']?)([^"')]+)\1\)/g)) {
      if (/^data:/i.test(url)) continue;
      const data = await read(url).catch(() => null);
      if (!data) return null;
      out = out.replace(whole, () => `url("${data}")`);
    }
    return out;
  }));
  return { ...look, fontFaces: rules.filter(Boolean).join("\n") };
}

// ---------- what went wrong on the page

// What is wrong with the dashboard itself: documents of it that can't be read (broken), then what threw in its scripts, as the page reported it, each once: [{what, where}]. A source that didn't load and a
// figure that is off have their own places in Sources.
export function pageErrors(report, broken = {}) {
  const bad = Object.entries(broken || {}).map(([p, b]) => ({ what: `${p} can't be read: ${b.why}. Ask your agent to fix it, or restore an earlier version.`, where: "" }));
  const list = Array.isArray(report?.runs?.errors) ? report.runs.errors : [];
  return [...bad, ...list.filter((e) => e && typeof e.what === "string" && e.what).map((e) => ({ what: e.what, where: typeof e.where === "string" ? e.where : "" }))];
}
// What a source that did load has to say: "2 rows have more cells than..." as a sentence, or null.
export function sourceNote(r) {
  const m = r?.status === "ok" && typeof r.message === "string" ? r.message.trim() : "";
  return m ? m[0].toUpperCase() + m.slice(1) + (/[.!?]$/.test(m) ? "" : ".") : null;
}

// A source with more rows than a dashboard takes, as what is said with a file made of it.
export const cutRows = (id, n) => ({ what: `The rows of ${id} after the first ${n.toLocaleString("en-US")}`, why: "there are more than came in, so a total of these isn't the whole" });

// The docs of a page that leaves as a file: only the sources it asked for, or names in its code ("budget", 'a budget'). A
// source nobody sees on the page would go along in its text, with whatever is in it. asked: a Set of ids.
export function docsToSend(docs, asked) {
  const files = Object.values(docs.files || {}).map(String), datasets = docs.datasets || {};
  const named = (id) => { const re = new RegExp(`["'\`][^"'\`\\n<>]{0,200}(?<![\\w-])${id}(?![\\w-])|\\.${id}(?![\\w-])`); return files.some((t) => re.test(t)); };
  return { ...docs, datasets: Object.fromEntries(Object.entries(datasets).filter(([id]) => asked.has(id) || named(id))) };
}
