#!/usr/bin/env node
// Copy a laptop OpenRender's renders into one person's account on the hosted site. Without --copy it only looks and says,
// render by render, what would arrive, what stays behind and why. The laptop's folders are only ever read.
//
//   [SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=...] node site/scripts/import-local.mjs \
//     --data ~/openrender/data [--canvases ~/openrender/canvases] --email person@example.com [--copy]
//
// Without the two SUPABASE_ settings it looks at the laptop alone, and needs no --email.
//
//   --copy           copy. Run it again any time: it goes on where it stopped, and brings what changed on the laptop since
//   --over <id>      write this one render even if it was changed on the site since (say it again for another one)
//   --no-trash       leave the laptop's trash behind
//   --create-user    with --copy: make the account for --email when there is none, its address confirmed, so the person's
//                    first sign-in lands in it
//   --titles         show titles too. Without it the output has ids, kinds and numbers, none of the person's words
//   --state <file>   where it notes how it left each render on the site (default: ~/.openrender-import/, one file per
//                    site, person and data folder). Only --copy writes it. Without it a changed render is left alone
//
// What comes along: data/artifacts/<id>/ whole (pages, pictures, comments, versions), canvases/<name>/ (pulled designs,
// as designs of the person's own), data/trash/ into the site's Trash, and the views. Text goes into the render's row, the
// rest into the bucket, as the site itself keeps them. What doesn't: code renders, folders, the archive mark, what
// renders saved, the comments on pulled designs, what renders were allowed to use. Each is listed.
//
// A render that doesn't fit, or fails, is named and the rest goes on. One that was changed on the site since the last run
// stays as it is there. At the end the site is read again and set against the laptop. Ctrl-C ends after the render being
// copied. Answers 1 when something is missing or not done. The work is in import-lib.mjs.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { importRenders, readLaptop } from "./import-lib.mjs";

const home = (p) => path.resolve(p.replace(/^~(?=$|\/)/, os.homedir()));

function args(argv) {
  const out = { trash: true, copy: false, createUser: false, titles: false, over: [] };
  const flags = { "--no-trash": ["trash", false], "--copy": ["copy", true], "--create-user": ["createUser", true], "--titles": ["titles", true], "--dry-run": ["dry", true] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (flags[a]) { out[flags[a][0]] = flags[a][1]; continue; }
    if (!["--email", "--data", "--canvases", "--over", "--state"].includes(a)) throw new Error(`unknown argument ${a}`);
    const v = argv[++i];
    if (!v || v.startsWith("--")) throw new Error(`${a} needs a value`);
    if (a === "--over") out.over.push(v); else out[a.slice(2)] = a === "--email" ? v : home(v);
  }
  if (!out.data) throw new Error("needs --data, the laptop's data folder");
  if (out.copy && out.dry) throw new Error("--copy and --dry-run are each other's opposite");
  if (out.createUser && !out.copy) throw new Error("--create-user goes with --copy: without it nothing is made");
  return out;
}

async function findUser(admin, email) {
  const want = email.toLowerCase();
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error("the site's accounts couldn't be read: is SUPABASE_SERVICE_ROLE_KEY the service key?");
    const hit = data.users.find((u) => (u.email || "").toLowerCase() === want);
    if (hit) return hit;
    if (data.users.length < 1000) return null;
  }
}

const inside = (file, dir) => { const r = path.relative(dir, file); return !r.startsWith("..") && !path.isAbsolute(r); };
const count = (list) => list.reduce((o, k) => ({ ...o, [k]: (o[k] || 0) + 1 }), {});
const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

