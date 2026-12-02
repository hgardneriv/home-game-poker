import { Redis } from '@upstash/redis';
import { redisCreds } from './kv';

/**
 * House-wide stats — leaderboard hashes (`stats:house`, `stats:player:*`,
 * `stats:bot:*`) have no TTL. Game keys expire in 24h; hashes must outlive a
 * night so leaderboards accumulate. Same Redis as the table; MemoryKV games
 * use an in-process map (tests + local without creds).
 *
 * Fingerprint keys (`stats:seen:*`) are SET NX EX so retries do not
 * double-count. 48h is enough: a retry cannot arrive after the 24h game-key
 * TTL. Existing `stats:seen:*` keys without a TTL stay until a one-time
 * EXPIRE (run separately — the app does not SCAN-delete production keys).
 */

/** Dedupe fingerprints (`stats:seen:*`). Game keys expire in 24h; 48h covers any retry. */
export const SEEN_TTL_SECONDS = 48 * 60 * 60;

export interface StatsKV {
  incrBy(key: string, field: string, n: number): Promise<void>;
  hset(key: string, fields: Record<string, string>): Promise<void>;
  hgetall(key: string): Promise<Record<string, string>>;
  sadd(key: string, member: string): Promise<void>;
  smembers(key: string): Promise<string[]>;
  /** true when the key was absent and is now set (SET NX EX). */
  setnx(key: string, value: string, ttlSec: number): Promise<boolean>;
}

/**
 * Upstash + `automaticDeserialization: false` returns HGETALL as a flat
 * [field, value, field, value] array. Treating that as an object made
 * `/stats` show all zeros while Redis actually held the counts.
 */
export function normalizeHgetall(raw: unknown): Record<string, string> {
  if (raw == null) return {};
  if (Array.isArray(raw)) {
    const out: Record<string, string> = {};
    for (let i = 0; i < raw.length - 1; i += 2) {
      const key = raw[i];
      if (key == null) continue;
      out[String(key)] = raw[i + 1] == null ? '' : String(raw[i + 1]);
    }
    return out;
  }
  if (typeof raw !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    out[k] = v == null ? '' : String(v);
  }
  return out;
}

/** SET NX / SETNX: Upstash may return "OK", true, or 1. */
export function setnxSucceeded(result: unknown): boolean {
  return result === 'OK' || result === true || result === 1 || result === '1';
}

class MemoryStatsKV implements StatsKV {
  private hashes = new Map<string, Record<string, string>>();
  private sets = new Map<string, Set<string>>();
  private strings = new Map<string, { value: string; exp: number }>();

  async incrBy(key: string, field: string, n: number) {
    if (n === 0) return;
    const hash = this.hashes.get(key) ?? {};
    hash[field] = String((Number(hash[field] ?? 0) || 0) + n);
    this.hashes.set(key, hash);
  }

  async hset(key: string, fields: Record<string, string>) {
    const hash = this.hashes.get(key) ?? {};
    Object.assign(hash, fields);
    this.hashes.set(key, hash);
  }

  async hgetall(key: string) {
    return { ...(this.hashes.get(key) ?? {}) };
  }

  async sadd(key: string, member: string) {
    const set = this.sets.get(key) ?? new Set();
    set.add(member);
    this.sets.set(key, set);
  }

  async smembers(key: string) {
    return [...(this.sets.get(key) ?? [])];
  }

  async setnx(key: string, value: string, ttlSec: number) {
    const existing = this.strings.get(key);
    if (existing && Date.now() < existing.exp) return false;
    this.strings.set(key, { value, exp: Date.now() + ttlSec * 1000 });
    return true;
  }
}

/** Minimal Redis surface used by house stats (for a fake REST client in tests). */
export interface StatsRedis {
  hincrby(key: string, field: string, n: number): Promise<unknown>;
  hset(key: string, fields: Record<string, string>): Promise<unknown>;
  hgetall(key: string): Promise<unknown>;
  sadd(key: string, member: string): Promise<unknown>;
  smembers(key: string): Promise<unknown>;
  set(key: string, value: string, opts: { nx: true; ex: number }): Promise<unknown>;
}

class RedisStatsKV implements StatsKV {
  constructor(private redis: StatsRedis) {}

  async incrBy(key: string, field: string, n: number) {
    if (n === 0) return;
    await this.redis.hincrby(key, field, n);
  }

  async hset(key: string, fields: Record<string, string>) {
    if (Object.keys(fields).length === 0) return;
    await this.redis.hset(key, fields);
  }

  async hgetall(key: string) {
    return normalizeHgetall(await this.redis.hgetall(key));
  }

  async sadd(key: string, member: string) {
    await this.redis.sadd(key, member);
  }

  async smembers(key: string) {
    const members = await this.redis.smembers(key);
    return (Array.isArray(members) ? members : []).map(String);
  }

  async setnx(key: string, value: string, ttlSec: number) {
    return setnxSucceeded(await this.redis.set(key, value, { nx: true, ex: ttlSec }));
  }
}

declare global {
  var __statsKV: StatsKV | undefined;
}

export function createMemoryStatsKV(): StatsKV {
  return new MemoryStatsKV();
}

/** Test seam — same wrapper as production Redis, with a fake REST client. */
export function createRedisStatsKV(redis: StatsRedis): StatsKV {
  return new RedisStatsKV(redis);
}

export function setStatsKVForTests(kv: StatsKV | undefined): void {
  globalThis.__statsKV = kv;
}

export function getStatsKV(): StatsKV {
  if (!globalThis.__statsKV) {
    // STATS_SEED never attaches Redis — demo totals cannot hit live keys.
    if (process.env.STATS_SEED === '1') {
      if (redisCreds()) {
        console.warn('[stats] STATS_SEED=1: ignoring Redis creds — demo totals stay in memory');
      }
      globalThis.__statsKV = new MemoryStatsKV();
    } else {
      const creds = redisCreds();
      // Default deserialization: HGETALL must become a map, not a flat array.
      // (Game KV keeps automaticDeserialization: false for raw JSON state.)
      globalThis.__statsKV = creds
        ? new RedisStatsKV(new Redis({ ...creds }))
        : new MemoryStatsKV();
    }
  }
  return globalThis.__statsKV;
}
