import { describe, it, expect, vi, afterEach } from "vitest";
import { timeAgo } from "@/utils/timeAgo";

afterEach(() => { vi.useRealTimers(); });

// Fixed reference: 2026-12-11 12:00:00 UTC
const NOW = new Date("2026-12-11T12:00:00Z");

function at(iso: string): string { return iso; }

describe("timeAgo", () => {
  it("under 1 min → hace un momento", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(timeAgo("2026-12-11T11:59:30Z")).toBe("hace un momento");
  });

  it("5 min ago → hace 5 min", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(timeAgo("2026-12-11T11:55:00Z")).toBe("hace 5 min");
  });

  it("59 min ago → hace 59 min", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(timeAgo("2026-12-11T11:01:00Z")).toBe("hace 59 min");
  });

  it("2 hours ago same day → hace 2 h", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(timeAgo("2026-12-11T10:00:00Z")).toBe("hace 2 h");
  });

  it("yesterday calendar day (< 24h diff) → ayer", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    // 2026-12-10T15:00:00Z is 21 hours ago — but yesterday by calendar
    expect(timeAgo("2026-12-10T15:00:00Z")).toBe("ayer");
  });

  it("yesterday calendar day (early morning) → ayer", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(timeAgo("2026-12-10T01:00:00Z")).toBe("ayer");
  });

  it("two days ago → short date without year", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(timeAgo("2026-12-09T12:00:00Z")).toBe("9 dic");
  });

  it("30 days ago same year → short date without year", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(timeAgo("2026-11-11T10:00:00Z")).toBe("11 nov");
  });

  it("different year → short date with year", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(timeAgo("2025-11-15T10:00:00Z")).toBe("15 nov 2025");
  });

  it("48h ago is NOT ayer (is 2 days ago)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(timeAgo("2026-12-09T12:00:00Z")).toBe("9 dic");
  });
});
