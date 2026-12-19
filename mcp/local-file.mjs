// A file on this computer an agent names instead of typing out its bytes: a picture, a font, sound or video, or data.
// Nothing else is read: what goes into an artifact can be exported and shared. Hidden files and folders never are, nor
// one whose name says it holds keys.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const MEDIA = /\.(png|jpe?g|gif|webp|avif|svg|ico|mp4|webm|mov|mp3|wav|ogg|m4a|pdf|woff2?|ttf|otf|ttc)$/i;
const DATA = /\.(csv|tsv|json|txt|md|xlsx|geojson|ndjson)$/i;
const OFFICE = /\.(docx|xlsx|pptx|zip)$/i;       // with the two above, what a render can be given to keep
const KEYS = /(^|[^a-z])(credentials?|secrets?|passwords?|passwd|api[-_ ]?keys?|private[-_ ]?keys?|tokens?|id_(rsa|ed25519|ecdsa|dsa))([^a-z]|$)|\.(pem|key|p12|pfx|env|keystore)(\.|$)/i;
const KINDS = { media: [MEDIA, "a picture, a font, sound, video or a PDF"], data: [DATA, "a CSV, TSV, JSON or text file"], sheet: [/\.(xlsx|csv|tsv|txt)$/i, "an Excel (.xlsx), CSV or TSV file"],
  keep: [new RegExp([MEDIA, DATA, OFFICE].map((r) => r.source).join("|"), "i"), "a picture, a PDF, text, data, an Office file, a .zip, sound or video"] };
const MAX = 100 << 20;

// kind: "media", "data" for a dataset's file, "keep" for a file a render keeps, or "sheet" for a spreadsheet. arg: what the tool calls the path. -> Buffer
export function localFile(from, { hosted = false, kind = "media", arg = "from", ToolError = Error } = {}) {
  if (hosted) throw new ToolError("a file can't be read from here: send its bytes, or the user adds it on the page");
  if (typeof from !== "string" || !from.trim()) throw new ToolError(`${arg} is the file's path on this computer`);
  const at = path.resolve(from.trim().replace(/^file:\/\//, "").replace(/^~(?=$|\/)/, os.homedir()));
  let real;
  try { real = fs.realpathSync(at); } catch (e) { throw new ToolError(e.code === "ENOENT" ? `there is no file ${at}` : `cannot read ${at}: ${e.code || e.message}`); }
  const [ok, takes] = KINDS[kind];
  for (const p of [at, real]) {
    if (!ok.test(p)) throw new ToolError(`${arg} takes ${takes}, not ${path.basename(p)}`);
    if (kind !== "media" && KEYS.test(path.basename(p))) throw new ToolError(`${path.basename(p)} looks like it holds keys or passwords, so ${arg} doesn't read it; the user can add it on the page`);
    if (p.split(path.sep).some((x) => x.startsWith("."))) throw new ToolError(`${arg} doesn't read hidden files or folders`);
  }
  const st = fs.statSync(real);
  if (!st.isFile()) throw new ToolError(`${at} is not a file`);
  if (st.size > MAX) throw new ToolError(`${at} is ${Math.round(st.size / (1 << 20))} MB; at most ${MAX >> 20} MB`);
  return fs.readFileSync(real);
}
