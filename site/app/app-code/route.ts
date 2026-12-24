import { createClient } from "@/lib/supabase/server";
import { serviceClient } from "@/lib/supabase/service";
import { safeNext } from "@/lib/supabase/auth";
import { appCodesOn } from "@/lib/supabase/app-code.mjs";

// Where a sign-in link asked for in the app on a phone's home screen ends: the link opens in the phone's browser, which
// can't hand its session to the app (each keeps its own), so this page shows a code to type in the app (POST
// /api/auth/code). Supabase makes it with a fresh sign-in link of the account's (generateLink: its email_otp), so the
// mail needs no change. Only right after a sign-in in this browser: a page that sends a signed-in browser here later
// gets no code. The browser stays signed in, with a way on here.
const FRESH_MS = 5 * 60 * 1000;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const page = (status: number, title: string, body: string, more = "") =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<meta name="robots" content="noindex"><title>${title}</title><style>body{font:17px/1.5 -apple-system,system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;text-align:center;padding:24px;background:#faf8f2;color:#121a33}` +
      `.code{font:600 40px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.12em;margin:18px 0 8px;user-select:all;-webkit-user-select:all}a{color:#3b5bdb}</style></head>` +
      `<body><div style="max-width:420px"><h1 style="font-size:22px;margin:0 0 6px">${title}</h1><p style="margin:0;color:#55617d">${body}</p>${more}` +
      `</div></body></html>`,
    { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-robots-tag": "noindex" } },
  );

export async function GET(request: Request) {
  const next = safeNext(new URL(request.url).searchParams.get("next"));
  // Codes off (app-code.mjs): no code is ever made here; a link from before goes on in this browser.
  if (!appCodesOn()) return page(404, "No codes here", "In OpenRender on your home screen, sign in with Google.",
    `<p style="margin:22px 0 0;font-size:15px"><a href="${esc(next)}">Go on here, in this browser</a></p>`);
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  const on = `<p style="margin:22px 0 0;font-size:15px"><a href="${esc(next)}">Or go on here, in this browser</a></p>`;
  if (!user) return page(400, "Sign in from the app", "Open OpenRender on your home screen and ask for a new link there.");
  const at = Date.parse(user.last_sign_in_at || "");
  const admin = serviceClient();
  if (!user.email || !(Date.now() - at < FRESH_MS) || !admin) return page(400, "No code here", "Ask for a new link in OpenRender on your home screen.", on);
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: user.email });
  const otp = link?.properties?.email_otp;
  if (error || !otp) {
    console.error("auth: app code", error?.message);
    return page(500, "That didn't work", "Go back to OpenRender on your home screen and ask for a new link.", on);
  }
  const shown = otp.length === 6 ? `${otp.slice(0, 3)} ${otp.slice(3)}` : otp;
  return page(200, "Your code for the app", "Type it in OpenRender on your home screen, where it says Check your inbox.",
    `<div class="code" aria-label="${esc(otp.split("").join(" "))}">${esc(shown)}</div><p style="margin:0;color:#55617d;font-size:15px">It works once, within the hour.</p>${on}`);
}
