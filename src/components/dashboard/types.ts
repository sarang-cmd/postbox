export type TokenView = {
  id: string;
  name: string;
  prefix: string;
  created_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
};

export type OutboxView = {
  id: string;
  recipient: string;
  subject: string;
  status: "pending" | "sent" | "failed" | "draft";
  error: string | null;
  resend_id: string | null;
  idempotency_key: string;
  client: string;
  source: string;
  stamp_day: string;
  created_at: string | null;
  sent_at: string | null;
  obsidian_status: string | null;
};

export type ActivityView = {
  id: string;
  tool: string;
  result: "ok" | "rejected" | "failed";
  detail: string;
  client: string;
  created_at: string | null;
};

export type DashboardState = {
  user: {
    email: string;
    name: string | null;
    image: string | null;
    isOwner: boolean;
    killed: boolean;
    senderFrom: string;
    createdAt: string | null;
  };
  quota: {
    unlimited: boolean;
    daily_limit: number | null;
    used_today: number;
    stamps_left: number | null;
    stamp_day: string;
    resets_at: string;
    resets_at_local: string;
  };
  key: { hasKey: boolean; last4: string | null; scope: string | null; addedAt: string | null };
  allowlist: Array<{ email: string; created_at: string | null }>;
  tokens: TokenView[];
  outbox: OutboxView[];
  chart: Array<{ day: string; sent: number }>;
  activity: ActivityView[];
  obsidian: { available: boolean; enabled: boolean; url: string | null; tool: string | null; path: string };
};

export type StateSetter = React.Dispatch<React.SetStateAction<DashboardState | null>>;

export async function api<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, {
    cache: "no-store",
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers || {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status}).`);
  return data as T;
}

export function formatDay(iso: string | null): string {
  if (!iso) return "Unknown";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unknown";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function formatMoment(iso: string | null): string {
  if (!iso) return "Unknown";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unknown";
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

export function formatBerlin(iso: string | null): string {
  if (!iso) return "Unknown";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Unknown";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(d);
}

export function formatBerlinClock(iso: string | null): string {
  if (!iso) return "--:--:--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--:--";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Berlin",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(d);
}

export function timeUntil(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(ms)) return "soon";
  if (ms <= 0) return "any moment";
  const mins = Math.ceil(ms / 60000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}
