import NextAuth, { type NextAuthConfig } from "next-auth";
import GitHub from "next-auth/providers/github";
import Google from "next-auth/providers/google";
import { getDb } from "@/lib/db";
import { SignupBlockedError, upsertOAuthUser } from "@/lib/postbox";

export const oauthProviders: Array<"github" | "google"> = [];
if (process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET) oauthProviders.push("github");
if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) oauthProviders.push("google");

const providers: NextAuthConfig["providers"] = [];
if (oauthProviders.includes("github")) providers.push(GitHub);
if (oauthProviders.includes("google")) providers.push(Google);

const config: NextAuthConfig = {
  providers,
  secret: process.env.AUTH_SECRET,
  trustHost: true,
  session: { strategy: "jwt", maxAge: 30 * 24 * 60 * 60 },
  pages: { signIn: "/signin", error: "/signin" },
  callbacks: {
    async signIn({ user, account, profile }) {
      if (!account || !user?.email) return false;
      const p = (profile || {}) as { email_verified?: unknown; login?: unknown };
      if (account.provider === "google" && p.email_verified === false) return false;
      try {
        const db = await getDb();
        const saved = await upsertOAuthUser(db, {
          provider: account.provider,
          providerAccountId: account.providerAccountId,
          email: user.email,
          name: user.name ?? null,
          image: user.image ?? null,
          githubLogin: account.provider === "github" && typeof p.login === "string" ? p.login : null,
        });
        (user as { postboxId?: string }).postboxId = saved.id;
        return true;
      } catch (err) {
        if (err instanceof SignupBlockedError) return false;
        // Never log sign-in details or tokens. The message is enough to diagnose.
        console.error("[auth] sign-in failed:", (err as Error)?.message || "unknown error");
        return false;
      }
    },
    async jwt({ token, user }) {
      if (user) {
        const postboxId = (user as { postboxId?: string }).postboxId;
        if (postboxId) token.uid = postboxId;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && typeof token.uid === "string") {
        (session.user as { id?: string }).id = token.uid;
      }
      return session;
    },
  },
};

const nextAuth = providers.length > 0 ? NextAuth(config) : null;

const notConfigured = async () =>
  new Response(
    JSON.stringify({
      error: "Sign in is not configured yet. Add AUTH_GITHUB_ID, AUTH_GITHUB_SECRET, AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET to the environment.",
    }),
    { status: 503, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } },
  );

export const handlers: { GET: (req: Request) => Promise<Response>; POST: (req: Request) => Promise<Response> } = nextAuth
  ? {
      GET: (req) => nextAuth.handlers.GET(req as never),
      POST: (req) => nextAuth.handlers.POST(req as never),
    }
  : { GET: notConfigured, POST: notConfigured };

export const auth: () => Promise<import("next-auth").Session | null> = nextAuth
  ? nextAuth.auth
  : async () => null;
