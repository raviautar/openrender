# OpenRender website

The public site: landing, every nav and footer page, sign-in screens, and the signed-in renders area.

```sh
npm install
npm run dev     # http://localhost:3000
npm run build
```

- `app/(site)/` marketing pages and sign-in screens; most pages are content in `lib/pages.ts`, rendered by `app/(site)/[slug]`.
- `app/(app)/`, `app/api/`, `lib/supabase/` the signed-in area and auth.
- Deploys build on this laptop: `vercel build --prod`, then `node site/scripts/browser-arch.mjs .vercel/output/functions` (a Mac build stamps every function arm64, and the bundled Chromium is x86_64 only), then `vercel deploy --prebuilt --prod` from the repo root.
- The build keeps the page files of the version that is live, for the pages open while the new one goes up (`site/scripts/copy-viewer.mjs`). It takes `origin/main` for that version; when `main` has moved on already, say which commit is live: `OPENRENDER_BEFORE=<commit> vercel build --prod`. The build's first lines say what it kept.
- After a step back (Vercel's instant rollback), go forward again with a build whose `viewer/` differs from the one stepped back from, by a comment if by nothing else: a page that stayed open meanwhile may have kept older files under that version's name.

## Settings on Vercel

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`: the Supabase project.
- `OPENRENDER_TALK_SECRET` (optional, a long random string): the key for the names of the Realtime channels (a deck's
  talk and remote, "Claude is reading" on an open render) and for an agent's file pass. Without it the service role key
  stands in: the names give nothing of it away, but changing one key then changes the other. Setting it, or changing it,
  takes a deploy; on that day an open page and a phone remote keep the old names until they load again (the Reload line
  after a deploy offers it, and the signs' name is asked for again each day anyway): signs and the remote are missing in
  that page until then, nothing else is.
