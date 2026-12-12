/* The day's ceiling on searches: the count, the pass, and both sides of it
 * through the real /find handler and the translator.
 *     node tests/test_searchday.mjs */
import { take, config, dayOf, midnight } from "../search-count/src/count.js";
import { mayRead, forget, passDoor, passOf, passCookie, backTo, clock } from "../publish/searchday.js";
import { fleetSearch } from "../publish/fleetsearch.js";
import { translateApi } from "../publish/quickanswer.js";
let bad = 0;
const ok = (c, m) => { console.log((c ? "  ok   " : "  FAIL ") + m); if (!c) bad++; };

const mem = () => { let day = -1; const h = new Map(); return { h, day: () => day, get: (k) => h.get(k) || 0,
  add: (k) => h.set(k, (h.get(k) || 0) + 1), reset: (d) => { day = d; h.clear(); } }; };
const T0 = Date.parse("2026-12-11T10:00:00Z");

console.log("the count");
{
  const s = mem(), c = config({ DAY_MAX: "3", HARD_MAX: "6", PASS_MAX: "2", PAST: "check" });
  ok([1, 2, 3].every((n) => { const r = take(s, c, {}, T0); return r.go && r.n === n; }), "three searches under a ceiling of three");
  const a = take(s, c, {}, T0);
  ok(!a.go && a.why === "ask" && s.get("all") === 3, "the fourth is asked, and not counted");
  ok(take(s, c, { pass: "p1" }, T0).go && take(s, c, { pass: "p1" }, T0).go, "a pass opens two");
  ok(take(s, c, { pass: "p1" }, T0).why === "ask", "a used-up pass is asked again");
  ok(take(s, c, { key: true }, T0).go, "an Anthill key goes by");
  ok(take(s, c, { pass: "p2" }, T0).why === "rest" && take(s, c, { key: true }, T0).why === "rest", "at the second number everyone rests");
  ok(take(s, c, {}, midnight(T0) - 1).why === "rest" && take(s, c, {}, midnight(T0)).n === 1, "midnight in Bangkok starts a new count");
  ok(new Date(midnight(T0)).toISOString() === "2026-12-11T17:00:00.000Z" && clock(midnight(T0)) === "00:00", "midnight is 17:00 UTC");
  const r = config({ DAY_MAX: "1", HARD_MAX: "9", PAST: "rest" }), q = mem();
  take(q, r, {}, T0);
  ok(take(q, r, { pass: "p" }, T0).why === "rest" && take(q, r, { key: true }, T0).go, "PAST=rest closes to all but a key");
  ok(config({ DAY_MAX: "50" }).hard === 50 && config({}).max === 1000, "a missing number falls back");
  ok(dayOf(T0) + 1 === dayOf(midnight(T0)), "day numbers");
}

/* ---- the site side, over a count that lives here */
const store = mem();
let cfg = config({ DAY_MAX: "2", HARD_MAX: "50", PASS_MAX: "5", PAST: "check" }), asked = 0, broken = false;
const SEARCH_DAY = { idFromName: (n) => n, get: () => ({ spend: async () => ({ mode: "full", vec: true, exp: false, ceiling: true }), take: async (who) => { asked++; if (broken) throw new Error("down"); return take(store, cfg, who); } }) };
let reads = 0, ai = 0;
const SEARCH = { prepare(text) { return { text, bind() { return this; }, async all() { reads++; return { results: [] }; }, async first() { reads++; return null; } }; },
  async batch(st) { reads += st.length; return st.map(() => ({ results: [] })); } };
const env = { SEARCH, SEARCH_DAY, ACCESS_SECRET: "test-secret", TURNSTILE_SITEKEY: "1x00000000000000000000AA",
  TURNSTILE_SECRET: "1x0000000000000000000000000000000AA", OWN_FIND_URL: "",
  AI: { run: async () => { ai++; return { response: '{"from":"en","t":"ข้าว","r":"khao"}' }; } } };
const ctx = { waitUntil() {} };
const find = async (path, cookie, e = env) => {
  const url = new URL("https://motdang.net" + path);
  const r = await fleetSearch(new Request(url, { headers: cookie ? { cookie } : {} }), e, url, ctx, async () => null);
  return { status: r.status, h: r.headers, body: await r.text() };
};

console.log("under the ceiling");
ok((await find("/find?q=coffee")).status === 200 && reads > 0, "a search runs and reads the index");
ok((await find("/search.html?q=temple")).status === 200 && store.get("all") === 2, "/search.html is counted with the rest");

