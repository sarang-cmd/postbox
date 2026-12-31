"use client";

import { useState } from "react";
import { signOut } from "next-auth/react";

export function SignOutButton() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-quiet btn-sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await signOut({ callbackUrl: "/" });
        } catch {
          setBusy(false);
        }
      }}
    >
      {busy ? "Signing out" : "Sign out"}
    </button>
  );
}
