// On the hosted site, a file an agent is handed that is too big to type into a call (a colleague's Word, Excel or
// PowerPoint file, a picture, a font): the site gives an address to send it to once, with curl, and the next call
// names that address (upload) to take it (site/lib/supabase/upload-pass.mjs).
const enc = encodeURIComponent;
const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

// The address's last part, and the file's name it carries.
const passOf = (address) => String(address || "").trim().split(/[/?#]/).filter(Boolean).pop() || "";
export function uploadName(address) {
  try { return Buffer.from(passOf(address).split(".")[3] || "", "base64url").toString(); } catch { return ""; }
}

// -> the agent's answer: the command, and what comes after. file: its path, as the agent named it, or its name.
export async function uploadAddress(client, link, file, then) {
  const name = String(file).split(/[\\/]/).pop();
  const a = await client.call("POST", "/api/uploads", { name });
  const url = link(`/api/files/${a.pass}`);
  return [`Send ${name} to the site once, within ${a.minutes} minutes (at most ${a.max >> 20} MB), with this command where the file is:`, `curl -sS -T ${q(file)} ${q(url)}`, `Then call ${then} upload: "${url}".`].join("\n");
}

// -> {buf, file, used()}: what was sent to the address; used() marks it taken, once it came in.
export async function takeUpload(client, address, ToolError = Error) {
  const pass = passOf(address), file = uploadName(address);
  if (!pass || !file) throw new ToolError("upload is the address import_file gave, after the file was sent to it");
  const buf = await client.call("GET", `/api/uploads/${enc(pass)}`, null, { raw: true });
  return { buf, file, used: () => client.call("DELETE", `/api/uploads/${enc(pass)}`).catch(() => {}) };
}
