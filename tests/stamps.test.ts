import { describe, expect, it } from "vitest";
import {
  berlinStampDay,
  berlinWallToUtc,
  formatBerlinDateTime,
  formatResetIn,
  nextStampReset,
  quotaErrorMessage,
  stampDaysBack,
} from "@/lib/stamps";

describe("stamp clock (07:30 Europe/Berlin reset)", () => {
  it("keeps the same stamp day until 07:30 Berlin in winter (CET, UTC+1)", () => {
    expect(berlinStampDay(new Date("2026-12-31T06:29:59Z"))).toBe("2026-12-30");
    expect(berlinStampDay(new Date("2026-12-31T06:30:00Z"))).toBe("2026-12-31");
  });

  it("keeps the same stamp day until 07:30 Berlin in summer (CEST, UTC+2)", () => {
    expect(berlinStampDay(new Date("2026-07-01T05:29:59Z"))).toBe("2026-06-30");
    expect(berlinStampDay(new Date("2026-07-01T05:30:00Z"))).toBe("2026-07-01");
  });

  it("handles the spring forward day (2026-03-29)", () => {
    expect(berlinStampDay(new Date("2026-03-29T05:29:59Z"))).toBe("2026-03-28");
    expect(berlinStampDay(new Date("2026-03-29T05:30:00Z"))).toBe("2026-03-29");
  });

  it("handles the fall back day (2026-10-25)", () => {
    expect(berlinStampDay(new Date("2026-10-25T06:29:59Z"))).toBe("2026-10-24");
    expect(berlinStampDay(new Date("2026-10-25T06:30:00Z"))).toBe("2026-10-25");
  });

  it("computes the next reset instant in winter and summer", () => {
    expect(nextStampReset(new Date("2026-12-31T05:00:00Z")).toISOString()).toBe("2026-12-31T06:30:00.000Z");
    expect(nextStampReset(new Date("2026-12-31T06:30:00Z")).toISOString()).toBe("2027-01-01T06:30:00.000Z");
    expect(nextStampReset(new Date("2026-07-01T04:00:00Z")).toISOString()).toBe("2026-07-01T05:30:00.000Z");
  });

  it("computes the next reset across DST changes", () => {
    expect(nextStampReset(new Date("2026-03-28T12:00:00Z")).toISOString()).toBe("2026-03-29T05:30:00.000Z");
    expect(nextStampReset(new Date("2026-10-24T12:00:00Z")).toISOString()).toBe("2026-10-25T06:30:00.000Z");
    expect(berlinWallToUtc(2026, 10, 25, 7, 30).toISOString()).toBe("2026-10-25T06:30:00.000Z");
  });

  it("builds ordered stamp day buckets", () => {
    const days = stampDaysBack(new Date("2026-12-31T06:30:00Z"), 3);
    expect(days).toEqual(["2026-12-29", "2026-12-30", "2026-12-31"]);
  });

  it("formats reset countdowns and the quota error message", () => {
    const now = new Date("2026-12-31T04:00:00Z"); // 05:00 Berlin, reset in 2h 30m
    expect(formatResetIn(now)).toBe("2h 30m");
    const msg = quotaErrorMessage(now);
    expect(msg).toContain("no stamps left today, reset at 07:30 Berlin");
    expect(msg).toContain("2h 30m");
    expect(formatBerlinDateTime(new Date("2026-07-01T10:05:00Z"))).toBe("2026-07-01 12:05");
  });
});
