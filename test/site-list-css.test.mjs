// The hosted site's list of renders lays out only the cards near the view (site/app/(app)/renders/list.css), and a
// skipped card keeps room around it for the ring of a focused link inside (site/app/(app)/app.css). The suite has no
// browser on the built site: this reads the rules; the times are in LOG.md (round 6, area 7).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, "site", "app", "(app)", f), "utf8");

test("hosted list: cards skipped until near, with room for the whole focus ring", () => {
  const list = read("renders/list.css"), app = read("app.css");
  const rule = /\.app-renders > \.app-row \{([^}]*)\}/.exec(list)?.[1] || "";
  assert.match(rule, /content-visibility:\s*auto/);
  assert.match(rule, /contain-intrinsic-height:\s*auto \d+px/, "a remembered height, so the scroll bar stays put");
  const margin = Number(/overflow-clip-margin:\s*(\d+)px/.exec(rule)?.[1] || 0);
  const ring = /\.app-shell :focus-visible \{[^}]*outline:\s*(\d+)px[^}]*outline-offset:\s*(\d+)px/.exec(app);
  assert.ok(ring, "the ring is where this test reads it");
  assert.ok(margin >= Number(ring[1]) + Number(ring[2]), `${margin} px around a card for a ring ${ring[1]} px wide, ${ring[2]} px out`);
});

test("hosted Trash: what was just done, with its Undo, stays in sight however far down it was done", () => {
  const css = read("renders/list.css"), page = read("trash/trash-list.tsx");
  assert.match(/\.app-said \{([^}]*)\}/.exec(css)?.[1] || "", /position:\s*sticky;\s*top:\s*\d+px/);
  const notes = page.match(/<p className=(?:"|\{`)[^>]*app-note[^>]*/g) || [];
  assert.equal(notes.length, 2, "what is said, and what still waits to go for good");
  for (const n of notes) assert.match(n, /app-said/);
});
