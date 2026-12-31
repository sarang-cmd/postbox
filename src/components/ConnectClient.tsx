"use client";

import Link from "next/link";
import { useState } from "react";
import { CopyButton } from "@/components/CopyButton";
import { ArrowRightIcon, CheckIcon, KeyIcon } from "@/components/icons";

type TokenRow = { id: string; name: string; prefix: string; revoked_at: string | null };

function CodeBlock({ title, code, wrap = false }: { title: string; code: string; wrap?: boolean }) {
  return (
    <div className="code-block">
      <div className="code-block-head">
        <span>{title}</span>
        <CopyButton text={code} compact label={title} />
      </div>
      <pre className={wrap ? "wrap-code" : undefined}>{code}</pre>
    </div>
  );
}

const RULES = [
  "Call quota_left or get_quota first. If stamps are 0, stop and tell the owner. Do not retry.",
  "Call send_email with one allowlisted recipient, a plain text body (and optional HTML from the templates), and a unique idempotency_key. Add draft: true to store a draft without sending.",
  "If a send times out, retry with the same idempotency_key. Postbox returns the first result and never sends twice.",
  "If you see \"no stamps left today, reset at 07:30 Berlin\", stop until after the reset. Tell the owner when the next batch can go.",
];

const TOOL_REF = [
  { name: "send_email", text: "to, subject, body, idempotency_key (required). Optional html and draft. Spends one stamp when Resend accepts a real send." },
  { name: "list_sent", text: "limit (1 to 50, optional). Returns recent sends with ids, status and client. Drafts are left out." },
  { name: "get_email", text: "id. Returns one outbox entry in full, including the stored text and HTML. Works for drafts." },
  { name: "search_sent", text: "query, limit (optional). Finds sent records by recipient or subject." },
  { name: "quota_left", text: "No arguments. Returns stamps left, reset time and paused state." },
  { name: "get_quota", text: "No arguments. Full quota view: stamps left, used today, limit, reset time, paused state and key status." },
  { name: "list_allowlist", text: "No arguments. Lists every allowed recipient address." },
  { name: "allowlist_add", text: "email. Adds one recipient. The tool result lists the full allowlist." },
  { name: "allowlist_remove", text: "email. Removes one recipient." },
];

