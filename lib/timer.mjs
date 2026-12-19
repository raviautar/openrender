// OpenRender shared timer: one countdown per artifact (a whiteboard's clock button), kept by the server so
// every open page shows the same one, and kept in <artifact>/timer.json so it outlives a reload and a restart.
// No dependencies.
//
//   {duration, remaining, running, endsAt, updatedAt}    times in milliseconds; endsAt is a clock time while it runs
//
// Actions: {action: "start", ms?} (ms: set to that first) · {action: "pause"} · {action: "reset"} (back to the time set) ·
//          {action: "add", ms} (a minute more or less; while it runs too) · {action: "set", ms}
// as: "agent": it sets and resets a timer that is under way only with force: true, for the people on the page work by it.

export const DEFAULT_MS = 5 * 60 * 1000;
export const MAX_MS = 99 * 60 * 1000 + 59 * 1000;

export class TimerError extends Error {}

const clamp = (v) => Math.max(0, Math.min(MAX_MS, Math.round(v)));

// The timer as it stands now: one that ran out is stopped at 0.
export function timerNow(t, now = Date.now()) {
  const s = { duration: DEFAULT_MS, remaining: DEFAULT_MS, running: false, endsAt: null, updatedAt: null, ...(t || {}) };
  s.duration = clamp(Number(s.duration) || 0);
  s.remaining = clamp(Number(s.remaining) || 0);
  if (s.running) {
    const left = Number(s.endsAt) - now;
    if (!(left > 0)) return { ...s, running: false, endsAt: null, remaining: 0, done: true };
    return { ...s, remaining: clamp(left) };
  }
  return { ...s, endsAt: null };
}

export function applyTimer(t, body = {}, now = Date.now()) {
  const s = timerNow(t, now);
  const ms = Number(body.ms);
  delete s.done;
  const under = s.running || (s.remaining > 0 && s.remaining !== s.duration), anew = ["reset", "set"].includes(body.action) || (body.action === "start" && body.ms != null);
  if (body.as === "agent" && under && anew && body.force !== true) throw new TimerError(`the timer is ${s.running ? "running" : "paused part way"}, so it stays as it is. Start it anew only when the user asks, with force: true; add gives it more time`);
  switch (body.action) {
    case "start":
      if (body.ms != null) {
        if (!(ms > 0)) throw new TimerError("start takes ms, the time to count down from, or none");
        s.duration = s.remaining = clamp(ms);
        s.running = false;
      }
      if (s.running) break;
      if (s.remaining <= 0) s.remaining = s.duration || DEFAULT_MS;
      s.running = true;
      s.endsAt = now + s.remaining;
      break;
    case "pause":
      if (!s.running) break;
      s.remaining = clamp(s.endsAt - now);
      s.running = false;
      s.endsAt = null;
      break;
    case "reset":
      s.running = false;
      s.endsAt = null;
      s.remaining = s.duration;
      break;
    case "add": {
      if (!Number.isFinite(ms)) throw new TimerError("add takes ms, a number (60000 is a minute; negative takes time off)");
      // A timer not started yet (or reset) changes its set time too; one under way keeps it.
      const fresh = !s.running && s.remaining === s.duration;
      if (s.running) {
        const left = clamp(s.endsAt - now + ms);
        s.endsAt = now + left;
        s.remaining = left;
        if (!left) { s.running = false; s.endsAt = null; }
      } else s.remaining = clamp(s.remaining + ms);
      if (fresh) s.duration = s.remaining;
      break;
    }
    case "set":
      if (!Number.isFinite(ms) || ms < 0) throw new TimerError("set takes ms, the time to count down from");
      s.duration = s.remaining = clamp(ms);
      s.running = false;
      s.endsAt = null;
      break;
    default:
      throw new TimerError("action is start, pause, reset, add or set");
  }
  s.updatedAt = new Date(now).toISOString();
  return s;
}
