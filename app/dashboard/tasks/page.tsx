"use client";
import React, { memo, useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Edit, Trash2, ChevronLeft, ChevronRight, Search, X, Download, ListChecks, ArrowLeftRight } from "lucide-react";
import Modal from "@/components/Modal";
import ImageUploadZone from "@/components/ImageUploadZone";
import { createClient } from "@/utils/supabase/client";
import { v4 as uuidv4 } from "uuid";
import { exportCsv } from "@/utils/exportCsv";
import { logAction } from "@/utils/auditLog";
import { notifyAdmin } from "@/utils/notifications";
import { waUrl, WaIcon } from "@/utils/wa";
import { useRequireRole } from "@/hooks/useRequireRole";
import { inp, lbl } from "@/utils/styles";
import { lookupCustomer, getCustomerVehicles, findOrCreateCustomer, findOrCreateVehicle, buildVehicleDescription, vehicleLabel, type VehicleRecord } from "@/utils/customers";

interface Task {
  id: string;
  name: string;
  phone: string;
  description: string;
  status: "Pending" | "Quoting" | "Quoted" | "Waiting";
  vehicle?: string;
  customer_id?: string;
  vehicle_id?: string;
  notes?: string;
  image_urls?: string[];
  created_at?: string;
}

interface QuoteItem {
  id: string;
  task_id: string;
  description: string;
  completed?: boolean;
}

const PAGE_SIZE = 10;

const statusStyle: Record<Task["status"], string> = {
  Pending: "bg-amber-50 text-amber-700 border border-amber-200",
  Quoting: "bg-blue-50 text-blue-700 border border-blue-200",
  Quoted:  "bg-emerald-50 text-emerald-700 border border-emerald-200",
  Waiting: "bg-purple-50 text-purple-700 border border-purple-200",
};
const statusLabel: Record<Task["status"], string> = {
  Pending: "Pendiente",
  Quoting: "Cotizando",
  Quoted:  "Cotizado",
  Waiting: "Lista de espera",
};

interface TableProps {
  list: Task[];
  title: string;
  selected: Set<string>;
  itemCounts: Record<string, number>;
  taskDescriptions: Record<string, string[]>;
  onToggle: (id: string) => void;
  onToggleAll: (list: Task[], all: boolean) => void;
  onBulkDelete: (ids: string[]) => void;
  onEdit: (task: Task) => void;
  onDelete: (id: string) => void;
  onRowClick: (task: Task) => void;
  onConvertToOrder?: (task: Task) => void;
  isDropTarget?: boolean;
  onRowDragStart?: (task: Task) => void;
  onDrop?: () => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDragLeave?: () => void;
}

