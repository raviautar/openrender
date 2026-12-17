#!/bin/sh
# Build on this laptop, deploy to production, and move the staging alias along. Run from anywhere.
set -e
cd "$(dirname "$0")/../.."
vercel pull --yes --environment=production --non-interactive >/dev/null
vercel build --prod --non-interactive > /tmp/or-build.log 2>&1 || { tail -40 /tmp/or-build.log; exit 1; }
vercel deploy --prebuilt --prod --non-interactive > /tmp/or-deploy.log 2>&1 || { tail -20 /tmp/or-deploy.log; exit 1; }
DEP=$(grep -oE "https://openrender-site-[a-z0-9]+-ravilution.vercel.app" /tmp/or-deploy.log | tail -1)
vercel alias set "$DEP" openrender-staging.vercel.app --scope ravilution --non-interactive >/dev/null
echo "deployed $DEP -> openrender-site.vercel.app, openrender-staging.vercel.app"
