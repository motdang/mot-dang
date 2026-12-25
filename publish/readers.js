/* A SHARE OF THE DAY FOR READERS (Nan, 2026-12-13: people go on searching when
 * scrapers have used up the day's rows).
 *
 * On 13 December 2026 the day's rows were gone at about 18:50 in Chiang Mai and
 * /find closed for everybody. From 07:00 to 19:31 that day 884,561 requests had
 * come dressed as browsers, and the page's own script had reported from two
 * searches. Whether that script runs is the difference used here.
 *
 * search-count sets apart the last READ_SHARE of the day's hard limit
 * (search-count/src/budget.js). When the rest is used up, /find answers a small
 * page. Its script asks for a mark, POST /api/find/open, and loads the search
 * again. A marked reader searches from the share, READ_MAX times a day. No
 * button, no puzzle. A client that runs no script stays on the small page.
 *
 *   page ticket   <time, base36 s>.<signature>, good for ten minutes
 *   mark          cookie md_seen=<id>.<expiry, base36 s>.<signature>, one day
 *
 * The day's total is the same with and without the share. Someone who copies
 * the script's one request can use the share up; then the search is closed
 * until midnight, as it was before. */
import { mac } from "./crawlpay.js";
import { classify } from "./classify.js";

export const OPEN_PATH = "/api/find/open";
const TICKET_S = 600, MARK_S = 86400, SLOW = 1500;
const b36 = (s) => Math.floor(s).toString(36);

export const ticketOf = async (secret, now = Date.now()) => {
  const t = b36(now / 1000);
  return `${t}.${await mac(secret, `open.${t}`)}`;
};
async function ticketOk(secret, v, now) {
  const m = /^([0-9a-z]{1,10})\.([\w-]{22})$/.exec(String(v || ""));
  if (!m) return false;
  const age = now / 1000 - parseInt(m[1], 36);
  return age >= -60 && age <= TICKET_S && m[2] === await mac(secret, `open.${m[1]}`);
}

export const markCookie = async (secret, id, exp) => `${id}.${b36(exp)}.${await mac(secret, `seen.${id}.${b36(exp)}`)}`;
/** The id in a good mark, else "". */
export async function markOf(request, env, now = Date.now()) {
  const m = /(?:^|;\s*)md_seen=([\w-]{8,40})\.([0-9a-z]{1,10})\.([\w-]{22})(?:;|$)/.exec(request.headers.get("cookie") || "");
  if (!m || !env.ACCESS_SECRET) return "";
  const exp = parseInt(m[2], 36);
  if (exp * 1000 <= now || exp * 1000 > now + 2 * MARK_S * 1000) return "";
  return await markCookie(env.ACCESS_SECRET, m[1], exp) === `${m[1]}.${m[2]}.${m[3]}` ? m[1] : "";
}

/** POST /api/find/open, from the small page's script. */
export async function openDoor(request, env, url, now = Date.now()) {
  const say = (status, extra) => new Response(null, { status, headers: { "cache-control": "no-store", ...extra } });
  if (request.method !== "POST") return say(405, { allow: "POST" });
  const from = request.headers.get("origin");
  const { category } = classify(request.headers.get("user-agent") || "", { asn: request.cf?.asn, headers: request.headers });
  if (!env.ACCESS_SECRET || (from && from !== url.origin) || (category !== "human" && category !== "ours")) return say(403);
  const body = (await request.text().catch(() => "")).slice(0, 64);
  if (!await ticketOk(env.ACCESS_SECRET, body, now)) return say(403);
  const v = await markCookie(env.ACCESS_SECRET, crypto.randomUUID(), now / 1000 + MARK_S);
  return say(204, { "set-cookie": `md_seen=${v}; Path=/; Max-Age=${MARK_S}; HttpOnly; SameSite=Lax` + (url.protocol === "https:" ? "; Secure" : "") });
}

/** The day is closed and the share is open: may this request search from it?
 *  "go", "door" (no mark yet: the small page may open it) or "rest". */
export async function fromShare(request, env, bud, now = Date.now()) {
  if (!bud.open || !env.ACCESS_SECRET) return "rest";
  const id = await markOf(request, env, now);
  if (!id) return "door";
  let timer;
  try {
    const day = env.SEARCH_DAY.get(env.SEARCH_DAY.idFromName("motdang.net"), { locationHint: "apac" });
    const r = await Promise.race([day.reader(id), new Promise((_, no) => { timer = setTimeout(() => no(new Error("slow")), SLOW); })]);
    return r && r.go ? "go" : "rest";
  } catch (e) {
    console.error("search-readers", String(e && e.message || e).slice(0, 120));
    return "go";                                   // the count is out of reach; the share still ends with the day's rows
  } finally { clearTimeout(timer); }
}

/** The script of the small page. A second try in the same tab within a minute
 *  stays on the page, so a browser that refuses the cookie does not loop. */
export const doorScript = (ticket) => `<script>(function(){var p=document.getElementById("rd"),t=p.textContent;
try{var k="md_open",w=+sessionStorage.getItem(k)||0;if(Date.now()-w<6e4)return;sessionStorage.setItem(k,Date.now())}catch(e){return}
p.textContent="กำลังเปิดการค้นหา · Opening your search";
fetch("${OPEN_PATH}",{method:"POST",body:"${ticket}",credentials:"same-origin"}).then(function(r){if(!r.ok)throw 0;location.reload()}).catch(function(){p.textContent=t})})()</script>`;
