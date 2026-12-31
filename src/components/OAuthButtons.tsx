"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { GithubIcon, GoogleIcon } from "./icons";

export function OAuthButtons({ providers, callbackUrl = "/dashboard" }: { providers: string[]; callbackUrl?: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function start(provider: "github" | "google") {
    setBusy(provider);
    setError(null);
    try {
      await signIn(provider, { callbackUrl });
    } catch {
      setError("Could not start sign in. Check your connection and try again.");
      setBusy(null);
    }
  }

  return (
    <div>
      <div className="oauth-list">
        {providers.includes("github") && (
          <button type="button" className="oauth-btn" onClick={() => start("github")} disabled={busy !== null}>
            <GithubIcon size={19} />
            {busy === "github" ? "Opening GitHub..." : "Continue with GitHub"}
          </button>
        )}
        {providers.includes("google") && (
          <button type="button" className="oauth-btn" onClick={() => start("google")} disabled={busy !== null}>
            <GoogleIcon size={19} />
            {busy === "google" ? "Opening Google..." : "Continue with Google"}
          </button>
        )}
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
