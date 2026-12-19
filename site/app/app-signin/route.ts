import { createClient } from "@/lib/supabase/server";
import { serviceClient } from "@/lib/supabase/service";
import { isChallenge, sealTicket } from "@/lib/supabase/app-ticket.mjs";
import { go } from "@/lib/supabase/auth";

// Where the phone app's Google or GitHub sign-in ends, in the phone's browser: the session goes to the app in a sealed
// ticket (lib/supabase/app-ticket.mjs), and this browser is signed out again, so the sign-in lives in the app only.
// Only right after a sign-in: a page that sends a signed-in browser here later gets nothing.
const FRESH_MS = 5 * 60 * 1000;

const page = (status: number, title: string, body: string) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<title>${title}</title><style>body{font:17px/1.5 -apple-system,system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;text-align:center;padding:24px;background:#faf8f5;color:#1d1b18}` +
      `</style></head>` +
      `<body><div><h1 style="font-size:22px;margin:0 0 6px">${title}</h1><p style="margin:0;color:#6b665f">${body}</p>` +
      `</div></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" } },
  );

export async function GET(request: Request) {
  const c = new URL(request.url).searchParams.get("c");
  if (!isChallenge(c)) return go(request, "/signin", { error: "failed" });
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user) return go(request, "/signin", { error: "failed" });
  const at = Date.parse(user.last_sign_in_at || "");
  const admin = serviceClient(), secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!user.email || !(Date.now() - at < FRESH_MS) || !admin || !secret) {
    return page(400, "Sign in from the app", "Open the OpenRender app and choose Continue with Google or GitHub there.");
  }
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: user.email });
  const tokenHash = link?.properties?.hashed_token;
  if (error || !tokenHash) {
    console.error("auth: app sign-in link", error?.message);
    return page(500, "That didn't work", "Go back to the OpenRender app and try once more.");
  }
  const ticket = sealTicket({ tokenHash, challenge: c }, secret);
  // The browser's own copy of the session isn't needed: the app gets its own.
  await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  // A redirect, not a page that sends itself on: the phone's browser hands an app link on only in the chain of redirects
  // that started with a tap (the account chosen at Google or GitHub).
  return new Response(null, { status: 303, headers: { location: `openrender://signin?ticket=${ticket}`, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
