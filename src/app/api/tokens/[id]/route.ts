import type { NextRequest } from "next/server";
import { apiError, isResponse, json, requireApiUser, serviceErrorResponse } from "@/lib/http";
import { revokeToken } from "@/lib/postbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiUser(req, { mutating: true });
    if (isResponse(session)) return session;
    const { id } = await context.params;
    const revoked = await revokeToken(session.db, session.user.id, id, session.ctx);
    if (!revoked) return apiError("Token not found or already revoked.", 404, "not_found");
    return json({ ok: true, id });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
