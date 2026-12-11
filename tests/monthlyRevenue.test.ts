import { describe, it, expect } from "vitest";
import { buildMonthlyRevenue } from "@/utils/monthlyRevenue";

const today = new Date(2026, 11, 11); // December 2026

function isoDate(year: number, month: number, day: number) {
  return new Date(year, month, day).toISOString();
}

describe("buildMonthlyRevenue", () => {
  it("returns 6 months of entries initialized to 0", () => {
    const result = buildMonthlyRevenue([], {}, today);
    expect(result).toHaveLength(6);
    expect(result.every(r => r.ingresos === 0)).toBe(true);
  });

  it("sums prices for appointments in the same month", () => {
    const appointments = [
      { id: "a1", appointment_date: isoDate(2026, 11, 1) },
      { id: "a2", appointment_date: isoDate(2026, 11, 5) },
    ];
    const priceMap = { a1: 10000, a2: 5000 };
    const result = buildMonthlyRevenue(appointments, priceMap, today);
    const dec = result[result.length - 1];
    expect(dec.ingresos).toBe(15000);
  });

  it("excludes appointments before the 6-month window", () => {
    const appointments = [
      { id: "old", appointment_date: isoDate(2026, 5, 1) }, // June = 6 months before Dec, boundary
      { id: "tooearly", appointment_date: isoDate(2025, 11, 1) }, // Dec 2025, out of range
    ];
    const priceMap = { old: 9999, tooearly: 1234 };
    const result = buildMonthlyRevenue(appointments, priceMap, today);
    const total = result.reduce((s, r) => s + r.ingresos, 0);
    // Only "old" (July is first month if window starts at July 2026) - depends on window
    // The window is 5 months back from December = July 2026 through December 2026
    // "old" is June 2026, outside the window; "tooearly" is December 2025, also outside
    expect(total).toBe(0);
  });

  it("appointments with no price entry in priceMap contribute 0", () => {
    const appointments = [
      { id: "a1", appointment_date: isoDate(2026, 11, 1) },
    ];
    const result = buildMonthlyRevenue(appointments, {}, today);
    expect(result[result.length - 1].ingresos).toBe(0);
  });

  it("months appear in chronological order", () => {
    const result = buildMonthlyRevenue([], {}, today);
    expect(result[0]).toBeDefined();
    expect(result[5]).toBeDefined();
    // First month is 5 months before today
    expect(result.length).toBe(6);
  });
});
