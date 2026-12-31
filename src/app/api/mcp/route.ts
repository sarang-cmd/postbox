import type { NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { ipHashFrom } from "@/lib/http";
import { handleMcpRequest } from "@/lib/mcp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 96 * 1024;

function rpcHttpError(status: number, code: number, message: string, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code, message } }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

export async function POST(req: NextRequest) {
  try {
    const declared = Number(req.headers.get("content-length") || 0);
    if (Number.isFinite(declared) && declared > MAX_BODY) {
      return rpcHttpError(413, -32600, "Request body is too large. The limit is 96 KB.");
    }
    const text = await req.text();
    if (text.length > MAX_BODY) {
      return rpcHttpError(413, -32600, "Request body is too large. The limit is 96 KB.");
    }
    let body: unknown;
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      return rpcHttpError(400, -32700, "Parse error: body must be valid JSON.");
    }
    const db = await getDb();
    const result = await handleMcpRequest({
      db,
      authHeader: req.headers.get("authorization"),
      body,
      ipHash: ipHashFrom(req.headers),
    });
    const headers: Record<string, string> = { "Cache-Control": "no-store", ...(result.headers || {}) };
    if (result.body === undefined) return new Response(null, { status: result.status, headers });
    return new Response(JSON.stringify(result.body), {
      status: result.status,
      headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
    });
  } catch (err) {
    console.error("[mcp] request failed:", (err as Error)?.message || "unknown error");
    return rpcHttpError(500, -32603, "Internal error. Try again.");
  }
}

export async function GET() {
  return new Response(
    JSON.stringify({ error: "Use POST for the Postbox MCP endpoint (Streamable HTTP with JSON responses)." }),
    { status: 405, headers: { Allow: "POST", "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } },
  );
}
