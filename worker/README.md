# Oura sync worker (free Cloudflare tier)

One-time setup:

1. Register an app at https://developer.ouraring.com/ with redirect URI `https://natural-oura.<your-subdomain>.workers.dev/callback`.
2. `npm i -g wrangler && wrangler login`
3. `wrangler kv namespace create OURA_KV` and paste the id into `wrangler.toml`.
4. `wrangler secret put OURA_CLIENT_ID`, `OURA_CLIENT_SECRET`, and `APP_SECRET` (any long random string).
5. `wrangler deploy`
6. Open `https://natural-oura.<your-subdomain>.workers.dev/login?key=<APP_SECRET>` once and approve access.
7. In the app: Settings → paste the worker URL and APP_SECRET (stored only on your phone) → Sync.

The worker stores only Oura tokens. Cycle data never leaves the phone.
