# Move home-game-poker-redis onto Upstash Free

Plan only. Do not run it from this change. Do not delete the database, do not change its plan from here, and do not migrate data.

Database: Vercel Marketplace store `home-game-poker-redis` (`store_afxxmL59w0tnu3nY`) on team `hgardnerivs-projects`, currently Upstash Fixed 250MB at $10/month.

[Store](https://vercel.com/hgardnerivs-projects/~/stores/integration/store_afxxmL59w0tnu3nY)

**Current usage:** 453,542 bytes (442.912 KB) in Upstash `total_data_size`, 6,899 keys. Redis `used_memory` is 0. Measured from Upstash INFO on this database. The repo does not record byte usage, and public config does not either.

That is 453,542 of the server `max_data_size` 262,144,000 bytes. Storage is not the reason this database is on Fixed 250MB.

## Do this

Switch **this** database to Free. Do not export. Do not create a second database. Do not delete this one.

Free is a plan of the same database, and this dataset fits:

- Plan id `free` is offered on this store and is not disabled.
- Upstash [`POST /v2/redis/{id}/change-plan`](https://upstash.com/docs/devops/developer-api/redis/change_plan) accepts `plan_name: "free"` for this database id. The call changes the plan. It does not create a database. Documented success body is `OK`.
- The [account billing FAQ](https://upstash.com/docs/common/account/faq) says a downgrade to free keeps the resources when they fit. Deleting the last card “moves the account to the free plan: any outstanding usage is charged to the card first, then your resources are downgraded to the free plan.” That is allowed only when the resources fit the free limits (database count, data size, monthly bandwidth). Otherwise the console says what to reduce. This database’s data size fits. Change-plan is the same idea on one database id: the resource stays, the plan changes.

The [Vercel Upstash integration doc](https://upstash.com/docs/redis/howto/vercelintegration) says a Vercel-managed database can update its plan from the Vercel dashboard. The Vercel CLI cannot do that for this store. A logged-in check found the CLI cannot call `update-resource`. [`vercel integration resource`](https://vercel.com/docs/cli/integration) only has `connect`, `disconnect`, `delete`, `create-threshold`, `claim`, and `inspect`. `vercel integration update --billing-plan` changes an installation-level plan, not this Redis database. The Marketplace `PATCH /v1/installations/{id}/resources/{id}` route is the provider API, not a user command. Do not use either as the switch.

### Switch

1. Open the store link above. Choose plan id `free`.
2. If the dashboard has no plan control, call change-plan on **this** database id (Upstash console → Account → API Keys for the Basic auth user). Do not print the key or the database URL.

```bash
curl --request POST \
  --url "https://api.upstash.com/v2/redis/${DB_ID}/change-plan" \
  --header "Authorization: Basic ${UPSTASH_API_BASIC}" \
  --header "Content-Type: application/json" \
  --data '{"plan_name":"free"}'
```

`plan_name` is the enum value `free`, not `fixed_250mb`.

3. Leave `KV_REST_API_URL` and `KV_REST_API_TOKEN` as they are. This app reads those two names (`src/server/kv.ts`). The id does not change, so the endpoint should not change. After the call, confirm the store still shows the same endpoint, then open a live table and `/stats`. No code change and no redeploy when the endpoint is unchanged.
4. Do not delete the store. It is the database you just moved.

One billing-page rule can still make the call fail: [Pricing & Billing](https://upstash.com/docs/redis/overall/billing) says an account with a payment method cannot have free databases, because adding a card moves every free resource to paid. This store is billed through Vercel. If change-plan or the dashboard refuses Free for that reason, stop and use the fallback below. Do not delete the paid database first.

## Free limits

Fetched from [Pricing & Billing](https://upstash.com/docs/redis/overall/billing) and the [pricing page](https://upstash.com/pricing/redis). The server’s `max_data_size` matches the 250 MB figure as 250 × 1024 × 1024.

| Limit | Free | This Fixed 250MB plan |
| --- | --- | --- |
| Price | $0 / month | $10 / month |
| Data size | 250 MB (`max_data_size` 262,144,000 bytes) | 250 MB |
| Monthly commands | 500,000. Over that, commands return an exception ([FAQ](https://upstash.com/docs/redis/help/faq)). | No per-command cap ([pricing FAQ](https://upstash.com/pricing/redis)) |
| Monthly bandwidth | 10 GB | 50 GB |
| Max commands / sec | 10,000 (requests wait briefly when the cap is hit) | 10,000 |
| Max request size | 10 MB | 10 MB |
| Max record size | 100 MB | 100 MB |
| Databases on a free account | 1 | Paid account: up to 100 |

The pricing compare table also prints free “Max data size” as 256 MB. The plan card, the billing table, and this server’s `max_data_size` say 250 MB / 262,144,000 bytes. Use 262,144,000.

Monthly command count was not in the INFO reading. Do not treat 6,899 keys as a command total.

### What fails when a limit is hit

- **Data size.** Writes fail with `ReplyError: ERR DB capacity quota exceeded`. Reads and deletes still work ([troubleshooting](https://upstash.com/docs/redis/troubleshooting/db_capacity_quota_exceeded)). Today’s 453,542 bytes are under the cap, so an in-place switch does not hit this. It matters only for the fallback import: a restore that crosses the cap stops partway, and the new database is a partial copy.
- **Commands.** The 500,001st command in the month returns an exception. There is no documented exception text beyond that. Fixed 250MB does not have this cap, so this is the limit that can break a game night after the switch.
- **Commands per second.** At 10,000/sec, requests are throttled until traffic drops. Same number as Fixed 250MB.
- **Bandwidth.** Free includes 10 GB/month. [Auto Upgrade](https://upstash.com/docs/redis/features/auto-upgrade) says bandwidth limits throttle traffic. The Fixed-plan FAQ (traffic blocked when auto-upgrade is off) is written for Fixed plans, not for Free. Do not assume the Free failure mode is a charge.
- **Idle.** A free database is archived after a minimum of 30 days with no use, after warning emails. Archival removes the instance and keeps a backup. Data is not deleted. Restoring that backup means a new database and a new endpoint ([FAQ](https://upstash.com/docs/redis/help/faq)). A paid plan is what keeps an idle endpoint up. A home game that sits for a month can come back to a dead URL even though the bytes were saved.

### Why 500,000 commands is the tight limit

Storage will not be. One open table holds an SSE stream that polls `g:{id}:v` every 500ms (`TICK_MS` in `src/app/api/games/[id]/stream/route.ts`) for up to 240s, then the browser reconnects and the poll continues.

One connected client, version poll only:

- 2 GETs/sec × 86,400 sec = 172,800 commands/day
- 500,000 / 172,800 ≈ 2.9 days of a single always-on stream

A write is more than one command. [Billing](https://upstash.com/docs/redis/overall/billing) counts `EVAL` as one command plus one per `redis.call`. The compare-and-set script in `src/server/kv.ts` is a `GET` and, on success, two `SET`s, so a successful save is 4 commands. `MGET` of version plus state is 1. Rate limits add another `EVAL` per limited request. `AUTH`, `PING`, and `INFO` are not billed.

Two phones on a table for an evening are fine. A stream left open for days, or several seats plus bots sweeping, can spend the month. When commands start throwing, actions, the sweep, and the stream poll fail until the next month or until the database is paid again. That is the cost of leaving Fixed 250MB. This plan still switches, because the data fits and Free is the same database.

## What this app stores

Same Redis for tables, push, rate limits, and stats. Production without `KV_REST_API_URL` and `KV_REST_API_TOKEN` throws. Local dev and Playwright use an in-memory map and never touch this database.

An in-place plan change keeps every key. This list is what a skipped key would drop, which only matters if the fallback copy is used.

| Key | What it is | TTL | If it is skipped |
| --- | --- | --- | --- |
| `g:{gameId}:v` | Version counter. SSE polls this. | 24h, refreshed on every write | `read` returns null if `v` or `s` is missing. The table 404s. |
| `g:{gameId}:s` | Full `GameState` JSON: seats, stacks, hole cards, board, pot, phase, events. | 24h, same write | Same. The live hand is gone. |
| `push:{gameId}:{playerId}` | APNs device token. Not inside `GameState`. | 24h | Your-turn banner stops until the app posts the token again. |
| `fg:{gameId}:{playerId}` | App is in front. Not the SSE connection. | 90s | A banner can fire while they are looking, until the next heartbeat. |
| `fgseq:{gameId}:{playerId}` | Presence `Date.now()`, last-write-wins. | 24h | An older in-flight presence ping can apply. |
| `pushlast:{gameId}:{playerId}` | Last push attempt, for debug. No token. | 24h | Debug only. |
| `rl:create:{ip}:{bucket}` | 10 creates / hour / IP. | The window (1h) | That IP gets a fresh create window. |
| `rl:join:{ip}:{bucket}` | 20 joins / minute / IP. | 1 minute | Fresh join window. |
| `rl:mutate:{playerId}:{bucket}` | 30/min on action, host, seats, push. | 1 minute | Fresh mutate window. |
| `rl:stream:{ip}:{bucket}` | 30 SSE **connection opens** / minute / IP. The 500ms poll is not limited. | 1 minute | Fresh connect window. |

`@upstash/ratelimit` 2.0.8 `fixedWindow` stores that counter at `{prefix}:{identifier}:{windowBucket}` (`getKey` plus the bucket in `src/single.ts` of ratelimit-js 2.0.8). The prefixes are `rl:create`, `rl:join`, `rl:mutate`, `rl:stream` in `src/server/ratelimit.ts`. First hit sets `PEXPIRE` to the window. Losing them does not lose a game.

Stats have **no TTL**. They are the bytes worth keeping. `stats:seen:*` is a `SET NX` idempotency key and never expires, which is how 6,899 keys can add up to 442.912 KB.

| Key | What it is | If it is skipped |
| --- | --- | --- |
| `stats:house` | Hash: `handsPlayed`, `cardsDealt`, `cardsPlayed`, `handsEvaluated`, plus made-hand fields `highCard`, `pair`, `twoPair`, `trips`, `straight`, `flush`, `fullHouse`, `quads`, `straightFlush`, `royalFlush`. | `/stats` house totals drop. |
| `stats:players` | Set of display-name ids (trimmed, max 20 chars). | Those players vanish from the leaderboard. |
| `stats:player:{name}` | Hash: `name`, `gamesPlayed`, `handsDealt`, `handsWon`, `handsFolded`, `calls`, `money`. | That player’s row is gone. `money` is play-money net. |
| `stats:bots` | Set of bot slugs. | Bot list shrinks. |
| `stats:bot:{slug}` | Hash: `name`, `slug`, `gameWins`, `gamesPlayed`, `handsDealt`, `handsWon`, `handsFolded`, `calls`, `handsEvaluated`, and the same made-hand fields. | That bot’s row is gone. |
| `stats:seen:{fingerprint}` | `"1"` once per call, hand, or game-end fingerprint. | The same hand can be counted twice if it is persisted again. |

Not in Redis: the seat cookie `hg_{gameId}` (HMAC, `src/server/identity.ts`) and the remembered player name (`localStorage`). Skipping Redis does not log anyone out. It does drop the table those cookies point at, once `g:{id}:s` is gone. Game keys already expire after 24 hours of no writes. Stats do not.

## Fallback, only if the switch is refused

Do not do this when change-plan returns `OK`. Do it only when the dashboard or change-plan refuses Free.

A backup taken while production is still writing is not the cutover copy. Upstash backup does not block `GET`/`SET` ([Backup/Restore](https://upstash.com/docs/redis/features/backup)), so hands and `stats:*` saved after that snapshot exist only on the paid database. Deleting the paid store then drops them. The copy you cut over from has to be taken after those writers have stopped, and the paid database stays until that copy is what production is reading.

1. **Quiesce, then take the cutover copy.** Finish or leave any live table so nothing is sweeping, writing a hand, or persisting stats. An open page still polls `g:{id}:v`, and that poll is a read. A due bot, timeout, or rebuy is a write. Wait until no game has one due. Then back up (console: database → **Backups** → **Backup & Export** → **Backup**, or **Export** and **Download** the RDB). Another backup, a plan change, and a transfer are blocked while it runs. The same pause applies to the key copy in step 4. An earlier backup taken while people were playing is only a head start. Do not cut over from it.

   With an Upstash API key for the account that owns the database:

   ```bash
   upstash redis backup create --db-id "$DB_ID" --name pre-free-move
   ```

2. **Create one empty Free database** on an account that is allowed to hold one (a free account allows one database). Do not import into the paid database.

3. **Import into the empty one.** Upstash console → Redis list → **Import…** → **From Backup** (pick this database and the backup) or **From RDB File**. **Start Import**. Import deletes whatever is already in the target before it loads ([Import/Export](https://upstash.com/docs/redis/howto/importexport)).

   ```bash
   upstash redis backup restore --db-id "$NEW_DB_ID" --backup-id "$BACKUP_ID"
   ```

   That restore also wipes the target first. RDB export omits Redis Functions. This app does not store functions.

4. **Key copy, if the console backup is not available** for this Vercel-managed database. Use the TLS `rediss://` URL (`redis-cli` or redis-py), not `@upstash/redis`: that SDK’s docs say `RESTORE` is not implemented. `DUMP` is raw bytes and includes no TTL, so read `PTTL` and pass it. `PTTL` `-1` means no expiry → `RESTORE` ttl `0`. `PTTL` `-2` means the key is already gone. Do not put the payload in a shell variable; null bytes get corrupted.

   ```python
   import os
   import redis

   src = redis.from_url(os.environ["SRC_URL"])
   dst = redis.from_url(os.environ["DST_URL"])
   changed = 0
   for key in src.scan_iter(count=200):
       pttl = src.pttl(key)
       if pttl == -2:
           continue
       payload = src.dump(key)
       if payload is None or dst.dump(key) == payload:
           continue
       dst.restore(key, 0 if pttl < 0 else pttl, payload, replace=True)
       changed += 1
   print(changed)
   ```

   [`SCAN`](https://upstash.com/docs/redis/commands/generic/scan) returns every key that exists for the whole walk at least once. Keys written during the walk can be missed, and a key can appear twice. `changed` counts keys whose `DUMP` differed. An unchanged key is not restored, and a TTL counting down is not a difference. Run it while the paid database is quiescent. The first walk prints the number of keys copied onto an empty database. Walk again. Stop when a walk prints `0`. A later walk that still prints above `0` means a writer is still active, or the previous walk missed a key. Stop the writer, then walk once more. Do not keep walking a live table.

5. **Check, then point production at the new database.** Stay quiet from the cutover copy until this step is done. `DBSIZE` and `HGETALL stats:house` on the free database must match the paid database, and so must any `g:{id}:s` for a table that should still exist. If they differ, copy again before changing env. Then set `KV_REST_API_URL` and `KV_REST_API_TOKEN` to the new store and redeploy. Vercel does not update an existing deployment when env vars change, and an old instance can still write to the paid database during the rollout. Wait until the new deployment is the only one serving, then compare `stats:house` again. A hand or stat that landed on the paid database in that window is missing on the free one. Copy that difference before anyone plays. Once a hand has been saved on the free database, do not `RESTORE` from the paid database. `REPLACE` would overwrite it. Confirm `/stats` against the paid database. Only then delete `home-game-poker-redis`.

If the backup is larger than 262,144,000 bytes, do not import it onto Free. Writes fail with `ERR DB capacity quota exceeded` once the cap is hit, and the free database would be missing the keys that did not land. Today’s measured size is not in that range.
