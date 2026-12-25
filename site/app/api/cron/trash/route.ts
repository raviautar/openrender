import crypto from "node:crypto";
import { BUCKET, purgeExpired } from "@/lib/supabase/host.mjs";
import { openSweep } from "@/lib/supabase/upload-sweep.mjs";
import { sweepLimits } from "@/lib/supabase/limits.mjs";
import { serviceClient } from "@/lib/supabase/service";

// The daily Trash job (vercel.json crons): everyone's renders past their days in the Trash go for good, also those of
// people who never come back to their list, and files sent with a pass that nobody brought in. Vercel sends CRON_SECRET with it; without one set, nothing runs.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET, given = request.headers.get("authorization") || "";
  const sha = (s: string) => crypto.createHash("sha256").update(s).digest();
  if (!secret || !crypto.timingSafeEqual(sha(given), sha(`Bearer ${secret}`))) return Response.json({ error: "not for you" }, { status: 401 });
  const admin = serviceClient();
  if (!admin) return Response.json({ error: "SUPABASE_SERVICE_ROLE_KEY is not set" }, { status: 503 });
  try {
    const gone = await purgeExpired(admin, null, { limit: 500, until: Date.now() + 90_000 });
    await sweepLimits(admin.storage, { until: Date.now() + 15_000 }).catch((e) => console.error("cron: limits", (e as Error).message));
    // Files sent with a pass and never brought in, of everybody, also when nobody asks for a pass for days.
    await openSweep({ url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY, bucket: BUCKET, batch: 50 })
      .all(Date.now() + 15_000).catch((e) => console.error("cron: sent files", (e as Error).message));
    return Response.json({ ok: true, gone: gone.length }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("cron: trash", (e as Error).message);
    return Response.json({ error: "failed" }, { status: 500 });
  }
}

export const maxDuration = 120;
