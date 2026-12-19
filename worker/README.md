# Oura sync worker (free Cloudflare tier)

One-time setup:

1. Register an app at https://developer.ouraring.com/ with redirect URI `https://natural-oura.<your-subdomain>.workers.dev/callback`.
2. `npm i -g wrangler && wrangler login`
3. `wrangler kv namespace create OURA_KV` and paste the id into `wrangler.toml`.
4. `wrangler secret put OURA_CLIENT_ID`, `OURA_CLIENT_SECRET`, and `APP_SECRET` (any long random string).
5. `wrangler deploy`
6. Open `https://natural-oura.<your-subdomain>.workers.dev/login?key=<APP_SECRET>` once and approve access.
7. In the app: Settings → paste the worker URL and APP_SECRET (stored only on your phone) → Sync.

The worker stores the Oura tokens and the app's automatic backup. The backup is encrypted on the phone with your APP_SECRET before it is sent, so the worker only holds ciphertext.

Already set up an older version? Run `wrangler deploy` again to get sleep, heart rate and HRV sync and backups. No new secrets are needed.
