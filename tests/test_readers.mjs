/* The readers' share of the day (publish/readers.js, search-count/src/budget.js):
 *     node tests/test_readers.mjs
 * The real handler and the real counter, with an index that finds nothing. */
import assert from "node:assert/strict";
import { spend, reader, limits } from "../search-count/src/budget.js";
import { midnight } from "../search-count/src/count.js";
import { openDoor, ticketOf, markOf, markCookie, OPEN_PATH } from "../publish/readers.js";
import { fleetSearch } from "../publish/fleetsearch.js";
import { forgetBudget } from "../publish/searchbudget.js";

const VARS = { ROWS_DAY: "750000000", ROWS_DAY_FIRST: "400000000", ROWS_FROM: "2026-12-30T00:00:00Z", ROWS_HARD_X: "1.5", TIGHT_AT: "0.6",
               VEC_DAY: "5000", SEARCH_MODE: "auto", READ_SHARE: "0.1", READ_FROM: "2026-12-27T00:00:00Z", READ_MAX: "3" };
const BEFORE = Date.parse("2026-12-26T12:00:00Z"), AFTER = Date.parse("2026-12-28T05:00:00Z");
function storeOf() {
  const m = new Map();
  return { day: () => m.get("day") ?? -1, get: (k) => m.get(k) ?? 0, add: (k, n = 1) => m.set(k, (m.get(k) ?? 0) + n), set: (k, n) => m.set(k, n),
           reset: (d) => { for (const k of [...m.keys()]) if (!k.startsWith("x:")) m.delete(k); m.set("day", d); } };
}
let n = 0;
const t = async (name, f) => { forgetBudget(); await f(); n++; console.log("ok  " + name); };

/* ---- the counter */
await t("before READ_FROM the limits are as they were", () => {
  const s = storeOf();
  assert.equal(spend(s, VARS, { rows: 599e6 }, BEFORE).mode, "lean");
  const r = spend(s, VARS, { rows: 1e6 }, BEFORE);
  assert.equal(r.mode, "static"); assert.equal(r.open, false);
});
await t("after it, everybody else stops at 90% and readers at the same total as before", () => {
  const s = storeOf();
  assert.equal(limits(VARS, AFTER).hard, limits(VARS, BEFORE).hard);
  assert.equal(spend(s, VARS, { rows: 539e6 }, AFTER).mode, "lean");
  let r = spend(s, VARS, { rows: 1e6 }, AFTER);
  assert.equal(r.mode, "static"); assert.equal(r.open, true);
  assert.equal(r.until, midnight(AFTER));
  r = spend(s, VARS, { rows: 60e6 }, AFTER);
  assert.equal(r.mode, "static"); assert.equal(r.open, false);
  assert.equal(reader(s, VARS, "late-reader", AFTER).go, false);
});
await t("READ_SHARE 0 turns it off; forced static stays shut; a share over half is cut to half", () => {
  assert.equal(spend(storeOf(), { ...VARS, READ_SHARE: "0" }, { rows: 599e6 }, AFTER).mode, "lean");
  assert.equal(spend(storeOf(), { ...VARS, SEARCH_MODE: "static" }, {}, AFTER).open, false);
  assert.equal(limits({ ...VARS, READ_SHARE: "5" }, AFTER).shut, 300e6);
});
await t("each mark has READ_MAX searches, and the next day starts again", () => {
  const s = storeOf();
  for (let i = 0; i < 3; i++) assert.equal(reader(s, VARS, "reader-one", AFTER).go, true);
  assert.equal(reader(s, VARS, "reader-one", AFTER).go, false);
  assert.equal(reader(s, VARS, "reader-two", AFTER).go, true);
  assert.equal(reader(s, VARS, "reader-one", AFTER + 864e5).go, true);
});

