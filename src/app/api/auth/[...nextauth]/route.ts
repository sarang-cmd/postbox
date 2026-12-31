import type { NextRequest } from "next/server";
import { handlers } from "@/auth";
import { getDb } from "@/lib/db";
import { ipHashFrom } from "@/lib/http";
import { LIMITS, rateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return handlers.GET(req);
}

// Small sign up guard: cap auth POSTs per IP and rely on verified OAuth emails
// plus the daily new account cap in upsertOAuthUser.
export async function POST(req: NextRequest) {
  try {
    const db = await getDb();
    const limit = await rateLimit(db, `ip:${ipHashFrom(req.headers)}:auth`, LIMITS.authPostsPerIpPerTenMin, 600);
    if (!limit.allowed) {
      return new Response(JSON.stringify({ error: "Too many sign in attempts. Wait a few minutes and try again." }), {
        status: 429,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Retry-After": String(limit.retryAfterSec) },
      });
    }
  } catch {
    // If the rate limit store is down, Auth.js will fail safely on its own.
  }
  return handlers.POST(req);
}
