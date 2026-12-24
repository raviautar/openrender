// A file an agent on the site sends with curl, to the address import_file gave it (lib/supabase/upload-pass.mjs): once,
// for ten minutes, at most 4 MB, into that person's own folder of the bucket, for the agent's next import_file. The
// address is the only key; a wrong, used or old one says so, in words the agent passes on.
import { serviceClient } from "@/lib/supabase/service";
import { receiveUpload } from "@/lib/supabase/upload-pass.mjs";

const BUCKET = "render-assets";   // lib/supabase/host.mjs BUCKET (not imported: this route needs nothing else of it)

async function* chunksOf(body: ReadableStream<Uint8Array> | null) {
  if (!body) return;
  const reader = body.getReader();
  try { for (;;) { const { done, value } = await reader.read(); if (done) return; yield value; } } finally { reader.cancel().catch(() => {}); }
}

async function take(request: Request, { params }: { params: Promise<{ pass: string }> }) {
  const secret = process.env.OPENRENDER_TALK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY, service = serviceClient();
  const r = !secret || !service ? { status: 503, text: "This site can't take a file sent to it." } : await receiveUpload({
    secret, pass: decodeURIComponent((await params).pass), length: Number(request.headers.get("content-length") || 0), chunks: chunksOf(request.body),
    put: (key: string, buf: Buffer) => service.storage.from(BUCKET).upload(key, buf, { upsert: false, contentType: "application/octet-stream" }),
  });
  return new Response(`${r.text}\n`, { status: r.status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
}

export const PUT = take;
export const POST = take;
