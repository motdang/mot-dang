/* The machines' doors, the row budget, lean answers and the experiment's arms,
 * under plain node with a small index made here: node tests/test_machines.mjs */
import { DatabaseSync } from "node:sqlite";
import { limits, spend, expUsd } from "../search-count/src/budget.js";
import { budget, metered, heavy, leanFor, forgetBudget, spent, trip, overloaded } from "../publish/searchbudget.js";
import { armOf, expOn, foldQ, rec5, logEvent } from "../publish/offer.js";
import { allFind, ownsAll, forgetAll } from "../publish/allfind.js";
import { machines, ownsMachines, addToLlms, machinesJson } from "../publish/machines.js";
import { searchGate } from "../publish/searchgate.js";
import { fleetSearch, canonical, bboxOf, leanPick, leanOrder } from "../publish/fleetsearch.js";

let bad = 0;
const ok = (c, m) => { if (!c) bad++; console.log(`  ${c ? "ok  " : "FAIL"} ${m}`); };
console.error = () => {};

/* ---- a small index */
const N = 1300;
const lite = new DatabaseSync(":memory:");
lite.exec(`CREATE TABLE pages(id INTEGER PRIMARY KEY, site TEXT, host TEXT, url TEXT, title TEXT, abstract TEXT DEFAULT '', lastmod TEXT, kb INTEGER, crumbs TEXT, thumb TEXT, rich TEXT);
CREATE TABLE keys(id INTEGER PRIMARY KEY, site TEXT, host TEXT, lastmod TEXT, title TEXT, lat REAL, lon REAL, kind TEXT, sec TEXT, has INTEGER DEFAULT 0, sk INTEGER, evn TEXT, evu TEXT, score INTEGER DEFAULT 0, evc INTEGER DEFAULT 0);
CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT); CREATE TABLE scheds(k INTEGER PRIMARY KEY, iv TEXT);
INSERT INTO meta VALUES('generated','2026-12-12T00:00:00Z'); INSERT INTO meta VALUES('sec_en:000','{"x":"y"}'); INSERT INTO scheds VALUES(1,'[[0,10080]]');
CREATE VIRTUAL TABLE fts USING fts5(title_s, body_s, url_s, site_s);`);
for (let i = 1; i <= N; i++) {
  const u = `https://motdang.net/cm/p/noodle-${i}.html`, t = `Noodle shop ${i}`;
  lite.prepare("INSERT INTO pages VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(i, "motdang", "motdang.net", u, t, "Boat noodles <b>", "2026-12-01", 5, "[]", null, "{}");
  lite.prepare("INSERT INTO keys(id,site,host,lastmod,title,lat,lon,kind,sec,has) VALUES(?,?,?,?,?,?,?,?,?,?)").run(i, "motdang", "motdang.net", "2026-12-01", t, 18.7, 98.9, "place", i % 2 ? "Food" : "Market", i % 3 ? 1 : 3);
  lite.prepare("INSERT INTO fts(rowid,title_s,body_s,url_s,site_s) VALUES(?,?,?,?,?)").run(i, t, "boat noodles " + (i <= 40 ? "duck" : ""), u, "motdang");
}
let reads = 0, down = "";
const run1 = (s) => { if (down) throw new Error(down); reads++; const results = lite.prepare(s.text).all(...s.binds); return { results, meta: { rows_read: results.length * 4 } }; };
const stmt = (text, binds = []) => ({ text, binds, bind: (...b) => stmt(text, b), all: async () => run1({ text, binds }) });
const SEARCH = { prepare: (t) => stmt(t), batch: async (xs) => xs.map(run1) };
const kept = new Map();
globalThis.caches = { default: {
  match: async (k) => { const r = kept.get(k.url); return r && r.clone(); },
  put: async (k, r) => { kept.set(k.url, new Response(await r.text(), { status: r.status, headers: r.headers })); } } };
const pend = []; const ctx = { waitUntil: (p) => pend.push(p) };
const settle = async () => { while (pend.length) await pend.shift(); };
const logs = []; const MACHINE_LOG = { writeDataPoint: (d) => logs.push(d) };
let state = { mode: "full", vec: true, exp: true, ceiling: false }, told = [];
const SEARCH_DAY = { idFromName: (n) => n, get: () => ({ spend: async (r) => { told.push(r); if (state === null) throw new Error("gone"); return state; } }) };
const env = { SEARCH, SEARCH_DAY, MACHINE_LOG, ACCESS_SECRET: "test-secret", OWN_FIND_URL: "", EXP: "on", EXP_FROM: "2020-01-01T00:00:00Z", EXP_UNTIL: "2099-01-01T00:00:00Z" };
const PHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1";
const req = (path, h = {}) => new Request("https://motdang.net" + path, { headers: { "user-agent": PHONE, "sec-fetch-mode": "navigate", ...h } });
const find = async (path, e = env, h) => { const r = await fleetSearch(req(path, h), e, new URL("https://motdang.net" + path), ctx, async () => null); const body = await r.text(); await settle(); return { status: r.status, h: r.headers, body }; };
const all = async (path, e = env, h) => { const r = await allFind(req(path, h), e, new URL("https://motdang.net" + path), ctx, async () => null); const body = await r.text(); await settle(); return { status: r.status, h: r.headers, body }; };
const fresh = (s) => { forgetBudget(); forgetAll(); kept.clear(); state = s; told = []; logs.length = 0; reads = 0; down = ""; };
const FULL = { mode: "full", vec: true, exp: true, ceiling: false };

/* queries in each arm */
const arms = { offer: [], control: [] };
for (let i = 1; i <= 400; i++) arms[(await armOf(`noodle ${i}`, env)).arm].push(`noodle ${i}`);

console.log("the day's rows, at the counter");
{
  const m = new Map(); const store = { day: () => m.get("day") ?? -1, get: (k) => m.get(k) ?? 0, add: (k, n = 1) => m.set(k, (m.get(k) ?? 0) + n), set: (k, n) => m.set(k, n),
    reset: (d) => { for (const k of [...m.keys()]) if (!k.startsWith("x:")) m.delete(k); m.set("day", d); } };
  const cfg = { ROWS_DAY: "1000", ROWS_HARD_X: "1.5", TIGHT_AT: "0.6", VEC_DAY: "3", SEARCH_MODE: "auto", EXP: "on", EXP_UNTIL: "2026-12-27T00:00:00Z", EXP_USD: "15", DAY_MAX: "0" };
  const T = Date.parse("2026-12-15T05:00:00Z");
  ok(spend(store, cfg, { rows: 500 }, T).mode === "full", "half the rows: full");
  ok(spend(store, cfg, { rows: 100 }, T).mode === "tight", "60%: tight");
  ok(spend(store, cfg, { rows: 400 }, T).mode === "lean", "100%: lean");
  ok(spend(store, cfg, { rows: 500 }, T).mode === "static", "150%: static");
  ok(spend(store, cfg, { vec: 3 }, T).vec === false, "the meaning searches have their own number");
  ok(spend(store, cfg, {}, T + 864e5).mode === "full", "the next day starts again");
  ok(spend(store, cfg, { exp: 1e9, expCalls: 1 }, T + 864e5).exp === true && spend(store, cfg, { exp: 15e9 }, T + 2 * 864e5).exp === false, "the experiment stops at USD 15 and its count outlives the day");
  ok(spend(store, { ...cfg, EXP_USD: "999" }, {}, Date.parse("2026-12-27T00:00:01Z")).exp === false, "and at its end date");
  ok(spend(store, { ...cfg, EXP: "off", EXP_USD: "999" }, {}, T).exp === false, "and when it is switched off");
  ok(spend(store, { ...cfg, SEARCH_MODE: "static" }, {}, T + 5 * 864e5).mode === "static", "SEARCH_MODE forces a mode");
  ok(spend(store, cfg, { rows: -5 }, T + 6 * 864e5).rows === 0 && spend(store, cfg, { rows: "x" }, T + 6 * 864e5).rows === 0, "a bad number counts nothing");
  ok(spend(store, cfg, { trips: 1 }, T + 8 * 864e5).mode === "lean" && spend(store, cfg, {}, T + 8 * 864e5 + 119e3).mode === "lean" && spend(store, cfg, {}, T + 8 * 864e5 + 121e3).mode === "tight" && spend(store, cfg, {}, T + 8 * 864e5 + 31 * 60e3).mode === "full", "an overload heard from one isolate: lean everywhere for two minutes, tight for thirty, then full");
  ok(limits({ ROWS_DAY: "750000000", ROWS_DAY_FIRST: "400000000", ROWS_FROM: "2026-12-30T00:00:00Z" }, T).rows === 4e8 &&
     limits({ ROWS_DAY: "750000000", ROWS_DAY_FIRST: "400000000", ROWS_FROM: "2026-12-30T00:00:00Z" }, Date.parse("2026-12-31T00:00:00Z")).rows === 7.5e8, "December's smaller number, then the ordinary one");
  ok(expUsd(1e9, 0) === 1, "a billion rows is a dollar");
}

console.log("the budget in an isolate");
{
  fresh(FULL);
  await budget(env, ctx); await budget(env, ctx);
  ok(told.length === 1, "asked once, then held");
  spent({ rows: 3e6 }); await budget(env, ctx); await settle();
  ok(told.length === 2 && told[1].rows === 3e6, "two million rows read: reported at once");
  fresh(null);
  ok((await budget(env, ctx)).mode === "lean", "the counter out of reach: lean");
  spent({ rows: 10 }); state = FULL; await budget(env, ctx, Date.now() + 60e3); await settle();
  ok(told.at(-1).rows === 10, "what was read meanwhile is reported later");
  fresh(FULL); await budget(env, ctx); trip();
  ok((await budget(env, ctx)).mode === "lean" && (await budget(env, ctx, Date.now() + 31e3)).mode === "full", "an overloaded database: lean for half a minute");
  ok(overloaded("D1_ERROR: D1 DB is overloaded. Too many requests queued.") && !overloaded("fts5: syntax error"), "overload is told from a bad query");
  ok((await budget({}, ctx)).mode === "full", "no binding: as before");
  const m = metered(SEARCH); await m.batch([m.prepare("SELECT * FROM meta")]); await m.prepare("SELECT v FROM meta WHERE k=?").bind("generated").first("v");
  ok(m.rows() === 12, "rows read are added up, batch and first()");
  const st = { in: "all", has: [], hasAsked: [] };
  ok(!heavy(st, 1) && !heavy({ ...st, kind: "place" }, 2) && heavy({ ...st, kind: "place", sec: "Food" }, 1) && heavy(st, 4), "piled filters and deep pages are heavy");
  ok(leanFor({ mode: "tight" }, { ...st, kind: "place", sec: "Food" }, 1, false) && !leanFor({ mode: "tight" }, st, 1, false) && !leanFor({ mode: "tight" }, { ...st, kind: "place", sec: "Food" }, 1, true), "tight: heavy ones go lean, plain ones and keys do not");
}

console.log("one address for one question");
{
  const c = (p) => { const u = canonical(new URL("https://motdang.net" + p)); return u.pathname + u.search; };
  ok(c("/search.html?kind=place&q=khao++soi&utm_source=x&p=1&has=") === "/find?q=khao+soi&kind=place", "order, path, defaults and strangers go");
  ok(c("/find?has=toilet,photo&q=a") === c("/search?q=a&has=photo,toilet"), "has in one order");
  ok(c("/find?q=a&sort=bogus&kind=zzz&from=yesterday&p=0") === "/find?q=a", "values that mean nothing go");
  ok(c("/find?q=a&fmt=json&n=200&bbox=98,18,99,19") === "/find?q=a&bbox=98%2C18%2C99%2C19&n=200&fmt=json", "the map's question is kept whole");
  ok(c("/find?q=a&adv=1&lucky=1&p=3&sort=new&since=7d") === "/find?q=a&adv=1&since=7d&sort=new&p=3&lucky=1", "every parameter that counts is kept");
  ok(bboxOf("1,2,3") === null, "a broken box is no box");
}

console.log("every match in one request");
{
  fresh(FULL);
  ok(ownsAll("/find/all") && ownsAll("/find/all.json") && !ownsAll("/find"), "its paths");
  let r = await all("/find/all.json?q=Noodle&via=h"); let j = JSON.parse(r.body);
  ok(r.status === 200 && j.count === 1000 && j.complete === false && j.next.endsWith("p=2"), "a thousand records and the way to the rest");
  ok(j.results[0].record === j.results[0].url.replace(".html", ".json") && Array.isArray(j.results[0].has) && j.terms && j.attribution, "each place names its full record; terms and credit travel along");
  const at = reads; r = await all("/find/all.json?via=r&q=noodle");
  ok(reads === at && r.h.get("x-fleet-cache") === "hit", "asked again: no database read, whatever the case or via");
  ok((await all("/find/all.json?q=noodle", env, { "if-none-match": r.h.get("etag") })).status === 304, "304 for an unchanged answer");
  j = JSON.parse((await all("/find/all.json?q=noodle&p=2")).body);
  ok(j.count === 300 && !j.next, "the second thousand");
  j = JSON.parse((await all("/find/all.json?q=duck")).body); ok(j.count === 40 && j.complete, "a small answer says it is complete");
  ok((await all("/find/all.json?q=zzzz")).status === 200, "nothing found is an answer");
  ok((await all("/find/all.json")).status === 400, "no words: how to ask");
  r = await all("/find/all?q=noodle"); ok(r.body.includes("<ol") && !r.body.includes("<b>") && r.h.get("x-robots-tag") === "noindex", "the page, escaped");
  state = { ...FULL, mode: "lean" }; forgetBudget(); ok((await all("/find/all.json?q=boat")).status === 200, "open while the rest is lean");
  fresh({ ...FULL, mode: "static" }); r = await all("/find/all.json?q=noodle"); ok(r.status === 503 && JSON.parse(r.body).every_record && r.h.get("retry-after"), "static: no search, the files named");
  fresh(FULL); down = "D1_ERROR: D1 DB is overloaded."; r = await all("/find/all.json?q=noodle"); ok(r.status === 503 && JSON.parse(r.body).every_record, "the database down: 503 and the files");
  fresh(FULL); for (const q of ['"', "((", "a*b^c", "'; DROP TABLE keys;--", "site:", "-", "x".repeat(900)]) { const s = (await all("/find/all.json?q=" + encodeURIComponent(q))).status; if (![200, 400].includes(s)) ok(false, `a strange query ${q.slice(0, 20)} → ${s}`); }
  ok(lite.prepare("SELECT count(*) n FROM keys").get().n === N, "strange queries answer 200 or 400 and change nothing");
}

console.log("the results page");
{
  const offerQ = arms.offer[0], controlQ = arms.control[0];
  fresh(FULL);
  let a = await find("/find?q=" + encodeURIComponent(offerQ)), b = await find("/find?q=" + encodeURIComponent(controlQ));
  ok(a.status === 200 && a.body.includes("/find/all.json?q=") && /rel="alternate"/.test(a.h.get("link")), "offer: on the page, in the head, in the header");
  ok(b.status === 200 && !b.body.includes("/find/all") && !b.h.get("link"), "control: the page as it was");
  ok(/rel="nofollow" href="\/find\?/.test(a.body) && /rel="nofollow" href="\/find\?/.test(b.body), "filter links are nofollow in both arms");
  const n = reads; await find("/search.html?utm_source=x&q=" + encodeURIComponent(offerQ)); ok(reads === n, "the same question at another address reads nothing");
  await find("/find?fmt=json&q=noodle"); const n2 = reads; await find("/find?fmt=json&q=noodle"); ok(reads === n2, "a JSON question asked twice reads once");
  fresh({ ...FULL, mode: "lean" });
  const full = (fresh(FULL), await find("/find?q=noodle")); fresh({ ...FULL, mode: "lean" }); const lean = await find("/find?q=noodle");
  const tops = (s) => (s.body.match(/class="t" href="[^"]+"/g) || []).length;
  ok(full.body.includes("1,000+") && lean.status === 200 && lean.body.includes("1,000+") && tops(lean) === tops(full) && tops(lean) === 10, "lean: ten results, the count stops at 1,000");
  {
    const before = reads;
    const a1 = await find("/find?q=noodle&kind=place&sec=Food"), a2 = await find("/find?q=noodle&has=contact"), a3 = await find("/find?q=noodle&sort=az&p=2"), a4 = await find("/find?q=noodle&since=1y&site=motdang");
    ok(reads === before && [a1, a2, a3, a4].every((r) => r.status === 200 && tops(r) === 10), "lean: four other filters of the same words, no database read");
    const none = await find("/find?q=noodle&has=toilet"); ok(none.status === 200 && none.body.includes("none among the 1,000 best matches"), "lean: a filter that leaves nothing in a cut set says so");
    const duck = await find("/find?q=duck&has=toilet"); ok(duck.body.includes("0 pages found"), "lean: and in a whole set, plainly");
  }
  {
    fresh(FULL); const f = await find("/find?q=noodle&sec=Food&has=contact"); fresh({ ...FULL, mode: "lean" }); const l = await find("/find?q=noodle&sec=Food&has=contact");
    const u = (s) => (s.body.match(/class="t" href="([^"]+)"/g) || []).sort().join(); ok(u(l).length && l.body.includes("Food"), "lean: the section and contact filters hold together");
  }
  ok(logs.filter((l) => l.blobs[0] === "page").every((l) => l.blobs[5] === "lean"), "and the log says so");
  fresh({ ...FULL, mode: "static" }); const s = await find("/find?q=noodle"); ok(s.status === 503 && reads === 0 && s.h.get("retry-after"), "static: no database read");
  fresh(FULL); const off = await find("/find?q=" + encodeURIComponent(offerQ), { ...env, EXP: "off" }); ok(!off.body.includes("/find/all"), "the experiment off: no offer");
  fresh({ ...FULL, exp: false }); await budget(env, ctx); const st = await find("/find?q=" + encodeURIComponent(offerQ)); ok(!st.body.includes("/find/all"), "the counter's stop reaches the page");
}

{
  fresh({ ...FULL, mode: "lean" }); const far = new Map(); let puts = 0;
  const e2 = { ...env, FEED: { get: async (k) => (far.has(k) ? { json: async () => JSON.parse(far.get(k)) } : null), put: async (k, v) => { puts++; far.set(k, v); } } };
  await find("/find?q=noodle", e2); kept.clear(); const n = reads; const r = await find("/find?q=noodle&in=title&sec=Food", e2);
  ok(puts === 1 && reads - n <= 1 && r.status === 200 && r.body.includes('class="t"'), "lean: another location takes the set from the bucket, title-only included");
  fresh(FULL); down = "D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.";
  const e3 = { ...env, AI: { run: async () => ({ data: [[0.1]] }) }, FIND_VEC: { query: async () => ({ matches: [{ score: 0.9, metadata: { u: "https://motdang.net/cm/p/x.html", t: "By meaning" } }] }) } };
  const m = await find("/find?q=somewhere+quiet", e3); ok(m.status === 200 && m.body.includes("By meaning") && m.h.get("cache-control") === "no-store", "the database down, plain words: results by meaning, not kept");
  forgetBudget(); const m2 = await find("/find?q=somewhere+quiet&kind=place&sec=Food", e3); ok(m2.status === 503, "with filters: 503, as before");
  down = "";
}

console.log("filters and orders worked out in the Worker");
{
  const R = (id, x) => ({ id, site: "a", host: "a.net", lastmod: "2026-12-0" + id, kind: "place", sec: "s", has: 0, title: "T" + id, url: "u" + id, rank: -id, score: id, evc: 0, lat: null, lon: null, ...x });
  const all = [R(1, { has: 1 | 8, evn: "2026-12-20", evu: "2026-12-20", sk: 5 }), R(2, { has: 3, lat: 18.7, lon: 98.9 }), R(3, { kind: "list", site: "b", host: "b.net" }), R(4, { has: 8, evn: "2026-01-01", evu: "2026-01-01" })];
  const ids = (o) => leanPick(all, o, "2026-12-12").map((r) => r.id).join();
  ok(ids({}) === "1,2,3,4" && ids({ kind: "list" }) === "3" && ids({ site: "b.net" }) === "3" && ids({ has: ["photo", "contact"] }) === "2" && ids({ has: ["events"] }) === "1" &&
     ids({ has: ["open"], open: [5] }) === "1" && ids({ bbox: [98, 18, 99, 19] }) === "2" && ids({ from: "2026-12-02", to: "2026-12-03" }) === "2,3", "each filter, as the database applies it");
  const ord = (o) => leanOrder(all, o, "2026-12-12").map((r) => r.id).join();
  ok(ord({}) === "4,3,2,1" && ord({ sort: "new" }) === "4,3,2,1" && ord({ sort: "old" }) === "1,2,3,4" && ord({ sort: "soon" }) === "1,2,3,4" && ord({ sort: "near", pin: { lat: 18.7, lon: 98.9, exact: true } }).startsWith("2") && ord({ names: ["t3"] }).startsWith("3"), "each order");
}

console.log("the arms");
{
  ok(arms.offer.length > 160 && arms.control.length > 160, `about half each (${arms.offer.length} / ${arms.control.length})`);
  const x = await armOf("Khao  SOI", env), y = await armOf("khao soi", env); ok(x.qh === y.qh && x.arm === y.arm, "case and spaces do not change the arm");
  ok(foldQ("ＡＢＣ​  x") === "abc x", "width and zero-width marks fold");
  ok((await armOf("khao soi", { ACCESS_SECRET: "other" })).qh !== y.qh, "the hash is keyed");
  ok(!expOn({ EXP: "on" }) && !expOn({ EXP: "on", EXP_FROM: "2030-01-01T00:00:00Z", EXP_UNTIL: "2031-01-01T00:00:00Z" }), "no dates or a later date: off");
  const s = new Set(); for (let i = 0; i < 124000; i++) s.add(rec5(`https://motdang.net/cm/p/place-${i}.html`)); ok(124000 - s.size < 20, `record hashes: ${124000 - s.size} clashes in 124,000`);
  fresh(FULL); await find("/find?q=secretword+noodle", env, { "cf-connecting-ip": "203.0.113.9" });
  ok(logs.length && !JSON.stringify(logs).includes("secretword") && !JSON.stringify(logs).includes("203.0.113"), "no words and no address in the log");
  await logEvent({ ...env, MACHINE_LOG: { writeDataPoint: () => { throw new Error("x"); } } }, req("/"), { kind: "all" }); ok(true, "a log that breaks breaks nothing");
}

console.log("the 402");
{
  fresh(FULL); const bot = { "user-agent": "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)" };
  const ask = async (q) => { const p = "/find?q=" + encodeURIComponent(q); const r = await searchGate(req(p, bot), env, new URL("https://motdang.net" + p), ctx); await settle(); return { status: r.status, h: r.headers, body: await r.text() }; };
  const a = await ask(arms.offer[0]), b = await ask(arms.control[0]);
  ok(a.status === 402 && b.status === 402 && a.h.get("crawler-price") === b.h.get("crawler-price"), "both arms: 402 at the same price");
  ok(a.body.includes("/find/all.json") && !b.body.includes("/find/all.json"), "only the offer names the free route");
  ok(logs.filter((l) => l.blobs[0] === "402").length === 2 && reads === 0, "logged, and no database read");
  ok(await searchGate(req("/find/all.json?q=x", bot), env, new URL("https://motdang.net/find/all.json?q=x"), ctx) === null, "/find/all is not gated");
}

console.log("the front door");
{
  const files = { "llms.txt": "# Mot Dang\n\n> about\n\n## First\nx\n", "robots.txt": "User-agent: *\nAllow: /\n" };
  const SITE = { get: async (k) => (files[k] ? { etag: "e1", text: async () => files[k], body: null } : null) };
  const blob = new TextEncoder().encode("0123456789");
  const FEED = { get: async (k, o) => k === "missing.json" ? null : { httpEtag: '"f"', size: 10, uploaded: new Date(0), body: new Blob([blob]).stream(), range: { offset: 2, length: 3 } } };
  const go = async (p, h) => { const r = await machines(req(p, h), { SITE, FEED }, new URL("https://motdang.net" + p)); return r && { status: r.status, h: r.headers, body: await r.text() }; };
  ok(["/machines", "/machines.json", "/.well-known/api-catalog", "/feed/manifest.json", "/llms.txt"].every(ownsMachines) && !ownsMachines("/feeder") && !ownsMachines("/index.html"), "its paths");
  const j = JSON.parse((await go("/machines.json")).body); ok(j.doors.length === 10 && j.doors.every((d) => d.get && d.how && d.en && d.th), "ten doors, each with an address");
  ok((await go("/machines", { accept: "application/json" })).h.get("content-type").includes("json") && (await go("/machines")).body.includes("<h1>"), "JSON or a page, as asked");
  ok(JSON.parse((await go("/.well-known/api-catalog")).body).linkset.length === 2, "the linkset");
  const l = await go("/llms.txt"); ok(l.body.startsWith("# Mot Dang") && l.body.indexOf("For machines") < l.body.indexOf("## First") && l.body.endsWith("x\n"), "llms.txt: added, nothing taken out");
  ok((await go("/llms.txt", { "if-none-match": l.h.get("etag") })).status === 304, "and still answers 304");
  ok((await go("/robots.txt")).body.endsWith(files["robots.txt"]), "robots.txt: one comment, the rules as built");
  ok((await go("/feed/missing.json")).status === 404 && (await go("/feed/a..b")) === null, "a file that is not there");
  ok((await go("/feed/full/2026-12-12/all.ndjson.gz")).h.get("cache-control").includes("immutable") && !(await go("/feed/manifest.json")).h.get("cache-control").includes("immutable"), "dated files are kept for good, the manifest is not");
  const part = await go("/feed/full/2026-12-12/all.ndjson.gz", { range: "bytes=2-4" }); ok(part.status === 206 && part.h.get("content-range") === "bytes 2-4/10", "a part of a file");
  ok(addToLlms("no sections", "https://x").includes("For machines") && machinesJson("https://x").licence.attribution, "a file without sections still gets the lines");
}

console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
