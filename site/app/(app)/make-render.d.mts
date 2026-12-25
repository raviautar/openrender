// Types for make-render.mjs (plain JavaScript so the tests run it in Node).

export function makeRender(
  what: { type: string; title?: string; timeZone?: string },
  how?: { send?: typeof fetch; online?: () => boolean; limit?: number; now?: () => number },
): Promise<{ go?: string; error?: string }>;
