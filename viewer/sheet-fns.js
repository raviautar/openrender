// OpenRender sheets: every function, the common ones (sheet-funcs.js) and the rest by family. What isn't the page's first
// look imports this one: with sheet-funcs.js alone XIRR would be #NAME?.

export * from "./sheet-funcs.js";
import { MORE } from "./sheet-funcs.js";
import { F } from "./sheet-values.js";
import "./sheet-fn-math.js";
import "./sheet-fn-stats.js";
import "./sheet-fn-money.js";
import "./sheet-fn-text.js";
import "./sheet-fn-dates.js";
import "./sheet-fn-arrays.js";
import "./sheet-fn-info.js";
export { parseQuery } from "./sheet-fn-query.js";
export { noFunction } from "./sheet-fn-google.js";
// (there before arguments were counted, as those in sheet-funcs.js)
for (const name of ["IRR", "NETWORKDAYS"]) F[name].loose = true;
export const FUNC_NAMES = Object.keys(F).sort();
MORE.in = true;
for (const f of MORE.then.splice(0)) try { f(); } catch (e) { console.error(e); }      // (thrown here, no part that imports this would come)
