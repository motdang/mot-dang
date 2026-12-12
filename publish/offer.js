/* THE 14-DAY EXPERIMENT (Nan, 2026-12-12; protocol: docs-machine/EXPERIMENT_PROTOCOL.md
 * in the review package). Do machines take a cheaper way to the same answer
 * when the search offers it where they stand?
 *
 * The unit is the query: its words, folded, without filters, page or address.
 * A keyed hash puts half the queries in "offer" and half in "control", so every
 * filter and page of one query is in one arm and a page kept in the colo cache
 * is right for everyone who asks for it. Both arms get the same search, the same
 * 402, the same price and the same limits; "offer" also says, on the page, in
 * the head, in a Link header and in the 402, that the whole answer is one
 * request at /find/all.
 *
 * One row per search event goes to the dataset machine_eye: the arm, a keyed
 * hash of the words, rows read, and 5-character hashes of the records delivered.
 * No words, no IP address, no network number. `group` is a hash of network,
 * client software and the day; it changes at midnight UTC and cannot be joined
 * to the next day's. */
import { classify } from "./classify.js";
import { expKnownOff, spent } from "./searchbudget.js";

export const EXP_ID = "mh1";
const enc = new TextEncoder();
const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");

let KEY = null, KEY_OF = "";
async function hash(secret, text) {
  if (!KEY || KEY_OF !== secret) {
    KEY = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    KEY_OF = secret;
  }
  return hex(await crypto.subtle.sign("HMAC", KEY, enc.encode(text)));
}

/** The words of a query, folded: case, width, zero-width marks, spaces. */
export const foldQ = (q) => String(q || "").normalize("NFKC").toLowerCase()
  .replace(/[​-‏‪-‮﻿]/g, "").replace(/\s+/g, " ").trim().slice(0, 300);

/** { arm: "offer" | "control" | "off", qh } — `on` says the experiment is running. */
export async function armOf(q, env, on = true) {
  const w = foldQ(q);
  if (!w || !env.ACCESS_SECRET) return { arm: "off", qh: "" };
  const h = await hash(env.ACCESS_SECRET, `${EXP_ID}|${w}`);
  return { arm: !on ? "off" : parseInt(h.slice(0, 2), 16) & 1 ? "offer" : "control", qh: h.slice(2, 18) };
}

export function expOn(env, now = Date.now()) {
  if (env.EXP !== "on" || expKnownOff()) return false;
  const a = Date.parse(env.EXP_FROM || ""), b = Date.parse(env.EXP_UNTIL || "");
  return now >= a && now < b;                                   // an unset date is NaN: off
}

export const allUrl = (origin, q, fmt, via) =>
  `${origin}/find/all${fmt === "json" ? ".json" : ""}?q=${encodeURIComponent(foldQ(q))}${via ? "&via=" + via : ""}`;

/** The Link header an offered answer carries. */
export const offerLink = (origin, q) =>
  `<${allUrl(origin, q, "json", "h")}>; rel="alternate"; type="application/json"; title="every match in one request", ` +
  `<${origin}/machines.json>; rel="service-desc"; type="application/json"`;

/** The offered line on a results page, and the tag for its head. */
export const offerHead = (q) => `<link rel="alternate" type="application/json" title="every match in one request" href="${allUrl("", q, "json", "l").replace(/&/g, "&amp;")}">`;
export const offerLine = (q) => {
  const a = (fmt) => allUrl("", q, fmt, "r").replace(/&/g, "&amp;");
  return `<p class="note">ทั้งหมดในหน้าเดียว · every match on one page: <a href="${a("html")}">HTML</a> · <a href="${a("json")}">JSON</a> · <a href="/machines">ข้อมูลทั้งชุด · the whole data set</a></p>`;
};

/** The same offer in the 402. */
export const offerText = (origin, q) => [
  `Free, no key: every match for these words in one request, up to 1,000 records.`,
  `     GET ${allUrl(origin, q, "json", "p")}`,
  `   The whole directory, and only what changed since you last came: ${origin}/machines.json`, ``];

/* 30 bits of an address, in 5 characters: the same record on any day. */
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export function rec5(url) {
  let h = 0x811c9dc5, g = 0x9e3779b1;
  for (let i = 0; i < url.length; i++) {
    const c = url.charCodeAt(i);
    h = Math.imul(h ^ c, 0x01000193);
    g = Math.imul(g ^ c, 0x5bd1e995); g ^= g >>> 13;
  }
  let v = ((h ^ (h >>> 15)) ^ (g ^ (g >>> 14))) >>> 0, s = "";
  for (let i = 0; i < 5; i++) { s += B64[v & 63]; v >>>= 6; }
  return s;
}

async function groupOf(request, env, now) {
  const cf = request.cf || {};
  const day = new Date(now).toISOString().slice(0, 10);
  return (await hash(env.ACCESS_SECRET, `g|${day}|${cf.asn || ""}|${cf.tlsClientExtensionsSha1 || ""}|${cf.tlsClientCiphersSha1 || ""}`)).slice(0, 8);
}

/** One row in machine_eye. Nothing here can fail an answer. */
export async function logEvent(env, request, e, now = Date.now()) {
  try {
    if (!env.MACHINE_LOG || !env.ACCESS_SECRET) return;
    const { category, agent } = classify(request.headers.get("user-agent") || "", { asn: request.cf?.asn, headers: request.headers });
    if (e.kind === "all") spent({ exp: e.rows || 0, expCalls: 1 });
    env.MACHINE_LOG.writeDataPoint({
      blobs: [e.kind, e.arm || "off", e.qh || "", String(e.status || 200), e.cache || "", e.mode || "", String(e.via || "").slice(0, 8),
              category, agent, (e.urls || []).map(rec5).join(""), request.cf?.colo || "", EXP_ID, String(e.shape || "").slice(0, 64),
              await groupOf(request, env, now)],
      doubles: [1, e.rows || 0, (e.urls || []).length, e.ms || 0, e.page || 1, e.filters || 0, e.vec ? 1 : 0, e.bytes || 0],
      indexes: [(e.qh || e.kind).slice(0, 32)],
    });
  } catch { /* counting is never worth an error */ }
}