const Table = memo(function Table({ list, title, selected, itemCounts, taskDescriptions, onToggle, onToggleAll, onBulkDelete, onEdit, onDelete, onRowClick, isDropTarget, onRowDragStart, onDrop, onDragOver, onDragLeave, onConvertToOrder }: TableProps) {
  const [page, setPage] = React.useState(0);
  const totalPages = Math.ceil(list.length / PAGE_SIZE);
  const paginated = list.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  // Reset page when list changes (e.g. search)
  React.useEffect(() => { setPage(0); }, [list.length]);
  const sel = list.map(t => t.id).filter(id => selected.has(id));
  const all = list.length > 0 && sel.length === list.length;
  return (
    <div className="mb-8">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          <span className="bg-gray-100 text-gray-500 text-xs font-semibold px-2 py-0.5 rounded-full">{list.length}</span>
        </div>
        {sel.length > 0 && (
          <button onClick={() => onBulkDelete(sel)} className="flex items-center gap-1.5 text-sm font-medium px-3 py-1.5 rounded-xl bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 transition-colors">
            <Trash2 size={13} aria-hidden="true" /> Eliminar seleccionados ({sel.length})
          </button>
        )}
      </div>
      {list.length === 0 ? (
        <div
          onDrop={onDrop} onDragOver={onDragOver} onDragLeave={onDragLeave}
          className={`border-2 border-dashed rounded-2xl p-10 text-center text-sm transition-colors ${isDropTarget ? "border-[#07C3F8] bg-[#07C3F8]/5 text-[#07C3F8]" : "border-gray-200 bg-white text-gray-400"}`}
        >
          {isDropTarget ? "Suelta aquí" : "No hay tareas en esta sección"}
        </div>
      ) : (
        <div
          onDrop={onDrop} onDragOver={onDragOver} onDragLeave={onDragLeave}
          className={`bg-white rounded-2xl shadow-sm border transition-colors ${isDropTarget ? "border-[#07C3F8] ring-2 ring-[#07C3F8]/30" : "border-gray-200"}`}
        >
          {/* Mobile cards */}
          <ul className="md:hidden divide-y divide-gray-100">
            {paginated.map(task => (
              <li key={task.id} onClick={() => onRowClick(task)} className="p-4 cursor-pointer hover:bg-gray-50 active:bg-gray-100 transition-colors">
                {task.created_at && <p className="text-xs text-gray-400 mb-1">{new Date(task.created_at).toLocaleDateString("es-CR", { day: "2-digit", month: "2-digit", year: "numeric" })}</p>}
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <span className="text-sm font-semibold text-gray-900 leading-snug">{task.name}</span>
                  <span className={`shrink-0 inline-flex px-2 py-0.5 rounded-full text-xs font-semibold ${statusStyle[task.status]}`}>{statusLabel[task.status]}</span>
                </div>
                {task.vehicle && <p className="text-xs text-gray-500 mb-1">{task.vehicle}</p>}
                <div className="flex items-center justify-between mt-2">
                  <div className="flex items-center gap-2">
                    {task.phone && (
                      <a href={waUrl(task.phone)} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="flex items-center gap-1 text-xs text-gray-400 hover:text-green-600">
                        <WaIcon /> {task.phone}
                      </a>
                    )}
                    {(taskDescriptions[task.id] ?? []).length > 0 && (
                      <span className="flex items-center gap-0.5 text-[#07C3F8] text-xs font-semibold">
                        <ListChecks size={11} /> {(taskDescriptions[task.id] ?? []).length}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                    {onConvertToOrder && <button onClick={() => onConvertToOrder(task)} title="Pasar a pedido" className="p-1.5 rounded-lg text-gray-400 hover:text-amber-600 hover:bg-amber-50 transition-colors"><ArrowLeftRight size={14} /></button>}
                    <button onClick={() => onEdit(task)} className="p-1.5 rounded-lg text-gray-400 hover:text-[#07C3F8] hover:bg-[#07C3F8]/10 transition-colors"><Edit size={14} /></button>
                    <button onClick={() => onDelete(task.id)} className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors"><Trash2 size={14} /></button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
          <table className="w-full table-fixed">
            <colgroup>
              <col style={{width: "40px"}} />
              <col className="w-[9%]" />
              <col className="w-[15%]" />
              <col className="w-[11%]" />
              <col className="w-[13%]" />
              <col className="w-[18%]" />
              <col className="w-[14%]" />
              <col className="w-[11%]" />
              <col style={{width: "80px"}} />
            </colgroup>
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200">
                <th className="w-10 p-3 text-left">
                  <input
                    type="checkbox"
                    checked={all}
                    onChange={() => onToggleAll(list, all)}
                    aria-label="Seleccionar todos"
                    className="cursor-pointer accent-[#07C3F8] w-4 h-4"
                  />
                </th>
                {["Fecha", "Nombre", "Teléfono", "Vehículo", "Tareas", "Notas", "Estado", ""].map(h => (
                  <th key={h} className="p-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {paginated.map(task => (
                <tr
                  key={task.id}
                  draggable
                  onDragStart={() => onRowDragStart?.(task)}
                  onClick={() => onRowClick(task)}
                  className={`transition-colors cursor-pointer cursor-grab active:cursor-grabbing ${selected.has(task.id) ? "bg-[#07C3F8]/5" : "hover:bg-gray-50"}`}
                >
                  <td className="p-3" onClick={e => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selected.has(task.id)}
                      onChange={() => onToggle(task.id)}
                      aria-label={`Seleccionar ${task.name}`}
                      className="cursor-pointer accent-[#07C3F8] w-4 h-4"
                    />
                  </td>
                  <td className="p-3 text-sm text-gray-500 whitespace-nowrap">{task.created_at ? new Date(task.created_at).toLocaleDateString("es-CR", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—"}</td>
                  <td className="p-3 text-sm font-medium text-gray-900 truncate">{task.name}</td>
                  <td className="p-3 text-sm text-gray-500">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate">{task.phone}</span>
                      {task.phone && (
                        <a href={waUrl(task.phone)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp a ${task.name}`} className="shrink-0 opacity-60 hover:opacity-100 transition-opacity" onClick={e => e.stopPropagation()}>
                          <WaIcon />
                        </a>
                      )}
                    </div>
                  </td>
                  <td className="p-3 text-sm text-gray-500 truncate">{task.vehicle || "—"}</td>
                  <td className="p-3">
                    {(taskDescriptions[task.id] ?? []).length === 0 ? (
                      <span className="text-gray-300 text-xs">—</span>
                    ) : (
                      <div className="space-y-0.5">
                        {(taskDescriptions[task.id] ?? []).slice(0, 3).map((d, i) => (
                          <div key={i} className="flex items-start gap-1 text-xs text-gray-600">
                            <span className="text-gray-400 shrink-0">•</span>
                            <span className="truncate">{d}</span>
                          </div>
                        ))}
                        {(taskDescriptions[task.id] ?? []).length > 3 && (
                          <span className="text-xs text-[#07C3F8]">+{(taskDescriptions[task.id] ?? []).length - 3} más</span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="p-3 text-sm text-gray-500"><div className="line-clamp-3">{task.notes || "—"}</div></td>
                  <td className="p-3">
                    <span className={`inline-flex px-2 py-1 rounded-full text-xs font-semibold whitespace-nowrap ${statusStyle[task.status]}`}>
                      {statusLabel[task.status]}
                    </span>
                  </td>
                  <td className="p-3" onClick={e => e.stopPropagation()}>
                    <div className="flex items-center gap-1 justify-end">
                      {onConvertToOrder && (
                        <button onClick={() => onConvertToOrder(task)} title="Pasar a pedido" className="p-1.5 rounded-lg text-gray-400 hover:text-amber-600 hover:bg-amber-50 transition-colors">
                          <ArrowLeftRight size={14} aria-hidden="true" />
                        </button>
                      )}
                      <button
                        onClick={() => onEdit(task)}
                        aria-label={`Editar ${task.name}`}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-[#07C3F8] hover:bg-[#07C3F8]/10 transition-colors"
                      >
                        <Edit size={14} aria-hidden="true" />
                      </button>
                      <button
                        onClick={() => onDelete(task.id)}
                        aria-label={`Eliminar ${task.name}`}
                        className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
          {totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 bg-gray-50">
              <span className="text-xs text-gray-400">
                {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, list.length)} de {list.length}
              </span>
              <div className="flex gap-1">
                <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-200 disabled:opacity-30 transition-colors">
                  <ChevronLeft size={16} />
                </button>
                <button onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))} disabled={page >= totalPages - 1} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-200 disabled:opacity-30 transition-colors">
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
});

export default function TasksPage() {
  useRequireRole(["admin", "asistente"]);
  const supabase = useMemo(() => createClient(), []);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);
  const [form, setForm] = useState<Omit<Task, "id" | "created_at">>({ name: "", phone: "", description: "", status: "Pending", vehicle: "", customer_id: undefined, vehicle_id: undefined, notes: "", image_urls: [] });
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [formError, setFormError] = useState("");
  const [customerVehicles, setCustomerVehicles] = useState<VehicleRecord[]>([]);
  const [isNewVehicle, setIsNewVehicle] = useState(true);
  const [noVehicle, setNoVehicle] = useState(false);
  const [vehicleFields, setVehicleFields] = useState({ make: "", model: "", year: "" });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [userEmail, setUserEmail] = useState<string | undefined>(undefined);
  const [draggingTask, setDraggingTask] = useState<Task | null>(null);
  const [dropTarget, setDropTarget] = useState<"pending" | "quoted" | "waiting" | null>(null);
  const [itemCounts, setItemCounts] = useState<Record<string, number>>({});
  const [taskDescriptions, setTaskDescriptions] = useState<Record<string, string[]>>({});
  const [detailTask, setDetailTask] = useState<Task | null>(null);
  const [detailItems, setDetailItems] = useState<QuoteItem[]>([]);
  const [newItemText, setNewItemText] = useState("");
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [convertTarget, setConvertTarget] = useState<Task | null>(null);
  const [converting, setConverting] = useState(false);

  const fetchTasks = useCallback(async (s = "") => {
    let q = supabase
      .from("pending_tasks")
      .select("*");
    if (s.trim()) {
      const { data: itemMatches } = await supabase.from("quote_items").select("task_id").ilike("description", `%${s.trim()}%`);
      const extraIds = Array.from(new Set((itemMatches ?? []).map(i => i.task_id as string)));
      const base = `name.ilike.%${s.trim()}%,phone.ilike.%${s.trim()}%,description.ilike.%${s.trim()}%,vehicle.ilike.%${s.trim()}%`;
      q = extraIds.length > 0 ? q.or(`${base},id.in.(${extraIds.join(",")})`) : q.or(base);
    }
    const { data } = await q;
    if (data) {
      const customerIds = Array.from(new Set(data.filter(t => t.customer_id).map(t => t.customer_id as string)));
      let nameMap: Record<string, { name: string; phone: string }> = {};
      if (customerIds.length > 0) {
        const { data: custs } = await supabase.from("customers").select("id, name, phone").in("id", customerIds);
        if (custs) custs.forEach(c => { nameMap[c.id] = { name: c.name, phone: c.phone }; });
      }
      const mapped = data.map(t => {
        if (t.customer_id && nameMap[t.customer_id]) {
          const c = nameMap[t.customer_id];
          return { ...t, name: c.name || t.name, phone: c.phone || t.phone };
        }
        return t;
      }) as Task[];
      setTasks(mapped);

      const ids = mapped.map(t => t.id);
      if (ids.length > 0) {
        const { data: items } = await supabase.from("quote_items").select("task_id, description").in("task_id", ids);
        if (items) {
          const counts: Record<string, number> = {};
          const descs: Record<string, string[]> = {};
          for (const item of items) {
            counts[item.task_id] = (counts[item.task_id] ?? 0) + 1;
            if (!descs[item.task_id]) descs[item.task_id] = [];
            descs[item.task_id].push(item.description);
          }
          setItemCounts(counts);
          setTaskDescriptions(descs);
        }
      }
    }
    setIsLoading(false);
  }, [supabase]);

  const handleSearch = (value: string) => {
    setSearch(value);
    setSelected(new Set());
    fetchTasks(value);
  };

  useEffect(() => {
    fetchTasks();
    supabase.auth.getSession().then(({ data }) => { if (data.session) setUserEmail(data.session.user.email); });
    const channel = supabase
      .channel("tasks-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "pending_tasks" }, () => fetchTasks())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [fetchTasks, supabase]);

  const onPhoneBlur = async () => {
    const digits = form.phone.replace(/\D/g, "");
    if (digits.length < 6) return;
    const match = await lookupCustomer(supabase, form.phone);
    if (!match) { setCustomerVehicles([]); setIsNewVehicle(true); return; }
    const vehicles = await getCustomerVehicles(supabase, match.id);
    setCustomerVehicles(vehicles);
    setIsNewVehicle(vehicles.length === 0);
    const firstV = vehicles[0];
    if (firstV) setVehicleFields({ make: firstV.make ?? "", model: firstV.model ?? "", year: firstV.year ? String(firstV.year) : "" });
    setForm(f => ({
      ...f,
      name: f.name || match.name,
      customer_id: match.id,
      vehicle_id: firstV?.id ?? undefined,
      vehicle: firstV ? vehicleLabel(firstV) : f.vehicle,
    }));
  };

  const onVehicleSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (val === "__new__") {
      setIsNewVehicle(true);
      setVehicleFields({ make: "", model: "", year: "" });
      setForm(f => ({ ...f, vehicle: "", vehicle_id: undefined }));
    } else {
      const found = customerVehicles.find(v => v.id === val);
      if (found) {
        setIsNewVehicle(false);
        setVehicleFields({ make: found.make ?? "", model: found.model ?? "", year: found.year ? String(found.year) : "" });
        setForm(f => ({ ...f, vehicle: vehicleLabel(found), vehicle_id: found.id }));
      }
    }
  };

  const resetForm = () => {
    setForm({ name: "", phone: "", description: "", status: "Pending", vehicle: "", customer_id: undefined, vehicle_id: undefined, notes: "", image_urls: [] });
    setFormError("");
    setVehicleFields({ make: "", model: "", year: "" });
    setNoVehicle(false);
    setCustomerVehicles([]);
    setIsNewVehicle(true);
    setImageFiles([]);
    setDetailItems([]);
    setDetailTask(null);
    setNewItemText("");
  };

  const save = async () => {
    if (saving) return;
    if (!form.name.trim() || !form.phone.trim()) {
      setFormError("Nombre y teléfono son obligatorios.");
      return;
    }
    if (form.phone.replace(/\D/g, "").length < 8) {
      setFormError("El teléfono debe tener al menos 8 dígitos.");
      return;
    }
    if (detailItems.length === 0) {
      setFormError("Debes agregar al menos una tarea.");
      return;
    }
    setFormError("");
    setSaving(true);
    try {
      let customerId = form.customer_id;
      let vehicleId = noVehicle ? undefined : form.vehicle_id;
      let imageUrls = [...(form.image_urls ?? [])];
      try {
        if (form.phone.replace(/\D/g, "").length >= 6) {
          customerId = await findOrCreateCustomer(supabase, form.phone, form.name);
          if (customerId && form.name.trim()) await supabase.from("customers").update({ name: form.name.trim() }).eq("id", customerId);
          if (!noVehicle) {
            const vDesc = buildVehicleDescription(vehicleFields.make, vehicleFields.model, vehicleFields.year) || form.vehicle || "";
            if (vDesc.trim()) {
              if (!isNewVehicle && vehicleId) {
                await supabase.from("vehicles").update({ make: vehicleFields.make || null, model: vehicleFields.model || null, year: vehicleFields.year ? Number(vehicleFields.year) : null, description: vDesc }).eq("id", vehicleId);
              } else {
                vehicleId = await findOrCreateVehicle(supabase, customerId, { make: vehicleFields.make, model: vehicleFields.model, year: vehicleFields.year, description: vDesc });
              }
            }
          }
        }
      } catch { /* non-fatal */ }

      if (imageFiles.length > 0) {
        const baseId = editing?.id ?? uuidv4();
        const uploaded = await Promise.all(imageFiles.map(async (file) => {
          const ext = file.name.split(".").pop() ?? "jpg";
          const path = `${baseId}_${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`;
          const { data, error } = await supabase.storage.from("task-images").upload(path, file, { upsert: false });
          if (error) return null;
          return supabase.storage.from("task-images").getPublicUrl(data.path).data.publicUrl;
        }));
        const failed = uploaded.filter(u => u === null);
        if (failed.length) { setFormError(`Error al subir ${failed.length} imagen(es).`); setSaving(false); return; }
        imageUrls = [...imageUrls, ...(uploaded as string[])];
      }

      if (editing) {
        const { data: before } = await supabase.from("pending_tasks").select("*").eq("id", editing.id).single();
        await supabase.from("pending_tasks").update({ ...form, customer_id: customerId, vehicle_id: vehicleId ?? null, image_urls: imageUrls }).eq("id", editing.id);
        await logAction(supabase, {
          table_name: "pending_tasks", record_id: editing.id, action: "update",
          description: `Editó cotización — ${form.name} | ${form.vehicle || "Sin vehículo"} | ${statusLabel[form.status]}`,
          user_email: userEmail,
          before_data: before ?? undefined,
          after_data: { name: form.name, phone: form.phone, vehicle: form.vehicle, status: form.status, description: form.description, notes: form.notes },
        });
      } else {
        const id = uuidv4();
        await supabase.from("pending_tasks").insert({ id, ...form, customer_id: customerId, vehicle_id: vehicleId, image_urls: imageUrls });
        if (detailItems.length > 0) {
          await supabase.from("quote_items").insert(detailItems.map(item => ({ id: item.id, task_id: id, description: item.description })));
        }
        await logAction(supabase, {
          table_name: "pending_tasks", record_id: id, action: "create",
          description: `Nueva cotización — ${form.name} | ${form.vehicle || "Sin vehículo"} | ${statusLabel[form.status]}`,
          user_email: userEmail,
        });
        await notifyAdmin(supabase, { type: "quote", message: `Nueva cotización — ${form.name}`, record_id: id });
      }
      setIsOpen(false); resetForm(); setEditing(null); fetchTasks(search);
    } finally {
      setSaving(false);
    }
  };

  const convertToOrder = (task: Task) => setConvertTarget(task);

  const doConvertToOrder = async () => {
    if (!convertTarget || converting) return;
    setConverting(true);
    const task = convertTarget;
    try {
      const { data: items } = await supabase.from("quote_items").select("description").eq("task_id", task.id);
      const orderId = uuidv4();
      const { error: orderErr } = await supabase.from("orders").insert({
        id: orderId,
        order_date: new Date().toISOString().split("T")[0],
        customer_name: task.name,
        phone: task.phone ?? "",
        product_description: task.description ?? "",
        vehicle: task.vehicle ?? "",
        customer_id: task.customer_id ?? null,
        vehicle_id: task.vehicle_id ?? null,
        total_amount: 0,
        initial_payment: 0,
        status: "Por pedir",
      });
      if (orderErr) throw new Error(orderErr.message);
      if (items && items.length > 0) {
        const { error: itemsErr } = await supabase.from("order_items").insert(
          items.map(item => ({ id: uuidv4(), order_id: orderId, description: item.description, price: null, completed: false }))
        );
        if (itemsErr) throw new Error(itemsErr.message);
      }
      await supabase.from("pending_tasks").delete().eq("id", task.id);
      await logAction(supabase, {
        table_name: "pending_tasks", record_id: task.id, action: "delete",
        description: `Convertido a pedido — ${task.name} | ${task.vehicle || "Sin vehículo"}`,
        user_email: userEmail,
        before_data: { name: task.name, phone: task.phone, vehicle: task.vehicle, status: task.status, description: task.description },
      });
      setConvertTarget(null);
      fetchTasks(search);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Error al convertir. Intenta de nuevo.");
    } finally {
      setConverting(false);
    }
  };

  const del = async (id: string) => {
    const task = tasks.find(t => t.id === id);
    const { data: before } = await supabase.from("pending_tasks").select("*").eq("id", id).single();
    await supabase.from("pending_tasks").delete().eq("id", id);
    await logAction(supabase, { table_name: "pending_tasks", record_id: id, action: "delete", description: task ? `Eliminó cotización — ${task.name} | ${task.vehicle || "Sin vehículo"} | ${statusLabel[task.status]}` : undefined, user_email: userEmail, before_data: before ?? undefined });
    setSelected(p => { const n = new Set(p); n.delete(id); return n; }); fetchTasks(search);
  };
  const bulkDel = async (ids: string[]) => {
    await supabase.from("pending_tasks").delete().in("id", ids);
    await Promise.all(ids.map(id => {
      const t = tasks.find(x => x.id === id);
      return logAction(supabase, { table_name: "pending_tasks", record_id: id, action: "delete", description: t ? `Eliminó cotización — ${t.name} | ${t.vehicle || "Sin vehículo"} | ${statusLabel[t.status]}` : undefined, user_email: userEmail, before_data: t ? { name: t.name, phone: t.phone, vehicle: t.vehicle, status: t.status } : undefined });
    }));
    setSelected(p => { const n = new Set(p); ids.forEach(id => n.delete(id)); return n; }); fetchTasks(search);
  };
  const handleDrop = async (target: "pending" | "quoted" | "waiting") => {
    setDropTarget(null);
    if (!draggingTask) return;
    const statusMap: Record<typeof target, Task["status"]> = { pending: "Pending", quoted: "Quoted", waiting: "Waiting" };
    const newStatus = statusMap[target];
    if (draggingTask.status === newStatus) { setDraggingTask(null); return; }
    setTasks(prev => prev.map(t => t.id === draggingTask.id ? { ...t, status: newStatus } : t));
    await supabase.from("pending_tasks").update({ status: newStatus }).eq("id", draggingTask.id);
    await logAction(supabase, { table_name: "pending_tasks", record_id: draggingTask.id, action: "update", description: `Cambió estado — ${draggingTask.name} | ${statusLabel[draggingTask.status]} → ${statusLabel[newStatus]}`, user_email: userEmail, before_data: { name: draggingTask.name, vehicle: draggingTask.vehicle, status: draggingTask.status }, after_data: { name: draggingTask.name, vehicle: draggingTask.vehicle, status: newStatus } });
    setDraggingTask(null);
  };

  const openDetail = async (task: Task) => {
    setDetailTask(task);
    setNewItemText("");
    const { data } = await supabase.from("quote_items").select("id, task_id, description, completed").eq("task_id", task.id).order("created_at", { ascending: true });
    setDetailItems((data ?? []) as QuoteItem[]);
    setIsDetailOpen(true);
  };

  const addItem = async () => {
    if (!newItemText.trim()) return;
    const id = uuidv4();
    const desc = newItemText.trim();
    if (detailTask) {
      // editing existing — save to DB immediately
      await supabase.from("quote_items").insert({ id, task_id: detailTask.id, description: desc });
      setItemCounts(prev => ({ ...prev, [detailTask.id]: (prev[detailTask.id] ?? 0) + 1 }));
      setTaskDescriptions(prev => ({ ...prev, [detailTask.id]: [...(prev[detailTask.id] ?? []), desc] }));
    }
    // creating new — store locally; save() will persist after insert
    setDetailItems(prev => [...prev, { id, task_id: detailTask?.id ?? "", description: desc }]);
    setNewItemText("");
  };

  const toggleItem = async (itemId: string) => {
    const item = detailItems.find(i => i.id === itemId);
    if (!item) return;
    const next = !item.completed;
    setDetailItems(prev => prev.map(i => i.id === itemId ? { ...i, completed: next } : i));
    if (detailTask) await supabase.from("quote_items").update({ completed: next }).eq("id", itemId);
  };

  const removeItem = async (itemId: string) => {
    if (detailTask) {
      const removed = detailItems.find(i => i.id === itemId);
      await supabase.from("quote_items").delete().eq("id", itemId);
      setItemCounts(prev => ({ ...prev, [detailTask.id]: Math.max(0, (prev[detailTask.id] ?? 1) - 1) }));
      if (removed) {
        setTaskDescriptions(prev => {
          const arr = [...(prev[detailTask.id] ?? [])];
          const idx = arr.indexOf(removed.description);
          if (idx > -1) arr.splice(idx, 1);
          return { ...prev, [detailTask.id]: arr };
        });
      }
    }
    setDetailItems(prev => prev.filter(i => i.id !== itemId));
  };

  const toggle = (id: string) => setSelected(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = (list: Task[], all: boolean) => setSelected(p => {
    const n = new Set(p); all ? list.forEach(t => n.delete(t.id)) : list.forEach(t => n.add(t.id)); return n;
  });

  const makeEditHandler = () => async (task: Task) => {
    setEditing(task);
    setForm({ name: task.name, phone: task.phone, description: task.description, status: task.status, vehicle: task.vehicle ?? "", customer_id: task.customer_id, vehicle_id: task.vehicle_id, notes: task.notes ?? "", image_urls: task.image_urls ?? [] });
    setImageFiles([]);
    // Parse vehicle description into structured fields (best-effort)
    const vDesc = task.vehicle ?? "";
    const parts = vDesc.trim().split(/\s+/);
    const last = parts[parts.length - 1];
    const isYear = /^\d{4}$/.test(last) && Number(last) >= 1900 && Number(last) <= 2100;
    if (isYear && parts.length >= 3) setVehicleFields({ make: parts[0], model: parts.slice(1, -1).join(" "), year: last });
    else if (parts.length >= 2) setVehicleFields({ make: parts[0], model: parts.slice(1).join(" "), year: "" });
    else setVehicleFields({ make: vDesc, model: "", year: "" });
    if (task.customer_id) {
      const vehicles = await getCustomerVehicles(supabase, task.customer_id);
      setCustomerVehicles(vehicles);
      setIsNewVehicle(!task.vehicle_id);
      if (task.vehicle_id) {
        const veh = vehicles.find(v => v.id === task.vehicle_id);
        if (veh?.make) setVehicleFields({ make: veh.make ?? "", model: veh.model ?? "", year: veh.year ? String(veh.year) : "" });
      }
      if (!task.name.trim() || !task.phone.trim()) {
        const { data: cust } = await supabase.from("customers").select("name, phone").eq("id", task.customer_id).single();
        if (cust) setForm(prev => ({ ...prev, name: cust.name || prev.name, phone: cust.phone || prev.phone }));
      }
    } else { setCustomerVehicles([]); setIsNewVehicle(true); }
    setNoVehicle(!task.vehicle && !task.vehicle_id);
    // Load quote items for edit modal
    setDetailTask(task);
    setNewItemText("");
    const { data: items } = await supabase.from("quote_items").select("id, task_id, description, completed").eq("task_id", task.id).order("created_at", { ascending: true });
    setDetailItems((items ?? []) as QuoteItem[]);
    setFormError("");
    setIsOpen(true);
  };

  if (isLoading) return (
    <div className="p-6 animate-pulse">
      <div className="flex justify-between items-center mb-8">
        <div><div className="h-7 w-52 bg-gray-200 rounded-lg mb-2" /><div className="h-4 w-48 bg-gray-100 rounded-lg" /></div>
        <div className="h-10 w-36 bg-gray-200 rounded-xl" />
      </div>
      {[4, 2].map((rows, t) => (
        <div key={t} className="mb-8">
          <div className="flex items-center gap-2 mb-3"><div className="h-5 w-40 bg-gray-200 rounded" /><div className="h-5 w-6 bg-gray-100 rounded-full" /></div>
          <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
            <table className="min-w-full">
              <thead><tr className="bg-gray-50 border-b border-gray-200">
                {[...Array(6)].map((_, i) => <th key={i} className="p-3"><div className="h-3 w-16 bg-gray-200 rounded" /></th>)}
              </tr></thead>
              <tbody className="divide-y divide-gray-100">
                {[...Array(rows)].map((_, i) => (
                  <tr key={i}>
                    <td className="p-3"><div className="w-4 h-4 bg-gray-100 rounded" /></td>
                    <td className="p-3"><div className="h-4 w-32 bg-gray-200 rounded" /></td>
                    <td className="p-3"><div className="h-4 w-24 bg-gray-100 rounded" /></td>
                    <td className="p-3"><div className="h-4 w-48 bg-gray-100 rounded" /></td>
                    <td className="p-3"><div className="h-6 w-20 bg-gray-100 rounded-full" /></td>
                    <td className="p-3"><div className="h-4 w-12 bg-gray-100 rounded" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );

  const editTask = makeEditHandler();
  const sharedTableProps = {
    selected, itemCounts, taskDescriptions, onToggle: toggle, onToggleAll: toggleAll, onBulkDelete: bulkDel,
    onRowClick: editTask, onRowDragStart: setDraggingTask,
  };

  return (
    <div className="p-6">
      <div className="flex justify-between items-center mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Cotizaciones</h1>
          <p className="text-sm text-gray-500 mt-0.5">Gestiona las cotizaciones y su estado</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => exportCsv(tasks.map(t => ({ Nombre: t.name, Teléfono: t.phone, Vehículo: t.vehicle ?? "", Fecha: t.created_at ? new Date(t.created_at).toLocaleDateString("es-CR") : "", Notas: t.notes ?? "", Estado: t.status })), "cotizaciones.csv")}
            className="flex items-center gap-2 bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 font-semibold px-4 py-2.5 rounded-xl transition-colors"
          >
            <Download size={16} aria-hidden="true" /> Exportar
          </button>
          <button
            onClick={() => { setEditing(null); resetForm(); setIsOpen(true); }}
            className="flex items-center gap-2 bg-[#07C3F8] hover:bg-[#06aad9] text-white font-semibold px-4 py-2.5 rounded-xl shadow-sm transition-colors"
          >
            <Plus size={16} aria-hidden="true" /> Nueva cotización
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="relative mb-6 max-w-sm">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" aria-hidden="true" />
        <input
          type="search"
          placeholder="Buscar por nombre, vehículo o descripción..."
          value={search}
          onChange={e => handleSearch(e.target.value)}
          className="w-full pl-8 pr-8 py-2.5 text-sm border border-gray-300 rounded-xl bg-white focus:outline-none focus:ring-2 focus:ring-[#07C3F8] focus:border-transparent transition-colors"
        />
        {search && (
          <button onClick={() => handleSearch("")} aria-label="Limpiar búsqueda" className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
            <X size={13} />
          </button>
        )}
      </div>

      <Table
        {...sharedTableProps}
        list={tasks.filter(t => t.status !== "Quoted" && t.status !== "Waiting").sort((a, b) => new Date(a.created_at ?? 0).getTime() - new Date(b.created_at ?? 0).getTime())}
        title="Pendientes / Cotizando"
        onEdit={editTask}
        onDelete={del}
        onConvertToOrder={convertToOrder}
        isDropTarget={dropTarget === "pending"}
        onDrop={() => handleDrop("pending")}
        onDragOver={e => { e.preventDefault(); setDropTarget("pending"); }}
        onDragLeave={() => setDropTarget(null)}
      />
      <Table
        {...sharedTableProps}
        list={tasks.filter(t => t.status === "Waiting")}
        title="Lista de espera"
        onEdit={editTask}
        onDelete={del}
        onConvertToOrder={convertToOrder}
        isDropTarget={dropTarget === "waiting"}
        onDrop={() => handleDrop("waiting")}
        onDragOver={e => { e.preventDefault(); setDropTarget("waiting"); }}
        onDragLeave={() => setDropTarget(null)}
      />
      <Table
        {...sharedTableProps}
        list={tasks.filter(t => t.status === "Quoted").sort((a, b) => new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime())}
        title="Cotizadas"
        onEdit={editTask}
        onDelete={del}
        onConvertToOrder={convertToOrder}
        isDropTarget={dropTarget === "quoted"}
        onDrop={() => handleDrop("quoted")}
        onDragOver={e => { e.preventDefault(); setDropTarget("quoted"); }}
        onDragLeave={() => setDropTarget(null)}
      />

      {/* Create / Edit modal */}
      {isOpen && (
        <Modal isOpen={isOpen} onClose={() => { setIsOpen(false); resetForm(); setEditing(null); }} title={editing ? "Editar cotización" : "Nueva cotización"}>
          <div className="space-y-4">
            <div>
              <label className={lbl}>Teléfono</label>
              <input className={inp} value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} onBlur={onPhoneBlur} />
            </div>
            <div><label className={lbl}>Nombre</label><input className={inp} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className={lbl}>Vehículo</label>
                <label className="flex items-center gap-1.5 text-xs text-gray-500 cursor-pointer select-none">
                  <input type="checkbox" checked={noVehicle} onChange={e => { setNoVehicle(e.target.checked); if (e.target.checked) { setForm(f => ({ ...f, vehicle: "", vehicle_id: undefined })); setVehicleFields({ make: "", model: "", year: "" }); } }} className="rounded" />
                  Sin vehículo
                </label>
              </div>
              {!noVehicle && (
                <>
                  {customerVehicles.length > 0 && (
                    <select className={inp} value={isNewVehicle ? "__new__" : (form.vehicle_id ?? "")} onChange={onVehicleSelect}>
                      {customerVehicles.map(v => <option key={v.id} value={v.id}>{vehicleLabel(v)}</option>)}
                      <option value="__new__">+ Nuevo vehículo</option>
                    </select>
                  )}
                  <div className={`grid grid-cols-3 gap-2 ${customerVehicles.length > 0 ? "mt-2" : ""}`}>
                    <input className={inp} placeholder="Marca" value={vehicleFields.make} onChange={e => { const u = { ...vehicleFields, make: e.target.value }; setVehicleFields(u); setForm(f => ({ ...f, vehicle: buildVehicleDescription(u.make, u.model, u.year) })); }} />
                    <input className={inp} placeholder="Modelo" value={vehicleFields.model} onChange={e => { const u = { ...vehicleFields, model: e.target.value }; setVehicleFields(u); setForm(f => ({ ...f, vehicle: buildVehicleDescription(u.make, u.model, u.year) })); }} />
                    <input className={inp} placeholder="Año" value={vehicleFields.year} onChange={e => { const u = { ...vehicleFields, year: e.target.value }; setVehicleFields(u); setForm(f => ({ ...f, vehicle: buildVehicleDescription(u.make, u.model, u.year) })); }} />
                  </div>
                </>
              )}
            </div>
            {/* Tareas */}
            <div className="border-t border-gray-100 pt-4">
              <h3 className="text-sm font-semibold text-gray-700 mb-3">Tareas</h3>
              {detailItems.length === 0 ? (
                <p className="text-sm text-gray-400 text-center py-3">Sin tareas aún</p>
              ) : (
                <ul className="space-y-1.5 mb-3">
                  {detailItems.map((item) => (
                    <li key={item.id} className="flex items-center gap-2 group">
                      <button
                        type="button"
                        onClick={() => toggleItem(item.id)}
                        className={`shrink-0 w-4 h-4 rounded border-2 flex items-center justify-center transition-colors ${item.completed ? "bg-emerald-500 border-emerald-500" : "border-gray-300 hover:border-emerald-400"}`}
                        aria-label={item.completed ? "Marcar pendiente" : "Marcar listo"}
                      >
                        {item.completed && <svg width="10" height="8" viewBox="0 0 10 8" fill="none"><path d="M1 4l3 3 5-6" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
                      </button>
                      <span className={`flex-1 text-sm transition-colors ${item.completed ? "line-through text-gray-400" : "text-gray-700"}`}>{item.description}</span>
                      <button onClick={() => removeItem(item.id)} aria-label="Eliminar tarea" className="opacity-0 group-hover:opacity-100 p-1 rounded text-gray-400 hover:text-red-500 transition-all">
                        <X size={13} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex gap-2">
                <input
                  className={`${inp} flex-1`}
                  placeholder="Nueva tarea..."
                  value={newItemText}
                  onChange={e => setNewItemText(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addItem(); } }}
                />
                <button onClick={addItem} disabled={!newItemText.trim()} className="px-3 py-2 rounded-xl bg-[#07C3F8] hover:bg-[#06aad9] text-white text-sm font-semibold disabled:opacity-40 transition-colors">
                  <Plus size={15} />
                </button>
              </div>
            </div>

            <div><label className={lbl}>Notas</label><textarea className={`${inp} resize-none`} rows={2} value={form.notes ?? ""} onChange={e => setForm({ ...form, notes: e.target.value })} /></div>
            <div>
              <label className={lbl}>Estado</label>
              <select className={inp} value={form.status} onChange={e => setForm({ ...form, status: e.target.value as Task["status"] })}>
                <option value="Pending">Pendiente</option>
                <option value="Quoting">Cotizando</option>
                <option value="Quoted">Cotizado</option>
                <option value="Waiting">Lista de espera</option>
              </select>
            </div>

            {/* Imágenes (opcional) */}
            <div>
              <label className={lbl}>Imágenes <span className="text-gray-400 font-normal">(opcional)</span></label>
              <ImageUploadZone
                urls={form.image_urls}
                pendingFiles={imageFiles}
                onAddFile={f => setImageFiles(prev => [...prev, f])}
                onRemoveUrl={url => setForm(f => ({ ...f, image_urls: (f.image_urls ?? []).filter(u => u !== url) }))}
                onRemovePending={i => setImageFiles(prev => prev.filter((_, idx) => idx !== i))}
                onClickUrl={url => setLightboxUrl(url)}
                listenGlobalPaste
              />
            </div>

            {formError && <p className="text-sm text-red-600">{formError}</p>}
            <div className="flex justify-end gap-2 pt-2">
              {editing && (
                <button onClick={() => { del(editing.id); setIsOpen(false); }} className="px-4 py-2 text-sm font-medium rounded-xl bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 transition-colors">
                  Eliminar
                </button>
              )}
              <button onClick={save} disabled={saving} className="px-5 py-2 text-sm font-semibold rounded-xl bg-[#07C3F8] hover:bg-[#06aad9] text-white transition-colors disabled:opacity-60 disabled:cursor-not-allowed">
                {saving ? "Guardando..." : "Guardar"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 backdrop-blur-sm"
          onClick={() => setLightboxUrl(null)}
        >
          <img
            src={lightboxUrl}
            alt="Imagen ampliada"
            className="max-h-[90vh] max-w-[90vw] rounded-xl shadow-2xl object-contain"
            onClick={e => e.stopPropagation()}
          />
        </div>
      )}

      {/* Convert to order confirm */}
      {convertTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6">
            <div className="flex items-center justify-center w-12 h-12 rounded-full bg-amber-100 mx-auto mb-4">
              <ArrowLeftRight size={22} className="text-amber-600" />
            </div>
            <h2 className="text-base font-semibold text-gray-900 text-center mb-1">¿Pasar a pedido?</h2>
            <p className="text-sm text-gray-500 text-center mb-6">
              La cotización de <span className="font-medium text-gray-700">{convertTarget.name}</span> se moverá a pedidos y será eliminada de cotizaciones.
            </p>
            <div className="flex gap-3">
              <button
                onClick={() => setConvertTarget(null)}
                className="flex-1 py-2.5 text-sm font-medium rounded-xl bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={doConvertToOrder}
                disabled={converting}
                className="flex-1 py-2.5 text-sm font-semibold rounded-xl bg-amber-500 hover:bg-amber-600 text-white transition-colors disabled:opacity-60"
              >
                {converting ? "Convirtiendo..." : "Confirmar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
