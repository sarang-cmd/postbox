"use client";

import { StampIcon } from "@/components/icons";
import { timeUntil, type DashboardState } from "./types";

export function StampsCard({ state }: { state: DashboardState }) {
  const { quota, chart } = state;
  const limit = quota.daily_limit ?? 5;
  const left = quota.stamps_left ?? 0;
  const used = quota.unlimited ? 0 : Math.max(0, limit - left);
  const max = Math.max(1, ...chart.map((c) => c.sent));
  const totalRecent = chart.reduce((sum, c) => sum + c.sent, 0);
  const today = quota.stamp_day;
  const resetIn = timeUntil(quota.resets_at);

  return (
    <section className="card span-7" aria-label="Stamps today">
      <div className="card-head">
        <div>
          <h2 className="card-title">
            <StampIcon size={18} /> Stamps today
          </h2>
          <p className="card-desc">
            {quota.unlimited
              ? "Owner account. No daily cap, no stamps spent."
              : "One shared pool of five sends per stamp day. A stamp is spent when Resend accepts the message and held while a send is unconfirmed."}
          </p>
        </div>
        <span className="pill">{quota.stamp_day}</span>
      </div>

      <div className="stamps-top">
        {quota.unlimited ? (
          <div className="stamps-number">
            <b>Unlimited</b>
            <span>{quota.used_today} used today</span>
          </div>
        ) : (
          <div className="stamps-number">
            <b>{left}</b>
            <span>of {limit} left today</span>
          </div>
        )}
        {!quota.unlimited && (
          <div className="stamps-tiles" aria-hidden="true">
            {Array.from({ length: limit }, (_, i) => (
              <span className={`stamp-mini ${i >= used ? "is-live" : ""}`} key={i}>
                {i + 1}
              </span>
            ))}
          </div>
        )}
      </div>

      <p className="stamps-reset">
        {left === 0 && !quota.unlimited ? "No stamps left today. " : ""}
        Resets at <b>07:30 Berlin</b> (in {resetIn}). Stamp days start at 07:30 Europe/Berlin, winter and summer.
      </p>

      <div className="chart-wrap">
        <div className="chart-label">
          <span>Sends per day</span>
          <small>Last 14 stamp days, {totalRecent} sent or held</small>
        </div>
        <div
          className="chart"
          role="img"
          aria-label={`Sends per day for the last 14 stamp days, counting sent and held sends: ${chart.map((c) => `${c.day} ${c.sent}`).join(", ")}`}
        >
          {chart.map((c) => {
            const height = c.sent === 0 ? 3 : Math.max(9, Math.round((c.sent / max) * 100));
            return (
              <div className={`chart-col ${c.day === today ? "is-today" : ""}`} key={c.day} title={`${c.day}: ${c.sent} sent or held`}>
                <div className={`chart-bar ${c.sent > 0 ? "has-sends" : ""}`} style={{ height: `${height}%` }} />
              </div>
            );
          })}
        </div>
        <div className="chart-axis" aria-hidden="true">
          {chart.map((c, i) => (
            <span key={c.day}>{i % 2 === 0 || i === chart.length - 1 ? c.day.slice(8) : ""}</span>
          ))}
        </div>
      </div>
    </section>
  );
}
