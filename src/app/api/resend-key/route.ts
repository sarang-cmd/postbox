import type { NextRequest } from "next/server";
import { apiError, isResponse, json, readJson, requireApiUser, serviceErrorResponse } from "@/lib/http";
import { saveResendKey } from "@/lib/postbox";
import { LIMITS, rateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(req: NextRequest) {
  try {
    const session = await requireApiUser(req, { mutating: true });
    if (isResponse(session)) return session;

    const ipLimit = await rateLimit(session.db, `ip:${session.ipHash}:resend-key`, LIMITS.resendKeyPerIpPerTenMin, 600);
    if (!ipLimit.allowed) {
      return apiError(`Too many key attempts. Retry after ${ipLimit.retryAfterSec} seconds.`, 429, "rate_limited", {
        "Retry-After": String(ipLimit.retryAfterSec),
      });
    }
    const userLimit = await rateLimit(session.db, `user:${session.user.id}:resend-key`, LIMITS.resendKeyPerUserPerTenMin, 600);
    if (!userLimit.allowed) {
      return apiError(`Too many key attempts. Retry after ${userLimit.retryAfterSec} seconds.`, 429, "rate_limited", {
        "Retry-After": String(userLimit.retryAfterSec),
      });
    }

    const body = await readJson(req, 4096);
    if (!body.ok) return body.response;
    const key = body.value && typeof body.value === "object" ? (body.value as { key?: unknown }).key : undefined;
    const saved = await saveResendKey(session.db, session.user.id, key, session.ctx);
    return json({ ok: true, ...saved });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
