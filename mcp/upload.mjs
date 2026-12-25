// On the hosted site, a file an agent is handed that is too big to type into a call (a colleague's Word, Excel or
// PowerPoint file, a picture, a font): the site gives a pass to send it with once, with curl, and the next call
// names that pass (upload) to take it (site/lib/supabase/upload-pass.mjs). The pass goes in a header, not the address.
const enc = encodeURIComponent;
const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

// The pass (or an address ending in it), and the file's name it carries.
const passOf = (address) => String(address || "").trim().split(/[/?#]/).filter(Boolean).pop() || "";
export function uploadName(address) {
  try { return Buffer.from(passOf(address).split(".")[3] || "", "base64url").toString(); } catch { return ""; }
}

// -> the agent's answer: the command, and what comes after. file: its path, as the agent named it, or its name.
export async function uploadAddress(client, link, file, then) {
  const name = String(file).split(/[\\/]/).pop();
  const a = await client.call("POST", "/api/uploads", { name });
  return [`Send ${name} to the site once, within ${a.minutes} minutes (at most ${a.max >> 20} MB), with this command where the file is:`, `curl -sS -T ${q(file)} -H ${q(`x-openrender-pass: ${a.pass}`)} ${q(link("/api/files"))}`, `Then call ${then} upload: "${a.pass}".`, `If you can't run commands, ask the user to drop ${name} ${/^import_file/.test(then) ? `on ${link("/renders")}, or pick it there with New, Import files…; it becomes a render` : "on the open page"}.`, `If your network doesn't let it out, stay here and go on without it: a file under 20 KB goes in the call itself (content, with base64 for a picture); for a bigger one make everything else, mark its place, and ask the user to drop ${name} on the open page.`].join("\n");
}

// -> {buf, file, used()}: what was sent with the pass; used() marks it taken, once it came in.
export async function takeUpload(client, address, ToolError = Error) {
  const pass = passOf(address), file = uploadName(address);
  if (!pass || !file) throw new ToolError("upload is the pass import_file gave, after the file was sent with it");
  const buf = await client.call("GET", `/api/uploads/${enc(pass)}`, null, { raw: true });
  return { buf, file, used: () => client.call("DELETE", `/api/uploads/${enc(pass)}`).catch(() => {}) };
}
