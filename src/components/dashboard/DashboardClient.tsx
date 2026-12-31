"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowRightIcon, RefreshIcon } from "@/components/icons";
import { AllowlistCard } from "./AllowlistCard";
import { ClientsCard } from "./ClientsCard";
import { KeyCard } from "./KeyCard";
import { KillSwitch } from "./KillSwitch";
import { ObsidianCard } from "./ObsidianCard";
import { OutboxCard } from "./OutboxCard";
import { StampsCard } from "./StampsCard";
import type { DashboardState } from "./types";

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

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch("/api/me", { cache: "no-store" });
      if (res.status === 401) {
        window.location.href = "/signin?next=/dashboard";
        return;
      }
      const data = (await res.json().catch(() => null)) as (DashboardState & { error?: string }) | null;
      if (!res.ok || !data || !data.user) throw new Error(data?.error || "Could not load your dashboard. Try again.");
      setState(data);
    } catch (err) {
      setLoadError((err as Error).message || "Could not load your dashboard. Try again.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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
              <button type="button" className="btn btn-primary" onClick={() => void load()}>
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
        <AllowlistCard state={state} setState={setState} />
        <ClientsCard state={state} setState={setState} />
        <OutboxCard outbox={state.outbox} isOwner={state.user.isOwner} />
        {state.obsidian.available && <ObsidianCard state={state} setState={setState} />}
      </div>
    </div>
  );
}
