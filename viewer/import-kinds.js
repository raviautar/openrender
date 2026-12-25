// OpenRender: which files come in, and why one doesn't, in words. Shared by the app's pages (viewer/design-files.js,
// viewer/import-many.js) and the hosted site's own home, which loads viewer/import-many.js. No imports.

const IN = /\.(zip|pptx|ppsx|potx|pptm|ppsm|potm|md|markdown|mdown|mkdn?|mdwn|xlsx|csv|tsv|docx|docm|dotx|txt|png|jpe?g|gif|webp|svg|avif|bmp)$/i;
export const isPictureFile = (file) => /\.(png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(file?.name || "");
export const isSheetFile = (file) => /\.(xlsx|csv|tsv)$/i.test(file?.name || "");
export const canImport = (file) => IN.test(file?.name || "");

// The hosted site's server takes no more than this in one request, and says so in no words of its own.
export const MOST_HOSTED = 4.4 * 1024 * 1024;
// Text goes zipped (viewer/site-size.js), a tenth of its size: more of it fits.
const MOST_TEXT = typeof CompressionStream === "function" ? 40 << 20 : MOST_HOSTED;
export const fitsSite = (file) => file.size <= (/\.(csv|tsv|txt|md|markdown|mdown|mkdn?|mdwn)$/i.test(file?.name || "") ? MOST_TEXT : MOST_HOSTED);
export const tooBig = (file) => `the hosted site takes files of up to 4 MB, and this one is ${Math.ceil(file.size / (1 << 20))} MB. ${isPictureFile(file) ? "Save it smaller first (a JPEG, or fewer pixels)" : /\.(xlsx|csv|tsv)$/i.test(file.name) ? "Save a smaller one first (fewer rows or tabs)" : /\.(md|markdown)$/i.test(file.name) ? "Split it in two first" : /\.docx$/i.test(file.name) ? "Make its pictures smaller first (in Word: File, Compress Pictures)" : "Make its pictures smaller first (in PowerPoint: File, Compress Pictures)"}, or import it in OpenRender on your own computer`;

// Why a file can't come in, in words, or null when it can (hosted: the hosted site's limit per file counts too).
export function whyNot(file, { hosted = false } = {}) {
  const n = file?.name || "", ext = /\.([^.]+)$/.exec(n)?.[1].toLowerCase() || "";
  if (canImport(file)) return hosted && !fitsSite(file) ? tooBig(file) : file.size === 0 ? "the file is empty" : null;
  if (/^(ppt|key|odp|pps)$/.test(ext)) return "save it as a PowerPoint file (.pptx) first, then bring that in";
  if (/^(xls|xlsm|xlsb|ods|numbers)$/.test(ext)) return "save it as an Excel workbook (.xlsx) or a CSV first, then bring that in";
  if (ext === "doc") return "it's an old Word file (.doc): in Word, File, Save As, Word Document (.docx), then bring that in";
  if (/^(odt|rtf|pages)$/.test(ext)) return `save it as a Word file (.docx) first (${ext === "pages" ? "in Pages: File, Export To, Word" : "File, Save As, Word"}), then bring that in`;
  if (ext === "pdf") return "a PDF can't be read yet. Open it and copy its words into a doc, or save it as Word (.docx) and bring that in";
  if (/^(heic|heif|tiff?)$/.test(ext)) return `a browser can't show a .${ext} picture: save it as a JPEG or PNG first, then bring that in`;
  return ext ? `OpenRender doesn't bring in .${ext} files` : "OpenRender can't tell what kind of file it is (it has no extension)";
}
