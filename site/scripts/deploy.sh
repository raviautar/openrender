#!/bin/sh
# Build on this laptop, deploy to production, and move the three staging aliases along. Run from anywhere.
set -e
cd "$(dirname "$0")/../.."
vercel pull --yes --environment=production --non-interactive >/dev/null
vercel build --prod --non-interactive > /tmp/or-build.log 2>&1 || { tail -40 /tmp/or-build.log; exit 1; }
# (a Mac's build stamps every function arm64; the Chromium that makes PDFs and pictures is x86_64 only)
node site/scripts/browser-arch.mjs .vercel/output/functions
grep "^viewer:" /tmp/or-build.log || true
vercel deploy --prebuilt --prod --non-interactive > /tmp/or-deploy.log 2>&1 || { tail -20 /tmp/or-deploy.log; exit 1; }
DEP=$(grep -oE "https://openrender-site-[a-z0-9]+-ravilution.vercel.app" /tmp/or-deploy.log | tail -1)
for A in openrender-staging openrender-staging-critic openrender-staging-first; do
  vercel alias set "$DEP" "$A.vercel.app" --scope ravilution --non-interactive >/dev/null
done
echo "deployed $DEP -> openrender-site.vercel.app and the three staging aliases"
