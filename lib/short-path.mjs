// ~ for the home folder, in what a person reads.
import os from "node:os";
import path from "node:path";
export const shortPath = (p, home = os.homedir()) => (home && (p === home || p.startsWith(home + path.sep)) ? "~" + p.slice(home.length) : p);
