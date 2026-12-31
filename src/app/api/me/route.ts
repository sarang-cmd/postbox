import type { NextRequest } from "next/server";
import { apiError, isResponse, json, requireApiUser, serviceErrorResponse } from "@/lib/http";
import { getDashboardState } from "@/lib/postbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await requireApiUser(req);
    if (isResponse(session)) return session;
    const state = await getDashboardState(session.db, session.user.id);
    if (!state) return apiError("Sign in first.", 401, "unauthorized");
    return json(state);
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
