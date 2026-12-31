"use client";

import { useState } from "react";
import { PlusIcon, TrashIcon, UsersIcon } from "@/components/icons";
import { api, formatDay, type DashboardState, type StateSetter } from "./types";

function orderForState(emails: string[], previous: Array<{ email: string; created_at: string | null }>) {
  const known = new Map(previous.map((a) => [a.email, a.created_at]));
  const now = new Date().toISOString();
  return emails.map((email) => ({ email, created_at: known.get(email) ?? now }));
}

export function AllowlistCard({ state, setState }: { state: DashboardState; setState: StateSetter }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setBusy("add");
    setError(null);
    setInfo(null);
    try {
      const res = await api<{ added: boolean; email: string; allowlist: string[] }>("/api/allowlist", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setState((prev) =>
        prev ? { ...prev, allowlist: orderForState(res.allowlist, prev.allowlist) } : prev,
      );
      setEmail("");
      setInfo(res.added ? `Added ${res.email}. Agents can send to this address now.` : `${res.email} is already on the allowlist.`);
    } catch (err) {
      setError((err as Error).message || "Could not add that address.");
    } finally {
      setBusy(null);
    }
  }

  async function remove(target: string) {
    setBusy(target);
    setError(null);
    setInfo(null);
    try {
      const res = await api<{ removed: boolean; email: string; allowlist: string[] }>(
        `/api/allowlist?email=${encodeURIComponent(target)}`,
        { method: "DELETE" },
      );
      setState((prev) =>
        prev ? { ...prev, allowlist: orderForState(res.allowlist, prev.allowlist) } : prev,
      );
      setInfo(res.removed ? `Removed ${res.email}. Sends to this address are refused now.` : `${res.email} was not on the allowlist.`);
    } catch (err) {
      setError((err as Error).message || "Could not remove that address.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card span-5" aria-label="Allowlist">
      <div className="card-head">
        <div>
          <h2 className="card-title">
            <UsersIcon size={18} /> Allowlist
          </h2>
          <p className="card-desc">
            Postbox refuses every recipient that is not on this list, before a stamp is spent and before Resend is called.
          </p>
        </div>
        <span className="pill">
          {state.allowlist.length} {state.allowlist.length === 1 ? "address" : "addresses"}
        </span>
      </div>

      <form className="inline-form" style={{ marginTop: 16 }} onSubmit={add}>
        <label htmlFor="allowlist-email" className="muted" style={{ position: "absolute", left: -9999 }}>
          Recipient email address
        </label>
        <input
          id="allowlist-email"
          className="input"
          type="email"
          inputMode="email"
          autoComplete="off"
          placeholder="friend@example.com"
          value={email}
          maxLength={254}
          onChange={(event) => setEmail(event.target.value)}
          disabled={busy !== null}
        />
        <button type="submit" className="btn btn-primary" disabled={busy !== null || email.trim().length === 0}>
          <PlusIcon size={15} />
          {busy === "add" ? "Adding..." : "Add"}
        </button>
      </form>

      {info && (
        <p className="form-ok" role="status">
          {info}
        </p>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {state.allowlist.length === 0 ? (
        <div className="empty">The allowlist is empty. No agent can send until you add an address.</div>
      ) : (
        <div className="list">
          {state.allowlist.map((entry) => (
            <div className="list-row" key={entry.email}>
              <div className="list-row-main">
                <span className="list-row-title">
                  {entry.email}
                  {entry.email === state.user.email && <span className="pill pill-accent">Your email</span>}
                </span>
                <span className="list-row-sub">Added {formatDay(entry.created_at)}</span>
              </div>
              <div className="list-row-actions">
                <button
                  type="button"
                  className="btn btn-quiet btn-sm"
                  onClick={() => remove(entry.email)}
                  disabled={busy !== null}
                  aria-label={`Remove ${entry.email} from the allowlist`}
                >
                  <TrashIcon size={14} />
                  {busy === entry.email ? "Removing..." : "Remove"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="field-hint">Up to 200 addresses. Addresses are stored lowercase. Your own email starts on the list.</p>
    </section>
  );
}