console.log("past it, with the check");
reads = 0; ai = 0;
let r = await find("/search.html?q=noodle&n=50");
ok(r.status === 429 && r.h.get("x-search-day") === "ask", "the next search gets the check");
ok(reads === 0 && ai === 0, "no database and no model call");
ok(r.body.includes("cf-turnstile") && r.body.includes('value="/find?q=noodle&amp;n=50"') && r.body.includes('href="/advanced.html"'), "the widget, the way back, the place filters");
ok(r.h.get("cache-control") === "no-store", "the check page is not kept");
const n0 = asked;
await find("/find?q=rice"); await find("/find?q=more&adv=1");
ok(asked === n0 && reads === 0, "a closed day is remembered: the count is not asked again");
r = await find("/find?q=rice&fmt=json");
const j = JSON.parse(r.body);
ok(r.status === 429 && Array.isArray(j.results) && j.total === 0 && j.check.includes("/find?q=rice"), "JSON for the map");
reads = 0; r = await find("/find");
ok(r.status === 200 && reads === 0, "the front opens, without the list that reads every row");
const tr = new URL("https://motdang.net/api/translate?text=rice&to=th");
r = await translateApi(tr, env, new Request(tr));
ok(r.status === 429 && ai === 0, "the translator rests too");

console.log("the pass");
const realFetch = globalThis.fetch;
let verdict = { success: true, hostname: "motdang.net", action: "search" }, sent = null;
globalThis.fetch = async (u, o) => { sent = { u: String(u), body: String(o.body) }; return new Response(JSON.stringify(verdict)); };
const door = async (f, e = env) => { const u = new URL("https://motdang.net/api/find/pass");
  return passDoor(new Request(u, { method: "POST", body: new URLSearchParams(f) }), e, u); };
let d = await door({ back: "/search.html?q=noodle", "cf-turnstile-response": "tok" });
const set = d.headers.get("set-cookie") || "";
ok(d.status === 303 && d.headers.get("location") === "/search.html?q=noodle" && /HttpOnly; SameSite=Lax; Secure/.test(set), "a passed check goes back to the search with a cookie");
ok(sent.u.includes("siteverify") && sent.body.includes("response=tok"), "Cloudflare was asked about the token");
const cookie = set.split(";")[0];
r = await find("/search.html?q=noodle", cookie);
ok(r.status === 200, "and the search runs");
for (let i = 0; i < 4; i++) await find("/find?q=x" + i, cookie);
ok((await find("/find?q=y", cookie)).h.get("x-search-day") === "ask", "a used-up pass is asked again");
ok(!(await passOf(new Request("https://motdang.net/", { headers: { cookie: cookie.slice(0, -1) + (cookie.endsWith("A") ? "B" : "A") } }), env)), "a changed signature is no pass");
const old = await passCookie(env.ACCESS_SECRET, "abcdefgh-1", Math.floor(Date.now() / 1000) - 5);
ok(!(await passOf(new Request("https://motdang.net/", { headers: { cookie: "md_find=" + old } }), env)), "nor is an expired one");
verdict = { success: false };
ok(!(await door({ back: "/find?q=a", "cf-turnstile-response": "tok" })).headers.get("set-cookie"), "a failed check gets no cookie");
ok(!(await door({ back: "/find?q=a" })).headers.get("set-cookie"), "nor does no token");
const live = { ...env, TURNSTILE_SECRET: "0x4AAA" };
verdict = { success: true, hostname: "elsewhere.example", action: "search" };
ok(!(await door({ "cf-turnstile-response": "t" }, live)).headers.get("set-cookie"), "nor a token solved on another site");
globalThis.fetch = realFetch;
ok(backTo("https://evil.example/find", "https://motdang.net") === "/find" && backTo("//evil.example/find", "https://motdang.net") === "/find" &&
   backTo("/admin", "https://motdang.net") === "/find" && backTo("/find?q=ก", "https://motdang.net").startsWith("/find?q="), "the way back stays on the search pages");

console.log("past it, without the check");
forget(); cfg = config({ DAY_MAX: "2", HARD_MAX: "50", PAST: "rest" }); reads = 0;
r = await find("/find?q=tea");
ok(r.status === 429 && r.h.get("x-search-day") === "rest" && r.body.includes("Search is resting until 00:00") && !r.body.includes("cf-turnstile") && reads === 0, "the resting page");
forget(); cfg = config({ DAY_MAX: "2", HARD_MAX: "50", PAST: "check" });
r = await find("/find?q=tea", "", { ...env, TURNSTILE_SITEKEY: "" });
ok(r.h.get("x-search-day") === "rest", "no Turnstile keys: it rests");

console.log("the count out of reach");
forget(); broken = true;
let by = 0; for (let i = 0; i < 25; i++) if (!(await mayRead(new Request("https://motdang.net/find"), env))) by++;
ok(by === 20, "twenty searches go by, then this isolate rests");
forget(); broken = false;
ok((await find("/find?q=z", "", { ...env, SEARCH_DAY: undefined })).status === 200, "no binding: no ceiling, as before");

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
