# Supabase for the OpenRender site

Sign-in and per-person renders for the hosted site (`site/`).

- `migrations/`: the `renders` table (one row per OpenRender artifact folder: text files in `content.files`, binary
  ones in the private `render-assets` bucket under `<owner>/<render>/`), with row level security so each person only
  reads and writes their own rows and files.
- `config.toml`: local settings. Ports are 554xx so this stack can run next to another local Supabase. Email and
  password sign-up needs no confirmation, so testers are in at once.
- `tests/renders.test.mjs`: the access rules (one person can't read, change or delete another's render or files) and
  the hosted viewer (`site/lib/supabase/host.mjs`) loading, editing and saving renders, across two instances.

## Run it locally

```sh
colima start
supabase start
node --test supabase/tests/
supabase stop && colima stop
```

`supabase/tests/site-http.test.mjs` asks the running site over HTTP; it's skipped without `SITE_URL=http://localhost:3000`.

For `next dev` in `site/`, put the local URL and anon key in `site/.env.development.local`
(`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`).

## The daily Trash job

`site/vercel.json` runs `/api/cron/trash` once a day: renders past their 30 days in the Trash go for good, also those of
people who don't come back. It only answers Vercel's own call, so set `CRON_SECRET` (any long random text) in the Vercel
project; without it nothing runs, and old Trash is emptied when its owner next opens their list.

## How a hosted render opens

`/a/<id>`, `/viewer/*` and `/api/artifacts/*` on the site are answered by OpenRender's own server code
(`lib/http.mjs`), run per person over a temp folder: the render's row is read as that person, written to the folder,
the request is answered as on the laptop, and what changed goes back to the row (`rev` + 1, only if nobody else saved
meanwhile; otherwise it reads again and runs once more). The local OpenRender is unchanged.

## Sign in with Google (not switched on yet)

1. Google Cloud: an OAuth client of type Web application. Authorized redirect URI
   `https://<project ref>.supabase.co/auth/v1/callback`; JavaScript origin the site's URL. Consent screen: app name
   OpenRender, scopes openid, email and profile only (so returning people see no consent screen).
2. Supabase dashboard, Authentication, Providers, Google: paste the client ID and secret.
3. Vercel: `GOOGLE_SIGNIN=on`, then redeploy.
