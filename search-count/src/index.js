/* One object holds the day's count of searches and of the rows they read
 * (Nan, 2026-12-12). Reached only
 * through the site Worker's SEARCH_DAY binding.
 *
 * COST. One request and one or two rows written for a search that runs. Once
 * the day is closed the site's isolates remember that for five minutes each
 * (publish/searchday.js), so a flood does not arrive here one for one. */
import { DurableObject } from "cloudflare:workers";
import { config, take } from "./count.js";
import { spend, reader } from "./budget.js";

export class SearchDay extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const sql = ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS tally(k TEXT PRIMARY KEY, n INTEGER NOT NULL)");
    const held = new Map(sql.exec("SELECT k, n FROM tally").toArray().map((r) => [r.k, r.n]));
    const put = (k, n) => {
      held.set(k, n);
      sql.exec("INSERT INTO tally(k, n) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET n = excluded.n", k, n);
    };
    this.store = {
      day: () => held.get("day") ?? -1,
      get: (k) => held.get(k) ?? 0,
      add: (k, n = 1) => put(k, (held.get(k) ?? 0) + n),
      set: put,
      /* "x:" keys run for the whole experiment, not the day */
      reset: (day) => {
        sql.exec("DELETE FROM tally WHERE k NOT LIKE 'x:%'");
        for (const k of [...held.keys()]) if (!k.startsWith("x:")) held.delete(k);
        put("day", day);
      },
    };
  }

  take(who) { return take(this.store, config(this.env), who); }
  /* what the site's isolates read since they last said (publish/searchbudget.js) */
  spend(r) { return spend(this.store, this.env, r); }
  /* one search from the readers' share (publish/readers.js) */
  reader(id) { return reader(this.store, this.env, id); }
}

export default { fetch: () => new Response("not found", { status: 404 }) };
