/* EVERY MATCH IN ONE REQUEST (Nan, 2026-12-12, the machine hospitality
 * directive: more useful machine activity per dollar).
 *
 *   GET /find/all.json?q=khao+soi      up to 1,000 records, JSON
 *   GET /find/all?q=khao+soi           the same on one plain page
 *   &p=2 … &p=5                        the next 1,000
 *
 * A results page reads about 6,000 database rows for ten records. This reads
 * four rows a record and no more, so a caller who wants every Chiang Mai
 * dentist asks once and sorts and filters at home. The index, the match and the
 * other spellings are those of the simple box on /find; the order is the index's
 * own (bm25), without the page's reordering by name, distance and meaning.
 *
 * Open to every caller: no key, no 402. The answer is kept at the Cloudflare
 * location for six hours, under the index's own date. It counts against the
 * day's rows like any search (searchbudget.js). */
import { planSimple, narrow, liftIntent, DROP, HAS } from "./fleetsearch.js";
import { budget, metered, overloaded, trip } from "./searchbudget.js";
import { armOf, expOn, foldQ, logEvent } from "./offer.js";

export const ALL_N = 1000;
const ALL_P = 5;
const KEEP_S = 6 * 3600;
const PATHS = new Set(["/find/all", "/find/all/", "/find/all.json"]);
export const ownsAll = (pathname) => PATHS.has(pathname);

const ATTR = "มดแดง Mot Dang · motdang.net";
const TERMS = "https://motdang.net/terms.html";
const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const HAS_NAMES = Object.entries(HAS);

let VER = "", VER_AT = 0;
export function forgetAll() { VER = ""; VER_AT = 0; }                    // tests
async function version(db, now) {
  if (!VER || now - VER_AT > 300e3) {
    VER = String((await db.prepare("SELECT v FROM meta WHERE k = 'generated'").first("v")) || "");
    VER_AT = now;
  }
  return VER;
}

export function allSql(match, sites, page) {
  return { text: "SELECT p.url, p.title, p.abstract, k.site, k.kind, k.sec, k.has, k.lastmod, k.lat, k.lon" +
                 ` FROM (SELECT rowid AS id, rank FROM fts WHERE fts MATCH ? ORDER BY rank LIMIT ${ALL_N}${page > 1 ? ` OFFSET ${(page - 1) * ALL_N}` : ""}) f` +
                 " JOIN keys k ON k.id = f.id JOIN pages p ON p.id = f.id ORDER BY f.rank, f.id",
           binds: [`(${narrow(match, { sites })})${DROP}`] };
}

export function record(r) {
  const here = /^https:\/\/motdang\.net\/c[mr]\/p\/.+\.html$/.test(r.url || "");
  return { url: r.url, title: r.title, abstract: r.abstract || undefined, site: r.site, kind: r.kind || undefined, section: r.sec || undefined,
           lastmod: r.lastmod, lat: r.lat == null ? undefined : Number(r.lat), lng: r.lon == null ? undefined : Number(r.lon),
           has: HAS_NAMES.filter(([, bit]) => Number(r.has || 0) & bit).map(([k]) => k),
           record: here ? r.url.replace(/\.html$/, ".json") : undefined };      // every field of the place
}

const LINKS = `<https://motdang.net/machines.json>; rel="service-desc"; type="application/json", <${TERMS}>; rel="license"`;
const head = (type, extra) => ({ "content-type": `${type}; charset=utf-8`, "access-control-allow-origin": "*",
  "access-control-expose-headers": "etag, link, x-fleet-cache", "x-robots-tag": "noindex", link: LINKS, ...extra });

const json = (o, status, extra) => new Response(JSON.stringify(o), { status, headers: head("application/json", extra) });

function page(doc) {
  const rows = doc.results.map((r) => `<li><a href="${esc(r.url)}">${esc(r.title)}</a>${r.section ? ` <small>${esc(r.section)}</small>` : ""}` +
    `${r.abstract ? `<br>${esc(r.abstract)}` : ""}</li>`).join("\n");
  const q = encodeURIComponent(doc.q);
  return `<!DOCTYPE html><html lang="th" translate="no"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(doc.q)} · ทั้งหมด · all · มดแดง</title><meta name="robots" content="noindex,follow">
<link rel="alternate" type="application/json" href="/find/all.json?q=${q}${doc.page > 1 ? `&amp;p=${doc.page}` : ""}">
<style>body{font:17px/1.5 Georgia,Thonburi,serif;max-width:60em;margin:0 auto;padding:0 1rem 3rem;background:#fffdf8;color:#1a1408}li{margin:.7em 0}small{color:#5c4d38}</style></head><body>
<p><a href="/">มดแดง Mot Dang</a> · <a href="/find?q=${q}">ค้นหา · search</a> · <a href="/machines">ข้อมูล · data</a></p>
<h1>${esc(doc.q)}</h1><p>${doc.count.toLocaleString("en-US")} หน้า · pages${doc.next ? ` · <a href="/find/all?q=${q}&amp;p=${doc.page + 1}">ต่อไป · next</a>` : ""}</p>
<ol start="${(doc.page - 1) * ALL_N + 1}">
${rows}
</ol></body></html>`;
}

