"use client";

import { useState } from "react";
import { signOut } from "next-auth/react";

export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-quiet btn-sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        setFailed(false);
        try {
          // Clear the session cookie, then navigate on the current origin. This also works behind a reverse proxy.
          await signOut({ redirect: false, callbackUrl: "/" });
          window.location.assign("/");
        } catch {
          setBusy(false);
          setFailed(true);
        }
      }}
    >
      {busy ? "Signing out" : failed ? "Sign out failed, retry" : "Sign out"}
    </button>
  );
}
