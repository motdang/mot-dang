/* The day's count and what it answers, apart from Cloudflare so that
 * tests/test_searchday.mjs runs it under plain node. */
const TZ = 7 * 3600e3, DAY = 864e5;

/** Bangkok's date, as a day number. */
export const dayOf = (now) => Math.floor((now + TZ) / DAY);
/** The next midnight in Bangkok, ms. */
export const midnight = (now) => (dayOf(now) + 1) * DAY - TZ;

const whole = (v, d) => (/^\d+$/.test(String(v ?? "").trim()) ? Number(v) : d);
export function config(env) {
  const max = whole(env.DAY_MAX, 1000) || Infinity;      // 0 = no ceiling
  return { max, hard: max === Infinity ? max : Math.max(max, whole(env.HARD_MAX, max)), passMax: whole(env.PASS_MAX, 100),
           past: env.PAST === "rest" ? "rest" : "check" };
}

/* One search asks to run. { go: true } counts it. Otherwise nothing is counted
 * and `why` is "ask" (a check opens it) or "rest" (closed), until `until`.
 * store: get(k) → number, add(k), day() → number, reset(day). */
export function take(store, cfg, { pass = "", key = false } = {}, now = Date.now()) {
  const day = dayOf(now), until = midnight(now);
  if (store.day() !== day) store.reset(day);
  const n = store.get("all");
  const no = (why) => ({ go: false, why, n, until });
  if (n >= cfg.hard) return no("rest");
  if (n >= cfg.max && !key) {
    if (cfg.past === "rest") return no("rest");
    if (!pass || store.get("p:" + pass) >= cfg.passMax) return no("ask");
    store.add("p:" + pass);
  }
  store.add("all");
  return { go: true, n: n + 1, until };
}
