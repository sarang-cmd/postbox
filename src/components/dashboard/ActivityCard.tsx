"use client";

import { BoltIcon } from "@/components/icons";
import { formatBerlin, formatBerlinClock, type ActivityView } from "./types";

function resultPill(result: ActivityView["result"]) {
  if (result === "ok") return <span className="pill pill-good">ok</span>;
  if (result === "failed") return <span className="pill pill-bad">failed</span>;
  return <span className="pill pill-warn">rejected</span>;
}

export function ActivityCard({ activity, account }: { activity: ActivityView[]; account: string }) {
  return (
    <section className="card span-12" aria-label="Live activity">
      <div className="card-head">
        <div>
          <h2 className="card-title">
            <BoltIcon size={18} /> Live activity
          </h2>
          <p className="card-desc">
            Every MCP tool call from your connected clients, newest first. Postbox keeps the last 200 calls and shows the latest
            30 here.
          </p>
        </div>
        <span className="pill">
          {activity.length} {activity.length === 1 ? "call" : "calls"}
        </span>
      </div>

      {activity.length === 0 ? (
        <div className="empty">
          No MCP calls yet. When an agent calls a tool, the call shows up here with its tool name, time, account, result and a
          short detail.
        </div>
      ) : (
        <div className="activity-scroll" role="log" aria-label="Recent MCP calls">
          <ul className="activity-list">
            {activity.map((entry) => (
              <li className="activity-row" key={entry.id}>
                <div className="activity-line">
                  <code className="activity-tool">{entry.tool}</code>
                  {resultPill(entry.result)}
                  <span className="activity-detail">{entry.detail}</span>
                </div>
                <div className="activity-meta">
                  <time dateTime={entry.created_at ?? undefined} title={formatBerlin(entry.created_at)}>
                    {formatBerlinClock(entry.created_at)} Berlin
                  </time>
                  <span>{account}</span>
                  <span>{entry.client || "Unknown client"}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
