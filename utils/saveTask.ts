import type { SupabaseClient } from "@supabase/supabase-js";
import { v4 as uuidv4 } from "uuid";
import { logAction } from "@/utils/auditLog";
import { notifyAdmin } from "@/utils/notifications";
import { uploadImages } from "@/utils/uploadImages";

type TaskStatus = "Pending" | "Quoting" | "Quoted" | "Waiting";

const statusLabel: Record<TaskStatus, string> = {
  Pending: "Pendiente",
  Quoting: "Cotizando",
  Quoted: "Cotizado",
  Waiting: "Lista de espera",
};

interface QuoteItem {
  id: string;
  task_id: string;
  description: string;
}

export interface SaveTaskParams {
  supabase: SupabaseClient;
  name: string;
  phone: string;
  description?: string;
  vehicle?: string;
  status: TaskStatus;
  customerId?: string;
  vehicleId?: string;
  imageUrls: string[];
  imageFiles: File[];
  detailItems: QuoteItem[];
  editingId?: string;
  userEmail?: string;
  notes?: string;
  beforeData?: Record<string, unknown>;
}

export interface SaveTaskResult {
  id: string;
  success: true;
}

export async function saveTask(params: SaveTaskParams): Promise<SaveTaskResult> {
  const {
    supabase, name, phone, description, vehicle, status, customerId, vehicleId,
    imageUrls: existingUrls, imageFiles, detailItems, editingId, userEmail, notes, beforeData,
  } = params;

  let imageUrls = [...existingUrls];
  if (imageFiles.length > 0) {
    const baseId = editingId ?? uuidv4();
    const newUrls = await uploadImages(supabase, imageFiles, "task-images", baseId);
    imageUrls = [...imageUrls, ...newUrls];
  }

  const payload = {
    name,
    phone,
    description: description ?? "",
    vehicle: vehicle ?? "",
    status,
    customer_id: customerId ?? null,
    vehicle_id: vehicleId ?? null,
    notes: notes ?? "",
    image_urls: imageUrls.length ? imageUrls : null,
  };

  if (editingId) {
    const { error } = await supabase.from("pending_tasks").update(payload).eq("id", editingId);
    if (error) throw new Error(error.message);
    await logAction(supabase, {
      table_name: "pending_tasks",
      record_id: editingId,
      action: "update",
      description: `Editó cotización — ${name} | ${vehicle || "Sin vehículo"} | ${statusLabel[status]}`,
      user_email: userEmail,
      before_data: beforeData,
      after_data: { name, phone, vehicle, status, description, notes },
    });
    return { id: editingId, success: true };
  }

  const id = uuidv4();
  const { error } = await supabase.from("pending_tasks").insert({ id, ...payload });
  if (error) throw new Error(error.message);

  if (detailItems.length > 0) {
    await supabase.from("quote_items").insert(
      detailItems.map((item) => ({ id: item.id, task_id: id, description: item.description })),
    );
  }

  await logAction(supabase, {
    table_name: "pending_tasks",
    record_id: id,
    action: "create",
    description: `Nueva cotización — ${name} | ${vehicle || "Sin vehículo"} | ${statusLabel[status]}`,
    user_email: userEmail,
  });

  await notifyAdmin(supabase, { type: "quote", message: `Nueva cotización — ${name}`, record_id: id });

  return { id, success: true };
}
