// A file on this computer an agent names instead of typing out its bytes: a picture, a font, sound or video, data, or a
// page's text it wrote there first (typed again, a dashboard's page took another minute). Nothing else is read: what goes into an artifact can be exported and shared. Hidden files and folders never are (but
// a picture OpenRender itself just gave the agent), nor one whose name says it holds keys.
import fs from "node:fs";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { isUtf8 } from "node:buffer";

const MEDIA = /\.(png|jpe?g|gif|webp|avif|svg|ico|mp4|webm|mov|mp3|wav|ogg|m4a|pdf|woff2?|ttf|otf|ttc)$/i;
const DATA = /\.(csv|tsv|json|txt|md|xlsx|geojson|ndjson)$/i;
const OFFICE = /\.(docx|xlsx|pptx|zip)$/i;       // with the two above, what a render can be given to keep
const KEYS = /(^|[^a-z])(credentials?|secrets?|passwords?|passwd|api[-_ ]?keys?|private[-_ ]?keys?|tokens?|id_(rsa|ed25519|ecdsa|dsa))([^a-z]|$)|\.(pem|key|p12|pfx|env|keystore)(\.|$)/i;
const KINDS = { media: [MEDIA, "a picture, a font, sound, video or a PDF"], data: [DATA, "a CSV, TSV, JSON or text file"], sheet: [/\.(xlsx|csv|tsv|txt)$/i, "an Excel (.xlsx), CSV or TSV file"],
  file: [new RegExp([MEDIA, DATA, /\.(html?|css|m?js)$/i].map((r) => r.source).join("|"), "i"), "a picture, a font, sound, video, a PDF, or a text file (.html, .css, .js, .md, .txt, .json, .csv)"],
  keep: [new RegExp([MEDIA, DATA, OFFICE].map((r) => r.source).join("|"), "i"), "a picture, a PDF, text, data, an Office file, a .zip, sound or video"] };
const MAX = 100 << 20;
// What fits in one call to the hosted site (its server takes 4.5 MB a request, and base64 is a third more).
export const SENT_HOSTED = 3 << 20;

const isJson = (buf) => { try { JSON.parse(buf.toString("utf8")); return true; } catch { return false; } };

// The pictures this process gave an agent (look_at). Claude Code keeps each in a hidden folder of its own
// (~/.claude/projects/.../tool-results), and an agent puts one in a deck or beside a design by naming that file: those
// bytes, and only those, are read from a hidden folder.
const GIVEN = new Set();
const sha = (buf) => createHash("sha256").update(buf).digest("hex");
export function gaveOut(base64) {
  GIVEN.add(sha(Buffer.from(String(base64 || ""), "base64")));
  if (GIVEN.size > 2000) GIVEN.delete(GIVEN.values().next().value);
}

