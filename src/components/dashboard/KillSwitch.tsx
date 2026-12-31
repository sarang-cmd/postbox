"use client";

import { useState } from "react";
import { PauseIcon, PlayIcon } from "@/components/icons";
import { api } from "./types";

export function KillSwitch({ killed, onChange }: { killed: boolean; onChange: (killed: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ killed: boolean }>("/api/kill-switch", {
        method: "POST",
        body: JSON.stringify({ paused: !killed }),
      });
      onChange(res.killed);
    } catch (err) {
      setError((err as Error).message || "Could not change the kill switch.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`kill ${killed ? "is-paused" : ""}`} aria-label="Kill switch">
      <div className="kill-status">
        <span className="kill-dot" aria-hidden="true" />
        <div>
          <div className="kill-title" aria-live="polite">
            {killed ? "Sending is paused" : "Sending is on"}
          </div>
          <div className="kill-sub">
            {killed
              ? "Every agent send is refused before Resend is called. Tokens, allowlist and settings are kept."
              : "Agents with an active token can send, but only to allowlisted addresses and within today's stamps."}
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>
      <button
        type="button"
        className={`btn btn-lg ${killed ? "btn-primary" : "btn-outline-danger"}`}
        onClick={toggle}
        disabled={busy}
      >
        {killed ? <PlayIcon size={17} /> : <PauseIcon size={17} />}
        {busy ? (killed ? "Resuming..." : "Pausing...") : killed ? "Resume sending" : "Pause all sending"}
      </button>
    </section>
  );
}
