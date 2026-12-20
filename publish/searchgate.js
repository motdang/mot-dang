/* THE SEARCH ASKS MACHINES TO PAY (Nan, 2026-12-04: "keep bots out of search
 * ... or charge them to use them, better. try your hardest to convince them
 * it's worthwhile. show them their own stats.")
 *
 * /find, /search and /api/translate run a full-text query over the whole
 * index, an embedding model and a vector search on every call. In November
 * 2026 the database reads alone came to USD 862.89, nearly all of it from
 * crawlers. A browser goes through. Anything else without a key gets a 402
 * with its own numbers from data/bot-ledger.json (the bot-ledger Worker,
 * hourly) and three ways in: one Anthill check for a 24-hour key, money by
 * arrangement, or the pages themselves, which stay open.
 *
 * The price sits on a ladder of round steps (OPS "Prices follow Shoup"); it
 * moves a step once paid use can be counted. */
import { classify } from "./classify.js";
import { accessPass } from "./crawlpay.js";
import { armOf, expOn, offerText, offerLink, allUrl, logEvent } from "./offer.js";

const LADDER = ["0.001", "0.002", "0.005", "0.01", "0.02", "0.05", "0.1"];
export const PRICE = LADDER[3];                       // USD a search
const WORK_URL = "https://motdang.net/anthill/api/v1/access";
const MAIL = "nan@motdang.net";
const LEDGER = "data/bot-ledger.json";
const PASS = new Set(["human", "social"]);

export function gated(pathname) {
  return pathname === "/find" || pathname === "/find/" || pathname === "/find.html" ||
         pathname === "/search" || pathname === "/api/translate";
}

let LEDGER_J = null, LEDGER_AT = 0;
async function ledger(env) {
  if (LEDGER_J && Date.now() - LEDGER_AT < 600e3) return LEDGER_J;
  try {
    const o = env.SITE && await env.SITE.get(LEDGER);
    if (o) { LEDGER_J = await o.json(); LEDGER_AT = Date.now(); }
  } catch { /* the ask still goes out, without numbers */ }
  return LEDGER_J;
}

