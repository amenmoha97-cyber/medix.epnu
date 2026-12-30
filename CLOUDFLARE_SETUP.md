# MEDIX Cloudflare preview

This branch prepares a Worker with a D1 binding named `DB` for `medix-db`.

Build command: `node scripts/cloudflare-build.mjs`.
Preview command: `npx wrangler preview`.
After deployment, check `/api/health`. This endpoint checks connectivity only. Student data and authentication have not been migrated.
