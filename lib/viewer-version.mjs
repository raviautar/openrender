// The viewer's files under one name: a hash of every one of them. A render's page on the hosted site asks for its
// scripts and styles under /of/<this>/viewer/, which the site sends to be kept for a year (site/next.config.ts), so an
// open after the first asks the server for none of them. A change to any file is another name, so nobody keeps an old one.
//
//   viewerVersion(dir, {look}) -> "Ab3_x9..." (12 characters), read again when a file there is added, removed or
//       changed; look: how many ms its files' sizes and times are trusted before they are looked at again

import fs from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";

const known = new Map();   // dir -> {sig, version, at}
const LOOK_MS = 1000;      // how often the files' sizes and times are looked at again: a page opened while they change

function files(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.isFile()) out.push(f);
    }
  };
  walk(dir);
  return out;
}

export function viewerVersion(dir, { look = LOOK_MS } = {}) {
  const was = known.get(dir), now = Date.now();
  if (was && now - was.at < look) return was.version;
  const list = files(dir);
  const sig = list.map((f) => { const s = fs.statSync(f); return `${f}\0${s.size}\0${s.mtimeMs}`; }).join("\n");
  if (was && was.sig === sig) { was.at = now; return was.version; }
  // The contents, not the times: two copies of the same files (the site's and its functions') have the same name.
  const h = crypto.createHash("sha256");
  for (const f of list) h.update(path.relative(dir, f).split(path.sep).join("/") + "\0").update(fs.readFileSync(f)).update("\0");
  const version = h.digest("base64url").slice(0, 12);
  known.set(dir, { sig, version, at: now });
  return version;
}
