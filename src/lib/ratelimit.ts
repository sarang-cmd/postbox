import type { Db } from "./db";

export type RateResult = {
  allowed: boolean;
  limit: number;
  count: number;
  remaining: number;
  resetAt: Date;
  retryAfterSec: number;
};

// Fixed window counter in Postgres so limits hold across serverless instances.
export async function rateLimit(
  db: Db,
  key: string,
  limit: number,
  windowSec: number,
  now: Date = new Date(),
): Promise<RateResult> {
  const windowStart = new Date(now.getTime() - windowSec * 1000);
  const expiresAt = new Date(now.getTime() + windowSec * 1000);
  const res = await db.query<{ count: number; window_start: Date }>(
    `INSERT INTO rate_limits (key, window_start, count, expires_at)
     VALUES ($1, $2, 1, $3)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start <= $4 THEN 1 ELSE rate_limits.count + 1 END,
       window_start = CASE WHEN rate_limits.window_start <= $4 THEN $2 ELSE rate_limits.window_start END,
       expires_at = CASE WHEN rate_limits.window_start <= $4 THEN $3 ELSE rate_limits.expires_at END
     RETURNING count, window_start`,
    [key, now, expiresAt, windowStart],
  );
  const row = res.rows[0];
  const count = Number(row?.count ?? 1);
  const started = row?.window_start ? new Date(row.window_start) : now;
  const resetAt = new Date(started.getTime() + windowSec * 1000);
  if (Math.random() < 0.02) {
    await db.query("DELETE FROM rate_limits WHERE expires_at < $1", [now]).catch(() => undefined);
  }
  return {
    allowed: count <= limit,
    limit,
    count,
    remaining: Math.max(0, limit - count),
    resetAt,
    retryAfterSec: Math.max(1, Math.ceil((resetAt.getTime() - now.getTime()) / 1000)),
  };
}

export const LIMITS = {
  mcpPerIpPerMin: 120,
  mcpPerTokenPerMin: 60,
  mcpUnauthorizedPerIpPerMin: 30,
  apiPerUserPerMin: 120,
  apiPerIpPerMin: 240,
  resendKeyPerUserPerTenMin: 10,
  resendKeyPerIpPerTenMin: 20,
  obsidianPerUserPerTenMin: 20,
  authPostsPerIpPerTenMin: 60,
} as const;
