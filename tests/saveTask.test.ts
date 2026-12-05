import { describe, it, expect, vi } from "vitest";
import { createSupabaseMock } from "@/tests/__mocks__/supabase";
import { saveTask } from "@/utils/saveTask";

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

function makeTaskMock(supabase: ReturnType<typeof createSupabaseMock>, {
  insertError = null,
  updateError = null,
}: { insertError?: null | { message: string }; updateError?: null | { message: string } } = {}) {
  (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
    if (table === "pending_tasks") {
      const builder: Record<string, ReturnType<typeof vi.fn>> = {
        insert: vi.fn().mockResolvedValue({ error: insertError }),
        update: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: updateError }) }),
        select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single: vi.fn().mockResolvedValue({ data: {}, error: null }) }) }),
      };
      return builder;
    }
    if (table === "quote_items") return { insert: vi.fn().mockResolvedValue({ error: null }), upsert: vi.fn().mockResolvedValue({ error: null }) };
    if (table === "audit_log") return { insert: vi.fn().mockResolvedValue({ error: null }) };
    return { insert: vi.fn().mockResolvedValue({ error: null }) };
  });
}

describe("saveTask", () => {
  it("new task → calls pending_tasks.insert once, returns success", async () => {
    const supabase = createSupabaseMock();
    const insertMock = vi.fn().mockResolvedValue({ error: null });
    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      if (table === "pending_tasks") return { insert: insertMock };
      if (table === "quote_items") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      if (table === "audit_log") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });

    const result = await saveTask({ ...baseParams, supabase });
    expect(result.success).toBe(true);
    expect(result.id).toBeTruthy();
    expect(insertMock).toHaveBeenCalledOnce();
  });

  it("with editingId → calls update not insert", async () => {
    const supabase = createSupabaseMock();
    const updateMock = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) });
    const selectMock = vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single: vi.fn().mockResolvedValue({ data: {}, error: null }) }) });
    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      if (table === "pending_tasks") return { update: updateMock, select: selectMock };
      if (table === "audit_log") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });

    await saveTask({ ...baseParams, editingId: "existing-id", supabase });
    expect(updateMock).toHaveBeenCalledOnce();
  });

  it("vehicle_id: null (sin vehículo) → saves with vehicle_id null", async () => {
    const supabase = createSupabaseMock();
    const insertMock = vi.fn().mockResolvedValue({ error: null });
    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      if (table === "pending_tasks") return { insert: insertMock };
      if (table === "quote_items") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      if (table === "audit_log") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });

    await saveTask({ ...baseParams, vehicleId: undefined, supabase });
    const insertedRecord = insertMock.mock.calls[0][0];
    expect(insertedRecord).toHaveProperty("vehicle_id", null);
  });

  it("with quote items → calls quote_items insert after task insert", async () => {
    const supabase = createSupabaseMock();
    const quoteInsert = vi.fn().mockResolvedValue({ error: null });
    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      if (table === "pending_tasks") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      if (table === "quote_items") return { insert: quoteInsert };
      if (table === "audit_log") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });

    await saveTask({ ...baseParams, supabase });
    expect(quoteInsert).toHaveBeenCalledOnce();
  });

  it("Supabase error → throws with error message", async () => {
    const supabase = createSupabaseMock();
    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      if (table === "pending_tasks") return { insert: vi.fn().mockResolvedValue({ error: { message: "Task DB error" } }) };
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });

    await expect(saveTask({ ...baseParams, supabase })).rejects.toThrow("Task DB error");
  });

  it("calls logAction on every successful mutation", async () => {
    const supabase = createSupabaseMock();
    const auditInsert = vi.fn().mockResolvedValue({ error: null });
    const updateMock = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) });
    const selectMock = vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single: vi.fn().mockResolvedValue({ data: {}, error: null }) }) });

    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      if (table === "pending_tasks") return { insert: vi.fn().mockResolvedValue({ error: null }), update: updateMock, select: selectMock };
      if (table === "quote_items") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      if (table === "audit_log") return { insert: auditInsert };
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });

    await saveTask({ ...baseParams, supabase });
    expect(auditInsert).toHaveBeenCalledOnce();

    auditInsert.mockClear();
    await saveTask({ ...baseParams, editingId: "existing-id", supabase });
    expect(auditInsert).toHaveBeenCalledOnce();
  });

  it("calls notifyAdmin on create but not on update", async () => {
    const supabase = createSupabaseMock();
    const notifyMock = vi.fn().mockResolvedValue({ data: null, error: null });
    (supabase.rpc as ReturnType<typeof vi.fn>).mockImplementation(notifyMock);
    const updateMock = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) });
    const selectMock = vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single: vi.fn().mockResolvedValue({ data: {}, error: null }) }) });

    (supabase.from as ReturnType<typeof vi.fn>).mockImplementation((table: string) => {
      if (table === "pending_tasks") return { insert: vi.fn().mockResolvedValue({ error: null }), update: updateMock, select: selectMock };
      if (table === "quote_items") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      if (table === "audit_log") return { insert: vi.fn().mockResolvedValue({ error: null }) };
      return { insert: vi.fn().mockResolvedValue({ error: null }) };
    });

    await saveTask({ ...baseParams, supabase });
    expect(notifyMock).toHaveBeenCalledOnce();

    notifyMock.mockClear();
    await saveTask({ ...baseParams, editingId: "existing-id", supabase });
    expect(notifyMock).not.toHaveBeenCalled();
  });
});
