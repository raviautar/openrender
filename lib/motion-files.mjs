// OpenRender animations on disk, the part the store uses; lib/motion.mjs has the rest. No dependencies.
//
//   project/motion.json     the whole animation (viewer/motion-ops.js)
//   assets/                 its pictures, videos, sounds and fonts

import fs from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { emptyMotion, normalize, writeMotion, saysOf, MOTION_FILE } from "../viewer/motion-ops.js";
import { writeAtomic } from "./atomic.mjs";

export { MOTION_FILE };
export const hashOf = (text) => crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);

export function writeNewMotion(dir) { writeAtomic(path.join(dir, MOTION_FILE), writeMotion(emptyMotion())); }

// {motion, text, hash, broken?}: broken says why a file written by hand can't be read as it is.
export function readMotionText(text) {
  let j = null, broken = null;
  try { j = JSON.parse(text); } catch (e) { broken = e.message; }
  return { motion: normalize(j), text, hash: hashOf(text), ...(broken ? { broken } : {}) };
}
export function readMotionFile(dir) {
  let text = "";
  try { text = fs.readFileSync(path.join(dir, MOTION_FILE), "utf8"); } catch {}
  return readMotionText(text);
}
// Changes when the file does: the card's picture is kept by it. (A picture in it has a name of its own.)
export function motionKey(dir) { try { const st = fs.statSync(path.join(dir, MOTION_FILE)); return `${st.mtimeMs}:${st.size}`; } catch { return "none"; } }
// For a card without a picture: its first words and how long it is.
export function motionPreview(dir) {
  const { motion: m } = readMotionFile(dir);
  return { motion: { size: m.size, scenes: m.scenes.length, seconds: Math.round(m.scenes.reduce((n, s) => n + s.length, 0) * 10) / 10, words: m.scenes.flatMap((s) => s.elements).filter((e) => e.type === "text" && !e.hidden).slice(0, 3).map((e) => saysOf(e).slice(0, 80)) } };
}
