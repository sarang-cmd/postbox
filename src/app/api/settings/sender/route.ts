import type { NextRequest } from "next/server";
import { isResponse, json, readJson, requireApiUser, serviceErrorResponse } from "@/lib/http";
import { saveSenderFrom } from "@/lib/postbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(req: NextRequest) {
  try {
    const session = await requireApiUser(req, { mutating: true });
    if (isResponse(session)) return session;
    const body = await readJson(req, 2048);
    if (!body.ok) return body.response;
    const from = body.value && typeof body.value === "object" ? (body.value as { from?: unknown }).from : undefined;
    const res = await saveSenderFrom(session.db, session.user.id, from, session.ctx);
    return json(res);
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
