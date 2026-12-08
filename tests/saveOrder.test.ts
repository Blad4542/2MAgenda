import { describe, it, expect, vi, beforeEach } from "vitest";
import { createSupabaseMock } from "@/tests/__mocks__/supabase";
import { saveOrder } from "@/utils/saveOrder";

const baseParams = {
  name: "Juan",
  phone: "88001234",
  productDescription: "Cambio de aceite",
  totalAmount: 50000,
  initialPayment: 10000,
  status: "Por pedir" as const,
  customerId: "cust-1",
  vehicleId: "veh-1",
  vehicleText: "Toyota Corolla 2020",
  imageUrls: [],
  imageFiles: [],
  detailItems: [{ id: "item-1", order_id: "", description: "Aceite 5W30", price: 50000 }],
  editingId: undefined as string | undefined,
  userEmail: "admin@test.com",
};

describe("saveOrder", () => {
  it("new order → calls supabase.from('orders').insert once, returns success", async () => {
    const supabase = createSupabaseMock();
    const insertMock = vi.fn().mockResolvedValue({ error: null });
    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      if (table === "orders") return { insert: insertMock };
      if (table === "order_items") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      if (table === "audit_log") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      return { insert: vi.fn().mockResolvedValue({ error: null }), select: vi.fn().mockReturnThis(), single: vi.fn().mockResolvedValue({ data: null, error: null }) };
    });

    const result = await saveOrder({ ...baseParams, supabase });
    expect(result.success).toBe(true);
    expect(result.id).toBeTruthy();
    expect(insertMock).toHaveBeenCalledOnce();
  });

  it("with editingId → calls update not insert", async () => {
    const supabase = createSupabaseMock();
    const updateMock = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) });
    const selectMock = vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single: vi.fn().mockResolvedValue({ data: {}, error: null }) }) });
    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      if (table === "orders") return { update: updateMock, select: selectMock };
      if (table === "audit_logs") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      if (table === "admin_notifications") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });

    await saveOrder({ ...baseParams, editingId: "existing-id", supabase });
    expect(updateMock).toHaveBeenCalledOnce();
  });

  it("vehicle_id: null (sin vehículo) → saves with vehicle_id null not undefined", async () => {
    const supabase = createSupabaseMock();
    const insertMock = vi.fn().mockResolvedValue({ error: null });
    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      if (table === "orders") return { insert: insertMock };
      if (table === "order_items") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      if (table === "audit_log") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });

    await saveOrder({ ...baseParams, vehicleId: undefined, supabase });
    const insertedRecord = insertMock.mock.calls[0][0];
    expect(insertedRecord).toHaveProperty("vehicle_id", null);
    expect(insertedRecord.vehicle_id).not.toBeUndefined();
  });

  it("Supabase error on insert → throws with error message", async () => {
    const supabase = createSupabaseMock();
    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      if (table === "orders") return { insert: vi.fn().mockResolvedValue({ error: { message: "DB error" } }) };
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });

    await expect(saveOrder({ ...baseParams, supabase })).rejects.toThrow("DB error");
  });

  it("calls logAction on successful create", async () => {
    const supabase = createSupabaseMock();
    const auditInsert = vi.fn().mockResolvedValue({ error: null });
    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      if (table === "orders") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      if (table === "order_items") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      if (table === "audit_log") return { insert: auditInsert };
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });

    await saveOrder({ ...baseParams, supabase });
    expect(auditInsert).toHaveBeenCalledOnce();
  });

  it("calls notifyAdmin on create but not on update", async () => {
    const supabase = createSupabaseMock();
    const notifyInsert = vi.fn().mockResolvedValue({ error: null });
    const updateMock = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) });
    const selectMock = vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single: vi.fn().mockResolvedValue({ data: {}, error: null }) }) });

    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      if (table === "orders") return { insert: vi.fn().mockResolvedValue({ error: null }), update: updateMock, select: selectMock };
      if (table === "order_items") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      if (table === "audit_log") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });
    // notifyAdmin uses supabase.rpc
    const rpcMock = supabase.rpc as ReturnType<typeof vi.fn>;
    rpcMock.mockImplementation(notifyInsert);

    await saveOrder({ ...baseParams, supabase });
    const createCallCount = notifyInsert.mock.calls.length;
    expect(createCallCount).toBe(1);

    notifyInsert.mockClear();
    await saveOrder({ ...baseParams, editingId: "existing-id", supabase });
    expect(notifyInsert).not.toHaveBeenCalled();
  });
});
