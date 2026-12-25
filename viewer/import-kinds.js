// OpenRender: which files come in, and why one doesn't, in words. Shared by the app's pages (viewer/design-files.js,
// viewer/import-many.js) and the hosted site's own home, which loads viewer/import-many.js. No imports.

const IN = /\.(zip|pptx|ppsx|potx|pptm|ppsm|potm|md|markdown|mdown|mkdn?|mdwn|xlsx|csv|tsv|docx|docm|dotx|txt|json|tokens|html?|jsx|tsx|mermaid|mmd|png|jpe?g|gif|webp|svg|avif|bmp)$/i;
export const isPictureFile = (file) => /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(file?.name || "");
export const isSheetFile = (file) => /\.(xlsx|csv|tsv)$/i.test(file?.name || "");
// A web page or a component is a code render, which only the local app keeps.
const CODE = /\.(html?|jsx|tsx|mermaid|mmd)$/i;
export const canImport = (file) => IN.test(file?.name || "");

// The hosted site's server takes no more than this in one request, and says so in no words of its own.
export const MOST_HOSTED = 4.4 * 1024 * 1024;
// Long text goes zipped (viewer/zip-long.js), a tenth of its size: more of it fits.
const MOST_TEXT = typeof CompressionStream === "function" ? 40 << 20 : MOST_HOSTED;
const mostOf = (file) => (/\.(csv|tsv|txt|md|markdown|mdown|mkdn?|mdwn)$/i.test(file?.name || "") ? MOST_TEXT : MOST_HOSTED);
export const fitsSite = (file) => file.size <= mostOf(file);
export const tooBig = (file) => `the hosted site takes files of up to 4 MB, and this one is ${Math.ceil(file.size / (1 << 20))} MB. ${isPictureFile(file) ? "Save it smaller first (a JPEG, or fewer pixels)" : /\.(xlsx|csv|tsv)$/i.test(file.name) ? "Save a smaller one first (fewer rows or tabs)" : /\.(md|markdown)$/i.test(file.name) ? "Split it in two first" : /\.docx$/i.test(file.name) ? "Make its pictures smaller first (in Word: File, Compress Pictures)" : "Make its pictures smaller first (in PowerPoint: File, Compress Pictures)"}, or import it in OpenRender on your own computer`;

// What this server takes of a file that goes into an open render, in bytes: the hosted site's limit there, else the
// server's own, which it says itself. Asked only for a file that is over it.
export const mostFor = async (file) => (file.size > MOST_HOSTED && (await fetch("/api/info").then((r) => r.json(), () => null))?.hosted ? mostOf(file) : Infinity);
// Throws, in words, for a file that is more than that. A video or a sound isn't imported, so no words about that.
export async function fitsHere(file) {
  if (!(file.size > await mostFor(file))) return;
  throw new Error(canImport(file) ? tooBig(file) : `the hosted site takes files of up to 4 MB, and this one is ${Math.ceil(file.size / (1 << 20))} MB. Make it shorter or smaller first`);
}

// Why a file can't come in, in words, or null when it can (hosted: the hosted site's limit per file counts too).
export function whyNot(file, { hosted = false } = {}) {
  const n = file?.name || "", ext = /\.([^.]+)$/.exec(n)?.[1].toLowerCase() || "";
  if (hosted && CODE.test(n)) return `a ${/^html?$/.test(ext) ? "web page" : /sx$/.test(ext) ? "React component" : "Mermaid diagram"} comes in only in OpenRender on your own computer. Here, give your agent the file and ask it for a design or a dashboard made from it`;
  if (canImport(file)) return hosted && !fitsSite(file) ? tooBig(file) : file.size === 0 ? "the file is empty" : null;
  if (/^(ppt|key|odp|pps)$/.test(ext)) return "save it as a PowerPoint file (.pptx) first, then bring that in";
  if (/^(xls|xlsm|xlsb|ods|numbers)$/.test(ext)) return "save it as an Excel workbook (.xlsx) or a CSV first, then bring that in";
  if (ext === "doc") return "it's an old Word file (.doc): in Word, File, Save As, Word Document (.docx), then bring that in";
  if (/^(odt|rtf|pages)$/.test(ext)) return `save it as a Word file (.docx) first (${ext === "pages" ? "in Pages: File, Export To, Word" : "File, Save As, Word"}), then bring that in`;
  if (ext === "pdf") return "a PDF can't be read yet. Open it and copy its words into a doc, or save it as Word (.docx) and bring that in";
  if (/^(heic|heif|tiff?)$/.test(ext)) return `a browser can't show a .${ext} picture: save it as a JPEG or PNG first, then bring that in`;
  return ext ? `OpenRender doesn't bring in .${ext} files` : "OpenRender can't tell what kind of file it is (it has no extension)";
}
