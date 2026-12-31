import type { NextRequest } from "next/server";
import { apiError, isResponse, json, readJson, requireApiUser, serviceErrorResponse } from "@/lib/http";
import { allowlistAdd, allowlistRemove } from "@/lib/postbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await requireApiUser(req);
    if (isResponse(session)) return session;
    const rows = await session.db.query<{ email: string; created_at: Date | string }>(
      "SELECT email, created_at FROM allowlist WHERE user_id = $1 ORDER BY created_at ASC, email ASC",
      [session.user.id],
    );
    return json({ allowlist: rows.rows.map((row) => row.email) });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await requireApiUser(req, { mutating: true });
    if (isResponse(session)) return session;
    const body = await readJson(req, 2048);
    if (!body.ok) return body.response;
    const email = body.value && typeof body.value === "object" ? (body.value as { email?: unknown }).email : undefined;
    const res = await allowlistAdd(session.db, session.user.id, email, session.ctx);
    return json(res);
  } catch (err) {
    return serviceErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await requireApiUser(req, { mutating: true });
    if (isResponse(session)) return session;
    const email = req.nextUrl.searchParams.get("email");
    if (!email) return apiError("email query parameter is required.", 400, "invalid_email");
    const res = await allowlistRemove(session.db, session.user.id, email, session.ctx);
    return json(res);
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
