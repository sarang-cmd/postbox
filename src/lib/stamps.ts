export const STAMP_LIMIT_FREE = 5;
export const STAMP_TZ = "Europe/Berlin";
export const RESET_LABEL = "07:30 Berlin";
const DAY_MS = 24 * 60 * 60 * 1000;

type Parts = { year: number; month: number; day: number; hour: number; minute: number; second: number };

const partsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: STAMP_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function berlinParts(date: Date): Parts {
  const out: Record<string, number> = {};
  for (const part of partsFormatter.formatToParts(date)) {
    if (part.type !== "literal") out[part.type] = Number(part.value);
  }
  return {
    year: out.year,
    month: out.month,
    day: out.day,
    hour: out.hour === 24 ? 0 : out.hour,
    minute: out.minute,
    second: out.second,
  };
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

// The stamp day starts at 07:30 Europe/Berlin. Compare the current Berlin wall time
// with today's 07:30 boundary so DST change days (23 and 25 hours long) stay correct.
export function berlinStampDay(now: Date): string {
  const p = berlinParts(now);
  const todayReset = berlinWallToUtc(p.year, p.month, p.day, 7, 30);
  let year = p.year;
  let month = p.month;
  let day = p.day;
  if (now.getTime() < todayReset.getTime()) {
    const previous = new Date(Date.UTC(year, month - 1, day) - DAY_MS);
    year = previous.getUTCFullYear();
    month = previous.getUTCMonth() + 1;
    day = previous.getUTCDate();
  }
  return `${year}-${pad(month)}-${pad(day)}`;
}

function offsetMs(instant: Date): number {
  const p = berlinParts(instant);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

// Convert a Europe/Berlin wall clock time to the matching UTC instant.
export function berlinWallToUtc(year: number, month: number, day: number, hour: number, minute: number): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  const first = offsetMs(new Date(guess));
  let t = guess - first;
  const second = offsetMs(new Date(t));
  if (second !== first) t = guess - second;
  return new Date(t);
}

// Next 07:30 Europe/Berlin strictly after now.
export function nextStampReset(now: Date): Date {
  const p = berlinParts(now);
  let candidate = berlinWallToUtc(p.year, p.month, p.day, 7, 30);
  if (candidate.getTime() <= now.getTime()) {
    const next = new Date(Date.UTC(p.year, p.month - 1, p.day) + DAY_MS);
    candidate = berlinWallToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 7, 30);
  }
  return candidate;
}

export function stampDaysBack(now: Date, days: number): string[] {
  const end = berlinStampDay(now);
  const [y, m, d] = end.split("-").map(Number);
  const out: string[] = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const t = new Date(Date.UTC(y, m - 1, d) - i * DAY_MS);
    out.push(`${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`);
  }
  return out;
}

export function formatResetIn(now: Date): string {
  const ms = Math.max(0, nextStampReset(now).getTime() - now.getTime());
  const totalMinutes = Math.max(1, Math.ceil(ms / 60000));
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatBerlinDateTime(date: Date): string {
  const p = berlinParts(date);
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`;
}

export function quotaErrorMessage(now: Date): string {
  return `no stamps left today, reset at 07:30 Berlin (in ${formatResetIn(now)}). No email was sent.`;
}
