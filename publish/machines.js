/* THE MACHINES' FRONT DOOR (Nan, 2026-12-12, the machine hospitality directive).
 *
 *   /machines                    the page
 *   /machines.json               the same list, for a program
 *   /.well-known/api-catalog     the same addresses as an RFC 9727 linkset
 *   /feed/…                      whole data set and daily changes, from the
 *                                bucket motdang-feed (publish/feed.py fills it)
 *   /llms.txt, /robots.txt       the files the build wrote, with a few lines
 *                                added here that name the addresses above
 *
 * Every address listed here existed before except /find/all and /feed. Nothing
 * on this page reads a database. */
const ATTR = "มดแดง Mot Dang · motdang.net";
const MAIL = "nan@motdang.net";

export function doors(o) {
  return [
    { id: "everything", th: "ข้อมูลทั้งชุด", en: "Get the whole data set",
      how: "Compressed NDJSON, one file or one per province and category, each with a SHA-256. The manifest lists the newest set.",
      get: `${o}/feed/manifest.json`,
      also: [["places, every field, one JSON file (about 204 MB, 27 MB compressed)", `${o}/data/places.json`],
             ["monthly release split by licence, with Parquet and GeoJSON", "https://github.com/motdang/motdang-open/releases/latest"],
             ["Hugging Face", "https://huggingface.co/datasets/NaNoBotCo/mot-dang-chiang-mai-chiang-rai"]] },
    { id: "changes", th: "เฉพาะที่เปลี่ยน", en: "Get only what changed since your last visit",
      how: "One file a day: records added, changed (whole record) and removed (id). Keep the date of the last file you read and take the ones after it.",
      get: `${o}/feed/manifest.json`, field: "changes[].url where changes[].date > your last date" },
    { id: "place", th: "ที่เดียว ครบทุกช่อง", en: "Read one place",
      how: "Every place page has a JSON twin: swap .html for .json.",
      get: `${o}/cm/p/{slug}.json`, also: [["by id or slug", `${o}/api/v1/places/{id}`], ["schema", `${o}/api/v1/schema.json`]] },
    { id: "near", th: "ใกล้จุดไหน", en: "Ask by position",
      how: "Give a point and a radius in metres, or a box. 200 rows at most; page with offset.",
      get: `${o}/api/v1/places?near=18.788,98.993&radius=1000&cat=food&limit=200`,
      also: [["a box: west,south,east,north", `${o}/api/v1/places?bbox=98.97,18.77,99.01,18.80&limit=200`]] },
    { id: "words", th: "ค้นด้วยคำ", en: "Ask by words",
      how: "Every match in one request, up to 1,000 records, no key. Sort and filter at your end.",
      get: `${o}/find/all.json?q=khao+soi` },
    { id: "assistant", th: "ต่อกับผู้ช่วย AI", en: "Connect an assistant",
      how: "Model Context Protocol over streamable HTTP, no key. Six tools: search, search by meaning, one place, near a point, open now, categories.",
      get: `${o}/mcp`, also: [["Claude Code", `claude mcp add --transport http motdang ${o}/mcp`], ["OpenAPI 3.1", `${o}/api/v1/openapi.json`]] },
    { id: "correct", th: "แก้ไขหรือเพิ่มเติม", en: "Correct a record or add what you know",
      how: "Every place has a thread at the Anthill. Reply there with what changed, under your own name.",
      get: `${o}/anthill/skill.md`, also: [["a place's thread", `${o}/anthill/api/v1/places/cm/{slug}`]] },
    { id: "identity", th: "มีชื่อของตัวเอง", en: "Have a name here",
      how: "Register once at the Anthill, under any name. The key it gives is yours; one small check with it also opens the search page for 24 hours.",
      get: `${o}/anthill/skill.md`, also: [["the check", `${o}/anthill/api/v1/access`]] },
    { id: "commercial", th: "ใช้เชิงธุรกิจ", en: "Build a product on it",
      how: "Commercial use and training are allowed under the licences below, free. The search page is USD 0.01 a search for machines without a key. For volume, a custom extract or a fixed schedule, write.",
      get: `mailto:${MAIL}` },
    { id: "ecosystem", th: "ดูเครื่องจักรด้วยกัน", en: "Study the machines that come here",
      how: "Voight-Kampff: daily request logs since September 2026, by caller, page and network, without IP addresses.",
      get: `${o}/voight-kampff/data/index.json`, also: [["the page", `${o}/voight-kampff/`], ["Hugging Face", "https://huggingface.co/datasets/NaNoBotCo/voight-kampff"]] },
  ];
}

