// The site's own packages aren't installed in a fresh clone (site/node_modules): a test that loads site code which
// imports @supabase/supabase-js (site/lib/supabase/agent.mjs) gets a stand-in whose client does nothing. A test that
// needs the client to answer registers its own (host-agent.test.mjs).
import { register } from "node:module";

register(`data:text/javascript,${encodeURIComponent(`export const resolve = (s, c, next) => (s === "@supabase/supabase-js" ? { url: "data:text/javascript,export const createClient = () => ({});", shortCircuit: true } : next(s, c));`)}`);
