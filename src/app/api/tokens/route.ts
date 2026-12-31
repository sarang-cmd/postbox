import type { NextRequest } from "next/server";
import { isResponse, json, readJson, requireApiUser, serviceErrorResponse } from "@/lib/http";
import { createToken, listTokens } from "@/lib/postbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await requireApiUser(req);
    if (isResponse(session)) return session;
    return json({ tokens: await listTokens(session.db, session.user.id) });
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
    const name = body.value && typeof body.value === "object" ? (body.value as { name?: unknown }).name : undefined;
    const created = await createToken(session.db, session.user.id, name, session.ctx);
    return json(created, 201);
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
