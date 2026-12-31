"use client";

import { DownloadIcon } from "@/components/icons";
import { formatBerlin, type OutboxView } from "./types";

function statusPill(status: OutboxView["status"]) {
  if (status === "sent") return <span className="pill pill-good">sent</span>;
  if (status === "failed") return <span className="pill pill-bad">failed</span>;
  if (status === "draft") return <span className="pill">draft</span>;
  return <span className="pill pill-warn">pending</span>;
}

export function OutboxCard({ outbox, isOwner }: { outbox: OutboxView[]; isOwner: boolean }) {
  return (
    <section className="card span-12" aria-label="Outbox">
      <div className="card-head">
        <div>
          <h2 className="card-title">Outbox</h2>
          <p className="card-desc">
            Recipient, subject, time, status and the client that spent the stamp. Bodies and HTML are stored with the outbox
            so get_email can return them, and are never written to logs. Times are Berlin time.{" "}
            {isOwner
              ? "Accepted sends are also mirrored to your Obsidian note when the mirror is on."
              : "Every account can download the outbox as plain Markdown."}
          </p>
        </div>
        <a className="btn btn-ghost btn-sm" href="/api/outbox/export" download>
          <DownloadIcon size={15} />
          Download Markdown
        </a>
      </div>

      {outbox.length === 0 ? (
        <div className="empty">
          No sends or drafts yet. When an agent calls send_email, the entry shows up here with its status and the client that
          spent the stamp.
        </div>
      ) : (
        <div className="outbox-scroll">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Time (Berlin)</th>
                <th scope="col">Recipient</th>
                <th scope="col">Subject</th>
                <th scope="col">Status</th>
                <th scope="col">Client</th>
              </tr>
            </thead>
            <tbody>
              {outbox.map((row) => (
                <tr key={row.id}>
                  <td className="cell-time">{formatBerlin(row.sent_at || row.created_at)}</td>
                  <td className="cell-email">{row.recipient}</td>
                  <td className="cell-subject">
                    {row.subject}
                    {row.status !== "sent" && row.error && <span className="cell-error">{row.error}</span>}
                  </td>
                  <td>
                    {statusPill(row.status)}
                    {row.status === "pending" && <span className="cell-note">Delivery unconfirmed, stamp held</span>}
                    {row.status === "draft" && <span className="cell-note">Stored draft, not sent</span>}
                  </td>
                  <td>
                    {row.client}
                    {row.source !== "mcp" && <span className="cell-note">{row.source}</span>}
                    {row.obsidian_status === "mirrored" && <span className="cell-note">Mirrored to Obsidian</span>}
                    {row.obsidian_status === "failed" && <span className="cell-note">Obsidian mirror failed</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {outbox.length >= 50 && <p className="field-hint">Showing the latest 50 entries. Download the Markdown file for more.</p>}
    </section>
  );
}
