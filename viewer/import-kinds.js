// OpenRender: which files come in, and why one doesn't, in words. Shared by the app's pages (viewer/design-files.js,
// viewer/import-many.js) and the hosted site's own home, which loads viewer/import-many.js. No imports.

const IN = /\.(zip|pptx|ppsx|potx|pptm|ppsm|potm|md|markdown|mdown|mkdn?|mdwn|xlsx|csv|tsv)$/i;
export const isSheetFile = (file) => /\.(xlsx|csv|tsv)$/i.test(file?.name || "");
export const canImport = (file) => IN.test(file?.name || "");

// The hosted site's server takes no more than this in one request, and says so in no words of its own.
export const MOST_HOSTED = 4.4 * 1024 * 1024;
export const tooBig = (file) => `the hosted site takes files of up to 4 MB, and this one is ${Math.ceil(file.size / (1 << 20))} MB. ${/\.(xlsx|csv|tsv)$/i.test(file.name) ? "Save a smaller one first (fewer rows or tabs)" : /\.(md|markdown)$/i.test(file.name) ? "Split it in two first" : "Make its pictures smaller first (in PowerPoint: File, Compress Pictures)"}, or import it in OpenRender on your own computer`;

// Why a file can't come in, in words, or null when it can (hosted: the hosted site's limit per file counts too).
export function whyNot(file, { hosted = false } = {}) {
  const n = file?.name || "", ext = /\.([^.]+)$/.exec(n)?.[1].toLowerCase() || "";
  if (canImport(file)) return hosted && file.size > MOST_HOSTED ? tooBig(file) : file.size === 0 ? "the file is empty" : null;
  if (/^(ppt|key|odp|pps)$/.test(ext)) return "save it as a PowerPoint file (.pptx) first, then bring that in";
  if (/^(xls|xlsm|xlsb|ods|numbers)$/.test(ext)) return "save it as an Excel workbook (.xlsx) or a CSV first, then bring that in";
  if (/^(doc|docx|odt|rtf|pages)$/.test(ext)) return "a Word file can't be read yet: save it as Markdown or open it and copy its text into a doc";
  if (ext === "pdf") return "a PDF can't be read yet";
  if (/^(png|jpe?g|gif|webp|svg|heic|avif)$/.test(ext)) return "a picture goes into a doc or a design: open one and drop it there";
  if (ext === "txt") return "a text file can't come in yet: give it the name .md to bring it in as a doc";
  return ext ? `OpenRender doesn't bring in .${ext} files` : "OpenRender can't tell what kind of file it is (it has no extension)";
}
