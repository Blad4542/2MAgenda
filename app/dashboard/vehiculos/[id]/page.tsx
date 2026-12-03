"use client";
import { useState, useMemo, useEffect, useCallback } from "react";
import { useRouter, useParams } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { ChevronLeft, Car, Calendar, FileText } from "lucide-react";
import { format } from "date-fns";
import { es } from "date-fns/locale/es";
import Link from "next/link";

interface Vehicle {
  id: string;
  customer_id: string;
  description: string;
  make?: string | null;
  model?: string | null;
  year?: number | null;
  plate?: string | null;
}

interface Customer {
  id: string;
  name: string;
  phone: string;
}

interface Appointment {
  id: string | number;
  appointment_date: string;
  start_time: string;
  end_time: string;
  assigned_person: string;
  vehicle: string;
  description: string;
  status: "pending" | "confirmed" | "active" | "done" | "delivered" | "cancelled";
}

interface Quote {
  id: string;
  description: string;
  status: "Pending" | "Quoting" | "Quoted";
  vehicle?: string;
  vehicle_id?: string;
  created_at: string;
}

function fmtTime(t: string): string {
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, "0")}${suffix}`;
}

const statusStyle: Record<string, string> = {
  pending:   "bg-sky-50 text-sky-700 border border-sky-200",
  confirmed: "bg-indigo-50 text-indigo-700 border border-indigo-200",
  active:    "bg-amber-50 text-amber-700 border border-amber-200",
  done:      "bg-emerald-50 text-emerald-700 border border-emerald-200",
  delivered: "bg-rose-50 text-rose-700 border border-rose-200",
  cancelled: "bg-red-50 text-red-400 border border-red-200",
};
const statusLabel: Record<string, string> = {
  pending:   "Pendiente",
  confirmed: "Confirmada",
  active:    "En proceso",
  done:      "Completada",
  delivered: "Entregado",
  cancelled: "Cancelada",
};

export default function VehicleDetailPage() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const params = useParams();
  const vehicleId = params.id as string;

  const [vehicle, setVehicle]       = useState<Vehicle | null>(null);
  const [customer, setCustomer]     = useState<Customer | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [quotes, setQuotes]         = useState<Quote[]>([]);
  const [loading, setLoading]       = useState(true);
  const [notFound, setNotFound]     = useState(false);

  const fetchAll = useCallback(async () => {
    setLoading(true);

    const { data: veh } = await supabase
      .from("vehicles")
      .select("*")
      .eq("id", vehicleId)
      .single();

    if (!veh) { setNotFound(true); setLoading(false); return; }
    setVehicle(veh as Vehicle);

    const vehicleLabel = veh.make || veh.model
      ? [veh.make, veh.model, veh.year].filter(Boolean).join(" ")
      : veh.description;

    const [{ data: cust }, { data: allAppts }, { data: qts }] = await Promise.all([
      supabase.from("customers").select("id,name,phone").eq("id", veh.customer_id).single(),
      supabase.from("appointments").select("*")
        .eq("customer_id", veh.customer_id)
        .order("appointment_date", { ascending: false }),
      supabase.from("pending_tasks").select("id,description,status,vehicle,vehicle_id,created_at")
        .eq("vehicle_id", vehicleId)
        .order("created_at", { ascending: false }),
    ]);

    setCustomer(cust as Customer);
    const filtered = (allAppts ?? []).filter(
      (a: Appointment) => a.vehicle === vehicleLabel || a.vehicle === veh.description
    );
    setAppointments(filtered as Appointment[]);
    setQuotes((qts ?? []) as Quote[]);
    setLoading(false);
  }, [supabase, vehicleId]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  if (loading) return (
    <div className="p-6 max-w-3xl mx-auto animate-pulse space-y-4">
      <div className="h-6 w-32 bg-gray-200 rounded" />
      <div className="h-24 bg-gray-100 rounded-2xl" />
      <div className="h-40 bg-gray-100 rounded-2xl" />
    </div>
  );

  if (notFound) return (
    <div className="p-6 max-w-3xl mx-auto text-center text-gray-400 py-20">
      Vehículo no encontrado.{" "}
      <button onClick={() => router.back()} className="text-[#07C3F8] underline">Volver</button>
    </div>
  );

  const vehicleLabel = vehicle!.make || vehicle!.model
    ? [vehicle!.make, vehicle!.model, vehicle!.year].filter(Boolean).join(" ")
    : vehicle!.description;

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      {/* Back */}
      <button
        onClick={() => router.push(`/dashboard/clientes/${customer?.id}`)}
        className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-800 transition-colors"
      >
        <ChevronLeft size={16} /> Perfil del cliente
      </button>

      {/* Vehicle header */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-[#07C3F8]/10 flex items-center justify-center shrink-0">
            <Car size={22} className="text-[#07C3F8]" />
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-bold text-gray-900">{vehicleLabel}</h1>
            {vehicle!.plate && (
              <span className="inline-block mt-1 text-xs font-mono bg-gray-100 text-gray-600 px-2 py-0.5 rounded">
                {vehicle!.plate}
              </span>
            )}
            {customer && (
              <p className="text-sm text-gray-500 mt-1.5">
                Cliente:{" "}
                <Link
                  href={`/dashboard/clientes/${customer.id}`}
                  className="text-[#07C3F8] hover:underline font-medium"
                >
                  {customer.name}
                </Link>
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Appointments */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="flex items-center gap-2 px-5 py-4 border-b border-gray-100">
          <Calendar size={15} className="text-[#07C3F8]" aria-hidden="true" />
          <h2 className="font-semibold text-gray-900">Citas</h2>
          <span className="bg-gray-100 text-gray-500 text-xs font-semibold px-2 py-0.5 rounded-full">{appointments.length}</span>
        </div>
        {appointments.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-gray-400">Sin citas registradas</div>
        ) : (
          <ul className="divide-y divide-gray-100">
            {appointments.map(a => (
              <li key={a.id} className="px-5 py-3 flex items-start gap-4">
                <div className="text-xs text-gray-400 font-mono w-20 shrink-0 pt-0.5">
                  {format(new Date(a.appointment_date), "dd/MM/yyyy", { locale: es })}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium text-gray-900">{a.assigned_person}</span>
                    <span className="text-xs text-gray-400 font-mono">{fmtTime(a.start_time)}–{fmtTime(a.end_time)}</span>
                  </div>
                  {a.description && <p className="text-xs text-gray-500 mt-0.5 truncate">{a.description}</p>}
                </div>
                <span className={`text-xs font-semibold px-2.5 py-1 rounded-full shrink-0 ${statusStyle[a.status] ?? "bg-gray-50 text-gray-500 border border-gray-200"}`}>
                  {statusLabel[a.status] ?? a.status}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Quotes */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="flex items-center gap-2 px-5 py-4 border-b border-gray-100">
          <FileText size={15} className="text-amber-500" aria-hidden="true" />
          <h2 className="font-semibold text-gray-900">Cotizaciones</h2>
          <span className="bg-gray-100 text-gray-500 text-xs font-semibold px-2 py-0.5 rounded-full">{quotes.length}</span>
        </div>
        {quotes.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-gray-400">Sin cotizaciones registradas</div>
        ) : (
          <ul className="divide-y divide-gray-50">
            {quotes.map(q => {
              const qStyle = q.status === "Quoted" ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                : q.status === "Quoting" ? "bg-blue-50 text-blue-700 border border-blue-200"
                : "bg-amber-50 text-amber-700 border border-amber-200";
              const qLabel = q.status === "Quoted" ? "Cotizado" : q.status === "Quoting" ? "Cotizando" : "Pendiente";
              return (
                <li key={q.id} className="px-5 py-3 flex items-start gap-4">
                  <p className="flex-1 text-sm text-gray-700 truncate">{q.description || "—"}</p>
                  <span className={`text-xs font-semibold px-2.5 py-1 rounded-full shrink-0 ${qStyle}`}>{qLabel}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
