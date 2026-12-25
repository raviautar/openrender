// One of OpenRender's own times (when a render was changed, a version made) as the clock on this computer says it, the
// person's: "17:38Z" was said back to someone at 18:38 as UTC. 2026-12-24T17:38:05.123Z is 2026-12-24T18:38:05+01:00.
// Only for those, each where its answer is put together: a time in what a person wrote is theirs, and is shown as it is.
export function localTime(t) {
  const d = new Date(t);
  if (typeof t !== "string" || !/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(t) || Number.isNaN(d.getTime())) return t;
  const o = -d.getTimezoneOffset(), two = (n) => String(Math.abs(n)).padStart(2, "0");
  return `${new Date(d.getTime() + o * 60000).toISOString().slice(0, 19)}${o < 0 ? "-" : "+"}${two(Math.trunc(o / 60))}:${two(o % 60)}`;
}
