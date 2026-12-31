"use client";

import Link from "next/link";
import { useState } from "react";
import { CopyButton } from "@/components/CopyButton";
import { KeyIcon, PlusIcon } from "@/components/icons";
import { api, formatDay, formatMoment, type DashboardState, type StateSetter, type TokenView } from "./types";

export function ClientsCard({ state, setState }: { state: DashboardState; setState: StateSetter }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [newTokenName, setNewTokenName] = useState<string>("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const activeCount = state.tokens.filter((t) => !t.revoked_at).length;

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ token: string; record: TokenView }>("/api/tokens", {
        method: "POST",
        body: JSON.stringify({ name }),
      });
      setState((prev) => (prev ? { ...prev, tokens: [res.record, ...prev.tokens] } : prev));
      setNewToken(res.token);
      setNewTokenName(res.record.name);
      setName("");
      setConfirmingId(null);
    } catch (err) {
      setError((err as Error).message || "Could not create the token.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setRevokingId(id);
    setError(null);
    try {
      await api<{ ok: boolean }>(`/api/tokens/${id}`, { method: "DELETE" });
      const now = new Date().toISOString();
      setState((prev) =>
        prev
          ? { ...prev, tokens: prev.tokens.map((t) => (t.id === id ? { ...t, revoked_at: now } : t)) }
          : prev,
      );
      setConfirmingId(null);
    } catch (err) {
      setError((err as Error).message || "Could not revoke the token.");
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <section className="card span-7" aria-label="Connected clients">
      <div className="card-head">
        <div>
          <h2 className="card-title">
            <KeyIcon size={18} /> Connected clients
          </h2>
          <p className="card-desc">
            Bearer tokens for your agents. A token is shown once, stored as a SHA-256 hash and cuts off that client on the
            next call when revoked. The outbox records which client spent each stamp.
          </p>
        </div>
        <span className="pill">
          {activeCount} active
        </span>
      </div>

      <form className="inline-form" style={{ marginTop: 16 }} onSubmit={create}>
        <label htmlFor="client-name" className="muted" style={{ position: "absolute", left: -9999 }}>
          Client name
        </label>
        <input
          id="client-name"
          className="input"
          placeholder="Client name, e.g. Claude Code"
          value={name}
          maxLength={60}
          onChange={(event) => setName(event.target.value)}
          disabled={busy}
        />
        <button type="submit" className="btn btn-primary" disabled={busy || name.trim().length === 0}>
          <PlusIcon size={15} />
          {busy ? "Creating..." : "New token"}
        </button>
      </form>

      {newToken && (
        <div className="token-once" role="status">
          <div className="token-reveal-label">Token for {newTokenName}. Copy it now. It will not be shown again.</div>
          <div className="token-reveal-value">
            <code>{newToken}</code>
            <CopyButton text={newToken} compact label="new token" />
          </div>
          <p className="token-reveal-note">
            Need the exact MCP URL and config snippets? Open the{" "}
            <Link href="/connect" style={{ textDecoration: "underline", color: "var(--text)" }}>
              connect page
            </Link>
            .
          </p>
        </div>
      )}

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {state.tokens.length === 0 ? (
        <div className="empty">No tokens yet. Create one above, then paste it with the MCP URL into your agent client.</div>
      ) : (
        <div className="list">
          {state.tokens.map((token) => {
            const revoked = Boolean(token.revoked_at);
            return (
              <div className="list-row" key={token.id} style={revoked ? { opacity: 0.6 } : undefined}>
                <div className="list-row-main">
                  <span className="list-row-title">
                    {token.name}
                    {revoked ? <span className="pill">Revoked {formatDay(token.revoked_at)}</span> : <span className="pill pill-good"><span className="dot" /> Active</span>}
                  </span>
                  <span className="list-row-sub">
                    <span className="mono">{token.prefix}...</span> · Created {formatDay(token.created_at)} ·{" "}
                    {token.last_used_at ? `Last used ${formatMoment(token.last_used_at)}` : "Never used"}
                  </span>
                </div>
                {!revoked && (
                  <div className="list-row-actions">
                    {confirmingId === token.id ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm"
                          onClick={() => revoke(token.id)}
                          disabled={revokingId === token.id}
                        >
                          {revokingId === token.id ? "Revoking..." : "Revoke now"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-quiet btn-sm"
                          onClick={() => setConfirmingId(null)}
                          disabled={revokingId === token.id}
                        >
                          Keep
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setConfirmingId(token.id)}
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
