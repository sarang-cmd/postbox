import type { NextRequest } from "next/server";
import { apiError, isResponse, json, readJson, requireApiUser, serviceErrorResponse } from "@/lib/http";
import { setKillSwitch } from "@/lib/postbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const session = await requireApiUser(req, { mutating: true });
    if (isResponse(session)) return session;
    const body = await readJson(req, 1024);
    if (!body.ok) return body.response;
    const paused = body.value && typeof body.value === "object" ? (body.value as { paused?: unknown }).paused : undefined;
    if (typeof paused !== "boolean") return apiError("paused must be true or false.", 400, "invalid_input");
    const res = await setKillSwitch(session.db, session.user.id, paused, session.ctx);
    return json(res);
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
