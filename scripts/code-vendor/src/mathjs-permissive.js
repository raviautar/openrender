// math.js (Apache-2.0) carries a port of CSparse under the LGPL, which this repo can't take.
// Only math.slu and the second half of math.lusolve with a ready decomposition use it. This file
// stands in for it: the one small step lusolve needs is written here, and slu says it isn't there.
import { factory } from "mathjs-factory";

// values put where the permutation sends them: out[p[k]] = values[k]; no permutation, a copy.
export function csIpvec(p, values) {
  const out = Array.from(values);
  if (p) p.forEach((to, k) => { out[to] = values[k]; });
  return out;
}

const missing = (name) => factory(name, [], () => () => {
  throw new Error("math.slu (sparse LU) isn't in this build of math.js; math.lup and math.lusolve are");
});
export const createCsSqr = missing("csSqr");
export const createCsLu = missing("csLu");
