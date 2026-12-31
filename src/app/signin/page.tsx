import { redirect } from "next/navigation";
import Link from "next/link";
import { oauthProviders } from "@/auth";
import { OAuthButtons } from "@/components/OAuthButtons";
import { SiteFooter, SiteHeader } from "@/components/SiteHeader";
import { currentUser } from "@/lib/session";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  AccessDenied: "Sign in was blocked. The daily sign up limit may be reached, or your email could not be verified.",
  OAuthAccountNotLinked: "That email is already linked to another sign in method. Use the provider you signed up with.",
  OAuthCallbackError: "The sign in provider returned an error. Try again.",
  OAuthSignin: "Could not reach the sign in provider. Try again.",
  Configuration: "Sign in is not configured yet.",
  Verification: "That sign in link is no longer valid. Try again.",
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  const user = await currentUser();
  const params = await searchParams;
  if (user) {
    const next = typeof params.next === "string" && /^\/(?!\/)/.test(params.next) ? params.next : "/dashboard";
    redirect(next);
  }
  const errorKey = typeof params.error === "string" ? params.error : null;
  const errorMessage = errorKey ? ERRORS[errorKey] || "Sign in did not finish. Try again." : null;
  const callbackUrl = typeof params.next === "string" && /^\/(?!\/)/.test(params.next) ? params.next : "/dashboard";
  const configured = oauthProviders.length > 0;

  return (
    <>
      <SiteHeader />
      <main id="main">
        <div className="auth-wrap">
          <div className="auth-card reveal">
            <span className="eyebrow">Sign in</span>
            <h1>Open your postbox.</h1>
            <p>
              Use GitHub or Google. Postbox reads your verified email address, plus your name, avatar and GitHub login if
              the provider shares them. A new account starts with your own email as the only allowed recipient.
            </p>
            {configured ? (
              <OAuthButtons providers={oauthProviders} callbackUrl={callbackUrl} />
            ) : (
              <div className="callout" style={{ marginTop: 22 }}>
                <p>
                  <b>Sign in is almost ready.</b> The OAuth apps are not configured on this deployment yet. The owner needs
                  to add these environment variables on Vercel, then sign in here:
                </p>
                <ul className="setup-list">
                  <li>
                    <code>AUTH_GITHUB_ID</code> and <code>AUTH_GITHUB_SECRET</code>
                  </li>
                  <li>
                    <code>AUTH_GOOGLE_ID</code> and <code>AUTH_GOOGLE_SECRET</code>
                  </li>
                  <li>
                    Callback URLs: <code>/api/auth/callback/github</code> and <code>/api/auth/callback/google</code>
                  </li>
                </ul>
              </div>
            )}
            {errorMessage && (
              <p className="form-error" role="alert">
                {errorMessage}
              </p>
            )}
            <p className="auth-note">
              By continuing you agree to the <Link href="/terms">terms</Link> and the <Link href="/privacy">privacy policy</Link>.
              You must be at least 16 years old.
            </p>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
