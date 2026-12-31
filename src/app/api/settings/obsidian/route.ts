import type { NextRequest } from "next/server";
import { apiError, isResponse, json, readJson, requireApiUser, serviceErrorResponse } from "@/lib/http";
import { disableObsidianMirror, enableObsidianMirror } from "@/lib/postbox";
import { LIMITS, rateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(req: NextRequest) {
  try {
    const session = await requireApiUser(req, { mutating: true });
    if (isResponse(session)) return session;
    if (!session.user.is_owner) {
      return apiError("The Obsidian mirror is available on the owner account only. Use the Markdown export instead.", 403, "owner_only");
    }
    const limit = await rateLimit(session.db, `user:${session.user.id}:obsidian`, LIMITS.obsidianPerUserPerTenMin, 600);
    if (!limit.allowed) {
      return apiError(`Too many attempts. Retry after ${limit.retryAfterSec} seconds.`, 429, "rate_limited", {
        "Retry-After": String(limit.retryAfterSec),
      });
    }
    const body = await readJson(req, 4096);
    if (!body.ok) return body.response;
    const url = body.value && typeof body.value === "object" ? (body.value as { url?: unknown }).url : undefined;
    const obsidian = await enableObsidianMirror(session.db, session.user.id, url, session.ctx);
    return json({ obsidian });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await requireApiUser(req, { mutating: true });
    if (isResponse(session)) return session;
    if (!session.user.is_owner) return apiError("Owner account only.", 403, "owner_only");
    const obsidian = await disableObsidianMirror(session.db, session.user.id, session.ctx);
    return json({ obsidian });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
