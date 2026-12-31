import { json } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  return json({ ok: true, service: "postbox", version: "1.0.0" });
}