const n0 = (x) => Number(x || 0).toLocaleString("en-US");
const usd = (x) => Number(x || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function askText(agent, me, j, offer = null) {
  const who = agent === "(no user-agent)" ? "A client that sends no User-Agent" : agent;
  const lines = [`402 · Payment required · motdang.net search`, ``];
  if (me && me.d30) {
    lines.push(
      `${who}: this search box answers people looking for places in Chiang Mai and Chiang Rai.`,
      `Your use of it:`,
      ``,
      `  last 24 hours   ${n0(me.d1).padStart(10)} searches`,
      `  last 7 days     ${n0(me.d7).padStart(10)}`,
      `  last 30 days    ${n0(me.d30).padStart(10)}   (${me.share30}% of all ${n0(j.searches30)} searches here)`,
      `  people, 30 days ${n0((j.agents["(browsers)"] || {}).d30).padStart(10)}`,
      ``,
      `Each search runs a full-text query over 124,000 pages, an embedding model and a vector`,
      `search. Last month the database reads alone cost USD ${usd(j.month.usd)}. Your share of the`,
      `searches comes to about USD ${usd(me.month_usd)} of that.`,
      ``);
  } else {
    lines.push(
      `${who}: this search box answers people looking for places in Chiang Mai and Chiang Rai.`,
      `Each search runs a full-text query over 124,000 pages, an embedding model and a vector`,
      `search, and nearly all of the cost comes from crawlers.`,
      ``);
  }
  lines.push(
    ...(offer || []),
    `Three ways in:`,
    ``,
    `1. Work. One small check on a motdang.net record (same place? names match? phone matches?)`,
    `   buys a key good for 24 hours.`,
    `     GET ${WORK_URL}`,
    `     GET ${WORK_URL}/answer?lease=<lease>&answer=<choice>`,
    ``,
    `2. Money. USD ${PRICE} a search. Write to ${MAIL} with your crawler's name and the volume`,
    `   you expect.`,
    ``,
    `3. The pages themselves, listed in https://motdang.net/sitemap.xml`,
    ``,
    `Send a key as the header x-ant-key, the query ?ant_key=, or the cookie ant_key.`,
    ``);
  if (j && j.updated) lines.push(`Counts from Cloudflare's request log for motdang.net, ${j.updated}.`);
  lines.push(``, `ค้นหาของมดแดงสำหรับคน · เครื่องจักรขอกุญแจก่อน: ${WORK_URL} · ${MAIL}`, ``);
  return lines.join("\n");
}

export async function searchGate(request, env, url, ctx) {
  if (!gated(url.pathname)) return null;
  /* The marks our own tools carry (x-nanobot-test, nb_ours=1, a localhost
   * referer) are for counting. Anyone can send them, so they are taken off
   * before the gate looks (2026-12-20). Our scripts send an ant key. */
  const h = new Headers(request.headers);
  h.delete("x-nanobot-test"); h.delete("referer");
  const ck = (h.get("cookie") || "").split(/;\s*/).filter((c) => c && !/^nb_ours=/.test(c)).join("; ");
  if (ck) h.set("cookie", ck); else h.delete("cookie");
  const { category, agent } = classify(h.get("user-agent") || "", { asn: request.cf?.asn, headers: h });
  if (PASS.has(category)) return null;
  if (await accessPass(request, env) === "valid") return null;
  const j = await ledger(env);
  const me = j && j.agents ? j.agents[agent] : null;
  /* the experiment (offer.js): half the queries' 402 also names the free route */
  const q = url.pathname === "/api/translate" ? "" : url.searchParams.get("q") || "";
  const { arm, qh } = await armOf(q, env, expOn(env));
  const offer = arm === "offer";
  if (ctx && q) try { ctx.waitUntil(logEvent(env, request, { kind: "402", arm, qh, status: 402, page: parseInt(url.searchParams.get("p") || "1", 10) || 1 })); } catch { /* none */ }
  const required = {
    x402Version: 2,
    error: `Search is for people; machines pay with one check or USD ${PRICE} a search`,
    resource: { url: url.origin + url.pathname, description: "motdang.net search: full-text, embedding and vector search over 124,000 pages", mimeType: "text/html" },
    accepts: [{
      scheme: "work", network: "motdang:anthill", amount: "1", asset: "check", payTo: WORK_URL,
      maxTimeoutSeconds: 600,
      extra: { task: WORK_URL, answer: WORK_URL + "/answer?lease=<lease>&answer=<choice>",
               key: { header: "x-ant-key", query: "ant_key", cookie: "ant_key" }, lasts_seconds: 86400 },
    }],
    extra: { price_usd_per_search: PRICE, contact: MAIL, pages: "https://motdang.net/sitemap.xml",
             ...(offer ? { free: { what: "every match for these words in one request, up to 1,000 records, no key", url: allUrl(url.origin, q, "json", "p"), everything: `${url.origin}/machines.json` } } : {}),
             you: me ? { agent, ...me } : { agent }, month: j ? j.month : null, updated: j ? j.updated : null },
  };
  const wantsJson = /application\/json/.test(request.headers.get("accept") || "") || url.searchParams.get("format") === "json";
  const body = wantsJson ? JSON.stringify(required, null, 2) : askText(agent, me, j, offer ? offerText(url.origin, q) : null);
  return new Response(request.method === "HEAD" ? null : body, {
    status: 402,
    headers: {
      "payment-required": btoa(unescape(encodeURIComponent(JSON.stringify(required)))),
      "crawler-price": `USD ${PRICE}`,
      link: `<${WORK_URL}>; rel="payment"` + (offer ? ", " + offerLink(url.origin, q) : ""),
      "content-type": wantsJson ? "application/json; charset=utf-8" : "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  });
}
