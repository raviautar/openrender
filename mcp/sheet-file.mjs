// OpenRender: an Excel, CSV or TSV file on this computer brought into a sheet, by the MCP tool import_sheet and by
// `openrender import`. The server reads it (POST /api/artifacts/<id>/sheet/import); it only ever adds.

import path from "node:path";
import { localFile } from "./local-file.mjs";

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });

// The file itself instead of its path: for a file that isn't on this computer, and on the hosted site.
export const SENT = {
  name: str("orders.csv..."), content: str("A .csv, .tsv or .md's text."),
  base64: str("An .xlsx, .pptx or .zip's bytes."),
};

export const IMPORT_SHEET = {
  name: "import_sheet", also: "import_file",
  description: "Bring an Excel, CSV or TSV file into a new sheet, or with id into that one as new tabs (never over one that holds something). Tell the user what the answer says didn't come in.",
  inputSchema: { type: "object", properties: {
    path: { type: "string" }, ...SENT, id: { type: "string" }, sheet: str("CSV: the empty tab to fill."), title: { type: "string" },
    text: { type: "boolean", description: "CSV: keep 7.50 and =1+2 as text." },
  }, additionalProperties: false },
};

export const isSheetFile = (p) => /\.(xlsx|csv|tsv|txt)$/i.test(String(p || ""));
// What to do with a file that another import tool takes, or that has to be saved as something else first; null when it's
// one for `tool`.
export function otherTool(file, tool) {
  const ext = path.extname(String(file || "").trim()).toLowerCase(), name = path.basename(String(file || ""));
  const right = /^\.(xlsx|csv|tsv)$/.test(ext) ? "import_sheet" : /^\.(pptx|ppsx|potx|pptm|ppsm|potm)$/.test(ext) ? "import_deck" : ext === ".zip" ? "import_design" : /^\.(md|markdown|docx)$/.test(ext) ? "import_doc" : null;
  if (right && right !== tool) return `${name} is ${{ import_sheet: "a spreadsheet", import_deck: "a PowerPoint file", import_design: "a .zip", import_doc: ext === ".docx" ? "a Word file" : "a Markdown file" }[right]}: use import_file`;
  if (/^\.(doc|odt|rtf|pages)$/.test(ext)) return `${name} can't be read as it is: save it as a Word file (.docx) and give that to import_file`;
  if (/^\.(xls|xlsm|xlsb|xltx|xltm|ods|numbers)$/.test(ext)) return `${name} can't be read as it is: save it as an Excel workbook (.xlsx) and give that to import_file`;
  return null;
}

// call(method, path, body, type) -> the answer. name: the agent's. -> {id, title, made, url, ...the route's answer}
// sent: the file itself, {buf, file: its name}, instead of path.
export async function importSheet({ call, name, path: from, sent = null, id = null, sheet = null, title = null, text = false, Err = Error }) {
  const no = otherTool(sent ? sent.file : from, "import_sheet");
  if (no) throw new Err(no);
  if (sent && !/\.(xlsx|csv|tsv|txt)$/i.test(sent.file)) throw new Err(`import_sheet takes an Excel (.xlsx), CSV or TSV file, not ${sent.file}`);
  const buf = sent ? sent.buf : localFile(from, { kind: "sheet", arg: "path", ToolError: Err });
  const file = sent ? sent.file : path.basename(String(from).trim()), ext = path.extname(file).slice(1).toLowerCase(), format = ext === "txt" ? "csv" : ext;
  if (!buf.length) throw new Err(`${file} is empty`);
  if (format === "xlsx" && (sheet || text)) throw new Err(`${sheet ? "sheet" : "text"} is for a CSV or TSV file: an Excel file brings its own tabs, each value as it is stored`);
  if (!id && sheet) throw new Err("sheet is a tab of the sheet that id names; leave it out for a new sheet");
  if (id && title) throw new Err("title names a new sheet; with id the file goes into that one, and organize_artifact renames it");
  let a;
  if (id) {
    a = await call("GET", `/api/artifacts/${enc(id)}`);
    if (a.type !== "sheet") throw new Err(`${id} is a ${a.type}; import_sheet adds to a sheet`);
  } else a = await call("POST", "/api/artifacts", { type: "sheet", title: title || file.replace(/\.[^.]+$/, "").slice(0, 200) });
  const q = new URLSearchParams({ format, file, as: "agent", name, ...(sheet ? { sheet } : {}), ...(text ? { text: "1" } : {}) });
  try { return { ...(await call("POST", `/api/artifacts/${enc(a.id)}/sheet/import?${q}`, buf, "application/octet-stream")), id: a.id, title: a.title, url: a.url, made: !id, file }; } catch (e) {
    if (!id) await call("DELETE", `/api/artifacts/${enc(a.id)}`).catch(() => {});      // all of it or nothing
    throw e;
  }
}

const MOST = 40;
const listed = (lines) => [...lines.slice(0, MOST).map((l) => `- ${l}`), ...(lines.length > MOST ? [`- and ${lines.length - MOST} more`] : [])];
// What it did, in lines for an agent or a terminal.
export function sheetImported(r, link, { undo = "To take it back: undo_change" } = {}) {
  const tabs = r.sheets.map((s) => `${s.id} “${s.name}” ${s.used || "(empty)"}${s.hidden ? " (hidden)" : ""}`), left = (r.left || []).map((l) => `${l.what}: ${l.why}.`);
  return [
    `${r.made ? `Made the sheet "${r.title}" (${r.id}) from` : `Added to "${r.title}" (${r.id}):`} ${r.file}${r.rows ? `, ${r.rows.toLocaleString("en-US")} row${r.rows === 1 ? "" : "s"}` : ""}`,
    link,
    ...(tabs.length === 1 ? [`Tab: ${tabs[0]}`] : ["Tabs:", ...tabs.map((t) => `- ${t}`)]),
    // (In a sheet that was there, the rows of its other tabs may have moved since they were read: get_sheet says.)
    ...(r.made && r.run ? [`base: ${r.seq}.${r.run}`] : []),
    ...(r.notEmpty ? [`“${r.notEmpty}” holds something, so the file has a tab of its own.`] : []),
    ...(r.renamed?.length ? [`Taken already, so named differently here: ${r.renamed.map((x) => `${x.tab ? "tab" : "name"} “${x.tab || x.name}” is now “${x.now}”`).join(", ")}.`] : []),
    ...(r.odd ? [`Stayed text in a column of numbers or dates, so a sum leaves ${r.odd.length + (r.oddMore || 0) === 1 ? "it" : "them"} out: ${r.odd.map((x) => `${x.at} “${x.says}”`).join(", ")}${r.oddMore ? ` and ${r.oddMore} more` : ""}.`] : []),
    ...(r.note ? [r.note] : []),
    ...(r.abroad ? [`Many cells stayed text that read as another country's way of writing numbers or dates (${r.abroad.slice(0, 3).map((x) => `“${x}”`).join(", ")}), and a date that did come in may have its day and month the wrong way round. Say the file's country first (edit_sheet ${JSON.stringify({ id: r.id, ops: [{ op: "book.update", locale: "nl-NL" }] })}, for a Dutch one), then bring the file in again with this id and delete the tab “${r.sheets[0].name}”.`] : []),
    ...(left.length ? ["What didn't come in as it is in the file. Tell the user:", ...listed(left)] : []),
    ...(r.made ? [] : [`${undo[0].toUpperCase()}${undo.slice(1)}.`]),
  ].join("\n");
}
