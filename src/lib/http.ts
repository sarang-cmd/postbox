import { auth } from "@/auth";
import { hashIp } from "./crypto";
import { getDb, type Db } from "./db";
import { getUser, ServiceError, type Ctx, type UserRow } from "./postbox";
import { LIMITS, rateLimit } from "./ratelimit";

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

export function apiError(message: string, status: number, code?: string, headers: Record<string, string> = {}): Response {
  return json({ error: message, ...(code ? { code } : {}) }, status, headers);
}

export function serviceErrorResponse(err: unknown): Response {
  if (err instanceof ServiceError) return apiError(err.message, err.status, err.code);
  console.error("[api] unexpected error:", (err as Error)?.message || "unknown error");
  return apiError("Something went wrong on the server. Try again.", 500, "server_error");
}

export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  const candidate = (forwarded ? forwarded.split(",")[0] : headers.get("x-real-ip") || "").trim();
  return /^[0-9a-fA-F:.]{2,45}$/.test(candidate) ? candidate : "unknown";
}

export function ipHashFrom(headers: Headers): string {
  return hashIp(clientIp(headers));
}

export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  const proto = (req.headers.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "")).split(",")[0].trim();
  const allowed = new Set<string>([new URL(req.url).origin]);
  if (host) allowed.add(`${proto}://${host.split(",")[0].trim()}`);
  // A reverse proxy can change the scheme it forwards. Trust the canonical public origin too.
  const publicUrl = process.env.POSTBOX_PUBLIC_URL;
  if (publicUrl) {
    try {
      allowed.add(new URL(publicUrl).origin);
    } catch {
      // Ignore a malformed value. The request origin and host checks still apply.
    }
  }
  return allowed.has(origin);
}

export async function readJson(req: Request, maxBytes = 16384): Promise<{ ok: true; value: unknown } | { ok: false; response: Response }> {
  const length = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(length) && length > maxBytes) {
    return { ok: false, response: apiError("Request body is too large.", 413, "too_large") };
  }
  let text: string;
  try {
    text = await req.text();
  } catch {
    return { ok: false, response: apiError("Could not read the request body.", 400, "bad_request") };
  }
  if (text.length > maxBytes) return { ok: false, response: apiError("Request body is too large.", 413, "too_large") };
  if (!text.trim()) return { ok: false, response: apiError("Request body must be JSON.", 400, "bad_request") };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, response: apiError("Request body must be valid JSON.", 400, "bad_request") };
  }
}

export type ApiSession = { db: Db; user: UserRow; ipHash: string; ctx: Ctx };

// Auth plus per-IP and per-user rate limits for dashboard API routes.
export async function requireApiUser(req: Request, opts: { mutating?: boolean } = {}): Promise<ApiSession | Response> {
  if (opts.mutating && !sameOrigin(req)) {
    return apiError("Cross-origin requests are not allowed.", 403, "bad_origin");
  }
  const session = await auth().catch(() => null);
  const uid = (session?.user as { id?: string } | undefined)?.id;
  if (!uid) return apiError("Sign in first.", 401, "unauthorized");
  let db: Db;
  try {
    db = await getDb();
  } catch {
    return apiError("The database is not ready. Try again in a moment.", 503, "db_unavailable");
  }
  const ipHash = ipHashFrom(req.headers);
  const ipLimit = await rateLimit(db, `ip:${ipHash}:api`, LIMITS.apiPerIpPerMin, 60);
  if (!ipLimit.allowed) {
    return apiError(`Too many requests from this IP address. Retry after ${ipLimit.retryAfterSec} seconds.`, 429, "rate_limited", {
      "Retry-After": String(ipLimit.retryAfterSec),
    });
  }
  const userLimit = await rateLimit(db, `user:${uid}:api`, LIMITS.apiPerUserPerMin, 60);
  if (!userLimit.allowed) {
    return apiError(`Too many requests. Retry after ${userLimit.retryAfterSec} seconds.`, 429, "rate_limited", {
      "Retry-After": String(userLimit.retryAfterSec),
    });
  }
  const user = await getUser(db, uid);
  if (!user) return apiError("Sign in first.", 401, "unauthorized");
  return { db, user, ipHash, ctx: { actorType: "user", actorId: user.id, ipHash } };
}

export function isResponse(value: unknown): value is Response {
  return value instanceof Response;
}

export async function sessionUserId(): Promise<string | null> {
  const session = await auth().catch(() => null);
  return (session?.user as { id?: string } | undefined)?.id ?? null;
}
