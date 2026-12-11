import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useSaveTask } from "@/hooks/useSaveTask";
import { createSupabaseMock } from "@/tests/__mocks__/supabase";

const baseParams = {
  name: "Maria",
  phone: "88001234",
  description: "Revisión de frenos",
  vehicle: "Honda Civic 2019",
  status: "Pending" as const,
  customerId: "cust-1",
  vehicleId: "veh-1",
  imageUrls: [],
  imageFiles: [],
  detailItems: [{ id: "qi-1", task_id: "", description: "Revisar pastillas" }],
  editingId: undefined as string | undefined,
  userEmail: "admin@test.com",
};

describe("useSaveTask", () => {
  it("concurrent double-call → only one insert is made", async () => {
    const supabase = createSupabaseMock();
    const insertMock = vi.fn().mockResolvedValue({ error: null });
    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      if (table === "pending_tasks") return { insert: insertMock };
      if (table === "quote_items") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      if (table === "audit_log") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });

    const { result } = renderHook(() => useSaveTask(supabase));

    await act(async () => {
      const [r1, r2] = await Promise.all([
        result.current.save(baseParams),
        result.current.save(baseParams),
      ]);
      expect([r1, r2].filter(Boolean)).toHaveLength(1);
    });

    expect(insertMock).toHaveBeenCalledOnce();
  });

  it("sequential calls (after first resolves) → both inserts succeed", async () => {
    const supabase = createSupabaseMock();
    const insertMock = vi.fn().mockResolvedValue({ error: null });
    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      if (table === "pending_tasks") return { insert: insertMock };
      if (table === "quote_items") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      if (table === "audit_log") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });

    const { result } = renderHook(() => useSaveTask(supabase));

    await act(async () => { await result.current.save(baseParams); });
    await act(async () => { await result.current.save(baseParams); });

    expect(insertMock).toHaveBeenCalledTimes(2);
  });
});
