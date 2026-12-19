// Cloudflare Worker: keeps the Oura login, hands the app nightly Oura data (temperature, sleep, heart rate, HRV),
// and holds the app's automatic backup. The backup is encrypted on the phone before it is sent, so the worker
// only ever stores ciphertext. Nothing here is ever written to GitHub.
// Secrets (set with `wrangler secret put`): OURA_CLIENT_ID, OURA_CLIENT_SECRET, APP_SECRET.
// Plain variable (wrangler.toml): APP_ORIGIN, the GitHub Pages address allowed to call this worker.
// KV namespace binding: OURA_KV, which stores the Oura tokens and the encrypted backups.

const OURA_AUTHORIZE_URL = "https://cloud.ouraring.com/oauth/authorize";
const OURA_TOKEN_URL = "https://api.ouraring.com/oauth/token";
const OURA_API_URL = "https://api.ouraring.com/v2/usercollection";
const MAX_WINDOW_DAYS = 62;                 // one request covers at most this many nights (keeps the worker inside its CPU limit)
const MAX_BACKUP_BYTES = 5 * 1024 * 1024;
const DAILY_BACKUP_KEEP_SECONDS = 45 * 86400; // dated copies are kept 45 days; the latest is kept until replaced

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = {
      "Access-Control-Allow-Origin": env.APP_ORIGIN,
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
      "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

    try {
      if (url.pathname === "/login") return startLogin(url, env);
      if (url.pathname === "/callback") return finishLogin(url, env);
      if (url.pathname === "/temps" || url.pathname === "/nights") return json(await fetchNights(request, url, env), corsHeaders);
      if (url.pathname === "/backup") return json(await handleBackup(request, url, env), corsHeaders);
      if (url.pathname === "/backups") return json(await listBackups(request, env), corsHeaders);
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

// Follows Oura's next_token paging so long ranges come back whole.
async function ouraGet(env, accessToken, collection, startDate, endDate) {
  const items = [];
  let nextToken = null;
  do {
    const query = new URLSearchParams({ start_date: startDate, end_date: endDate });
    if (nextToken) query.set("next_token", nextToken);
    const response = await fetch(`${OURA_API_URL}/${collection}?${query}`, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!response.ok) throw failure(`Oura ${collection} request failed (${response.status})`, 502);
    const body = await response.json();
    items.push(...(body.data || []));
    nextToken = body.next_token;
  } while (nextToken);
  return items;
}

const isoDay = (date) => date.toISOString().slice(0, 10);
const roundTo = (value, places) => (typeof value === "number" && Number.isFinite(value) ? Number(value.toFixed(places)) : undefined);

// The main sleep of a night: Oura's "long_sleep" if there is one, otherwise the longest period. Naps and rests are skipped.
function mainSleepByDay(periods) {
  const byDay = {};
  for (const period of periods) {
    if (period.type === "deleted" || period.type === "rest" || period.type === "late_nap") continue;
    const best = byDay[period.day];
    const isBetter = !best || (period.type === "long_sleep" && best.type !== "long_sleep")
      || (period.type === best.type && (period.total_sleep_duration || 0) > (best.total_sleep_duration || 0));
    if (isBetter) byDay[period.day] = period;
  }
  return byDay;
}

// Returns one entry per night, keyed by the day you woke up:
// { "2026-12-19": { temp, readiness, sleepScore, bedStart, bedEnd, sleepSec, inBedSec, efficiency, latencySec,
//                    deepSec, remSec, avgHr, lowHr, hrv, breath } }
// Durations are seconds, heart rate bpm, HRV ms (RMSSD), breath per minute, temp °C deviation from your Oura baseline.
// ?start=YYYY-MM-DD&end=YYYY-MM-DD picks the range (at most 62 nights); with no range, the last 62 nights.
async function fetchNights(request, url, env) {
  requireAppSecret((request.headers.get("Authorization") || "").replace("Bearer ", ""), env);
  const accessToken = await getAccessToken(env);
  const endDate = url.searchParams.get("end") || isoDay(new Date());
  let startDate = url.searchParams.get("start") || isoDay(new Date(Date.parse(endDate) - (MAX_WINDOW_DAYS - 1) * 86400000));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) throw failure("Dates must look like 2026-12-19", 400);
  if (Date.parse(endDate) - Date.parse(startDate) > (MAX_WINDOW_DAYS - 1) * 86400000) {
    startDate = isoDay(new Date(Date.parse(endDate) - (MAX_WINDOW_DAYS - 1) * 86400000));
  }
  // The sleep endpoint treats end_date as exclusive, so it asks for one more day.
  const sleepEnd = isoDay(new Date(Date.parse(endDate) + 86400000));

  const [readiness, dailySleep, sleepPeriods] = await Promise.all([
    ouraGet(env, accessToken, "daily_readiness", startDate, endDate),
    ouraGet(env, accessToken, "daily_sleep", startDate, endDate),
    ouraGet(env, accessToken, "sleep", startDate, sleepEnd),
  ]);

  const nights = {};
  const nightFor = (day) => (nights[day] ||= {});
  for (const entry of readiness) {
    const night = nightFor(entry.day);
    if (typeof entry.temperature_deviation === "number") night.temp = roundTo(entry.temperature_deviation, 2);
    if (typeof entry.score === "number") night.readiness = entry.score;
  }
  for (const entry of dailySleep) if (typeof entry.score === "number") nightFor(entry.day).sleepScore = entry.score;
  for (const [day, period] of Object.entries(mainSleepByDay(sleepPeriods))) {
    if (day < startDate || day > endDate) continue;
    Object.assign(nightFor(day), JSON.parse(JSON.stringify({
      bedStart: period.bedtime_start, bedEnd: period.bedtime_end,
      sleepSec: period.total_sleep_duration, inBedSec: period.time_in_bed, efficiency: period.efficiency,
      latencySec: period.latency, deepSec: period.deep_sleep_duration, remSec: period.rem_sleep_duration,
      avgHr: roundTo(period.average_heart_rate, 1), lowHr: period.lowest_heart_rate,
      hrv: period.average_hrv, breath: roundTo(period.average_breath, 1),
    })));
  }
  return nights;
}

// ---- Automatic backup (the phone encrypts it first; this only stores what it is given) ----

async function handleBackup(request, url, env) {
  requireAppSecret((request.headers.get("Authorization") || "").replace("Bearer ", ""), env);
  if (request.method === "PUT") {
    const text = await request.text();
    if (text.length > MAX_BACKUP_BYTES) throw failure("Backup too large", 413);
    const backup = JSON.parse(text);
    if (!backup.cipher || !backup.iv || !backup.salt) throw failure("Backup must be encrypted", 400);
    const savedAt = new Date().toISOString();
    const stored = JSON.stringify({ ...backup, savedAt });
    await env.OURA_KV.put("backup:latest", stored);
    await env.OURA_KV.put(`backup:${savedAt.slice(0, 10)}`, stored, { expirationTtl: DAILY_BACKUP_KEEP_SECONDS });
    return { savedAt };
  }
  const date = url.searchParams.get("date");
  const key = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `backup:${date}` : "backup:latest";
  const stored = await env.OURA_KV.get(key);
  if (!stored) throw failure("No backup found", 404);
  return JSON.parse(stored);
}

async function listBackups(request, env) {
  requireAppSecret((request.headers.get("Authorization") || "").replace("Bearer ", ""), env);
  const listing = await env.OURA_KV.list({ prefix: "backup:" });
  return listing.keys.map((key) => key.name.slice(7)).filter((name) => name !== "latest").sort().reverse();
}
