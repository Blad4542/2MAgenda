import type { SupabaseClient } from "@supabase/supabase-js";
import { v4 as uuidv4 } from "uuid";
import { logAction } from "@/utils/auditLog";
import { notifyAdmin } from "@/utils/notifications";
import { uploadImages } from "@/utils/uploadImages";

interface OrderItem {
  id: string;
  order_id: string;
  description: string;
  price?: number | null;
}

export interface SaveOrderParams {
  supabase: SupabaseClient;
  name: string;
  phone: string;
  productDescription?: string | null;
  totalAmount: number;
  initialPayment: number;
  status: string;
  customerId?: string;
  vehicleId?: string;
  vehicleText?: string;
  imageUrls: string[];
  imageFiles: File[];
  detailItems: OrderItem[];
  editingId?: string;
  userEmail?: string;
  beforeData?: Record<string, unknown>;
}

export interface SaveOrderResult {
  id: string;
  success: true;
}

export async function saveOrder(params: SaveOrderParams): Promise<SaveOrderResult> {
  const {
    supabase, name, phone, productDescription, totalAmount, initialPayment,
    status, customerId, vehicleId, vehicleText, imageUrls: existingUrls,
    imageFiles, detailItems, editingId, userEmail, beforeData,
  } = params;

  let imageUrls = [...existingUrls];
  if (imageFiles.length > 0) {
    const baseId = editingId ?? uuidv4();
    const newUrls = await uploadImages(supabase, imageFiles, "order-images", `orders/${baseId}`);
    imageUrls = [...imageUrls, ...newUrls];
  }

  const payload = {
    customer_name: name,
    phone,
    product_description: productDescription?.trim() || null,
    total_amount: Number(totalAmount) || 0,
    initial_payment: Number(initialPayment) || 0,
    status,
    customer_id: customerId ?? null,
    vehicle: vehicleText || null,
    vehicle_id: vehicleId ?? null,
    image_urls: imageUrls.length ? imageUrls : null,
  };

  if (editingId) {
    const { error } = await supabase.from("orders").update(payload).eq("id", editingId);
    if (error) throw new Error(error.message);
    await logAction(supabase, {
      table_name: "orders",
      record_id: editingId,
      action: "update",
      description: `Editó pedido — ${name} | ${payload.vehicle || "Sin vehículo"} | ${status} | ₡${Number(totalAmount).toLocaleString("es-CR")}`,
      user_email: userEmail,
      before_data: beforeData,
      after_data: { customer_name: name, phone, vehicle: payload.vehicle, status, total_amount: payload.total_amount, initial_payment: payload.initial_payment, product_description: payload.product_description },
    });
    return { id: editingId, success: true };
  }

  const id = uuidv4();
  const { error } = await supabase.from("orders").insert({ id, order_date: new Date().toISOString().split("T")[0], ...payload });
  if (error) throw new Error(error.message);

  if (detailItems.length > 0) {
    await supabase.from("order_items").insert(
      detailItems.map((item) => ({ id: item.id, order_id: id, description: item.description, price: item.price ?? null })),
    );
  }

  await logAction(supabase, {
    table_name: "orders",
    record_id: id,
    action: "create",
    description: `Nuevo pedido — ${name} | ${payload.vehicle || "Sin vehículo"} | ${status} | ₡${Number(totalAmount).toLocaleString("es-CR")}`,
    user_email: userEmail,
  });

  await notifyAdmin(supabase, { type: "order", message: `Nuevo pedido — ${name}`, record_id: id });

  return { id, success: true };
}
