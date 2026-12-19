// OpenRender motion: an animation in a file of its own, with everything it needs in it: it plays when it is opened, with
// no server and no connection. Also the page a picture is taken from (stills): one frame, or several side by side.
// Started by the document lib/motion-doc.mjs writes.

import { createStage } from "./motion-stage.js";
import { createSound } from "./motion-sound.js";
import { layoutOf, soundsOf, momentAt } from "./motion-time.js";

const clock = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
const fromData = (u) => { const s = atob(u.slice(u.indexOf(",") + 1)), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b.buffer; };

// The frame that shows at a time, as the page and a video have it. (A time in an address has thousandths.)
export const frameAt = (t, L) => Math.min(L.frames - 1, Math.max(0, Math.floor((t + 0.001) * L.fps))) / L.fps;

export async function startStills(data, times, { w, cols = 1, gap = 0 } = {}) {
  const canvas = document.createElement("canvas"), stage = createStage({ canvas, data }), L = stage.layout, [W, H] = data.motion.size;
  stage.size(0.1);
  const cw = Math.round(w), ch = Math.round((w * H) / W), label = times.length > 1 ? 30 : 0, rows = Math.ceil(times.length / cols);
  const out = document.createElement("canvas"), x = out.getContext("2d");
  out.width = cols * cw + (cols + 1) * gap; out.height = rows * (ch + label) + (rows + 1) * gap;
  x.fillStyle = "#e9eaec"; if (label) x.fillRect(0, 0, out.width, out.height);
  document.body.append(out);
  const notes = [];
  for (const [i, t] of times.entries()) {
    const at = frameAt(t, L), pic = await stage.picture(at, { w: cw, h: ch });
    const px = gap + (i % cols) * (cw + gap), py = gap + Math.floor(i / cols) * (ch + label + gap);
    x.drawImage(pic, px, py + label);
    const now = momentAt(data.motion, at, L);
    if (label) { x.fillStyle = "#1c2026"; x.font = "600 17px system-ui, sans-serif"; x.textBaseline = "middle"; x.fillText(`${Math.round(at * 100) / 100} s · ${now.at.scene.name || now.at.scene.id} at ${Math.round(now.at.lt * 100) / 100} s`, px + 2, py + label / 2); }
    for (const [id, say] of Object.entries(stage.problems())) { const n = `${id}: ${say}`; if (!notes.includes(n)) notes.push(n); }
  }
  window.openRenderNotes = notes;
  window.openRenderDrawn = true;
}

export async function startPlayer(data) {
  const { motion: m } = data, [W, H] = m.size, L = layoutOf(m), el = (html) => { const d = document.createElement("div"); d.innerHTML = html; return d.firstElementChild; };
  const root = el(`<main id="play"><div id="box"></div><div id="bar"><button id="pp" aria-label="Play"></button><input id="at" type="range" min="0" max="${L.total}" step="any" value="0" aria-label="Time"><span id="tm"></span><button id="snd" hidden></button><button id="fs" aria-label="Full screen">&#x26F6;</button></div></main>`);
  document.body.append(root);
  const $ = (i) => document.getElementById(i), canvas = document.createElement("canvas");
  canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", document.title);
  $("box").append(canvas);
  const stage = createStage({ canvas, data, onLoaded: () => { if (!S.on) draw(); } });
  const sound = createSound({ bytes: async (src) => (data.files[src] ? fromData(data.files[src]) : null) });
  const S = { t: 0, on: false, turn: 0, from: 0, at: 0, loud: false, has: soundsOf(m).length > 0 };
  const fit = () => { const r = $("box").getBoundingClientRect(), k = Math.min(r.width / W, r.height / H); canvas.style.width = `${W * k}px`; canvas.style.height = `${H * k}px`; stage.size(Math.min(2, Math.max(0.1, k * Math.min(2, devicePixelRatio || 1)))); draw(); };
  // Standing still, a video's own right frame is waited for; only the newest time asked for is drawn.
  let want = null, busy = false;
  const still = async (t) => { want = t; if (busy) return; busy = true; while (want != null && !S.on) { const q = want; want = null; try { await stage.exact(q); } catch {} } busy = false; };
  const draw = () => { const n = Math.min(L.frames - 1, Math.floor(S.t * m.fps + 1e-4)); if (S.on) stage.draw(n / m.fps, { playing: true }); else still(n / m.fps); $("at").value = S.t; $("at").setAttribute("aria-valuetext", `${clock(S.t)} of ${clock(L.total)}`); $("tm").textContent = `${clock(S.t)} / ${clock(L.total)}`; $("pp").textContent = S.on ? "❚❚" : "▶"; $("pp").setAttribute("aria-label", S.on ? "Pause" : "Play"); $("snd").hidden = !S.has; $("snd").textContent = S.loud ? "Sound on" : "Sound off"; };
  const tick = () => { if (!S.on) return; S.t = S.from + (performance.now() - S.at) / 1000; if (S.t >= L.total) { S.t = L.total - 1 / m.fps; pause(); return; } draw(); requestAnimationFrame(tick); };
  async function play() { if (S.t >= L.total - 1.5 / m.fps) S.t = 0; const me = ++S.turn; if (S.has && S.loud) { sound.unlock(); await sound.load(m); if (me !== S.turn) return; await sound.play(m, S.t); if (me !== S.turn) return; } S.on = true; S.from = S.t; S.at = performance.now(); tick(); }
  function pause() { S.turn++; S.on = false; sound.stop(); draw(); }
  const seek = (t) => { const on = S.on; if (on) pause(); S.t = Math.min(L.total, Math.max(0, t)); draw(); if (on) play(); };
  $("pp").onclick = () => (S.on ? pause() : play()); $("box").onclick = () => (S.on ? pause() : play());
  $("at").oninput = (e) => { if (S.on) pause(); S.t = Number(e.target.value); draw(); };
  $("snd").onclick = () => { S.loud = !S.loud; const on = S.on; if (on) pause(); draw(); if (on) play(); };
  $("fs").onclick = () => (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen?.());
  addEventListener("keydown", (e) => { if (e.metaKey || e.ctrlKey || e.altKey) return; if (e.key === " " && e.target.tagName !== "BUTTON") { e.preventDefault(); S.on ? pause() : play(); } else if (e.key === "ArrowRight" && e.target.id !== "at") seek(S.t + 1); else if (e.key === "ArrowLeft" && e.target.id !== "at") seek(S.t - 1); });
  addEventListener("resize", fit);
  fit();
  await stage.settled();
  draw();
  window.openRenderDrawn = true;
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) play();
}