// kind: "media", "file" for write_file (a page's text too), "data" for a dataset's file, "keep" for a file a render keeps, or "sheet" for a spreadsheet. arg: what the tool calls the path.
// tokens(text): true for a design system's own tokens.json, which its name alone would take for keys. -> Buffer
export function localFile(from, { hosted = false, kind = "media", arg = "from", tokens = null, ToolError = Error } = {}) {
  if (hosted) throw new ToolError("a file can't be read from here: send its bytes, or the user adds it on the page");
  if (typeof from !== "string" || !from.trim()) throw new ToolError(`${arg} is the file's path on this computer`);
  const at = path.resolve(from.trim().replace(/^file:\/\//, "").replace(/^~(?=$|\/)/, os.homedir()));
  let real;
  try { real = fs.realpathSync(at); } catch (e) { throw new ToolError(e.code === "ENOENT" ? `there is no file ${at}` : `cannot read ${at}: ${e.code || e.message}`); }
  const [ok, takes] = KINDS[kind], keys = (p) => new ToolError(`${path.basename(p)} looks like it holds keys or passwords, so ${arg} doesn't read it; the user can add it on the page`);
  let hidden = null;
  for (const p of [at, real]) {
    if (!ok.test(p)) throw new ToolError(`${arg} takes ${takes}, not ${path.basename(p)}${kind === "file" ? ": give a text file of another kind as content" : ""}`);
    if (kind !== "media" && !(kind === "file" && MEDIA.test(p)) && KEYS.test(path.basename(p)) && !(tokens && path.basename(p) === "tokens.json")) throw keys(p);
    hidden ||= p.split(path.sep).find((x) => x.startsWith(".")) || null;
  }
  const refuse = () => new ToolError(`${arg} doesn't read hidden files or folders (${hidden}): copy the file to a folder that isn't hidden${kind === "media" ? ", or send its bytes as base64" : kind === "file" ? ", or give its text in content (a picture: its bytes, with encoding: base64)" : ""}`);
  if (hidden && !GIVEN.size) throw refuse();
  const st = fs.statSync(real);
  if (!st.isFile()) throw new ToolError(`${at} is not a file`);
  if (st.size > MAX) throw new ToolError(`${at} is ${Math.round(st.size / (1 << 20))} MB; at most ${MAX >> 20} MB`);
  const buf = fs.readFileSync(real);
  if (hidden && !GIVEN.has(sha(buf))) throw refuse();
  if (kind === "file" && !MEDIA.test(at) && !isUtf8(buf)) throw new ToolError(`${path.basename(at)} isn't text in UTF-8: save it as UTF-8, or give its text in content`);
  if (tokens && path.basename(real) === "tokens.json" && !tokens(buf.toString("utf8"))) throw new ToolError(`that file isn't a design system's tokens.json (${isJson(buf) ? '{"color": {"tokens": [...]}, "type": {...}, "spacing": ...}' : "it isn't JSON"}), and one of that name can hold keys, so ${arg} doesn't read it`);
  return buf;
}

export const isMedia = (name) => MEDIA.test(name);

// The pictures, fonts, sounds and videos right in a folder of this computer, by name, for write_file with a folder as from;
// null when from is no folder. others: the files there it doesn't take. Each is read by localFile, with its checks.
export function mediaIn(from) {
  if (typeof from !== "string" || !from.trim()) return null;
  const at = path.resolve(from.trim().replace(/^file:\/\//, "").replace(/^~(?=$|\/)/, os.homedir()));
  try { if (!fs.statSync(at).isDirectory()) return null; } catch { return null; }
  const all = fs.readdirSync(at, { withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith(".")).map((e) => e.name).sort((x, y) => x.localeCompare(y, "en", { numeric: true }));
  return { at, names: all.filter((n) => MEDIA.test(n)), others: all.filter((n) => !MEDIA.test(n)) };
}

// Every file in a folder of this computer and in the folders in it, by its path there, for write_design_system; null when
// from is no folder. Hidden ones, node_modules and links stay out.
export function allIn(from, takes, most) {
  if (typeof from !== "string" || !from.trim()) return null;
  const at = path.resolve(from.trim().replace(/^file:\/\//, "").replace(/^~(?=$|\/)/, os.homedir())), names = [], others = [];
  try { if (!fs.statSync(at).isDirectory()) return null; } catch { return null; }
  (function walk(dir, before) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((x, y) => x.name.localeCompare(y.name, "en", { numeric: true }))) {
      if (names.length > most) return;
      if (e.name.startsWith(".") || e.name === "node_modules") continue;
      if (e.isDirectory()) walk(path.join(dir, e.name), `${before}${e.name}/`); else if (e.isFile()) (takes(e.name) ? names : others).push(before + e.name);
    }
  })(at, "");
  return { at, names, others };
}

// A file an agent gives to an import: its path on this computer, or what is in it with its name (the only way on the
// hosted site, which has no disk to read): content for a text file, base64 for any other. -> {buf, file: its name}
export function sentFile({ path: from, name, content, base64 }, { hosted = false, ToolError = Error } = {}) {
  const sent = content != null || base64 != null;
  if (content != null && base64 != null) throw new ToolError("give content (a text file) or base64 (any other), not both");
  if (sent && from) throw new ToolError("give path, or the file itself as content or base64 with name; not both");
  if (!sent) {
    if (hosted) throw new ToolError("a file can't be read from here: send it in the call, as content (the text of a .csv, .tsv, .md or .txt) or base64 (the bytes of an .xlsx, .pptx or .zip), with name (e.g. orders.csv)");
    if (!from) throw new ToolError("path is needed: the file's path on this computer; or send the file as content or base64 with name");
    return null;
  }
  // its own name only: a folder before it (either slash) and characters nobody types are left out
  const file = typeof name === "string" ? name.replace(/[\u0000-\u001f\u007f]/g, "").trim().split(/[\\/]/).pop().trim() : "";
  if (!/^.+\.[a-z0-9]+$/i.test(file)) throw new ToolError("name is the file's name with its ending, e.g. orders.csv: the ending says what it is");
  // (lumen-tokens.json is a designer's file: of a .json only its colours, sizes and type come in, lib/tokens-in.mjs)
  if (KEYS.test(/\.(json|tokens)$/i.test(file) ? file.replace(/(^|[^a-z])(tokens?)(?=[^a-z]|$)/gi, "$1") : file)) throw new ToolError(`${file} looks like it holds keys or passwords, so it isn't brought in; the user can import it on the page`);
  let buf;
  if (content != null) {
    if (typeof content !== "string") throw new ToolError("content is the file's text");
    buf = Buffer.from(content, "utf8");
  } else {
    const t = String(base64).replace(/^data:[^,]*;base64,/, "").replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
    if (!t || /[^A-Za-z0-9+/]/.test(t) || t.length % 4 === 1) throw new ToolError(`base64 isn't the file's bytes in base64: ${hosted ? "send a text file as content" : "give path, the file's path on this computer, or content for a text file"}`);
    buf = Buffer.from(t, "base64");
  }
  if (!buf.length) throw new ToolError(`${file} is empty`);
  if (hosted && buf.length > SENT_HOSTED) throw new ToolError(`${file} is ${(buf.length / (1 << 20)).toFixed(1)} MB; in one call the hosted site takes a file of at most ${SENT_HOSTED >> 20} MB. Call import_file with its name alone for an address to send it to`);
  if (buf.length > MAX) throw new ToolError(`${file} is ${Math.round(buf.length / (1 << 20))} MB; at most ${MAX >> 20} MB`);
  return { buf, file };
}