/* ---- the mark */
const UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const req = (path, { cookie, ua = UA, method = "GET", body, origin, plain } = {}) => {
  const h = new Headers({ "user-agent": ua });
  if (!plain) h.set("sec-fetch-mode", "navigate");
  if (cookie) h.set("cookie", cookie);
  if (origin) h.set("origin", origin);
  const r = new Request("https://motdang.net" + path, { method, body, headers: h });
  if (cookie && !r.headers.get("cookie")) Object.defineProperty(r, "headers", { value: h });
  Object.defineProperty(r, "cf", { value: { country: "TH", asn: 23969 } });
  return r;
};
const sec = { ACCESS_SECRET: "test" }, U = (p) => new URL("https://motdang.net" + p);
const post = async (o, now = Date.now()) => openDoor(req(OPEN_PATH, { method: "POST", ...o }), sec, U(OPEN_PATH), now);
await t("the page's ticket buys a mark; old, altered, foreign and bot requests do not", async () => {
  const body = await ticketOf("test");
  const ok = await post({ body, origin: "https://motdang.net" });
  assert.equal(ok.status, 204);
  const c = ok.headers.get("set-cookie");
  assert.match(c, /^md_seen=.*; HttpOnly; SameSite=Lax; Secure$/);
  assert.notEqual(await markOf(req("/find?q=a", { cookie: c.split(";")[0] }), sec), "");
  assert.equal((await post({ body: await ticketOf("test", Date.now() - 11 * 60e3) })).status, 403);
  assert.equal((await post({ body: body.slice(0, -1) + (body.endsWith("A") ? "B" : "A") })).status, 403);
  assert.equal((await post({ body, origin: "https://elsewhere.example" })).status, 403);
  assert.equal((await post({ body, ua: "curl/8.1" })).status, 403);
  assert.equal((await post({ body, plain: true })).status, 403);               // Chrome's name without Chrome's headers
  assert.equal((await openDoor(req(OPEN_PATH), sec, U(OPEN_PATH))).status, 405);
});
await t("a mark that is expired or signed with another key is no mark", async () => {
  const s = Date.now() / 1000;
  assert.equal(await markOf(req("/find", { cookie: "md_seen=" + await markCookie("test", "abcdefgh-1", s - 5) }), sec), "");
  assert.equal(await markOf(req("/find", { cookie: "md_seen=" + await markCookie("other", "abcdefgh-1", s + 500) }), sec), "");
  assert.equal(await markOf(req("/find", { cookie: "md_seen=" + await markCookie("test", "abcdefgh-1", s + 500) }), sec), "abcdefgh-1");
});

/* ---- /find */
let reads = 0;
const stmt = (text, b = []) => ({ text, b, bind: (...x) => stmt(text, x), all: async () => { reads++; return { results: [], meta: { rows_read: 7 } }; } });
const SEARCH = { prepare: (x) => stmt(x), batch: async (xs) => xs.map(() => { reads++; return { results: [], meta: { rows_read: 7 } }; }) };
async function find(path, day, o = {}) {
  reads = 0;
  const rows = [];
  const env = { ...sec, SEARCH, SITE: { get: async () => null }, OWN_FIND_URL: "", MACHINE_LOG: { writeDataPoint: (p) => rows.push(p.blobs) },
                SEARCH_DAY: { idFromName: () => 1, get: () => day } };
  const ws = [];
  const r = await fleetSearch(req(path, o), env, U(path), { waitUntil: (p) => ws.push(p) }, async () => null);
  const b = await r.text();
  await Promise.allSettled(ws);
  return { s: r.status, b, reads, h: r.headers, mode: (rows[0] || [])[5] };
}
const shut = (x = {}) => ({ spend: async () => ({ mode: "static", calm: false, vec: false, ceiling: false, exp: false, open: true, until: Date.parse("2026-12-28T17:00:00Z"), ...x }),
                            reader: async () => ({ go: true }) });
const cookie = "md_seen=" + await markCookie("test", "reader-in-chiang-mai", Date.now() / 1000 + 3600);

await t("no mark: the small page with its script, the hour of midnight, no database", async () => {
  const r = await find("/find?q=massage", shut());
  assert.equal(r.s, 503); assert.equal(r.reads, 0); assert.equal(r.mode, "static");
  assert.match(r.b, /\/api\/find\/open/); assert.match(r.b, /resting until 00:00, Chiang Mai time/);
  assert.equal(r.h.get("cache-control"), "no-store");
});
await t("a mark: the search runs, logged as a reader's", async () => {
  const r = await find("/find?q=massage", shut(), { cookie });
  assert.equal(r.s, 200); assert.ok(r.reads > 0); assert.equal(r.mode, "reader");
  assert.doesNotMatch(r.b, /\/api\/find\/open/);
});
await t("a mark, JSON (the city map): the search runs; without one, 503 JSON", async () => {
  assert.equal((await find("/find?q=massage&fmt=json", shut(), { cookie })).s, 200);
  forgetBudget();
  assert.equal((await find("/find?q=massage&fmt=json", shut())).s, 503);
});
await t("the share used up, or the reader's own count: closed, and no script to loop", async () => {
  const a = await find("/find?q=massage", shut({ open: false }), { cookie });
  forgetBudget();
  const b = await find("/find?q=massage", { ...shut(), reader: async () => ({ go: false }) }, { cookie });
  for (const r of [a, b]) { assert.equal(r.s, 503); assert.equal(r.reads, 0); assert.doesNotMatch(r.b, /\/api\/find\/open/); }
});
await t("a counter from before this change (no open, no until): closed as before", async () => {
  const r = await find("/find?q=massage", shut({ open: undefined, until: undefined }), { cookie });
  assert.equal(r.s, 503); assert.equal(r.reads, 0); assert.doesNotMatch(r.b, /\/api\/find\/open/);
});
await t("the count out of reach for a marked reader: the search runs", async () => {
  const r = await find("/find?q=massage", { ...shut(), reader: async () => { throw new Error("gone"); } }, { cookie });
  assert.equal(r.s, 200);
});
await t("a day that is not closed asks nobody for a mark", async () => {
  const r = await find("/find?q=massage", shut({ mode: "full", open: false }));
  assert.equal(r.s, 200); assert.equal(r.mode, "full");
});
console.log(`\n${n} passed`);
