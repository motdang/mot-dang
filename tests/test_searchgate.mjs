/* The search gate: browsers through, machines get a 402 with their own numbers.
 *     node tests/test_searchgate.mjs */
import { searchGate, gated, PRICE } from "../publish/searchgate.js";
import { readFileSync } from "node:fs";
let bad = 0;
const ok = (c, m) => { console.log((c ? "  ok   " : "  FAIL ") + m); if (!c) bad++; };
const j = { updated: "2026-12-04T13:51:44Z", month: { period: "2026-10-30/2026-11-29", usd: 862.89 }, searches30: 6486710,
  agents: { GPTBot: { d1: 58396, d7: 421632, d30: 1979530, share30: 30.5, month_usd: 263.33 },
            "(no user-agent)": { d1: 114172, d7: 873774, d30: 4256460, share30: 65.6, month_usd: 566.21 },
            "(browsers)": { d1: 49, d7: 266, d30: 3950, share30: 0.1, month_usd: 0.53 } } };
const env = { SITE: { get: async () => ({ json: async () => j }) } };
const req = (ua, path = "/find?q=coffee", h = {}) => new Request("https://motdang.net" + path, { headers: { ...(ua ? { "user-agent": ua } : {}), ...h } });
const go = async (r) => searchGate(r, env, new URL(r.url));
const CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
const GPT = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.4; +https://openai.com/gptbot)";

ok(await go(req(CHROME, "/find?q=coffee", { "sec-fetch-mode": "navigate" })) === null, "a browser searches");
const fake = await go(req(CHROME));
ok(fake && fake.status === 402, "a Chrome string without Chrome's own headers is asked");
ok(await go(req(GPT, "/cm/food/")) === null, "a crawler reads pages");
ok(gated("/api/translate") && gated("/search") && !gated("/findx"), "the gated paths");
const g = await go(req(GPT));
ok(g && g.status === 402, "GPTBot on /find gets 402");
const t = await g.text();
ok(t.includes("1,979,530") && t.includes("263.33") && t.includes("862.89"), "its own 30 days and its share of the bill");
ok(g.headers.get("crawler-price") === `USD ${PRICE}`, "the price header");
const pr = JSON.parse(decodeURIComponent(escape(atob(g.headers.get("payment-required")))));
ok(pr.x402Version === 2 && pr.accepts[0].scheme === "work" && pr.extra.you.d30 === 1979530, "x402 reply carries the work scheme and its numbers");
for (const [m, hh] of [["the test header", { "x-nanobot-test": "1" }], ["the nb_ours cookie", { cookie: "nb_ours=1" }], ["a localhost referer", { referer: "http://localhost:8787/" }]]) {
  const r = await go(req("curl/8.4", "/find?q=coffee", hh));
  ok(r && r.status === 402, m + " opens nothing");
}
ok(await go(req(CHROME, "/find?q=coffee", { "sec-fetch-mode": "navigate", cookie: "a=1; nb_ours=1" })) === null, "our own marked browser still searches, as a browser");
const n = await go(req(""));
ok(n && n.status === 402 && (await n.text()).startsWith("402") , "no user agent gets 402");
const nj = await go(req("", "/find?q=x", { accept: "application/json" }));
ok(JSON.parse(await nj.text()).extra.you.agent === "(no user-agent)", "JSON on request");
const u = await go(req("python-requests/2.31"));
ok(u && u.status === 402 && (await u.text()).includes("Three ways in"), "an agent the ledger has not seen gets the ask without numbers");
console.log(bad ? `\n${bad} FAILED` : "\nall passed");
process.exit(bad ? 1 : 0);
