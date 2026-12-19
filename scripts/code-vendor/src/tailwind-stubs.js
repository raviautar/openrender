// What Tailwind's engine asks of Node: one file read (preflight), path.join and nothing else.
import preflight from "tailwindcss/lib/css/preflight.css";
const readFileSync = () => preflight;
const join = (...parts) => parts.join("/");
const no = () => { throw new Error("not in the browser"); };
export { readFileSync, join, no as statSync, join as resolve };
export default { readFileSync, join, resolve: join, statSync: no, parse: no };