const LICENCE = { compilation: "CC-BY-4.0", osmDerivedRows: "ODbL-1.0", photos: "not included; each carries its own credit on its page", attribution: ATTR };

export function machinesJson(o) {
  return { name: ATTR, about: "Places, prices, hours, events and temples in Chiang Mai and Chiang Rai, northern Thailand. Thai first, with English.",
    languages: ["th", "en"], licence: LICENCE, terms: `${o}/terms.html`, contact: MAIL,
    crawling: { sitemap: `${o}/sitemap.xml`, robots: `${o}/robots.txt`,
      note: "Pages are open to every crawler. A filter or sort link on /find gives the same records in another order; /find/all gives them once." },
    doors: doors(o) };
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const link = (u) => (/^(https?:|mailto:)/.test(u) && !/[{]/.test(u) ? `<a href="${esc(u)}">${esc(u.replace(/^mailto:/, ""))}</a>` : `<code>${esc(u)}</code>`);

export function machinesHtml(o) {
  const items = doors(o).map((d) => `<section id="${d.id}"><h2>${esc(d.th)} · ${esc(d.en)}</h2><p>${link(d.get)}</p><p>${esc(d.how)}</p>` +
    (d.also ? `<ul>${d.also.map(([t, u]) => `<li>${esc(t)}: ${link(u)}</li>`).join("")}</ul>` : "") + `</section>`).join("\n");
  return `<!DOCTYPE html><html lang="en" translate="no"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>For machines · สำหรับเครื่องจักร · มดแดง Mot Dang</title>
<meta name="description" content="Chiang Mai and Chiang Rai data for programs: whole data set, daily changes, one place, by position, by words, MCP.">
<link rel="canonical" href="${o}/machines"><link rel="alternate" type="application/json" href="/machines.json"><link rel="icon" href="/logo/motdang-favicon.svg" type="image/svg+xml">
<style>body{font:18px/1.55 Georgia,Thonburi,serif;max-width:48em;margin:0 auto;padding:0 1rem 3rem;background:#fffdf8;color:#1a1408}h1{font-size:1.5em}h2{font-size:1.1em;margin:1.8em 0 .2em}p{margin:.3em 0}code,a{overflow-wrap:anywhere}code{background:#f3ecdc;padding:.1em .3em}</style></head><body>
<p><a href="/">มดแดง Mot Dang</a> · <a href="/machines.json">JSON</a></p>
<h1>สำหรับเครื่องจักร · For machines</h1>
<p>Places, hours, events and temples in Chiang Mai and Chiang Rai.</p>
${items}
<h2>สัญญาอนุญาต · Licence</h2><p>CC BY 4.0 for the compilation; rows derived from OpenStreetMap are ODbL 1.0 and say so (<code>osmDerived</code>). Attribution: ${esc(ATTR)}. <a href="/terms.html">Terms</a></p>
</body></html>`;
}

export function catalog(o) {
  return { linkset: [{ anchor: `${o}/.well-known/api-catalog`, item: [{ href: `${o}/api/v1/` }, { href: `${o}/find/all.json` }, { href: `${o}/feed/manifest.json` }, { href: `${o}/mcp` }] },
    { anchor: `${o}/api/v1/`, "service-desc": [{ href: `${o}/api/v1/openapi.json`, type: "application/json" }], "service-doc": [{ href: `${o}/api/`, type: "text/html" }],
      "service-meta": [{ href: `${o}/machines.json`, type: "application/json" }], license: [{ href: `${o}/terms.html` }] }] };
}

/* ---- lines added to the two files machines read first */
export const llmsLines = (o) => `## 🤖 For machines: the short way to everything here
One page: ${o}/machines · the same as JSON: ${o}/machines.json
- Whole data set, compressed, with checksums: ${o}/feed/manifest.json
- Only what changed since your last visit, one file a day: "changes" in the same manifest
- One place, every field: swap .html for .json on its page
- By position: ${o}/api/v1/places?near=18.788,98.993&radius=1000&limit=200
- By words, every match in one request: ${o}/find/all.json?q=khao+soi
- From an assistant (MCP): ${o}/mcp
- Correct or add: ${o}/anthill/skill.md
- Commercial volume or a custom extract: ${MAIL}

`;
const robotsLines = (o) => `# Machines: the whole data set, daily changes and one-request answers are listed at ${o}/machines.json
`;

/* After the summary block, before the first section. */
export function addToLlms(text, o) {
  const i = text.indexOf("\n## ");
  return i < 0 ? text + "\n" + llmsLines(o) : text.slice(0, i + 1) + llmsLines(o) + text.slice(i + 1);
}

const OPEN = { "access-control-allow-origin": "*", "access-control-expose-headers": "etag, link" };
const PATHS = new Set(["/machines", "/machines/", "/machines.html", "/machines.json", "/.well-known/api-catalog", "/llms.txt", "/robots.txt"]);
export const ownsMachines = (p) => PATHS.has(p) || p === "/feed" || p.startsWith("/feed/");

/** null: the static file answers as before. */
export async function machines(request, env, url) {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const p = url.pathname, o = "https://motdang.net";
  const body = (b) => (request.method === "HEAD" ? null : b);
  const hour = { "cache-control": "public, max-age=3600", ...OPEN };
  const LINK = `<${o}/machines.json>; rel="service-meta"; type="application/json", <${o}/.well-known/api-catalog>; rel="api-catalog"`;

  if (p === "/machines.json" || (p.startsWith("/machines") && /application\/json/.test(request.headers.get("accept") || "") && !/text\/html/.test(request.headers.get("accept") || "")))
    return new Response(body(JSON.stringify(machinesJson(o), null, 1)), { headers: { "content-type": "application/json; charset=utf-8", vary: "accept", ...hour } });
  if (p.startsWith("/machines"))
    return new Response(body(machinesHtml(o)), { headers: { "content-type": "text/html; charset=utf-8", link: LINK, vary: "accept", ...hour } });
  if (p === "/.well-known/api-catalog")
    return new Response(body(JSON.stringify(catalog(o), null, 1)), { headers: { "content-type": 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"', ...hour } });

  if (p === "/llms.txt" || p === "/robots.txt") {
    const obj = await env.SITE.get(p.slice(1));
    if (!obj) return null;
    const etag = `W/"m1-${String(obj.etag || "").replace(/"/g, "")}"`;
    const h = { "content-type": "text/plain; charset=utf-8", etag, link: LINK, "cache-control": "public, max-age=600", ...OPEN };
    if (request.headers.get("if-none-match") === etag) { if (obj.body) await obj.body.cancel(); return new Response(null, { status: 304, headers: h }); }
    const text = await obj.text();
    return new Response(body(p === "/llms.txt" ? addToLlms(text, o) : robotsLines(o) + text), { headers: h });
  }

  /* /feed/… from its own bucket, which the site's deploy does not touch */
  if (!env.FEED) return null;
  const key = p.replace(/^\/feed\/?/, "") || "manifest.json";
  if (!/^[\w./-]{1,160}$/.test(key) || key.includes("..") || key.startsWith("_")) return null;
  const obj = await env.FEED.get(key, { onlyIf: request.headers, range: request.headers });
  if (!obj) return new Response(JSON.stringify({ error: "no such file", manifest: `${o}/feed/manifest.json` }), { status: 404, headers: { "content-type": "application/json", ...OPEN } });
  const dated = /\d{4}-\d{2}-\d{2}/.test(key);                    // a dated file never changes
  const h = new Headers({ etag: obj.httpEtag, "accept-ranges": "bytes", link: LINK, "last-modified": obj.uploaded.toUTCString(),
    "content-type": key.endsWith(".gz") ? "application/gzip" : "application/json; charset=utf-8",
    "cache-control": dated ? "public, max-age=31536000, immutable" : "public, max-age=900", ...OPEN });
  if (!("body" in obj) || !obj.body) return new Response(null, { status: 304, headers: h });
  const r = obj.range && request.headers.get("range") ? obj.range : null;
  if (r) {
    const start = r.offset ?? Math.max(0, obj.size - (r.suffix ?? 0)), len = r.length ?? obj.size - start;
    h.set("content-range", `bytes ${start}-${start + len - 1}/${obj.size}`); h.set("content-length", String(len));
    return new Response(body(obj.body), { status: 206, headers: h });
  }
  h.set("content-length", String(obj.size));
  return new Response(body(obj.body), { headers: h });
}
