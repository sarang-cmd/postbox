"use client";

import { useState } from "react";
import { KeyIcon, LockIcon } from "@/components/icons";
import { api, formatDay, type DashboardState, type StateSetter } from "./types";

export function KeyCard({ state, setState }: { state: DashboardState; setState: StateSetter }) {
  const { key, user } = state;
  const [formOpen, setFormOpen] = useState(!key.hasKey);
  const [keyInput, setKeyInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const [keyOk, setKeyOk] = useState<string | null>(null);

  const [fromInput, setFromInput] = useState(user.senderFrom);
  const [savingFrom, setSavingFrom] = useState(false);
  const [fromError, setFromError] = useState<string | null>(null);
  const [fromOk, setFromOk] = useState<string | null>(null);

  async function saveKey(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setKeyError(null);
    setKeyOk(null);
    try {
      const res = await api<{ last4: string; scope: "full" | "sending"; replaced: boolean }>("/api/resend-key", {
        method: "PUT",
        body: JSON.stringify({ key: keyInput }),
      });
      setState((prev) =>
        prev
          ? {
              ...prev,
              key: { hasKey: true, last4: res.last4, scope: res.scope, addedAt: new Date().toISOString() },
            }
          : prev,
      );
      setKeyInput("");
      setFormOpen(false);
      setKeyOk(
        `Key saved and tested with Resend (key ends in ${res.last4}). It is encrypted at rest and will not be shown again.`,
      );
    } catch (err) {
      setKeyError((err as Error).message || "Could not save the key.");
    } finally {
      setSaving(false);
    }
  }

  async function saveFrom(event: React.FormEvent) {
    event.preventDefault();
    setSavingFrom(true);
    setFromError(null);
    setFromOk(null);
    try {
      const res = await api<{ senderFrom: string }>("/api/settings/sender", {
        method: "PUT",
        body: JSON.stringify({ from: fromInput }),
      });
      setFromInput(res.senderFrom);
      setState((prev) => (prev ? { ...prev, user: { ...prev.user, senderFrom: res.senderFrom } } : prev));
      setFromOk("From address saved.");
    } catch (err) {
      setFromError((err as Error).message || "Could not save the from address.");
    } finally {
      setSavingFrom(false);
    }
  }

  const scopeLabel = key.scope === "sending" ? "Sending access key" : key.scope === "full" ? "Full access key" : "Resend key";

  return (
    <section className="card span-5" aria-label="Resend key">
      <div className="card-head">
        <div>
          <h2 className="card-title">
            <KeyIcon size={18} /> Resend key
          </h2>
          <p className="card-desc">Your key sends the mail. Postbox tests it with one call to Resend, encrypts it, and never shows it back.</p>
        </div>
        <span className={`pill ${key.hasKey ? "pill-good" : ""}`}>
          <span className="dot" /> {key.hasKey ? "Connected" : "Not connected"}
        </span>
      </div>

      {key.hasKey && (
        <>
          <div className="key-status">
            <code className="key-mask" aria-label={`Saved key ending in ${key.last4}`}>
              re_{"•".repeat(12)}
              {key.last4}
            </code>
            <span className="pill pill-good">
              <LockIcon size={12} /> {scopeLabel}
            </span>
          </div>
          <p className="key-meta">
            Added {formatDay(key.addedAt)}. Encrypted with AES-256-GCM and bound to your account. The full key is never returned by
            the API or written to logs.
          </p>
        </>
      )}

      {keyOk && (
        <p className="form-ok" role="status">
          {keyOk}
        </p>
      )}
      {keyError && (
        <p className="form-error" role="alert">
          {keyError}
        </p>
      )}

      {formOpen ? (
        <form className="key-form" onSubmit={saveKey}>
          <label className="field-label" htmlFor="resend-key">
            {key.hasKey ? "New Resend key" : "Resend API key"}
          </label>
          <input
            id="resend-key"
            name="resend-key"
            className="input input-mono"
            type="password"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="re_..."
            value={keyInput}
            onChange={(event) => setKeyInput(event.target.value)}
            disabled={saving}
          />
          <div className="key-form-actions">
            <button type="submit" className="btn btn-primary" disabled={saving || keyInput.trim().length === 0}>
              {saving ? "Testing key with Resend..." : "Test and save"}
            </button>
            {key.hasKey && (
              <button
                type="button"
                className="btn btn-quiet"
                onClick={() => {
                  setFormOpen(false);
                  setKeyInput("");
                  setKeyError(null);
                }}
                disabled={saving}
              >
                Cancel
              </button>
            )}
          </div>
          <p className="field-hint">
            A Sending access key is enough. Create one at <span className="mono">resend.com/api-keys</span>. The key is never shown
            again after saving, so keep your own copy in Resend.
          </p>
        </form>
      ) : (
        <div style={{ marginTop: 14 }}>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setFormOpen(true);
              setKeyOk(null);
              setKeyError(null);
            }}
          >
            Replace key
          </button>
        </div>
      )}

      <div className="card-section">
        <form onSubmit={saveFrom}>
          <label className="field-label" htmlFor="sender-from">
            From address
          </label>
          <div className="inline-form">
            <input
              id="sender-from"
              className="input input-mono"
              value={fromInput}
              maxLength={200}
              onChange={(event) => setFromInput(event.target.value)}
              disabled={savingFrom}
            />
            <button
              type="submit"
              className="btn btn-ghost btn-sm"
              disabled={savingFrom || fromInput.trim() === user.senderFrom || fromInput.trim().length === 0}
            >
              {savingFrom ? "Saving..." : "Save"}
            </button>
          </div>
          {fromOk && (
            <p className="form-ok" role="status">
              {fromOk}
            </p>
          )}
          {fromError && (
            <p className="form-error" role="alert">
              {fromError}
            </p>
          )}
        </form>
        <div className="note-box">
          <b>No domain yet?</b> Keep <code>Postbox &lt;onboarding@resend.dev&gt;</code>. Resend&apos;s test sender only delivers to the
          email address on your Resend account, so use your own email while you test. To email anyone else, verify a domain at{" "}
          <code>resend.com/domains</code> and change this to an address on that domain.
        </div>
      </div>
    </section>
  );
}
