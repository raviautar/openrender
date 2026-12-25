// A file an agent on the site sends with curl, with the pass import_file gave it in a header (x-openrender-pass, so it
// isn't in the address and the logs that keep addresses: lib/supabase/upload-pass.mjs): once, for ten minutes, at most
// 4 MB, into that person's own folder of the bucket, for the agent's next import_file. The pass is the only key; a
// wrong, used or old one says so, in words the agent passes on; past UPLOAD_LIVE files waiting, it waits.
import { serviceClient } from "@/lib/supabase/service";
import { receiveUpload } from "@/lib/supabase/upload-pass.mjs";

const BUCKET = "render-assets";   // lib/supabase/host.mjs BUCKET (not imported: this route needs nothing else of it)

async function* chunksOf(body: ReadableStream<Uint8Array> | null) {
  if (!body) return;
  const reader = body.getReader();
  try { for (;;) { const { done, value } = await reader.read(); if (done) return; yield value; } } finally { reader.cancel().catch(() => {}); }
}

async function take(request: Request) {
  const secret = process.env.OPENRENDER_TALK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY, service = serviceClient();
  const r = !secret || !service ? { status: 503, text: "This site can't take a file sent to it." } : await receiveUpload({
    secret, pass: request.headers.get("x-openrender-pass") || "", length: Number(request.headers.get("content-length") || 0), chunks: chunksOf(request.body),
    put: (key: string, buf: Buffer) => service.storage.from(BUCKET).upload(key, buf, { upsert: false, contentType: "application/octet-stream" }),
    // what that person's folder holds now, the newest first (the cap is counted here, where the file lands)
    remove: (key: string) => service.storage.from(BUCKET).remove([key]),
    waiting: async (folder: string) => {
      const { data, error } = await service.storage.from(BUCKET).list(folder, { limit: 100, sortBy: { column: "created_at", order: "desc" } });
      return error || !data ? null : data.filter((f) => f.id).map((f) => ({ name: f.name, size: Number(f.metadata?.size ?? 1), at: Date.parse(f.created_at || "") }));
    },
  });
  return new Response(`${r.text}\n`, { status: r.status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}

export const PUT = take;
export const POST = take;