export function ConnectClient({ initialTokens, defaultOrigin }: { initialTokens: TokenRow[]; defaultOrigin: string }) {
  const origin = (process.env.NEXT_PUBLIC_SITE_ORIGIN || defaultOrigin).replace(/\/+$/, "");
  const mcpUrl = `${origin}/api/mcp`;
  const [name, setName] = useState("My agent");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newToken, setNewToken] = useState<string | null>(null);
  const [justCreated, setJustCreated] = useState<string | null>(null);
  const [activeCount, setActiveCount] = useState(initialTokens.filter((t) => !t.revoked_at).length);

  const shownToken = newToken || "pbx_YOUR_TOKEN_HERE";
  const authorization = `Authorization: Bearer ${shownToken}`;
  const jsonConfig = JSON.stringify(
    {
      mcpServers: {
        postbox: {
          type: "http",
          url: mcpUrl,
          headers: { Authorization: `Bearer ${shownToken}` },
        },
      },
    },
    null,
    2,
  );
  const claudeCode = `claude mcp add --transport http postbox "${mcpUrl}" --header "Authorization: Bearer ${shownToken}"`;

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string; record?: TokenRow };
      if (!res.ok || !data.token) throw new Error(data.error || "Could not create a token.");
      setNewToken(data.token);
      setJustCreated(data.record?.name || name);
      setActiveCount((count) => count + 1);
    } catch (err) {
      setError((err as Error).message || "Could not create a token.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="connect-grid">
      <div className="stack">
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">1. Server URL</h2>
            <span className="pill">Streamable HTTP</span>
          </div>
          <p className="card-desc">
            This is the MCP endpoint. It accepts JSON-RPC over POST with a bearer token. It does not use cookies.
          </p>
          <div className="code-block" style={{ marginTop: 16 }}>
            <div className="code-block-head">
              <span>MCP URL</span>
              <CopyButton text={mcpUrl} compact label="MCP URL" />
            </div>
            <pre className="wrap-code">{mcpUrl}</pre>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <h2 className="card-title">
              <KeyIcon size={18} /> 2. Bearer token
            </h2>
            <span className="pill">{activeCount} active</span>
          </div>
          <p className="card-desc">
            Each client gets its own token. Name it after the tool you connect, so the outbox shows which client spent the
            stamp. A token is shown once and stored only as a hash.
          </p>

          {newToken ? (
            <div className="token-reveal">
              <div className="token-reveal-label">
                <CheckIcon size={15} /> Token for {justCreated || "your client"}
              </div>
              <div className="token-reveal-value">
                <code>{newToken}</code>
                <CopyButton text={newToken} compact label="bearer token" />
              </div>
              <p className="token-reveal-note">
                Copy it now. You will not see it again. The snippets below already include it.
              </p>
            </div>
          ) : (
            <div className="inline-form" style={{ marginTop: 16 }}>
              <label htmlFor="connect-token-name" className="muted" style={{ position: "absolute", left: -9999 }}>
                Client name
              </label>
              <input
                id="connect-token-name"
                className="input"
                value={name}
                maxLength={60}
                onChange={(event) => setName(event.target.value)}
                placeholder="Claude Code, Cursor, Freebuff"
              />
              <button type="button" className="btn btn-primary" onClick={generate} disabled={busy || name.trim().length === 0}>
                {busy ? "Creating..." : "Generate bearer token"}
              </button>
            </div>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {!newToken && (
            <p className="field-hint">
              Lost a token? Create a new one here or revoke old ones on the <Link href="/dashboard" style={{ textDecoration: "underline" }}>dashboard</Link>.
            </p>
          )}
          <div className="card-section">
            <CodeBlock title="Header line" code={authorization} wrap />
          </div>
        </section>

        <section className="card card-soft">
          <h2 className="card-title">3. Tell your agent the rules</h2>
          <p className="card-desc">
            Agents follow tool descriptions well, and a line in your own instructions makes it reliable. Paste these four
            rules into the agent&apos;s system prompt or project rules.
          </p>
          <ul className="rule-list">
            {RULES.map((rule) => (
              <li key={rule}>
                <CheckIcon size={15} />
                <span>{rule}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="stack">
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">Config for Freebuff, Claude and Cursor</h2>
          </div>
          <p className="card-desc">
            For clients that read an MCP JSON config (Claude Desktop, Cursor <code className="mono">.cursor/mcp.json</code>,
            Freebuff custom MCP), paste this block into the config file.
          </p>
          <div style={{ marginTop: 16 }}>
            <CodeBlock title="mcpServers JSON" code={jsonConfig} />
          </div>
          <div className="card-section">
            <p className="card-desc" style={{ marginBottom: 12 }}>
              In a terminal with Claude Code, one command is enough:
            </p>
            <CodeBlock title="Claude Code CLI" code={claudeCode} wrap />
          </div>
          {!newToken && (
            <p className="field-hint">
              These blocks show a placeholder token. Generate a bearer token on the left to see the exact lines with your
              token filled in.
            </p>
          )}
        </section>

        <section className="card">
          <h2 className="card-title">Tool reference</h2>
          <p className="card-desc">Nine tools. Every call checks the token and rate limit. Real sends also check the kill switch, allowlist and stamps.</p>
          <div className="tool-ref">
            {TOOL_REF.map((tool) => (
              <div className="tool-ref-row" key={tool.name}>
                <code>{tool.name}</code>
                <span>{tool.text}</span>
              </div>
            ))}
          </div>
          <p className="field-hint">
            Need email copy? Open the <Link href="/templates" style={{ textDecoration: "underline" }}>templates guide</Link> for
            four ready emails.
          </p>
          <div className="card-section">
            <Link href="/dashboard" className="btn btn-ghost btn-sm">
              Back to dashboard
              <ArrowRightIcon size={15} />
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