async function main() {
  const opt = args(process.argv.slice(2)), print = (line = "") => console.log(line);
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const site = !!(url && key);
  if (opt.copy && !site) throw new Error("--copy needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
  if (site && !opt.email) throw new Error("needs --email, whose account it is for");

  const laptop = readLaptop(opt);
  for (const id of opt.over) if (!laptop.renders.some((r) => r.id === id)) throw new Error(`--over ${id}: no render with that id would come along`);

  let supabase = null, owner = null;
  if (site) {
    const { createClient } = await import("@supabase/supabase-js");
    supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    let user = await findUser(supabase, opt.email);
    if (!user && opt.createUser) {
      const { data, error } = await supabase.auth.admin.createUser({ email: opt.email, email_confirm: true });
      if (error) throw new Error("the account couldn't be made");
      user = data.user;
      print("Made the account.");
    }
    if (!user && opt.copy) throw new Error("there is no account with that address: pass --create-user, or have them sign in once");
    owner = user?.id || null;
  }

  const file = opt.state || (owner && path.join(os.homedir(), ".openrender-import", `${crypto.createHash("sha256").update(JSON.stringify([url, owner, opt.data])).digest("hex").slice(0, 24)}.json`));
  if (file && [opt.data, opt.canvases].some((d) => d && inside(file, d))) throw new Error("--state can't be in the laptop's data: that is only read");
  let state = { renders: {} };
  if (file && fs.existsSync(file)) {
    try { state = JSON.parse(fs.readFileSync(file, "utf8")); } catch { state = null; }
    if (!state?.renders) throw new Error(`the notes of the last run can't be read: ${file}. Move that file away to go on without them`);
  }
  const save = (s) => {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(s), { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  };

  print(opt.copy ? "Copying to the site." : `Only looking: nothing is written. ${!site ? "The site isn't looked at either, so all that fits counts as new." : owner ? "Add --copy to copy." : "There is no account with that address yet, so all that fits counts as new."}`);
  print();
  let stop = false;
  process.on("SIGINT", () => { if (stop) process.exit(130); stop = true; console.error("\nStopping after this render. Ctrl-C again stops at once."); });
  const SAYS = { new: opt.copy ? "copied" : "would copy", update: opt.copy ? "updated" : "would update", same: "there already", left: "stays behind", failed: "FAILED" };
  const name = (x) => `${x.kind.padEnd(14)} ${x.id || "(no usable id)"}${x.deletedAt ? " (trash)" : ""}${opt.titles && x.title ? `  ${JSON.stringify(x.title)}` : ""}`;
  const { done, stopped, check } = await importRenders({
    supabase: owner ? supabase : null, owner, laptop, state, copy: opt.copy, over: opt.over, stop: () => stop, save: opt.copy ? save : () => {},
    say(x) {
      print(`${SAYS[x.what].padEnd(13)} ${name(x)}${x.why ? `: ${x.why}` : `, ${x.files} file${x.files === 1 ? "" : "s"}, ${size(x.bytes)}`}`);
      if (x.what !== "left" && x.what !== "failed") for (const n of x.notes) print(`${" ".repeat(13)} without ${n}`);
    },
  });

  print();
  if (laptop.apart.length) { print("Also stays behind:"); for (const a of laptop.apart) print(`  ${a}`); print(); }
  if (stopped) print(`Ended early: ${stopped}. ${done.filter((x) => x.what === "waiting").length} not looked at. Run it again to go on.`);
  for (const [what, n] of Object.entries(count(done.filter((x) => x.what !== "waiting").map((x) => x.what)))) print(`${SAYS[what].padEnd(13)} ${n}  (${Object.entries(count(done.filter((x) => x.what === what).map((x) => x.kind))).map(([k, m]) => `${m} ${k}`).join(", ")})`);
  if (check) {
    print();
    print(`On the site now: ${check.same} the same as on the laptop${check.left ? `, ${check.left} left as they are there or not copied, as said above` : ""}${check.wrong.length ? `, ${check.wrong.length} NOT right:` : "."}`);
    for (const x of check.wrong) print(`  ${name(x)}: ${x.why}`);
    if (check.more) print(`${check.more} more in that account did not come with this laptop.`);
    const again = [...done.filter((x) => x.what === "left" && laptop.renders.some((r) => r.id === x.id) && /changed on the site|and different|on the site since/.test(x.why)), ...check.wrong.filter((x) => /missing|different/.test(x.why))];
    if (again.length) print("To write the laptop's version over one that is different or not whole there: --copy --over <id>.");
  } else if (opt.copy) print("The site wasn't compared with the laptop: it doesn't answer.");
  process.exitCode = done.some((x) => x.what === "failed") || stopped || check?.wrong.length ? 1 : 0;
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
