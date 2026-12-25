/* WHAT THE SEARCH MAY SPEND IN A DAY (Nan, 2026-12-12, the machine hospitality
 * directive: hosting under USD 50 a month, machines welcome).
 *
 * D1 bills rows read. This counts the rows the search reads, as D1 reports
 * them, in one number for every location (the search-count Worker), and picks
 * how each search is answered:
 *
 *   full     as always: about 6,000 rows for ten results
 *   tight    past 60% of the day's rows: a search with piled filters, another
 *            order or a deep page is answered lean; a plain one stays full
 *   lean     past 100%, or while the database says it is overloaded: one read
 *            of 4,000 rows for the words, kept for six hours; filters, orders
 *            and pages are worked out from it in the Worker (leanRun)
 *   static   past the hard limit: no database; the page links the files. The last
 *            tenth of that limit is for readers (readers.js, from READ_FROM)
 *
 * Nobody is asked for a check and nobody is turned away before "static".
 *
 * An isolate reports what it read at most every LAG ms, so the day can pass a
 * line by what every isolate reads in that time. At November 2026's rate (about
 * 30 billion rows a day) that is some 16 million rows, USD 0.016. */
const LAG = 45e3, STEP = 2e6, SLOW = 800, STALE = 600e3, BREAK_MS = 30e3;

const START = () => ({ s: null, at: 0, rows: 0, vec: 0, exp: 0, expCalls: 0, busy: null, trip: 0, trips: 0, told: 0 });
let B = START();
export function forgetBudget() { B = START(); }                          // tests

const OFFLINE = { mode: "lean", vec: false, exp: false, ceiling: false };
const UNBOUND = { mode: "full", vec: true, exp: false, ceiling: false };

async function report(env, now) {
  const sent = { rows: B.rows, vec: B.vec, exp: B.exp, expCalls: B.expCalls, trips: B.trips };
  B.rows = 0; B.vec = 0; B.exp = 0; B.expCalls = 0; B.trips = 0;
  let timer;
  try {
    const day = env.SEARCH_DAY.get(env.SEARCH_DAY.idFromName("motdang.net"), { locationHint: "apac" });
    const s = await Promise.race([day.spend(sent),
      new Promise((_, no) => { timer = setTimeout(() => no(new Error("slow")), SLOW); })]);
    B.s = s; B.at = now;
  } catch (e) {
    /* not heard: the numbers go out with the next report */
    B.rows += sent.rows; B.vec += sent.vec; B.exp += sent.exp; B.expCalls += sent.expCalls; B.trips += sent.trips;
    console.error("search-budget", String(e && e.message || e).slice(0, 120));
    B.at = now - LAG + 5e3;                                              // asked again in 5 s
  } finally { clearTimeout(timer); B.busy = null; }
}

/** { mode, vec, exp, ceiling } for a search about to run. */
export async function budget(env, ctx, now = Date.now()) {
  if (!env || !env.SEARCH_DAY) return UNBOUND;
  if (now - B.at > LAG || B.rows > STEP || (B.trips && now - B.at > 5e3)) {
    const p = B.busy || (B.busy = report(env, now));
    if (!B.s || now - B.at > STALE) await p;
    else if (ctx) ctx.waitUntil(p);
  }
  const s = B.s && B.s.calm ? { ...B.s, tripped: true } : B.s || OFFLINE;
  if (now - B.trip < BREAK_MS && s.mode !== "static") return { ...s, mode: "lean", vec: false, tripped: true };
  return s;
}

/** What is known without asking: for an answer that reads no database (the 402). */
export const expKnownOff = () => !!(B.s && B.s.exp === false);

/** D1 said it is overloaded: lean answers in this isolate for half a minute, and
 *  everywhere for two once the counter has heard (search-count/src/budget.js). */
export function trip(now = Date.now(), env = null, ctx = null) {
  B.trip = now; B.trips++;
  /* said at once, at most every 5 s: an isolate may not live to another search */
  if (env && env.SEARCH_DAY && ctx && !B.busy && now - B.told > 5e3) { B.told = now; B.busy = report(env, now); ctx.waitUntil(B.busy); }
}
export const overloaded = (msg) => /overloaded|too many (requests|resources)|timed? ?out|queued|reset because/i.test(String(msg));

export function spent({ rows = 0, vec = 0, exp = 0, expCalls = 0 }) {
  B.rows += rows; B.vec += vec; B.exp += exp; B.expCalls += expCalls;
}

/** A D1 database that adds up the rows each statement read. */
export function metered(db) {
  let n = 0;
  const add = (r) => { const k = Number(r && r.meta && r.meta.rows_read) || 0; n += k; spent({ rows: k }); return r; };
  const wrap = (s) => ({
    inner: s,
    bind: (...a) => wrap(s.bind(...a)),
    all: async () => add(await s.all()),
    run: async () => add(await s.run()),
    raw: (...a) => s.raw(...a),
    first: async (col) => {
      const r = add(await s.all());
      const row = (r.results || [])[0];
      return row === undefined ? null : col === undefined ? row : row[col];
    },
  });
  return {
    prepare: (t) => wrap(db.prepare(t)),
    batch: async (xs) => { const r = await db.batch(xs.map((x) => x.inner || x)); r.forEach(add); return r; },
    rows: () => n,
  };
}

/** Filters piled on the words, another order, or a page past the third. */
export function heavy(st, page) {
  let k = 0;
  if (st.site) k++; if (st.kind) k++; if (st.sec) k++; if (st.from || st.to) k++;
  if (st.in !== "all") k++;
  k += (st.hasAsked || st.has || []).length;
  return k >= 2 || page > 3 || (st.sortAsked && st.sortAsked !== "rank" && k >= 1);
}
export const leanFor = (b, st, page, key) =>
  b.mode === "lean" || b.mode === "static" || (b.mode === "tight" && !key && heavy(st, page));
