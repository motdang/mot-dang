/* The day's spending on the search and what it allows, apart from Cloudflare so
 * that tests/test_searchbudget.mjs runs it under plain node. */
import { dayOf, midnight } from "./count.js";

const num = (v, d) => (/^\d+(\.\d+)?$/.test(String(v ?? "").trim()) ? Number(v) : d);
export const MODES = new Set(["full", "tight", "lean", "static"]);

/* ROWS_DAY applies from ROWS_FROM; until then ROWS_DAY_FIRST. December 2026's
 * 25 billion free rows were gone by 4 December, so every row until the bill
 * closes is paid for, and the day's number is smaller. */
export function limits(env, now) {
  const from = Date.parse(env.ROWS_FROM || "") || 0;
  const rows = now < from ? num(env.ROWS_DAY_FIRST, 4e8) : num(env.ROWS_DAY, 7.5e8);
  const hard = rows * Math.max(1, num(env.ROWS_HARD_X, 1.5));
  /* the readers' share (publish/readers.js): the last part of the hard limit, so
   * the day's total is the same with it and without it */
  const on = now >= (Date.parse(env.READ_FROM || "") || Infinity);
  const share = on ? Math.min(0.5, num(env.READ_SHARE, 0)) : 0;
  return { rows, hard, shut: hard * (1 - share), readMax: num(env.READ_MAX, 60), tight: rows * num(env.TIGHT_AT, 0.6),
           vec: num(env.VEC_DAY, 5000), mode: MODES.has(env.SEARCH_MODE) ? env.SEARCH_MODE : "auto",
           ceiling: num(env.DAY_MAX, 0) > 0,
           expOn: env.EXP === "on", expUntil: Date.parse(env.EXP_UNTIL || "") || 0, expUsd: num(env.EXP_USD, 15) };
}

/* What the offered route has cost, counted high: every call as a database read
 * that missed the cache, 60 ms of CPU, a request and a log row. */
export const expUsd = (rows, calls) => rows * 1e-9 + calls * (60 * 0.02e-6 + 0.3e-6 + 0.25e-6);

/** store: get(k), add(k, n), set(k, n), day(), reset(day) (keeps "x:" keys). The
 * time of the last overload is stored: this object is put away when idle. */
const CALM = 120e3;            // the whole search stays lean this long after an overload is heard
const WARY = 30 * 60e3;        // and "tight" this long: filtered searches lean, plain ones full. Going
                               // straight back to full let the same flood of filter links overload it
                               // again every two to four minutes (2026-12-12, 03:12 to 03:25 UTC)
export function spend(store, env, { rows = 0, vec = 0, exp = 0, expCalls = 0, trips = 0 } = {}, now = Date.now()) {
  const day = dayOf(now);
  if (store.day() !== day) store.reset(day);
  const L = limits(env, now);
  const n = (v) => Math.min(1e12, Math.max(0, Math.round(Number(v) || 0)));
  if (n(rows)) store.add("rows", n(rows));
  if (n(vec)) store.add("vec", n(vec));
  if (n(exp)) store.add("x:rows", n(exp));
  if (n(expCalls)) store.add("x:calls", n(expCalls));
  if (n(trips)) { store.add("trips", n(trips)); store.set("x:trip", now); }
  const since = now - store.get("x:trip");
  const R = store.get("rows"), V = store.get("vec");
  const usd = expUsd(store.get("x:rows"), store.get("x:calls"));
  const mode = L.mode !== "auto" ? L.mode : R >= L.shut ? "static" : R >= L.rows ? "lean" : since < CALM ? "lean" : R >= L.tight || since < WARY ? "tight" : "full";
  return { mode, calm: since < CALM, vec: V < L.vec, ceiling: L.ceiling, rows: R, vecs: V, trips: store.get("trips"), limit: L.rows, hard: L.hard,
           open: L.mode === "auto" && mode === "static" && R < L.hard, until: midnight(now),
           exp: L.expOn && now < L.expUntil && usd < L.expUsd, expUsd: Math.round(usd * 1e4) / 1e4 };
}

/* One search from the readers' share by one mark: READ_MAX a day each. */
export function reader(store, env, id, now = Date.now()) {
  const day = dayOf(now);
  if (store.day() !== day) store.reset(day);
  const k = "r:" + String(id).slice(0, 40), L = limits(env, now);
  if (store.get("rows") >= L.hard || store.get(k) >= L.readMax) return { go: false };
  store.add(k, 1);
  store.add("readers", 1);
  return { go: true };
}
