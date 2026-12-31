import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ConnectClient } from "@/components/ConnectClient";
import { SiteFooter, SiteHeader } from "@/components/SiteHeader";
import { getDb } from "@/lib/db";
import { listTokens } from "@/lib/postbox";
import { currentUser } from "@/lib/session";

export const metadata = { title: "Connect an agent" };
export const dynamic = "force-dynamic";

export default async function ConnectPage() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/connect");
  const db = await getDb();
  const tokens = await listTokens(db, user.id);
  const h = await headers();
  const host = h.get("x-forwarded-host") || h.get("host") || "localhost:3000";
  const proto = (h.get("x-forwarded-proto") || "http").split(",")[0].trim();
  const origin = (process.env.POSTBOX_PUBLIC_URL || `${proto}://${host}`).replace(/\/+$/, "");

  return (
    <>
      <SiteHeader user={{ email: user.email, name: user.name, image: user.image }} active="connect" />
      <main id="main">
        <div className="wrap">
          <header className="page-title">
            <div>
              <span className="eyebrow">Connect</span>
              <h1>Give your agent the keys.</h1>
              <p>
                Two lines are enough: the MCP URL and a bearer token. Generate a token, copy a snippet, paste it into
                Freebuff, Claude or Cursor. Your Resend key never leaves Postbox.
              </p>
            </div>
          </header>
          <ConnectClient
            initialTokens={tokens.map((t) => ({ id: t.id, name: t.name, prefix: t.prefix, revoked_at: t.revoked_at }))}
            defaultOrigin={origin}
          />
          <div style={{ height: 32 }} />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
