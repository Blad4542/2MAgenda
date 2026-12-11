import { describe, it, expect } from "vitest";
import { getStockStatusLabel } from "@/utils/inventoryLabel";

describe("getStockStatusLabel", () => {
  it("returns 'Todo en stock' when list is empty", () => {
    expect(getStockStatusLabel([])).toBe("Todo en stock");
  });

  it("returns 'Referencias agotadas' when all items have quantity 0", () => {
    expect(getStockStatusLabel([{ quantity: 0 }, { quantity: 0 }])).toBe("Referencias agotadas");
  });

  it("returns 'Stock bajo' when all items have quantity above 0", () => {
    expect(getStockStatusLabel([{ quantity: 1 }, { quantity: 2 }])).toBe("Stock bajo");
  });

  it("returns 'Agotadas o con stock bajo' when both states are present", () => {
    expect(getStockStatusLabel([{ quantity: 0 }, { quantity: 1 }])).toBe("Agotadas o con stock bajo");
  });

  it("handles null quantity as zero", () => {
    expect(getStockStatusLabel([{ quantity: null }])).toBe("Referencias agotadas");
  });
});
