import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { timeAgo } from "@/utils/timeAgo";

// Fixed reference: 2026-12-11 12:00:00 UTC
const NOW = new Date("2026-12-11T12:00:00Z");

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW); });
afterEach(() => { vi.useRealTimers(); });

describe("timeAgo", () => {
  it("under 1 min → hace un momento", () => {
    expect(timeAgo("2026-12-11T11:59:30Z")).toBe("hace un momento");
  });

  it("5 min ago → hace 5 min", () => {
    expect(timeAgo("2026-12-11T11:55:00Z")).toBe("hace 5 min");
  });

  it("59 min ago → hace 59 min", () => {
    expect(timeAgo("2026-12-11T11:01:00Z")).toBe("hace 59 min");
  });

  it("2 hours ago same day → hace 2 h", () => {
    expect(timeAgo("2026-12-11T10:00:00Z")).toBe("hace 2 h");
  });

  it("yesterday calendar day (< 24h diff) → ayer", () => {
    // 2026-12-10T15:00:00Z is 21 hours ago — but yesterday by calendar
    expect(timeAgo("2026-12-10T15:00:00Z")).toBe("ayer");
  });

  it("yesterday calendar day (early morning) → ayer", () => {
    expect(timeAgo("2026-12-10T01:00:00Z")).toBe("ayer");
  });

  it("two days ago → short date without year", () => {
    expect(timeAgo("2026-12-09T12:00:00Z")).toBe("9 dic");
  });

  it("30 days ago same year → short date without year", () => {
    expect(timeAgo("2026-11-11T10:00:00Z")).toBe("11 nov");
  });

  it("different year → short date with year", () => {
    expect(timeAgo("2025-11-15T10:00:00Z")).toBe("15 nov 2025");
  });
});
