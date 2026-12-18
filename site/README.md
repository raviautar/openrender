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