export async function allFind(request, env, url, ctx, coreP, now = Date.now()) {
  const t0 = Date.now();
  const fmt = url.pathname.endsWith(".json") ? "json" : "html";
  const q = foldQ(url.searchParams.get("q"));
  const via = (url.searchParams.get("via") || "").replace(/[^a-z0-9]/g, "").slice(0, 8);
  const p = Math.min(ALL_P, Math.max(1, parseInt(url.searchParams.get("p") || "1", 10) || 1));
  if (!q) return json({ error: "no words", use: `${url.origin}/find/all.json?q=khao+soi`, every_record: `${url.origin}/feed/manifest.json`, docs: `${url.origin}/machines.json` }, 400, { "cache-control": "public, max-age=3600" });
  if (!env.SEARCH) return json({ error: "the index is not deployed yet" }, 503, { "retry-after": "300" });
  const { arm, qh } = await armOf(q, env, expOn(env, now));
  const log = (e) => { try { ctx.waitUntil(logEvent(env, request, { kind: "all", arm, qh, via, page: p, ms: Date.now() - t0, shape: fmt, ...e }, now)); } catch { /* none */ } };
  const db = metered(env.SEARCH);
  let cache = null, ckey = null;
  try {
    const ver = await version(db, now);
    cache = caches.default;
    ckey = new Request(`https://motdang.net/__all/${encodeURIComponent(ver)}/${fmt}?q=${encodeURIComponent(q)}&p=${p}`);
    const hit = await cache.match(ckey);
    if (hit) {
      const r = new Response(hit.body, hit);
      r.headers.set("x-fleet-cache", "hit");
      log({ cache: "hit", rows: db.rows() });
      if (r.headers.get("etag") && request.headers.get("if-none-match") === r.headers.get("etag"))
        return new Response(null, { status: 304, headers: r.headers });
      return r;
    }
  } catch { /* the query below says what is wrong */ }

  const b = await budget(env, ctx, now);
  const files = { every_record: `${url.origin}/feed/manifest.json`, docs: `${url.origin}/machines.json` };
  if (b.mode === "static") {
    log({ status: 503, mode: b.mode, rows: db.rows() });
    return json({ error: "the search has read its rows for today; the files answer the same words", ...files }, 503, { "retry-after": "3600", "cache-control": "no-store" });
  }
  try {
    let core = null;
    if (coreP) { try { core = await coreP(); } catch { core = null; } }
    const seg = core ? core.seg : null, thes = core ? core.thes : null;
    const pl = planSimple(liftIntent(q).q || q, seg, thes);
    let rows = [], note = "";
    for (const step of pl.steps || []) {
      const s = allSql(step.match, pl.sites, p);
      rows = (await db.prepare(s.text).bind(...s.binds).all()).results || [];
      if (rows.length) { note = step.note; break; }
      if (p > 1) break;
    }
    const doc = { q, page: p, count: rows.length, complete: p === 1 && rows.length < ALL_N, index: VER || undefined, note: note || undefined,
      next: rows.length === ALL_N && p < ALL_P ? `${url.origin}/find/all.json?q=${encodeURIComponent(q)}&p=${p + 1}` : undefined,
      attribution: ATTR, terms: TERMS, ...files, results: rows.map(record) };
    const body = fmt === "json" ? JSON.stringify(doc) : page(doc);
    const etag = `W/"${VER}-${qh}-${p}-${fmt}"`.replace(/[^\x20-\x7e]/g, "");
    const res = new Response(body, { status: 200, headers: head(fmt === "json" ? "application/json" : "text/html",
      { etag, "cache-control": `public, max-age=${KEEP_S}, s-maxage=${KEEP_S}`, "x-fleet-rows": String(db.rows()) }) });
    if (cache && ckey) try { ctx.waitUntil(cache.put(ckey, res.clone()).catch(() => {})); } catch { /* next asker fills it */ }
    log({ cache: "miss", mode: b.mode, rows: db.rows(), urls: rows.map((r) => r.url), bytes: body.length });
    return res;
  } catch (e) {
    const msg = String(e && e.message || e);
    if (overloaded(msg)) trip(Date.now(), env, ctx);
    log({ status: 503, rows: db.rows() });
    const bad = /fts5|malformed MATCH|syntax error/i.test(msg);
    return json({ error: bad ? "the expression could not be read" : "the index is busy; the files answer the same words", ...files }, bad ? 400 : 503,
                { "cache-control": "no-store", ...(bad ? {} : { "retry-after": "60" }) });
  }
}
