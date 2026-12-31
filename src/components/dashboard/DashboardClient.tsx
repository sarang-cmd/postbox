"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRightIcon, RefreshIcon } from "@/components/icons";
import { ActivityCard } from "./ActivityCard";
import { AllowlistCard } from "./AllowlistCard";
import { ClientsCard } from "./ClientsCard";
import { KeyCard } from "./KeyCard";
import { KillSwitch } from "./KillSwitch";
import { ObsidianCard } from "./ObsidianCard";
import { OutboxCard } from "./OutboxCard";
import { StampsCard } from "./StampsCard";
import { TemplatesCard } from "./TemplatesCard";
import type { DashboardState } from "./types";

const POLL_MS = 3000;
const RETRY_MS = 8000;
const REQUEST_TIMEOUT_MS = 8000;

function DashboardSkeleton() {
  return (
    <div className="wrap dash">
      <div className="dash-head">
        <div>
          <span className="eyebrow">Dashboard</span>
          <h1>Loading your postbox.</h1>
        </div>
      </div>
      <div className="skeleton" style={{ height: 108, marginBottom: 20 }} />
      <div className="dash-grid">
        <div className="skeleton span-7" style={{ height: 320 }} />
        <div className="skeleton span-5" style={{ height: 320 }} />
        <div className="skeleton span-12" style={{ height: 200 }} />
        <div className="skeleton span-5" style={{ height: 280 }} />
        <div className="skeleton span-7" style={{ height: 280 }} />
        <div className="skeleton span-12" style={{ height: 200 }} />
      </div>
    </div>
  );
}

export function DashboardClient() {
  const [state, setState] = useState<DashboardState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [live, setLive] = useState<"live" | "stale">("live");
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const stateRef = useRef<DashboardState | null>(null);
  const inFlight = useRef(false);

  // Short polling keeps the dashboard live on Vercel, where every request can hit a different instance.
  const load = useCallback(async (manual = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    const controller = new AbortController();
    // A stalled request must not leave the dashboard stuck on Live. Abort it and show the paused state.
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    if (manual) setRefreshing(true);
    try {
      const res = await fetch("/api/me", { cache: "no-store", signal: controller.signal });
      if (res.status === 401) {
        window.location.href = "/signin?next=/dashboard";
        return;
      }
      const data = (await res.json().catch(() => null)) as (DashboardState & { error?: string }) | null;
      if (!res.ok || !data || !data.user) throw new Error(data?.error || "Could not load your dashboard. Try again.");
      stateRef.current = data;
      setState(data);
      setLoadError(null);
      setUpdatedAt(new Date());
      setLive("live");
    } catch (err) {
      const timedOut = (err as Error).name === "AbortError";
      if (stateRef.current) {
        // Keep the last good data. The indicator offers a manual refresh and the poll retries on its own.
        setLive("stale");
      } else {
        setLoadError(timedOut ? "The dashboard took too long to respond. Try again." : (err as Error).message || "Could not load your dashboard. Try again.");
      }
    } finally {
      clearTimeout(timeout);
      inFlight.current = false;
      if (manual) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const hasState = state !== null;
  useEffect(() => {
    if (!hasState) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (stopped) return;
      timer = setTimeout(async () => {
        if (document.visibilityState === "visible") await load();
        schedule();
      }, live === "stale" ? RETRY_MS : POLL_MS);
    };
    schedule();
    const wake = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
    };
  }, [hasState, live, load]);

  if (!state) {
    if (loadError) {
      return (
        <div className="wrap dash">
          <div className="dash-head">
            <div>
              <span className="eyebrow">Dashboard</span>
              <h1>Could not load your postbox.</h1>
            </div>
          </div>
          <div className="card">
            <p className="form-error" role="alert">
              {loadError}
            </p>
            <div style={{ marginTop: 16 }}>
              <button type="button" className="btn btn-primary" onClick={() => void load(true)}>
                <RefreshIcon size={16} /> Try again
              </button>
            </div>
          </div>
        </div>
      );
    }
    return <DashboardSkeleton />;
  }

  return (
    <div className="wrap dash">
      <div className="dash-head">
        <div>
          <span className="eyebrow">Dashboard</span>
          <h1>Your postbox, {state.user.name ? state.user.name.split(" ")[0] : "owner"}.</h1>
        </div>
        <div className="dash-head-meta">
          {live === "stale" ? (
            <>
              <span className="live-pill is-stale" role="status">
                <span className="dot" aria-hidden="true" /> Updates paused
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load(true)} disabled={refreshing}>
                <RefreshIcon size={14} /> {refreshing ? "Refreshing..." : "Refresh"}
              </button>
            </>
          ) : (
            <span
              className="live-pill"
              role="status"
              title={
                updatedAt
                  ? `Updates by itself every 3 seconds. Last update ${updatedAt.toLocaleTimeString("en-GB", { hour12: false })}.`
                  : "Updates by itself every 3 seconds."
              }
            >
              <span className="dot" aria-hidden="true" /> Live
            </span>
          )}
          <span className={`pill ${state.user.isOwner ? "pill-accent" : ""}`}>
            {state.user.isOwner ? "Owner account, unlimited sends" : "Free plan, 5 stamps a day"}
          </span>
          <Link href="/connect" className="btn btn-ghost btn-sm">
            Connect an agent
            <ArrowRightIcon size={15} />
          </Link>
        </div>
      </div>

      <KillSwitch
        killed={state.user.killed}
        onChange={(killed) =>
          setState((prev) => (prev ? { ...prev, user: { ...prev.user, killed } } : prev))
        }
      />

      <div className="dash-grid">
        <StampsCard state={state} />
        <KeyCard state={state} setState={setState} />
        <ActivityCard activity={state.activity} account={state.user.email} />
        <AllowlistCard state={state} setState={setState} />
        <ClientsCard state={state} setState={setState} />
        <OutboxCard outbox={state.outbox} isOwner={state.user.isOwner} />
        <TemplatesCard />
        {state.obsidian.available && <ObsidianCard state={state} setState={setState} />}
      </div>
    </div>
  );
}
