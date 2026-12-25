// A voice with known pauses, for the tests of captions timed to it: each line hummed as long as its letters take to say,
// with a breath at its commas and a gap after it. hum(lines, gaps, {lead, rate}) -> {wav, samples, rate, starts, ends, seconds}
export function hum(lines, gaps, { lead = 0.6, rate = 16000, breath = 0.22, noise = 0.0006, seed = 3 } = {}) {
  const out = [], starts = [], ends = [];
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647), quiet = (sec) => { for (let i = 0; i < sec * rate; i++) out.push((rnd() - 0.5) * noise); };
  quiet(lead);
  lines.forEach((l, n) => {
    starts.push(out.length / rate);
    l.split(/(?<=[,;:])\s+/).forEach((part, k) => {
      if (k) quiet(breath);
      // (syllables: loud and less loud, five a second; how fast somebody speaks changes a little from part to part)
      const long = (Math.max(2, part.replace(/[\s\p{P}]/gu, "").length) / 14) * (0.85 + rnd() * 0.3);
      for (let i = 0; i < long * rate; i++) { const t = i / rate; out.push(Math.sin(2 * Math.PI * 140 * t) * (0.12 + 0.1 * Math.sin(2 * Math.PI * 5 * t)) * Math.min(1, t / 0.02, (long - t) / 0.02) + (rnd() - 0.5) * noise); }
    });
    ends.push(out.length / rate);
    quiet(gaps[n] ?? 0.5);
  });
  const samples = Float32Array.from(out), b = Buffer.alloc(44 + out.length * 2);
  b.write("RIFF"); b.writeUInt32LE(36 + out.length * 2, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(out.length * 2, 40);
  out.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return { wav: b, samples, rate, starts, ends, seconds: out.length / rate };
}
export const LINES = ["This is Ledger.", "It reads your receipts, so you don't have to.", "Take a picture, and it finds the shop, the date and the amount.", "Drop them in all at once.", "Start free.", "Cancel whenever you like."];
export const GAPS = [0.5, 0.9, 0.35, 1.1, 0.3, 0.8];
