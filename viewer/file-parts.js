// What takes a file in (viewer/design-files.js) and what hands one out (viewer/share.js): no page needs them for its first
// look, so they come once it is quiet, or at once with the first file.

import { toast } from "./ui.js";
import { later } from "./later.js";

export const FILES = later("./design-files.js"), SHARE = later("./share.js");

// A file that doesn't go in what is open becomes a render of its own (design-files.js keepAside) -> what was made, or nothing.
// The line dropped just then: it says so, and Try again goes on with the same file.
export async function keepAside(f, o) {
  for (;;) {
    let m;
    try { m = await FILES(); } catch {
      await new Promise((again) => toast(`${f.name} isn't brought in yet: the page couldn't load what does that`, { error: true, ms: 30000, action: { label: "Try again", onClick: again } }));
      continue;
    }
    return m.keepAside(f, o);
  }
}
