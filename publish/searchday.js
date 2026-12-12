/* A DAY'S SEARCHES HAVE A CEILING (Nan, 2026-12-12: hosting under USD 50 a
 * month while human traffic is near zero).
 *
 * On 11 Dec 2026 a scraper wearing browser strings sent 176,150 search
 * requests from 11,435 networks, home internet providers among them, nearly
 * all to /search.html. Nothing about one request told it from a reader, so
 * this counts all of them together. Before a
 * search that the colo cache cannot answer, fleetsearch.js (and the translator,
 * quickanswer.js) asks mayRead(). One number for every location, held by the
 * search-count Worker, which also holds the ceiling itself.
 *
 *   under the ceiling   the search runs, as before
 *   "ask"               one Turnstile check; it opens PASS_MAX searches today
 *   "rest"              closed until midnight in Bangkok
 *
 * No database, embedding or vector call is made for an "ask" or a "rest".
 * OFF since 2026-12-12 (search-count's DAY_MAX "0"): the day's rows are what is
 * counted now (searchbudget.js), and this stays as an emergency brake.
 * Without the SEARCH_DAY binding there is no ceiling. Without the two
 * Turnstile keys an "ask" is a "rest". */
import { accessPass, mac } from "./crawlpay.js";
import { budget } from "./searchbudget.js";

const SLOW = 1500;          // ms to wait for the count
const AGAIN = 300e3;        // a closed day is asked about again after this
const BLIND_MAX = 20;       // searches one isolate lets by while the count does not answer
const VERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export const PASS_PATH = "/api/find/pass";

let SHUT = null, BLIND = 0, BLIND_AT = 0;
export function forget() { SHUT = null; BLIND = 0; BLIND_AT = 0; }      // tests

/* ---- the pass: md_find=<id>.<expiry, base36 s>.<signature> */
export const passCookie = async (secret, id, exp) => `${id}.${exp.toString(36)}.${await mac(secret, `find.${id}.${exp.toString(36)}`)}`;
export async function passOf(request, env, now = Date.now()) {
  const m = /(?:^|;\s*)md_find=([\w-]{8,40})\.([0-9a-z]{1,10})\.([\w-]{22})(?:;|$)/.exec(request.headers.get("cookie") || "");
  if (!m || !env.ACCESS_SECRET) return "";
  const exp = parseInt(m[2], 36);
  if (exp * 1000 <= now || exp * 1000 > now + 2 * 864e5) return "";
  const want = await passCookie(env.ACCESS_SECRET, m[1], exp);
  return want === `${m[1]}.${m[2]}.${m[3]}` ? m[1] : "";
}

const canAsk = (env) => !!(env.TURNSTILE_SITEKEY && env.TURNSTILE_SECRET && env.ACCESS_SECRET);

/** null when the search may run (and it is counted), else { why, until }. */
export async function mayRead(request, env, now = Date.now()) {
  if (!env || !env.SEARCH_DAY) return null;
  if (!(await budget(env, null, now)).ceiling) return null;      // DAY_MAX "0": the ceiling is off
  const pass = await passOf(request, env, now);
  const key = (await accessPass(request, env)) === "valid";
  if (SHUT && now < SHUT.again && !key && (SHUT.all || !pass)) return SHUT;
  let timer, r = null;
  try {
    const day = env.SEARCH_DAY.get(env.SEARCH_DAY.idFromName("motdang.net"), { locationHint: "apac" });
    r = await Promise.race([day.take({ pass, key }),
      new Promise((_, no) => { timer = setTimeout(() => no(new Error("slow")), SLOW); })]);
  } catch (e) {
    console.error("search-count", String(e && e.message || e).slice(0, 120));
  } finally { clearTimeout(timer); }
  if (!r) {
    /* The count is out of reach: a few searches go by, then this isolate rests. */
    if (now - BLIND_AT > AGAIN) { BLIND_AT = now; BLIND = 0; }
    return ++BLIND <= BLIND_MAX ? null : { why: "rest", until: BLIND_AT + AGAIN };
  }
  if (r.go) { SHUT = null; return null; }
  const no = { why: r.why === "ask" && canAsk(env) ? "ask" : "rest", until: r.until };
  /* A used-up pass says nothing about the next reader; a closed day does. */
  if (r.why === "rest" || !pass) SHUT = { ...no, all: r.why === "rest", again: Math.min(r.until, now + AGAIN) };
  return no;
}

export const clock = (ms) => new Date(ms + 7 * 3600e3).toISOString().slice(11, 16);
export const restHeaders = (no, now = Date.now()) => ({
  "cache-control": "no-store", "x-search-day": no.why, "x-robots-tag": "noindex",
  "retry-after": String(Math.max(60, Math.ceil((no.until - now) / 1000))) });

/** The same answer for a caller that reads JSON (the city map, the translator). */
export function restJson(no, url, status = 429) {
  return new Response(JSON.stringify({
    error: no.why === "ask" ? "one check opens the search" : `search is resting until ${clock(no.until)}, Chiang Mai time`,
    check: no.why === "ask" ? `${url.origin}/find?q=${encodeURIComponent(url.searchParams.get("q") || url.searchParams.get("text") || "")}` : undefined,
    every_record: `${url.origin}/feed/manifest.json`, docs: `${url.origin}/machines.json`,
    total: 0, results: [] }), { status, headers: {
    "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*", ...restHeaders(no) } });
}

/* ---- POST /api/find/pass — the check page's form */
const SEARCHES = /^\/(find(\/|\.html)?|search(\.html)?)$/;
export function backTo(v, origin) {
  try {
    const u = new URL(String(v || ""), origin);
    if (u.origin === origin && SEARCHES.test(u.pathname)) return u.pathname + u.search;
  } catch { /* the front, below */ }
  return "/find";
}

export async function passDoor(request, env, url, now = Date.now()) {
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { allow: "POST" } });
  let f = null;
  try { f = await request.formData(); } catch { f = new FormData(); }
  const h = new Headers({ location: backTo(f.get("back"), url.origin), "cache-control": "no-store" });
  const token = String(f.get("cf-turnstile-response") || "");
  if (canAsk(env) && token && token.length <= 2048 && await passed(token, request, env, url)) {
    const exp = Math.floor(now / 1000) + 86400;
    const id = crypto.randomUUID();
    h.append("set-cookie", `md_find=${await passCookie(env.ACCESS_SECRET, id, exp)}; Path=/; Max-Age=86400; HttpOnly; SameSite=Lax` +
      (url.protocol === "https:" ? "; Secure" : ""));
  }
  return new Response(null, { status: 303, headers: h });      // not passed: the search shows the check again
}

async function passed(token, request, env, url) {
  try {
    const r = await fetch(VERIFY, { method: "POST", signal: AbortSignal.timeout(5000), body: new URLSearchParams({
      secret: env.TURNSTILE_SECRET, response: token, remoteip: request.headers.get("cf-connecting-ip") || "" }) });
    const j = await r.json();
    if (!j.success) return false;
    /* Cloudflare's published test secrets answer for example.com, with no action. */
    if (/^[123]x0{10}/.test(env.TURNSTILE_SECRET)) return true;
    return j.hostname === url.hostname && j.action === "search";
  } catch { return false; }
}
