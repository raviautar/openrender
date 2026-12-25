// An animation for tests: two scenes, a counter, a group with a stagger, a clip, captions and a sound.
export const PIECE = () => ({
  v: 1, size: [1920, 1080], fps: 30, background: "var(--ground)",
  theme: { ground: "#0d1117", ink: "#f5f2ea", muted: "#9aa4b2", accent: "#ff6b35", heading: "Georgia", body: "system-ui" },
  over: [{ id: "bug", type: "text", text: "Relay", x: 120, y: 60, size: 30, anchor: "left" }],
  scenes: [
    { id: "hook", name: "Hook", length: 4, camera: { keys: { zoom: [[0, 1], ["tail", 1.06, "linear"]] } }, elements: [
      { id: "headline", type: "text", text: "Ship the idea, not the meeting", y: 500, w: 1500, size: 140, font: "heading", from: 0.4, in: { type: "reveal", by: "word" }, marks: [{ text: "idea", color: "var(--accent)" }] },
      { id: "rule", type: "shape", shape: "rect", y: 700, w: 240, h: 8, fill: "var(--accent)", from: 1.1, in: { type: "wipe" } }] },
    { id: "proof", length: 4, transition: { type: "push", direction: "left" }, elements: [
      { id: "count", type: "text", text: "{value}+", y: 440, size: 260, keys: { value: [[0.6, 0], [2.6, 48000, "out"]] } },
      { id: "bar", type: "shape", shape: "rect", anchor: "left", x: 560, y: 770, h: 10, radius: 5, fill: "var(--accent)", keys: { w: [[0.6, 0], [2.6, 800, "out"]] } },
      { id: "row", type: "group", x: 960, y: 900, stagger: { each: 0.1 } },
      { id: "dot1", type: "shape", shape: "ellipse", parent: "row", x: -100, y: 0, w: 40, h: 40, in: { type: "pop" }, from: 0.8 },
      { id: "dot2", type: "shape", shape: "ellipse", parent: "row", x: 100, y: 0, w: 40, h: 40, in: { type: "pop" }, from: 0.8 }] },
  ],
  captions: [{ id: "c1", scene: "hook", from: 0.5, to: 3.4, text: "Ship the idea, not the meeting." }],
  sounds: [{ id: "voice", src: "assets/voice.m4a", at: 0, length: 3 }, { id: "music", src: "assets/bed.mp3", volume: 0.5, fadeOut: 1, duck: { under: "voice", to: 0.25 } }],
});

// A 2D canvas that writes down what it is told, and measures letters at half their size.
export function fakeCtx(w = 1920, h = 1080, log = []) {
  const state = () => ({ globalAlpha: 1, globalCompositeOperation: "source-over", fillStyle: "#000", strokeStyle: "#000", lineWidth: 1, font: "10px x", filter: "none", letterSpacing: "0px" });
  let s = state(), M = [1, 0, 0, 1, 0, 0];
  const stack = [], r = (v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v?.width != null ? "canvas" : v);
  const ctx = { canvas: { width: w, height: h }, log, measureText: (t) => ({ width: [...t].length * Number(/([\d.]+)px/.exec(s.font)[1]) * 0.5 }), createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }), setLineDash() {},
    save() { stack.push([{ ...s }, M]); }, restore() { if (!stack.length) throw new Error("restore without save"); [s, M] = stack.pop(); }, setTransform(...a) { M = a; }, translate(x, y) { const [a, b, c, d, e, f] = M; M = [a, b, c, d, a * x + c * y + e, b * x + d * y + f]; }, scale(x, y) { const [a, b, c, d, e, f] = M; M = [a * x, b * x, c * y, d * y, e, f]; }, get depth() { return stack.length; } };
  for (const k of Object.keys(s)) Object.defineProperty(ctx, k, { get: () => s[k], set: (v) => { s[k] = v; }, enumerable: true, configurable: true });
  for (const k of ["beginPath", "moveTo", "lineTo", "closePath", "rect", "clip", "clearRect"]) ctx[k] = () => {};
  for (const k of ["fill", "stroke", "fillText", "fillRect", "drawImage"]) ctx[k] = (...a) => { log.push([k, ...a.map(r), { a: r(s.globalAlpha), M: M.map(r), fill: s.fillStyle, font: s.font, filter: s.filter }]); };
  return ctx;
}
export function fakeRes(vars, log) {
  const free = [];
  return { colour: (c) => String(c).replace(/var\(--([\w-]+)\)/g, (_, n) => vars[n] ?? "#888"), font: () => "x", image: () => null, video: () => null, code: () => null, layer: () => free.pop() || fakeCtx(1920, 1080, log), free: (c) => { if (c.depth) throw new Error("a sheet put back half saved"); free.push(c); } };
}
