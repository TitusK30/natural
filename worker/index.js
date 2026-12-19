// Cloudflare Worker: keeps the Oura login and hands the app nightly temperature data.
// Secrets (set with `wrangler secret put`): OURA_CLIENT_ID, OURA_CLIENT_SECRET, APP_SECRET.
// Plain variable (wrangler.toml): APP_ORIGIN, the GitHub Pages address allowed to call this worker.
// KV namespace binding: OURA_KV, which stores only the Oura tokens.

const OURA_AUTHORIZE_URL = "https://cloud.ouraring.com/oauth/authorize";
const OURA_TOKEN_URL = "https://api.ouraring.com/oauth/token";
const OURA_API_URL = "https://api.ouraring.com/v2/usercollection";
const HISTORY_DAYS = 180;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = {
      "Access-Control-Allow-Origin": env.APP_ORIGIN,
      "Access-Control-Allow-Headers": "Authorization",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

    try {
      if (url.pathname === "/login") return startLogin(url, env);
      if (url.pathname === "/callback") return finishLogin(url, env);
      if (url.pathname === "/temps") return json(await fetchTemps(request, env), corsHeaders);
      return new Response("Natural Oura worker", { status: 200 });
    } catch (error) {
      return json({ error: error.message }, corsHeaders, error.status || 500);
    }
  },

  // Nightly cron: keeps the refresh token alive so the app always has a working login.
  async scheduled(event, env) {
    await getAccessToken(env);
  },
};

function json(body, headers, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json" } });
}

function failure(message, status) {
  return Object.assign(new Error(message), { status });
}

function requireAppSecret(secret, env) {
  if (!secret || secret !== env.APP_SECRET) throw failure("Wrong or missing app secret", 401);
}

// Visit /login?key=APP_SECRET once in a browser to connect the ring.
async function startLogin(url, env) {
  requireAppSecret(url.searchParams.get("key"), env);
  const state = crypto.randomUUID();
  await env.OURA_KV.put(`state:${state}`, "1", { expirationTtl: 600 });
  const authorizeUrl = new URL(OURA_AUTHORIZE_URL);
  authorizeUrl.search = new URLSearchParams({
    response_type: "code",
    client_id: env.OURA_CLIENT_ID,
    redirect_uri: `${url.origin}/callback`,
    scope: "daily",
    state,
  });
  return Response.redirect(authorizeUrl.toString(), 302);
}

async function finishLogin(url, env) {
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  if (!state || !code || !(await env.OURA_KV.get(`state:${state}`))) throw failure("Invalid login state", 400);
  await env.OURA_KV.delete(`state:${state}`);
  await saveTokens(env, await requestTokens(env, { grant_type: "authorization_code", code, redirect_uri: `${url.origin}/callback` }));
  return new Response("Oura connected. You can close this tab and sync from the app.", { status: 200 });
}

async function requestTokens(env, params) {
  const response = await fetch(OURA_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...params, client_id: env.OURA_CLIENT_ID, client_secret: env.OURA_CLIENT_SECRET }),
  });
  if (!response.ok) throw failure(`Oura token request failed (${response.status}). Reconnect at /login.`, 502);
  return response.json();
}

async function saveTokens(env, tokens) {
  const expiresAt = Date.now() + (tokens.expires_in - 60) * 1000;
  await env.OURA_KV.put("tokens", JSON.stringify({ accessToken: tokens.access_token, refreshToken: tokens.refresh_token, expiresAt }));
}

// Oura refresh tokens are single use, so the new pair is always saved.
async function getAccessToken(env) {
  const stored = JSON.parse((await env.OURA_KV.get("tokens")) || "null");
  if (!stored) throw failure("Oura is not connected. Open /login?key=... once.", 409);
  if (stored.expiresAt > Date.now()) return stored.accessToken;
  const tokens = await requestTokens(env, { grant_type: "refresh_token", refresh_token: stored.refreshToken });
  await saveTokens(env, tokens);
  return tokens.access_token;
}

async function ouraGet(env, accessToken, collection, startDate, endDate) {
  const query = new URLSearchParams({ start_date: startDate, end_date: endDate });
  const response = await fetch(`${OURA_API_URL}/${collection}?${query}`, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!response.ok) throw failure(`Oura ${collection} request failed (${response.status})`, 502);
  return (await response.json()).data;
}

// Returns { "2026-12-19": { temp: -0.12, badNight: false }, ... }
async function fetchTemps(request, env) {
  requireAppSecret((request.headers.get("Authorization") || "").replace("Bearer ", ""), env);
  const accessToken = await getAccessToken(env);
  const endDate = new Date().toISOString().slice(0, 10);
  const startDate = new Date(Date.now() - HISTORY_DAYS * 86400000).toISOString().slice(0, 10);

  const [readiness, sleep] = await Promise.all([
    ouraGet(env, accessToken, "daily_readiness", startDate, endDate),
    ouraGet(env, accessToken, "daily_sleep", startDate, endDate),
  ]);

  const sleepScoreByDay = Object.fromEntries(sleep.map((entry) => [entry.day, entry.score]));
  const days = {};
  for (const entry of readiness) {
    if (typeof entry.temperature_deviation !== "number") continue;
    const poorSleep = sleepScoreByDay[entry.day] !== undefined && sleepScoreByDay[entry.day] < 60;
    days[entry.day] = { temp: entry.temperature_deviation, badNight: poorSleep };
  }
  return days;
}
