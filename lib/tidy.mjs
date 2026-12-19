// OpenRender: what a server that was stopped in the middle of something left behind, and card pictures nobody looks at
// any more. No dependencies.
//
// tidy({dataDir}) runs once the server is up and then once a day (server.mjs). It takes away only what can't be in use:
//   in the data folder     files written halfway (.oa-tmp-<pid>-*, *.tmp-<pid>, ...) and renders made halfway (.new-<pid>-*)
//                          of another process: one server has the folder, so that process is gone
//   cache/thumbs           browser profiles and half pictures from before this server started, and pictures no page has
//                          asked for in 30 days, or the longest unasked past 300 MB (OPENRENDER_CARDS_MB): one that is wanted
//                          again is taken again
//   the temp folder        export folders more than an hour old (several servers share it, and an export ends in minutes)
// and the browsers that still run in one of those folders. Nothing a person or an agent made is ever among it.

import fs from "./files.mjs";
import os from "node:os";
import path from "node:path";
import { sweep } from "./thumbs.mjs";

const HOUR = 3600000, DAY = 24 * HOUR;
const HALF = [/^\.oa-tmp-(\d+)-/, /^\.new-(\d+)-/, /\.tmp-(\d+)$/, /^\.tmp-(\d+)-/, /\.(\d+)\.tmp$/];
const TEMP = { "openrender-export": HOUR, "openrender-ask-": DAY, "openrender-look-": 7 * DAY };      // a folder of ours, or a name's start
const began = Date.now() - performance.now();

const list = async (dir) => { try { return await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return []; } };
const born = async (f) => { try { const st = await fs.promises.stat(f); return { made: st.birthtimeMs || st.mtimeMs, at: Math.max(st.birthtimeMs, st.mtimeMs), mtime: st.mtimeMs, size: st.size }; } catch { return null; } };

export async function tidy({ dataDir, tmp = os.tmpdir(), now = Date.now(), pid = process.pid, since = began, cardsMB = Number(process.env.OPENRENDER_CARDS_MB) || 300 } = {}) {
  const gone = [], marks = [];
  const drop = async (f) => { try { await fs.promises.rm(f, { recursive: true, force: true }); gone.push(f); } catch {} };
  const cards = path.join(dataDir, "cache", "thumbs");

  const walk = async (dir) => {
    for (const e of await list(dir)) {
      const f = path.join(dir, e.name);
      if (f === cards) continue;
      const made = HALF.map((re) => re.exec(e.name)?.[1]).find(Boolean);
      if (made && Number(made) !== pid) await drop(f);
      else if (e.isDirectory()) await walk(f);
    }
  };
  await walk(dataDir);

  const pictures = [];
  for (const e of await list(cards)) {
    const f = path.join(cards, e.name);
    if (e.name === ".profiles") { for (const p of await list(f)) { const d = path.join(f, p.name), st = await born(d); if (st && st.made < since) marks.push(d); } continue; }
    const st = await born(f);
    if (!st) continue;
    if (e.name.startsWith(".")) { if (st.made < since) await drop(f); } else if (e.isFile()) pictures.push({ f, ...st });
  }
  let size = 0;
  for (const p of pictures.sort((a, b) => b.mtime - a.mtime)) if ((size += p.size) > cardsMB * 1048576 || now - p.mtime > 30 * DAY) await drop(p.f);

  for (const e of await list(tmp)) {
    const [name, age] = Object.entries(TEMP).find(([n]) => (n.endsWith("-") ? e.name.startsWith(n) : e.name === n)) || [];
    if (!name || !e.isDirectory()) continue;
    const dirs = name.endsWith("-") ? [path.join(tmp, e.name)] : (await list(path.join(tmp, e.name))).map((x) => path.join(tmp, e.name, x.name));
    for (const d of dirs) { const st = await born(d); if (st && now - st.at > age) marks.push(d); }
  }
  // Their browsers first, or they go on writing in there.
  await sweep(marks.map((d) => d + (d.startsWith(cards) ? "" : path.sep)));
  for (const d of marks) await drop(d);
  return gone;
}

// Now, and every day the server is up. -> a function that ends it
export function keepTidy(opts) {
  const run = () => tidy(opts).catch((e) => console.error("openrender: tidying up:", e.message));
  const first = setTimeout(run, 2000), daily = setInterval(run, DAY);
  first.unref(); daily.unref();
  return () => { clearTimeout(first); clearInterval(daily); };
}
