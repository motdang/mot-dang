/*
 * The link that marks a browser as ours (2026-12-15, Nan's "Yes, build it").
 *
 * /ours?k=<OURS_KEY> sets the nb_ours=1 cookie that classify.js reads, so that
 * browser's visits leave the people count and Cloudflare's Web Analytics script
 * stays off its pages. /ours?k=<OURS_KEY>&off takes the mark away. The key is a
 * Worker secret (the repository is public) and sits in the query string, which
 * the traffic log drops. A wrong or missing key gets the site's ordinary 404.
 *
 * Browsers keep a cookie for 400 days at most, so the page says to open the
 * link again in about a year. Each browser has its own cookies: a phone's
 * browser, a computer's, and the browsers inside LINE and Facebook each need it.
 */

const MAX_AGE = 400 * 24 * 3600;

const PAGE = (on) => `<!doctype html>
<html lang="th"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${on ? "Marked as ours" : "Mark removed"} · Mot Dang</title>
<style>
body{font:17px/1.55 system-ui,-apple-system,"Noto Sans Thai",sans-serif;max-width:34rem;margin:2.5rem auto;padding:0 1.2rem;color:#1d1d1b;background:#fbfaf7}
h1{font-size:1.35rem;margin:0 0 .4rem}p{margin:.5rem 0 1.3rem}hr{border:0;border-top:1px solid #ddd;margin:1.6rem 0}
a{color:#a33b20}
</style></head><body>
${on ? `<h1>เบราว์เซอร์นี้เป็นของเราแล้ว</h1>
<p>การเข้า motdang.net จากเบราว์เซอร์นี้จะไม่ถูกนับเป็นผู้อ่านอีก เครื่องหมายอยู่ได้ประมาณหนึ่งปี ครบแล้วให้เปิดลิงก์นี้อีกครั้ง
แต่ละเบราว์เซอร์ต้องเปิดลิงก์นี้หนึ่งครั้ง ทั้งในโทรศัพท์ ในคอมพิวเตอร์ และเบราว์เซอร์ในแอป เช่น LINE หรือ Facebook</p>
<hr>
<h1 lang="en">This browser is marked as ours</h1>
<p lang="en">Its visits to motdang.net no longer count as readers. The mark lasts about a year; open this link again then.
Each browser needs it once: on the phone, on the computer, and inside apps such as LINE or Facebook.</p>`
: `<h1>ลบเครื่องหมายแล้ว</h1><p>การเข้าจากเบราว์เซอร์นี้จะถูกนับเป็นผู้อ่านตามปกติ</p><hr>
<h1 lang="en">Mark removed</h1><p lang="en">This browser's visits count as readers again.</p>`}
</body></html>`;

/** The marking page, or null when the path is not ours or the key is wrong. */
export function markOurs(request, env, url) {
  if (url.pathname !== "/ours" && url.pathname !== "/ours/") return null;
  const key = env.OURS_KEY || "";
  if (!key || url.searchParams.get("k") !== key) return null;
  const on = !url.searchParams.has("off");
  const domain = /(^|\.)motdang\.net$/.test(url.hostname) ? "; Domain=motdang.net" : "";
  const cookie = on
    ? `nb_ours=1; Max-Age=${MAX_AGE}; Path=/${domain}; Secure; HttpOnly; SameSite=Lax`
    : `nb_ours=; Max-Age=0; Path=/${domain}; Secure; HttpOnly; SameSite=Lax`;
  return new Response(PAGE(on), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "set-cookie": cookie,
      "cache-control": "no-store, no-transform",
      "referrer-policy": "no-referrer",
      "x-robots-tag": "noindex",
    },
  });
}
