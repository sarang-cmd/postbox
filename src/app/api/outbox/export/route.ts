import type { NextRequest } from "next/server";
import { isResponse, requireApiUser, serviceErrorResponse } from "@/lib/http";
import { exportOutboxMarkdown } from "@/lib/postbox";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const session = await requireApiUser(req);
    if (isResponse(session)) return session;
    const markdown = await exportOutboxMarkdown(session.db, session.user.id);
    return new Response(markdown, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": 'attachment; filename="postbox-outbox.md"',
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
