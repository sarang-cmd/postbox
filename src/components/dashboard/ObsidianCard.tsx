"use client";

import { useState } from "react";
import { RefreshIcon } from "@/components/icons";
import { api, type DashboardState, type StateSetter } from "./types";

type ObsidianState = DashboardState["obsidian"];

export function ObsidianCard({ state, setState }: { state: DashboardState; setState: StateSetter }) {
  const obsidian = state.obsidian;
  const [url, setUrl] = useState(obsidian.url ?? "");
  const [showForm, setShowForm] = useState(!obsidian.enabled);
  const [busy, setBusy] = useState<"save" | "disable" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function enable(event: React.FormEvent) {
    event.preventDefault();
    setBusy("save");
    setError(null);
    setInfo(null);
    try {
      const res = await api<{ obsidian: ObsidianState }>("/api/settings/obsidian", {
        method: "PUT",
        body: JSON.stringify({ url }),
      });
      setState((prev) => (prev ? { ...prev, obsidian: res.obsidian } : prev));
      setUrl(res.obsidian.url ?? url);
      setShowForm(false);
      setInfo(`Connected. Postbox found the "${res.obsidian.tool}" tool and will append one line per accepted email.`);
    } catch (err) {
      setError((err as Error).message || "Could not connect to the Obsidian MCP server.");
    } finally {
      setBusy(null);
    }
  }

  async function disable() {
    setBusy("disable");
    setError(null);
    setInfo(null);
    try {
      const res = await api<{ obsidian: ObsidianState }>("/api/settings/obsidian", { method: "DELETE" });
      setState((prev) => (prev ? { ...prev, obsidian: res.obsidian } : prev));
      setShowForm(true);
      setInfo("Mirror turned off. New sends will not touch your Obsidian vault.");
    } catch (err) {
      setError((err as Error).message || "Could not turn off the mirror.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card span-12" aria-label="Obsidian mirror">
      <div className="card-head">
        <div>
          <h2 className="card-title">
            <RefreshIcon size={18} /> Obsidian mirror
          </h2>
          <p className="card-desc">
            Owner only. Each accepted email appends one line to <span className="mono">{obsidian.path}</span> through your
            Obsidian MCP server: time (Berlin), recipient and subject. Paste the MCP address to turn it on. Every other
            account uses the Markdown export in the outbox.
          </p>
        </div>
        <span className={`pill ${obsidian.enabled ? "pill-good" : ""}`}>
          <span className="dot" /> {obsidian.enabled ? "On" : "Off"}
        </span>
      </div>

      {obsidian.enabled && (
        <div className="obsidian-status">
          <code className="key-mask" style={{ fontSize: 12.5, letterSpacing: 0 }}>
            {obsidian.url}
          </code>
          <span className="pill pill-good">Tool: {obsidian.tool}</span>
          <span className="pill">Note: {obsidian.path}</span>
          <span className="pill">Line: - 2026-12-30 12:00 Berlin | recipient | subject</span>
        </div>
      )}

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

      {showForm ? (
        <form className="key-form" onSubmit={enable}>
          <label className="field-label" htmlFor="obsidian-url">
            Obsidian MCP address (Streamable HTTP)
          </label>
          <div className="inline-form">
            <input
              id="obsidian-url"
              className="input input-mono"
              placeholder="https://your-tunnel.example/mcp"
              value={url}
              maxLength={500}
              onChange={(event) => setUrl(event.target.value)}
              disabled={busy !== null}
            />
            <button type="submit" className="btn btn-primary" disabled={busy !== null || url.trim().length === 0}>
              {busy === "save" ? "Contacting MCP server..." : obsidian.enabled ? "Update and test" : "Connect and enable"}
            </button>
            {obsidian.enabled && (
              <button type="button" className="btn btn-quiet" onClick={() => setShowForm(false)} disabled={busy !== null}>
                Cancel
              </button>
            )}
          </div>
          <p className="field-hint">
            Postbox calls <span className="mono">tools/list</span> on that address and picks an append tool. Vercel has to reach
            it, so a local address like <span className="mono">127.0.0.1</span> needs an HTTPS tunnel or similar. If the mirror
            is down, mail still sends and the outbox marks the mirror as failed.
          </p>
        </form>
      ) : (
        <div className="key-form-actions" style={{ marginTop: 14 }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowForm(true)} disabled={busy !== null}>
            Change address
          </button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={disable} disabled={busy !== null}>
            {busy === "disable" ? "Turning off..." : "Turn off mirror"}
          </button>
        </div>
      )}
    </section>
  );
}
