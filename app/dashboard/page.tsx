import { createClient } from "@/utils/supabase/server";
import Link from "next/link";
import DashboardCharts from "@/components/DashboardCharts";

export const dynamic = "force-dynamic";
import { Calendar, ClipboardList, ShoppingBag, Package, AlertCircle, TrendingUp } from "lucide-react";

export default async function DashboardHome() {
  const supabase = await createClient();

  const today = new Date();
  const startOfDay = new Date(today); startOfDay.setHours(0, 0, 0, 0);
  const endOfDay   = new Date(today); endOfDay.setHours(23, 59, 59, 999);

  // Chart date ranges
  const sixMonthsAgo = new Date(today);
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
  sixMonthsAgo.setDate(1);
  sixMonthsAgo.setHours(0, 0, 0, 0);

  const startOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
  const endOfMonth   = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);

  const dayOfWeek = today.getDay();
  const diffToMon = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const startOfWeek = new Date(today); startOfWeek.setDate(today.getDate() + diffToMon); startOfWeek.setHours(0, 0, 0, 0);
  const endOfWeek   = new Date(startOfWeek); endOfWeek.setDate(startOfWeek.getDate() + 6); endOfWeek.setHours(23, 59, 59, 999);

  const [
    { data: appointments },
    { data: tasks },
    { data: orders },
    { data: lowStock },
    { data: revenueData },
    { data: techData },
    { data: doneAppts },
  ] = await Promise.all([
    supabase
      .from("appointments")
      .select("id, name, phone, vehicle, start_time, status, assigned_person")
      .gte("appointment_date", startOfDay.toISOString())
      .lt("appointment_date",  endOfDay.toISOString())
      .order("start_time", { ascending: true }),

    supabase
      .from("pending_tasks")
      .select("id, status")
      .gte("created_at", startOfMonth.toISOString())
      .lte("created_at", endOfMonth.toISOString()),

    supabase
      .from("orders")
      .select("id, customer_name, remaining, order_date")
      .gt("remaining", 0)
      .order("order_date", { ascending: false }),

    supabase
      .from("botaguas")
      .select("id, brand, model, year_start, quantity")
      .eq("quantity", 0),

    supabase
      .from("orders")
      .select("order_date, total_amount")
      .gte("order_date", sixMonthsAgo.toISOString().split("T")[0]),

    supabase
      .from("appointments")
      .select("assigned_person")
      .gte("appointment_date", startOfMonth.toISOString())
      .lte("appointment_date", endOfMonth.toISOString()),

    // Revenue: appointment_tasks with price for done/delivered appointments this month
    supabase
      .from("appointments")
      .select("id, assigned_person, appointment_date")
      .in("status", ["done", "delivered"])
      .gte("appointment_date", startOfMonth.toISOString())
      .lte("appointment_date", endOfMonth.toISOString()),
  ]);

  const appts      = appointments ?? [];
  const taskList   = tasks        ?? [];
  const orderList  = orders       ?? [];
  const lowList    = lowStock     ?? [];

  // Revenue from appointment_tasks prices
  let revenueToday = 0, revenueWeek = 0, revenueMonth = 0;
  const revenueByTech: Record<string, number> = {};
  if ((doneAppts ?? []).length > 0) {
    const doneIds = (doneAppts ?? []).map(a => a.id);
    const { data: apptTaskPrices } = await supabase
      .from("appointment_tasks")
      .select("appointment_id, price")
      .in("appointment_id", doneIds)
      .not("price", "is", null);
    const priceMap: Record<string, number> = {};
    for (const t of apptTaskPrices ?? []) {
      priceMap[t.appointment_id] = (priceMap[t.appointment_id] ?? 0) + (t.price ?? 0);
    }
    for (const a of doneAppts ?? []) {
      const amt = priceMap[a.id] ?? 0;
      const apptDate = new Date(a.appointment_date);
      if (apptDate >= startOfDay && apptDate <= endOfDay) revenueToday += amt;
      if (apptDate >= startOfWeek && apptDate <= endOfWeek) revenueWeek += amt;
      revenueMonth += amt;
      const tech = a.assigned_person ?? "—";
      revenueByTech[tech] = (revenueByTech[tech] ?? 0) + amt;
    }
  }

  // Build monthly revenue for last 6 months
  const monthlyMap: Record<string, number> = {};
  for (let i = 5; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    const key = d.toLocaleDateString("es-CR", { month: "short", year: "2-digit" });
    monthlyMap[key] = 0;
  }
  for (const r of revenueData ?? []) {
    const d = new Date(r.order_date + "T12:00:00");
    const key = d.toLocaleDateString("es-CR", { month: "short", year: "2-digit" });
    if (key in monthlyMap) monthlyMap[key] += r.total_amount ?? 0;
  }
  const monthlyRevenue = Object.entries(monthlyMap).map(([month, ingresos]) => ({ month, ingresos }));

  // Citas por técnico este mes
  const techCount: Record<string, number> = {};
  for (const a of techData ?? []) {
    const p = a.assigned_person ?? "—";
    techCount[p] = (techCount[p] ?? 0) + 1;
  }
  const techAppointments = Object.entries(techCount).map(([tecnico, citas]) => ({ tecnico, citas }));

  // Estado de cotizaciones
  const taskStatuses = [
    { name: "Pendiente", value: taskList.filter(t => t.status === "Pending").length },
    { name: "Cotizando", value: taskList.filter(t => t.status === "Quoting").length },
    { name: "Cotizado",  value: taskList.filter(t => t.status === "Quoted").length },
  ].filter(s => s.value > 0);

  const apptPending = appts.filter(a => a.status === "pending").length;
  const apptActive  = appts.filter(a => a.status === "active").length;
  const apptDone    = appts.filter(a => a.status === "done").length;

  const taskPending = taskList.filter(t => t.status === "Pending").length;
  const taskQuoting = taskList.filter(t => t.status === "Quoting").length;

  const totalRemaining = orderList.reduce((sum, o) => sum + (o.remaining ?? 0), 0);

  const nowMinutes = today.getHours() * 60 + today.getMinutes();
  const upcoming = appts
    .filter(a => {
      const [h, m] = a.start_time.split(":").map(Number);
      return h * 60 + m >= nowMinutes && a.status !== "done";
    })
    .slice(0, 5);

  return (
    <div className="p-4 sm:p-6">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900">Resumen del día</h1>
        <p className="text-sm text-gray-500 mt-0.5 capitalize">
          {today.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        </p>
      </div>

      {/* Revenue cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        {[
          { label: "Ingresos hoy",    value: revenueToday },
          { label: "Ingresos semana", value: revenueWeek  },
          { label: "Ingresos mes",    value: revenueMonth },
        ].map(({ label, value }) => (
          <div key={label} className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-medium text-gray-500">{label}</span>
              <div className="w-8 h-8 rounded-xl bg-emerald-50 flex items-center justify-center">
                <TrendingUp size={15} className="text-emerald-500" />
              </div>
            </div>
            <p className="text-2xl font-bold text-gray-900 font-mono">
              {value > 0 ? `₡${value.toLocaleString("es-CR")}` : <span className="text-gray-300 text-xl">—</span>}
            </p>
          </div>
        ))}
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <Link href="/dashboard/agenda" className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-medium text-gray-500">Citas hoy</span>
            <div className="w-9 h-9 rounded-xl bg-[#07C3F8]/10 flex items-center justify-center">
              <Calendar size={18} className="text-[#07C3F8]" />
            </div>
          </div>
          <p className="text-3xl font-bold text-gray-900">{appts.length}</p>
          <div className="flex items-center gap-3 mt-2 text-xs">
            <span className="text-sky-500">{apptPending} pendiente{apptPending !== 1 ? "s" : ""}</span>
            <span className="text-amber-500">{apptActive} activa{apptActive !== 1 ? "s" : ""}</span>
            <span className="text-emerald-500">{apptDone} {apptDone !== 1 ? "listas" : "lista"}</span>
          </div>
        </Link>

        <Link href="/dashboard/tasks" className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-medium text-gray-500">Cotizaciones <span className="text-xs font-normal text-gray-400">este mes</span></span>
            <div className="w-9 h-9 rounded-xl bg-amber-50 flex items-center justify-center">
              <ClipboardList size={18} className="text-amber-500" />
            </div>
          </div>
          <p className="text-3xl font-bold text-gray-900">{taskPending + taskQuoting}</p>
          <div className="flex items-center gap-3 mt-2 text-xs">
            <span className="text-amber-600">{taskPending} pendiente{taskPending !== 1 ? "s" : ""}</span>
            <span className="text-blue-500">{taskQuoting} cotizando</span>
          </div>
        </Link>

        <Link href="/dashboard/orders" className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-medium text-gray-500">Saldo por cobrar</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-50 flex items-center justify-center">
              <ShoppingBag size={18} className="text-emerald-500" />
            </div>
          </div>
          <p className="text-2xl font-bold text-gray-900 font-mono">
            ₡{totalRemaining.toLocaleString("es-CR", { minimumFractionDigits: 0 })}
          </p>
          <p className="mt-2 text-xs text-gray-500">{orderList.length} pedido{orderList.length !== 1 ? "s" : ""} con saldo</p>
        </Link>

        <Link href="/dashboard/botaguas" className="bg-white rounded-2xl border border-gray-200 p-5 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-medium text-gray-500">Sin inventario</span>
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${lowList.length > 0 ? "bg-red-50" : "bg-gray-100"}`}>
              {lowList.length > 0
                ? <AlertCircle size={18} className="text-red-500" />
                : <Package size={18} className="text-gray-400" />
              }
            </div>
          </div>
          <p className="text-3xl font-bold text-gray-900">{lowList.length}</p>
          <p className="mt-2 text-xs text-gray-500">
            {lowList.length > 0 ? "Referencias agotadas" : "Todo en stock"}
          </p>
        </Link>
      </div>

      {/* Detail panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Upcoming appointments */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
            <h2 className="font-semibold text-gray-900">Próximas citas</h2>
            <Link href="/dashboard/agenda" className="text-xs text-[#07C3F8] font-medium hover:underline">
              Ver agenda
            </Link>
          </div>
          {upcoming.length === 0 ? (
            <div className="p-10 text-center text-sm text-gray-400">No hay citas próximas para hoy</div>
          ) : (
            <ul className="divide-y divide-gray-50">
              {upcoming.map(a => (
                <li key={a.id} className="px-5 py-3 flex items-start gap-3">
                  <span className="mt-0.5 text-xs font-mono text-gray-400 w-11 shrink-0">{a.start_time.slice(0, 5)}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{a.name}</p>
                    <p className="text-xs text-gray-400 truncate">{a.vehicle} · {a.assigned_person}</p>
                  </div>
                  <span className={`shrink-0 text-xs px-2 py-0.5 rounded-full font-medium ${
                    a.status === "pending" ? "bg-sky-50 text-sky-600"
                    : a.status === "active" ? "bg-amber-50 text-amber-600"
                    : "bg-emerald-50 text-emerald-600"
                  }`}>
                    {a.status === "pending" ? "Pendiente" : a.status === "active" ? "Activa" : "Lista"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Orders with remaining balance */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
            <h2 className="font-semibold text-gray-900">Pedidos con saldo</h2>
            <Link href="/dashboard/orders" className="text-xs text-[#07C3F8] font-medium hover:underline">
              Ver pedidos
            </Link>
          </div>
          {orderList.length === 0 ? (
            <div className="p-10 text-center text-sm text-gray-400">No hay pedidos con saldo pendiente</div>
          ) : (
            <ul className="divide-y divide-gray-50">
              {orderList.slice(0, 5).map(o => (
                <li key={o.id} className="px-5 py-3 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{o.customer_name}</p>
                    <p className="text-xs text-gray-400">
                      {new Date(o.order_date + "T12:00:00").toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" })}
                    </p>
                  </div>
                  <span className="text-sm font-semibold text-[#07C3F8] font-mono shrink-0">
                    ₡{o.remaining.toLocaleString("es-CR", { minimumFractionDigits: 0 })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <DashboardCharts monthlyRevenue={monthlyRevenue} techAppointments={techAppointments} taskStatuses={taskStatuses} />
    </div>
  );
}
