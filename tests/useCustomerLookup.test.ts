import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { createSupabaseMock } from "@/tests/__mocks__/supabase";
import { useCustomerLookup } from "@/hooks/useCustomerLookup";

function setupMocks(supabase: ReturnType<typeof createSupabaseMock>, {
  customer = null as { id: string; name: string } | null,
  vehicles = [] as Array<{ id: string; description: string; make?: string | null; model?: string | null; year?: number | null; plate?: string | null }>,
} = {}) {
  const from = supabase.from as ReturnType<typeof vi.fn>;

  from.mockImplementation((table: string) => {
    if (table === "customers") {
      return {
        select: vi.fn().mockReturnThis(),
        ilike: vi.fn().mockReturnThis(),
        limit: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: customer, error: null }),
      };
    }
    if (table === "vehicles") {
      return {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        order: vi.fn().mockResolvedValue({ data: vehicles, error: null }),
      };
    }
    return { select: vi.fn().mockReturnThis() };
  });
}

describe("useCustomerLookup", () => {
  it("lookup with found customer → customerVehicles populates, isNewVehicle false when vehicles exist", async () => {
    const supabase = createSupabaseMock();
    const vehicle = { id: "v1", description: "Toyota Corolla 2020", make: "Toyota", model: "Corolla", year: 2020, plate: null };
    setupMocks(supabase, { customer: { id: "c1", name: "Ana" }, vehicles: [vehicle] });

    const { result } = renderHook(() => useCustomerLookup(supabase));
    await act(async () => { await result.current.lookup("88001234"); });

    expect(result.current.customerVehicles).toHaveLength(1);
    expect(result.current.isNewVehicle).toBe(false);
  });

  it("lookup with no matching customer → customerVehicles [], isNewVehicle true", async () => {
    const supabase = createSupabaseMock();
    setupMocks(supabase, { customer: null });

    const { result } = renderHook(() => useCustomerLookup(supabase));
    await act(async () => { await result.current.lookup("88001234"); });

    expect(result.current.customerVehicles).toEqual([]);
    expect(result.current.isNewVehicle).toBe(true);
  });

  it("lookup with phone shorter than 6 digits → no Supabase call made", async () => {
    const supabase = createSupabaseMock();
    const { result } = renderHook(() => useCustomerLookup(supabase));
    await act(async () => { await result.current.lookup("123"); });

    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("lookup Supabase error → state clears gracefully, no unhandled rejection", async () => {
    const supabase = createSupabaseMock();
    const from = supabase.from as ReturnType<typeof vi.fn>;
    from.mockImplementation(() => ({
      select: vi.fn().mockReturnThis(),
      ilike: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockRejectedValue(new Error("network error")),
    }));

    const { result } = renderHook(() => useCustomerLookup(supabase));
    await act(async () => { await result.current.lookup("88001234"); });

    expect(result.current.customerVehicles).toEqual([]);
    expect(result.current.isNewVehicle).toBe(true);
  });

  it("reset() clears all state back to initial values", async () => {
    const supabase = createSupabaseMock();
    const vehicle = { id: "v1", description: "Toyota Corolla 2020", make: "Toyota", model: "Corolla", year: 2020, plate: null };
    setupMocks(supabase, { customer: { id: "c1", name: "Ana" }, vehicles: [vehicle] });

    const { result } = renderHook(() => useCustomerLookup(supabase));
    await act(async () => { await result.current.lookup("88001234"); });
    expect(result.current.customerVehicles).toHaveLength(1);

    act(() => { result.current.reset(); });
    expect(result.current.customerVehicles).toEqual([]);
    expect(result.current.isNewVehicle).toBe(true);
    expect(result.current.vehicleFields).toEqual({ make: "", model: "", year: "" });
  });

  it("full cascade: phone resolves to customer with 2 vehicles → vehicleFields matches first vehicle", async () => {
    const supabase = createSupabaseMock();
    const v1 = { id: "v1", description: "Honda Civic 2019", make: "Honda", model: "Civic", year: 2019, plate: null };
    const v2 = { id: "v2", description: "Ford Focus 2021", make: "Ford", model: "Focus", year: 2021, plate: null };
    setupMocks(supabase, { customer: { id: "c1", name: "Pedro" }, vehicles: [v1, v2] });

    const { result } = renderHook(() => useCustomerLookup(supabase));
    await act(async () => { await result.current.lookup("88001234"); });

    expect(result.current.vehicleFields.make).toBe("Honda");
    expect(result.current.vehicleFields.model).toBe("Civic");
    expect(result.current.vehicleFields.year).toBe("2019");
  });
});
