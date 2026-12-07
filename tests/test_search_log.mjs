#!/usr/bin/env node
// The search bar's own log: search pages write to SEARCH_LOG (search_eye), never to
// TRAFFIC (traffic_eye). Nan, 2026-12-07: "leave them out of the log, but allow me to
// continue analyzing them on my own."
//
//   node tests/test_search_log.mjs
//
// Runs the real default export of publish/worker.js with stubbed R2 and two stubbed
// Analytics Engine bindings, so what it asserts is what the deploy writes.
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

/* Workers' HTMLRewriter is not in node; a page passes through unchanged. */
globalThis.HTMLRewriter ??= class { on() { return this; } onDocument() { return this; } transform(r) { return r; } };

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const worker = (await import(join(ROOT, "publish/worker.js"))).default;
const { searchBar } = await import(join(ROOT, "publish/edge_gate.js"));

const SITE = {
  async get(key) {
    if (!["index.html", "404.html", "find.html", "search.html"].includes(key)) return null;
    const buf = Buffer.from("<!doctype html><title>x</title>");
    return { httpEtag: '"x"', size: buf.length, body: buf, async text() { return buf.toString("utf8"); },
             async json() { return {}; } };
  },
  async head() { return null; },
};

function bench({ search = true } = {}) {
  const traffic = [], searchRows = [];
  const env = { SITE, TRAFFIC: { writeDataPoint: (r) => traffic.push(r) } };
  if (search) env.SEARCH_LOG = { writeDataPoint: (r) => searchRows.push(r) };
  const waits = [];
  const ctx = { waitUntil: (p) => waits.push(p) };
  return {
    traffic, searchRows,
    async hit(path, init) {
      const r = await worker.fetch(new Request("https://motdang.net" + path, init), env, ctx);
      await Promise.all(waits.splice(0));
      return r;
    },
  };
}

let failures = 0;
async function t(name, fn) {
  try { await fn(); console.log("  ok   " + name); }
  catch (e) { failures++; console.log("  FAIL " + name + "\n       " + e.message); }
}
const eq = (a, b, m) => { if (a !== b) throw new Error(`${m || ""} ${JSON.stringify(a)} !== ${JSON.stringify(b)}`); };

const CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const GPTBOT = "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.3; +https://openai.com/gptbot";
const EXA = "Mozilla/5.0 (compatible; ExaSearchBot/1.0)";

console.log("search log");

await t("the search pages are the search bar; other pages are not", async () => {
  for (const p of ["/find", "/find/", "/find.html", "/search", "/search/", "/search.html"]) eq(searchBar(p), true, p);
  for (const p of ["/", "/index.html", "/finder.html", "/api/v1/search", "/cm/index.html"]) eq(searchBar(p), false, p);
});

for (const [who, ua] of [["a browser", CHROME], ["GPTBot", GPTBOT]]) {
  await t(`${who} on /find: one row in search_eye, none in traffic_eye`, async () => {
    const b = bench();
    await b.hit("/find?q=" + encodeURIComponent("ข้าวซอย"), { headers: { "user-agent": ua } });
    eq(b.traffic.length, 0, "traffic_eye rows:");
    eq(b.searchRows.length, 1, "search_eye rows:");
    eq(b.searchRows[0].blobs[3], "/find", "blob4 path:");
    eq(b.searchRows[0].blobs.length, 20, "blob count, same order as traffic_eye:");
  });
}

await t("a signed crawler on /search: its crawlpay row follows it to search_eye", async () => {
  const b = bench();
  await b.hit("/search", { headers: { "user-agent": EXA, "signature-agent": '"https://crawler.exa.ai"', "signature-input": "sig1=()" } });
  eq(b.traffic.length, 0, "traffic_eye rows:");
  eq(b.searchRows.length, 2, "search_eye rows (arrival + crawlpay):");
  eq(b.searchRows[1].blobs[8], "crawlpay");
});

await t("an ordinary page still writes to traffic_eye only", async () => {
  const b = bench();
  await b.hit("/index.html", { headers: { "user-agent": CHROME } });
  eq(b.traffic.length, 1, "traffic_eye rows:");
  eq(b.searchRows.length, 0, "search_eye rows:");
});

await t("with SEARCH_LOG unbound, a search writes nowhere and the page still answers", async () => {
  const b = bench({ search: false });
  const r = await b.hit("/find?q=x", { headers: { "user-agent": CHROME } });
  eq(b.traffic.length, 0, "traffic_eye rows:");
  eq(r.status < 500, true, "status " + r.status);
});

if (failures) { console.log(`\n${failures} failed`); process.exit(1); }
console.log("\nall passed");
