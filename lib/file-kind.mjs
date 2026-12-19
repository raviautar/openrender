// OpenRender: what a file a render keeps is, told from its first bytes and never from what its sender says, and its
// name as data. No dependencies. The answer is one of a short list: a web page or a script is always plain text, and
// what nobody here knows is application/octet-stream. Nothing is ever sent as its type (lib/runtime-files.mjs): the
// type is for the render and the person to read.

export const HEAD = 64 << 10;      // how much of the start kindOf wants

const OFFICE = { docx: "wordprocessingml.document", xlsx: "spreadsheetml.sheet", pptx: "presentationml.presentation" };
const TEXTS = { csv: "text/csv", json: "application/json", md: "text/markdown", markdown: "text/markdown" };
// Sound and video that start in too many ways to list: their ending is believed, on bytes that aren't text.
const MEDIA = { mp3: "audio/mpeg", m4a: "audio/mp4", aac: "audio/aac", wav: "audio/wav", ogg: "audio/ogg", flac: "audio/flac", mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm" };
const PICTURES = new Set(["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/heic"]);

const endingOf = (name) => /\.([a-z0-9]{1,12})$/i.exec(name || "")?.[1].toLowerCase() || "";
const own = (o, k) => (Object.hasOwn(o, k) ? o[k] : null);

// An MP4's relatives say which they are in their first box: the brand, then the ones they go along with.
function brandOf(head) {
  const brand = head.toString("latin1", 8, 12);
  const also = head.toString("latin1", 16, Math.min(head.length, Math.max(16, head.readUInt32BE(0)), 128));
  if (/^avi[fs]$/.test(brand)) return "image/avif";
  if (/^(hei[cxms]|hev[cxms])$/.test(brand)) return "image/heic";
  if (/^m[is]f1$/.test(brand)) return /avi[fs]/.test(also) ? "image/avif" : "image/heic";
  if (brand === "qt  ") return "video/quicktime";
  if (/^M4[AB] $/.test(brand)) return "audio/mp4";
  return "video/mp4";
}

function byBytes(head) {
  const at = (i, t) => head.toString("latin1", i, i + t.length) === t;
  if (at(0, "\x89PNG\r\n\x1a\n")) return "image/png";
  if (at(0, "\xff\xd8\xff")) return "image/jpeg";
  if (at(0, "GIF87a") || at(0, "GIF89a")) return "image/gif";
  if (at(0, "RIFF") && at(8, "WEBP")) return "image/webp";
  if (at(0, "RIFF") && at(8, "WAVE")) return "audio/wav";
  if (at(4, "ftyp") && head.length >= 12) return brandOf(head);
  if (at(0, "%PDF-")) return "application/pdf";
  if (at(0, "PK\x03\x04") || at(0, "PK\x05\x06")) return "application/zip";
  if (at(0, "\x1a\x45\xdf\xa3")) return "video/webm";
  if (at(0, "ID3") && head[3] < 16) return "audio/mpeg";
  if (head[0] === 0xff && (head[1] & 0xe6) === 0xe2) return "audio/mpeg";
  if (at(0, "OggS")) return "audio/ogg";
  if (at(0, "fLaC")) return "audio/flac";
  return null;
}

// No zero bytes, or the mark UTF-16 starts with.
const isText = (head) => (head[0] === 0xff && head[1] === 0xfe) || (head[0] === 0xfe && head[1] === 0xff) || !head.includes(0);

// Whether the first element is <svg>, past what may stand before it: the mark, spaces, <?xml ...?>, comments, a doctype.
function isSvg(head) {
  const s = head.toString("latin1");
  let i = s.startsWith("\xef\xbb\xbf") ? 3 : 0;
  const past = (end) => { const n = s.indexOf(end, i); i = n < 0 ? s.length : n + end.length; };
  for (;;) {
    while (i < s.length && " \t\r\n".includes(s[i])) i++;
    if (s.startsWith("<?", i)) past("?>");
    else if (s.startsWith("<!--", i)) past("-->");
    else if (s.startsWith("<!DOCTYPE", i)) {
      const inner = s.indexOf("[", i), end = s.indexOf(">", i);
      if (inner >= 0 && inner < end) past("]");
      past(">");
    } else return /^<svg[\s/>]/.test(s.slice(i, i + 5));
  }
}

// head: the file's first HEAD bytes (or all it has). -> {type, picture}; picture: a small one of it can be shown.
export function kindOf(head, name = "") {
  const ending = endingOf(name);
  let type = byBytes(head);
  if (type === "application/zip" && own(OFFICE, ending)) type = `application/vnd.openxmlformats-officedocument.${OFFICE[ending]}`;
  if (!type && isText(head)) type = isSvg(head) ? "image/svg+xml" : own(TEXTS, ending) || "text/plain";
  type ||= own(MEDIA, ending) || "application/octet-stream";
  return { type, picture: PICTURES.has(type) };
}

const NAME_MAX = 120;
// A name as it is kept: never a path, never a hidden file's, without control characters, invisible ones and those that
// turn the direction of the words around; cut in the middle, so its ending stays.
export function cleanName(name) {
  const s = String(name ?? "").toWellFormed().normalize("NFC")
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/g, "")
    .replace(/[/\\:]/g, "_").trim().replace(/^[.\s]+/, "").trim();
  const all = [...s];
  if (all.length <= NAME_MAX) return s || "file";
  const end = [.../\.[^.\s]{1,12}$/.exec(s)?.[0] || ""];
  return all.slice(0, NAME_MAX - end.length).join("") + end.join("");
}

// A size in words: 1572864 -> "1.5 MB". up: a size over a limit never reads as the limit itself.
const MB = 1 << 20;
export function sizeWords(n, { up = false } = {}) {
  const [unit, name] = n >= 1024 * MB ? [1024 * MB, "GB"] : n >= MB ? [MB, "MB"] : n >= 1024 ? [1024, "KB"] : [1, n === 1 ? "byte" : "bytes"];
  const step = n / unit >= 100 ? 1 : 10;
  return `${(up ? Math.ceil((n / unit) * step) : Math.floor((n / unit) * step + 0.01)) / step} ${name}`;
}
