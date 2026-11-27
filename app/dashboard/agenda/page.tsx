"use client";
import { jwtDecode } from "jwt-decode";
import React, { useEffect, useMemo, useRef, useState } from "react";
import DatePicker from "react-datepicker";
import "react-datepicker/dist/react-datepicker.css";
import TaskModal from "@/components/TaskModal";
import Modal from "@/components/Modal";
import { addNoteToSupabase, deleteNoteFromSupabase, updateNoteInSupabase } from "../../../utils/index";
import { findOrCreateCustomer, findOrCreateVehicle, buildVehicleDescription } from "@/utils/customers";
import { createClient } from "@/utils/supabase/client";
import { logAction } from "@/utils/auditLog";
import { getAppSetting, setAppSetting } from "@/utils/appSettings";
import { useRole, useStaffId } from "@/contexts/RoleContext";
import { waUrl, WaIcon } from "@/utils/wa";
import { inp, lbl } from "@/utils/styles";
import { ChevronLeft, ChevronRight, Plus, Edit, Trash2, CalendarPlus, X, Settings, Printer, PhoneCall } from "lucide-react";
import { v4 as uuidv4 } from "uuid";
import { format, startOfWeek, addDays } from "date-fns";
import { es } from "date-fns/locale/es";

// ── Module-level constants (stable across renders) ──────────────────────────
const HOURS: string[] = [];
for (let h = 8; h <= 17; h++) {
  HOURS.push(`${h.toString().padStart(2, "0")}:00`);
  if (h !== 17) HOURS.push(`${h.toString().padStart(2, "0")}:30`);
}
HOURS.push("17:30");

function fmtTime(t: string): string {
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, "0")}${suffix}`;
}

const toMin = (t: string) => { const [h, m] = t.slice(0, 5).split(":").map(Number); return h * 60 + m; };

function timesOverlap(s1: string, e1: string, s2: string, e2: string): boolean {
  return toMin(s1) < toMin(e2) && toMin(e1) > toMin(s2);
}

function isSaturdayAfternoon(date: Date, hour: string): boolean {
  return date.getDay() === 6 && toMin(hour) >= 720;
}

function isTaskActiveDuringHour(start: string, end: string, hour: string): boolean {
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  const [ch, cm] = hour.split(":").map(Number);
  return ch * 60 + cm >= sh * 60 + sm && ch * 60 + cm < eh * 60 + em;
}

function getFirstHourIndex(startTime: string): number {
  const [h, m] = startTime.split(":").map(Number);
  const start = h * 60 + m;
  for (let i = 0; i < HOURS.length; i++) {
    const [hh, mm] = HOURS[i].split(":").map(Number);
    if (start <= hh * 60 + mm) return i;
  }
  return -1;
}

function getLastHourIndex(endTime: string): number {
  const [eh, em] = endTime.split(":").map(Number);
  const end = eh * 60 + em;
  for (let i = HOURS.length - 1; i >= 0; i--) {
    const [h, m] = HOURS[i].split(":").map(Number);
    if (h * 60 + m < end) return i;
  }
  return -1;
}
// ─────────────────────────────────────────────────────────────────────────────

interface DecodedToken { email: string; }

interface StaffMember { id: string; name: string; lunch_start?: string | null; lunch_end?: string | null; }

interface Appointment {
  id: string | number;
  start_time: string;
  end_time: string;
  assigned_person: string;
  staff_id?: string;
  name: string;
  phone: string;
  description: string;
  vehicle: string;
  placa?: string;
  status: "pending" | "confirmed" | "active" | "done" | "delivered" | "cancelled";
  appointment_date: string;
  customer_id?: string;
  vehicle_id?: string;
  abono?: number;
  cancel_reason?: string;
  appointment_tasks?: { id: string; description: string; completed: boolean; price?: number | null }[];
}

interface WaitingEntry {
  id: string;
  name: string;
  phone: string;
  vehicle: string;
  description: string;
  created_at: string;
  status: "waiting" | "contacted" | "scheduled";
  pending_tasks?: string[];
}

const waitingStatusStyle: Record<WaitingEntry["status"], string> = {
  waiting:   "bg-amber-50 text-amber-700 border border-amber-200",
  contacted: "bg-blue-50 text-blue-700 border border-blue-200",
  scheduled: "bg-emerald-50 text-emerald-700 border border-emerald-200",
};
const waitingStatusLabel: Record<WaitingEntry["status"], string> = {
  waiting:   "En espera",
  contacted: "Contactado",
  scheduled: "Agendado",
};


const Agenda = () => {
  const role = useRole();
  const staffId = useStaffId();
  const canEdit = role !== "botaguas";
  const canCreateNew = canEdit && role !== "tecnico";
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [errorMessage, setErrorMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [currentTask, setCurrentTask] = useState<{
    id?: string | number; start_time: string; end_time: string; assigned_person: string; staff_id?: string; name: string;
    phone: string; description: string; vehicle: string; placa?: string; abono?: number;
    status: "pending" | "confirmed" | "active" | "done" | "delivered" | "cancelled"; appointment_date: string;
    customer_id?: string; vehicle_id?: string;
  }>({ start_time: "", end_time: "", assigned_person: "", staff_id: undefined, name: "", phone: "", description: "", vehicle: "", placa: "", abono: undefined, status: "pending", appointment_date: new Date().toISOString() });
  const [notes, setNotes] = useState<Appointment[]>([]);
  const [previewAppt, setPreviewAppt] = useState<Appointment | null>(null);
  const [previewApptHtml, setPreviewApptHtml] = useState("");
  const [isNewTask, setIsNewTask] = useState(true);
  const [user, setUser] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [reservingSlots, setReservingSlots] = useState<Record<string, string>>({});
  const channelRef = useRef<any>(null);
  const currentSlotRef = useRef<string | null>(null);
  const fetchNotesRef = useRef<((quiet?: boolean) => Promise<void>) | null>(null);
  const userRef = useRef<string | null>(null);
  const originalTimesRef = useRef<{ start_time: string; end_time: string; assigned_person: string } | null>(null);
  const supabase = useMemo(() => createClient(), []);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const PEOPLE = useMemo(() => {
    const all = staff.map(s => s.name);
    if (role === "botaguas" && staffId) {
      return staff.filter(s => s.id === staffId).map(s => s.name);
    }
    return all;
  }, [staff, role, staffId]);
  const GRID_COLS = useMemo(() => `72px repeat(${PEOPLE.length}, minmax(160px, 1fr))`, [PEOPLE]);
  const staffMap = useMemo(() => new Map(staff.map(s => [s.name, s])), [staff]);

  const [userEmail, setUserEmail] = useState<string | undefined>(undefined);

  // Waiting list state
  const [waitingList, setWaitingList] = useState<WaitingEntry[]>([]);
  const [isWaitingModalOpen, setIsWaitingModalOpen] = useState(false);
  const [editingWaiting, setEditingWaiting] = useState<WaitingEntry | null>(null);
  const [waitingForm, setWaitingForm] = useState({ name: "", phone: "", vehicle: "", description: "", status: "waiting" as WaitingEntry["status"] });
  const [waitingTasks, setWaitingTasks] = useState<string[]>([]);
  const [newWaitingTaskText, setNewWaitingTaskText] = useState("");
  const [pendingTasksForModal, setPendingTasksForModal] = useState<{ text: string; price?: number }[]>([]);
  const [pendingFromWaiting, setPendingFromWaiting] = useState<WaitingEntry | null>(null);
  const pendingWaitingIdRef = useRef<string | null>(null);
  const [contactingEntry, setContactingEntry] = useState<WaitingEntry | null>(null);
  const [contactReason, setContactReason] = useState("");

  // Week view state
  const [weekView, setWeekView] = useState(false);
  const [weekData, setWeekData] = useState<Record<string, Record<string, number>>>({});
  const [weekLoading, setWeekLoading] = useState(false);

  // Settings
  const [businessPhone, setBusinessPhone] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsPhone, setSettingsPhone] = useState("");
  const [dragging, setDragging] = useState<Appointment | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [holidays, setHolidays] = useState<{ date: string; name: string }[]>([]);

  const fetchNotesForSelectedDate = async (quiet = false) => {
    if (!quiet) setIsLoading(true);
    const startOfDay = new Date(selectedDate); startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(selectedDate); endOfDay.setHours(23, 59, 59, 999);
    const { data, error } = await supabase.from("appointments")
      .select("*")
      .gte("appointment_date", startOfDay.toISOString())
      .lt("appointment_date", endOfDay.toISOString())
      .neq("status", "cancelled")
      .order("start_time", { ascending: true });
    if (error) { setErrorMessage(`Error: ${error.message}`); setIsLoading(false); return; }
    const appts = data ?? [];
    if (appts.length === 0) { setNotes([]); setIsLoading(false); return; }
    const ids = appts.map(a => a.id);
    const { data: tasks } = await supabase.from("appointment_tasks")
      .select("id, appointment_id, description, completed, price")
      .in("appointment_id", ids);
    const tasksByAppt: Record<string, { id: string; description: string; completed: boolean; price?: number | null }[]> = {};
    for (const t of tasks ?? []) {
      if (!tasksByAppt[t.appointment_id]) tasksByAppt[t.appointment_id] = [];
      tasksByAppt[t.appointment_id].push({ id: t.id, description: t.description, completed: t.completed, price: t.price });
    }
    setNotes(appts.map(a => ({ ...a, appointment_tasks: tasksByAppt[a.id] ?? [] })));
    setIsLoading(false);
  };

  const fetchWaitingList = async () => {
    const { data } = await supabase.from("waiting_list").select("*")
      .neq("status", "scheduled")
      .neq("status", "contacted")
      .order("created_at", { ascending: true });
    if (data) setWaitingList(data as WaitingEntry[]);
  };

  const fetchWeekData = async (date: Date) => {
    setWeekLoading(true);
    const mon = startOfWeek(date, { weekStartsOn: 1 });
    const sun = addDays(mon, 6);
    sun.setHours(23, 59, 59, 999);
    const { data } = await supabase
      .from("appointments")
      .select("assigned_person, appointment_date")
      .gte("appointment_date", mon.toISOString())
      .lte("appointment_date", sun.toISOString());
    const result: Record<string, Record<string, number>> = {};
    if (data) {
      for (const row of data) {
        const person = row.assigned_person as string;
        const dayKey = new Date(row.appointment_date).toISOString().split("T")[0];
        if (!result[person]) result[person] = {};
        result[person][dayKey] = (result[person][dayKey] ?? 0) + 1;
      }
    }
    setWeekData(result);
    setWeekLoading(false);
  };

  useEffect(() => { fetchNotesRef.current = fetchNotesForSelectedDate; userRef.current = user; });

  useEffect(() => {
    const checkAuth = async () => {
      const { data } = await supabase.auth.getSession();
      if (data?.session) { const decoded = jwtDecode<DecodedToken>(data.session.access_token); setUser(decoded.email); setUserEmail(decoded.email); }
      else setUser(null);
    };
    setErrorMessage("");
    checkAuth();
    fetchNotesForSelectedDate();
  }, [selectedDate]);

  useEffect(() => {
    fetchWaitingList();
    getAppSetting("business_phone").then(v => { if (v) { setBusinessPhone(v); setSettingsPhone(v); } });
    supabase.from("staff").select("id, name, lunch_start, lunch_end").eq("active", true).order("created_at", { ascending: true })
      .then(({ data }) => { if (data) setStaff(data as StaffMember[]); });
    supabase.from("holidays").select("date,name")
      .then(({ data, error }) => {
        if (error) console.error("holidays fetch error:", error.message);
        if (data) setHolidays(data as { date: string; name: string }[]);
      });
  }, []);

  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("prefill");
    if (!raw) return;
    const p = new URLSearchParams(raw);
    const name = p.get("name") ?? "";
    const phone = p.get("phone") ?? "";
    const vehicle = p.get("vehicle") ?? "";
    const description = p.get("description") ?? "";
    if (!name && !phone) return;
    setCurrentTask(prev => ({ ...prev, name, phone, vehicle, description }));
    setIsNewTask(true);
    setIsModalOpen(true);
    // Remove param from URL without reload
    const url = new URL(window.location.href);
    url.searchParams.delete("prefill");
    window.history.replaceState({}, "", url.toString());
  }, []);

  useEffect(() => {
    if (weekView) fetchWeekData(selectedDate);
  }, [weekView, selectedDate]);

  useEffect(() => {
    const channel = supabase.channel("agenda-reservations");
    channel
      .on("broadcast", { event: "slot-reserved" }, ({ payload }: any) => {
        if (payload.action === "reserve") setReservingSlots((prev) => ({ ...prev, [payload.slot]: payload.user }));
        else setReservingSlots((prev) => { const next = { ...prev }; delete next[payload.slot]; return next; });
      })
      .on("broadcast", { event: "appointments-updated" }, () => { fetchNotesRef.current?.(true); });
    channel.subscribe((status) => { if (status === "SUBSCRIBED") channelRef.current = channel; });
    const handleUnload = () => {
      if (channelRef.current && currentSlotRef.current)
        channelRef.current.send({ type: "broadcast", event: "slot-reserved", payload: { action: "release", slot: currentSlotRef.current, user: userRef.current } });
    };
    window.addEventListener("beforeunload", handleUnload);
    return () => { window.removeEventListener("beforeunload", handleUnload); supabase.removeChannel(channel); };
  }, []);

  // O(1) lookup per cell instead of O(n) find across 66 cells
  const notesIndex = useMemo(() => {
    const index = new Map<string, Appointment>();
    for (const note of notes) {
      for (const hour of HOURS) {
        if (isTaskActiveDuringHour(note.start_time, note.end_time, hour)) {
          index.set(`${note.assigned_person}-${hour}`, note);
        }
      }
    }
    return index;
  }, [notes]);

  const dailyLoad = useMemo(() =>
    PEOPLE.map(person => {
      const occupied = HOURS.filter(h => notesIndex.has(`${person}-${h}`)).length;
      return { person, occupied, total: HOURS.length };
    }),
    [notesIndex]
  );

  const weekDays = useMemo(() => {
    const mon = startOfWeek(selectedDate, { weekStartsOn: 1 });
    return Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  }, [selectedDate]);

  const buildAppointmentHtml = (appt: Appointment): string => {
    const rawDate = appt.appointment_date ?? "";
    const dateStr = rawDate
      ? format(new Date(rawDate.includes("T") ? rawDate : rawDate + "T12:00:00"), "dd/MMM/yyyy", { locale: es })
      : "";
    const tasks = appt.appointment_tasks ?? [];
    const total = tasks.reduce((s, t) => s + (t.price ?? 0), 0);
    const abono = appt.abono ?? 0;
    const saldo = Math.max(0, total - abono);
    const fmt = (n: number) => `&#8353;${n.toLocaleString("es-CR")}`;

    const vehicleSection = (appt.vehicle || appt.placa) ? `
      <div class="section">
        <div class="section-title">VEHÍCULO</div>
        <table><tbody>
          ${appt.vehicle ? `<tr><td class="lbl">Vehículo:</td><td>${appt.vehicle}</td></tr>` : ""}
          ${appt.placa ? `<tr><td class="lbl">Placa:</td><td>${appt.placa}</td></tr>` : ""}
        </tbody></table>
      </div>` : "";

    const tasksSection = tasks.length > 0 ? `
      <div class="section">
        <div class="section-title">SERVICIOS</div>
        <table><tbody>
          ${tasks.map(t => `
            <tr>
              <td style="width:16px">${t.completed ? "✓" : "☐"}</td>
              <td>${t.description}</td>
              ${(t.price ?? 0) > 0 ? `<td class="r">${fmt(t.price!)}</td>` : "<td></td>"}
            </tr>`).join("")}
        </tbody></table>
      </div>` : "";

    const financialSection = total > 0 ? `
      <div class="section">
        <div class="section-title">RESUMEN</div>
        <table><tbody>
          <tr><td class="lbl">Total:</td><td class="r">${fmt(total)}</td></tr>
          ${abono > 0 ? `<tr><td class="lbl">Abono:</td><td class="r">${fmt(abono)}</td></tr>
          <tr><td class="lbl" style="font-weight:bold">Saldo:</td><td class="r" style="font-weight:bold">${fmt(saldo)}</td></tr>` : ""}
        </tbody></table>
      </div>` : "";

    return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
    <title>Comprobante de cita</title>
    <style>
      * { box-sizing: border-box; }
      body { font-family: Arial, sans-serif; font-size: 13px; color: #111; padding: 24px 32px; margin: 0; }
      h1 { text-align: center; font-size: 18px; margin: 0 0 4px; letter-spacing: 1px; }
      h2 { text-align: center; font-size: 13px; font-weight: normal; margin: 0 0 12px; color: #555; }
      .section { margin-bottom: 14px; }
      .section-title { font-size: 11px; font-weight: bold; letter-spacing: 0.8px; color: #666; border-bottom: 1px solid #ddd; padding-bottom: 3px; margin-bottom: 6px; }
      table { width: 100%; border-collapse: collapse; }
      td { padding: 2px 0; vertical-align: top; }
      td.lbl { color: #555; width: 90px; }
      td.r { text-align: right; }
@page { size: letter; margin: 20mm; }
    </style></head><body>
    <h1>AUTODECORACIÓN 2M</h1>
    <h2>COMPROBANTE DE CITA</h2>
    <div class="section">
      <div class="section-title">CLIENTE</div>
      <table><tbody>
        <tr><td class="lbl">Nombre:</td><td>${appt.name}</td></tr>
        ${appt.phone ? `<tr><td class="lbl">Teléfono:</td><td>${appt.phone}</td></tr>` : ""}
      </tbody></table>
    </div>
    ${vehicleSection}
    <div class="section">
      <div class="section-title">CITA</div>
      <table><tbody>
        ${dateStr ? `<tr><td class="lbl">Fecha:</td><td>${dateStr}</td></tr>` : ""}
        ${appt.start_time && appt.end_time ? `<tr><td class="lbl">Horario:</td><td>${appt.start_time.slice(0,5)} – ${appt.end_time.slice(0,5)}</td></tr>` : ""}
      </tbody></table>
    </div>
    ${tasksSection}
    ${financialSection}
    </body></html>`;
  };

  const printAppointment = (appt: Appointment) => {
    const html = buildAppointmentHtml(appt);
    const win = window.open("", "_blank", "width=800,height=900,toolbar=0,menubar=0");
    if (!win) return;
    win.document.write(html);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); win.close(); }, 300);
  };

  const buildApptReceiptHtml = (appt: Appointment, paperWidthMm = 58): string => {
    const rawDate = appt.appointment_date ?? "";
    const dateStr = rawDate
      ? format(new Date(rawDate.includes("T") ? rawDate : rawDate + "T12:00:00"), "dd/MM/yyyy", { locale: es })
      : "";
    const tasks = appt.appointment_tasks ?? [];
    const is76c = paperWidthMm !== 58;
    const font = is76c ? "Arial, Helvetica, sans-serif" : "monospace";
    const fs = is76c ? "13px" : "12px";
    const tasksHtml = tasks.length > 0
      ? tasks.map((t, i) => {
          const desc = t.completed ? `<s>${t.description}</s>` : t.description;
          return `<tr><td style="padding:4px 0 2px;border-bottom:1px dotted #000"><span style="font-weight:bold">${i + 1}.</span> ${desc}</td></tr>`;
        }).join("")
      : `<tr><td style="color:${is76c ? "#000" : "#888"};padding:4px 0">Sin servicios</td></tr>`;
    return `<!DOCTYPE html><html><head><meta charset="utf-8">
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      body { font-family: ${font}; font-size: ${fs}; width: 100%; color: #000; background: #fff; ${is76c ? "-webkit-font-smoothing: none; font-smooth: never; text-rendering: optimizeSpeed;" : ""} }
      h1 { font-size: ${is76c ? "15px" : "14px"}; text-align: center; font-weight: bold; letter-spacing: 0.5px; margin-bottom: 2px; }
      .center { text-align: center; }
      .line { border-top: 1px dashed #000; margin: 6px 0; }
      table { width: 100%; border-collapse: collapse; }
      td { font-size: ${fs}; padding: 2px 0; vertical-align: top; ${is76c ? "font-weight: 600;" : ""} }
      td.r { text-align: right; white-space: nowrap; }
      .lbl { color: ${is76c ? "#000" : "#444"}; width: 45%; }
      .saldo td { font-size: ${is76c ? "14px" : "13px"}; font-weight: bold; padding-top: 4px; }
      .item-price { text-align: right; font-weight: bold; display: block; margin-top: 1px; }
      ${is76c
        ? `@media print { @page { margin: 0; size: auto; } body { max-width: 52mm; padding: 0 3mm; print-color-adjust: exact; -webkit-print-color-adjust: exact; } }`
        : `@media print { @page { margin: 0; size: 58mm 250mm; } body { padding: 0 3mm; } }`
      }
    </style></head><body>
    <h1>AUTODECORACION 2M</h1>
    <p class="center" style="font-size:${is76c ? "11px" : "10px"};margin-bottom:6px;">Comprobante de cita</p>
    <div class="line"></div>
    <table><tbody>
      ${dateStr ? `<tr><td class="lbl">Fecha:</td><td class="r">${dateStr}</td></tr>` : ""}
      ${appt.start_time && appt.end_time ? `<tr><td class="lbl">Horario:</td><td class="r">${appt.start_time.slice(0,5)} – ${appt.end_time.slice(0,5)}</td></tr>` : ""}
    </tbody></table>
    <div class="line"></div>
    <p style="font-weight:bold;margin-bottom:4px;font-size:11px;letter-spacing:0.5px">CLIENTE</p>
    <table><tbody>
      <tr><td class="lbl">Nombre:</td><td class="r">${appt.name}</td></tr>
      ${appt.phone ? `<tr><td class="lbl">Tel:</td><td class="r">${appt.phone}</td></tr>` : ""}
      ${appt.vehicle ? `<tr><td class="lbl">Vehículo:</td><td class="r" style="word-break:break-word">${appt.vehicle}</td></tr>` : ""}
      ${appt.placa ? `<tr><td class="lbl">Placa:</td><td class="r">${appt.placa}</td></tr>` : ""}
    </tbody></table>
    ${tasks.length > 0 ? `<div class="line"></div>
    <p style="font-weight:bold;margin-bottom:4px;font-size:11px;letter-spacing:0.5px">SERVICIOS</p>
    <table><tbody>${tasksHtml}</tbody></table>` : ""}
    <div class="line"></div>
    <div style="height:5mm"></div>
    </body></html>`;
  };

  const printApptThermal = (appt: Appointment, paperWidthMm = 58) => {
    const html = buildApptReceiptHtml(appt, paperWidthMm);
    if (paperWidthMm !== 58) {
      // POS-76C: iframe oculto evita que el driver posicione el contenido en página grande
      const iframe = document.createElement("iframe");
      iframe.style.cssText = "position:fixed;top:-9999px;left:-9999px;width:320px;height:600px;border:0;";
      document.body.appendChild(iframe);
      const doc = iframe.contentDocument!;
      doc.open(); doc.write(html); doc.close();
      setTimeout(() => {
        iframe.contentWindow!.print();
        setTimeout(() => document.body.removeChild(iframe), 1000);
      }, 400);
    } else {
      const winW = Math.round(58 / 0.2646);
      const win = window.open("", "_blank", `width=${winW},height=600,toolbar=0,menubar=0`);
      if (!win) return;
      win.document.write(html);
      win.document.close();
      win.focus();
      setTimeout(() => { win.print(); win.close(); }, 300);
    }
  };

  const openPreviewAppt = (appt: Appointment) => {
    setPreviewApptHtml(buildAppointmentHtml(appt));
    setPreviewAppt(appt);
  };

  const confirmAppt = async (id: string | number) => {
    await supabase.from("appointments").update({ status: "confirmed" }).eq("id", id);
    await fetchNotesForSelectedDate();
  };

  const handleDrop = async (targetPerson: string) => {
    if (!dragging || dragging.assigned_person === targetPerson) { setDragging(null); setDropTarget(null); return; }
    const conflict = notes.some(n =>
      n.id !== dragging.id &&
      n.assigned_person === targetPerson &&
      timesOverlap(n.start_time, n.end_time, dragging.start_time, dragging.end_time)
    );
    if (conflict) {
      setErrorMessage(`${targetPerson} ya tiene una cita en ese horario.`);
      setDragging(null); setDropTarget(null); return;
    }
    const staffMember = staff.find(s => s.name === targetPerson);
    await supabase.from("appointments").update({
      assigned_person: targetPerson,
      staff_id: staffMember?.id ?? null,
    }).eq("id", dragging.id);
    setDragging(null); setDropTarget(null);
    await fetchNotesForSelectedDate();
  };

  const handleSaveNote = async (pendingTasks?: { text: string; price?: number }[], vehicleData?: { make: string; model: string; year: string }) => {
    if (saving) return;
    if (!currentTask.name.trim() || !currentTask.phone.trim() || (!currentTask.vehicle.trim() && !currentTask.vehicle_id)) { setErrorMessage("Nombre, teléfono y vehículo son obligatorios."); return; }
    if (currentTask.phone.replace(/\D/g, "").length < 8) { setErrorMessage("El teléfono debe tener al menos 8 dígitos."); return; }
    if (isNewTask && (!pendingTasks || pendingTasks.length === 0)) { setErrorMessage("Agrega al menos una tarea."); return; }
    const apptDate = isNewTask ? selectedDate : new Date(currentTask.appointment_date);
    if (currentTask.start_time && isSaturdayAfternoon(apptDate, currentTask.start_time)) {
      setErrorMessage("Los sábados cerramos a las 12:00 pm. No se pueden agendar citas después del mediodía.");
      return;
    }
    if (currentTask.start_time && currentTask.end_time && toMin(currentTask.end_time) <= toMin(currentTask.start_time)) {
      setErrorMessage("La hora de fin debe ser mayor que la hora de inicio.");
      return;
    }
    setErrorMessage("");
    setSaving(true);
    // Overlap check — skip on edit if times/person unchanged (appointment already exists in DB)
    const orig = originalTimesRef.current;
    const timesChanged = isNewTask || !orig ||
      currentTask.start_time !== orig.start_time ||
      currentTask.end_time !== orig.end_time ||
      currentTask.assigned_person !== orig.assigned_person;
    if (timesChanged && currentTask.start_time && currentTask.end_time && currentTask.assigned_person) {
      const apptDate = isNewTask ? selectedDate : new Date(currentTask.appointment_date);
      const dayStart = new Date(apptDate); dayStart.setHours(0, 0, 0, 0);
      const dayEnd = new Date(apptDate); dayEnd.setHours(23, 59, 59, 999);
      const { data: conflicts } = await supabase
        .from("appointments")
        .select("id, start_time, end_time")
        .eq("assigned_person", currentTask.assigned_person)
        .gte("appointment_date", dayStart.toISOString())
        .lte("appointment_date", dayEnd.toISOString())
        .neq("status", "cancelled");
      const filtered = (conflicts ?? []).filter(a =>
        (isNewTask || String(a.id) !== String(currentTask.id)) &&
        toMin(a.start_time) < toMin(a.end_time)
      );
      const conflicting = filtered.find(a => timesOverlap(currentTask.start_time, currentTask.end_time, a.start_time, a.end_time));
      if (conflicting) {
        setErrorMessage(`${currentTask.assigned_person} ya tiene una cita de ${conflicting.start_time?.slice(0,5)} a ${conflicting.end_time?.slice(0,5)} (ID: ${conflicting.id}).`);
        setSaving(false);
        return;
      }
    }
    // For new appointments, require end_time when start_time is set
    if (isNewTask && currentTask.start_time && !currentTask.end_time) {
      setErrorMessage("Si seleccionas hora de inicio, debes seleccionar también la hora de fin.");
      setSaving(false);
      return;
    }
    const dateLabel = format(selectedDate, "d MMM yyyy", { locale: es });
    const timeRange = currentTask.start_time ? `${currentTask.start_time}${currentTask.end_time ? `–${currentTask.end_time}` : ""}` : "";
    const createDesc = `Nueva cita — ${currentTask.name} | ${currentTask.vehicle || "Sin vehículo"} | ${dateLabel}${timeRange ? ` ${timeRange}` : ""} | ${currentTask.assigned_person}`;
    const updateDesc = `Editó cita — ${currentTask.name} | ${currentTask.vehicle || "Sin vehículo"} | ${dateLabel}${timeRange ? ` ${timeRange}` : ""} | ${currentTask.assigned_person}`;
    let customerId = currentTask.customer_id;
    let vehicleId = currentTask.vehicle_id;
    try {
      customerId = await findOrCreateCustomer(supabase, currentTask.phone, currentTask.name);
      if (customerId) {
        await supabase.from("customers").update({ name: currentTask.name, phone: currentTask.phone }).eq("id", customerId);
      }
      vehicleId = await findOrCreateVehicle(supabase, customerId, vehicleData ?? currentTask.vehicle);
      if (vehicleId && vehicleData && (vehicleData.make || vehicleData.model || vehicleData.year)) {
        await supabase.from("vehicles").update({
          make: vehicleData.make || null,
          model: vehicleData.model || null,
          year: vehicleData.year ? Number(vehicleData.year) : null,
          description: buildVehicleDescription(vehicleData.make, vehicleData.model, vehicleData.year),
        }).eq("id", vehicleId);
      }
    } catch {
      // Non-fatal: appointment still saves without customer link
    }
    if (isNewTask) {
      const result = await addNoteToSupabase({ ...currentTask, appointment_date: selectedDate.toISOString(), customer_id: customerId, vehicle_id: vehicleId });
      if (result.error) { setErrorMessage(`Error: ${result.error.message}`); setSaving(false); return; }
      const insertedId = String(result.data?.[0]?.id ?? "");
      await logAction(supabase, { table_name: "appointments", record_id: insertedId, action: "create", description: createDesc, user_email: userEmail });
      if (pendingTasks && pendingTasks.length > 0 && insertedId) {
        await supabase.from("appointment_tasks").insert(
          pendingTasks.map(t => ({ appointment_id: Number(insertedId), description: t.text, price: t.price ?? null }))
        );
      }
    } else {
      const apptId = String(currentTask.id ?? "");
      const { data: apptBefore } = await supabase.from("appointments").select("name, phone, vehicle, assigned_person, start_time, end_time, status, appointment_date, placa, description, abono").eq("id", apptId).single();
      const result = await updateNoteInSupabase({ ...currentTask, customer_id: customerId, vehicle_id: vehicleId });
      if (result.error) { setErrorMessage(`Error: ${result.error.message}`); setSaving(false); return; }
      await logAction(supabase, {
        table_name: "appointments", record_id: apptId, action: "update",
        description: updateDesc, user_email: userEmail,
        before_data: apptBefore ?? undefined,
        after_data: { name: currentTask.name, phone: currentTask.phone, vehicle: currentTask.vehicle, assigned_person: currentTask.assigned_person, start_time: currentTask.start_time, end_time: currentTask.end_time, status: currentTask.status, appointment_date: selectedDate.toISOString(), placa: currentTask.placa, description: currentTask.description, abono: currentTask.abono },
      });
    }
    if (channelRef.current && currentSlotRef.current) { channelRef.current.send({ type: "broadcast", event: "slot-reserved", payload: { action: "release", slot: currentSlotRef.current, user } }); currentSlotRef.current = null; }
    channelRef.current?.send({ type: "broadcast", event: "appointments-updated", payload: {} });
    // If scheduled from waiting list, mark as scheduled
    if (pendingWaitingIdRef.current) {
      await supabase.from("waiting_list").update({ status: "scheduled" }).eq("id", pendingWaitingIdRef.current);
      pendingWaitingIdRef.current = null;
      fetchWaitingList();
    }
    setSaving(false);
    setIsModalOpen(false);
    await fetchNotesForSelectedDate();
    setCurrentTask({ start_time: "", end_time: "", assigned_person: "", staff_id: undefined, name: "", phone: "", description: "", vehicle: "", placa: "", abono: undefined, status: "pending", appointment_date: new Date().toISOString(), customer_id: undefined, vehicle_id: undefined });
  };

  const handleMoveToWaiting = async () => {
    if (!currentTask.id) return;
    const { data: tasks } = await supabase
      .from("appointment_tasks")
      .select("description")
      .eq("appointment_id", currentTask.id);
    await supabase.from("waiting_list").insert({
      id: uuidv4(),
      name: currentTask.name,
      phone: currentTask.phone,
      vehicle: currentTask.vehicle,
      description: currentTask.description,
      status: "waiting",
      pending_tasks: (tasks ?? []).map(t => t.description),
    });
    await deleteNoteFromSupabase(currentTask.id);
    setCurrentTask({ start_time: "", end_time: "", assigned_person: "", staff_id: undefined, name: "", phone: "", description: "", vehicle: "", placa: "", abono: undefined, status: "pending", appointment_date: new Date().toISOString(), customer_id: undefined, vehicle_id: undefined });
    setIsModalOpen(false);
    fetchWaitingList();
    await fetchNotesForSelectedDate();
  };

  const handleCancelAppointment = async (reason: string) => {
    if (!currentTask.id) return;
    const { error } = await supabase
      .from("appointments")
      .update({ status: "cancelled", cancel_reason: reason || null })
      .eq("id", currentTask.id);
    if (error) { setErrorMessage(`Error: ${error.message}`); return; }
    await logAction(supabase, { table_name: "appointments", record_id: String(currentTask.id), action: "update", description: `Canceló cita — ${currentTask.name} | ${currentTask.vehicle || "Sin vehículo"}${reason ? ` | Motivo: ${reason}` : ""}`, user_email: userEmail, before_data: { name: currentTask.name, phone: currentTask.phone, vehicle: currentTask.vehicle, assigned_person: currentTask.assigned_person, start_time: currentTask.start_time, status: "confirmed" }, after_data: { name: currentTask.name, phone: currentTask.phone, vehicle: currentTask.vehicle, assigned_person: currentTask.assigned_person, start_time: currentTask.start_time, status: "cancelled", cancel_reason: reason || null } });
    channelRef.current?.send({ type: "broadcast", event: "appointments-updated", payload: {} });
    setIsModalOpen(false);
    fetchNotesForSelectedDate();
  };

  const handleDeleteNote = async (id: number | string) => {
    const appt = notes.find(n => n.id === id);
    const { error } = await deleteNoteFromSupabase(id);
    if (error) { setErrorMessage(`Error: ${error.message}`); return; }
    await logAction(supabase, { table_name: "appointments", record_id: String(id), action: "delete", description: appt ? `Eliminó cita — ${appt.name} | ${appt.vehicle || "Sin vehículo"} | ${appt.assigned_person} ${appt.start_time}` : "Eliminó cita", user_email: userEmail, before_data: appt ? { name: appt.name, phone: appt.phone, vehicle: appt.vehicle, placa: appt.placa, assigned_person: appt.assigned_person, start_time: appt.start_time, end_time: appt.end_time, status: appt.status, appointment_date: appt.appointment_date } : undefined });
    if (channelRef.current && currentSlotRef.current) { channelRef.current.send({ type: "broadcast", event: "slot-reserved", payload: { action: "release", slot: currentSlotRef.current, user } }); currentSlotRef.current = null; }
    channelRef.current?.send({ type: "broadcast", event: "appointments-updated", payload: {} });
    setIsModalOpen(false);
    fetchNotesForSelectedDate();
  };

  const selectedDateStr = format(selectedDate, "yyyy-MM-dd");
  const todayHoliday = holidays.find(h => h.date === selectedDateStr);

  const handleNewTaskClick = async (hour: string, person: string) => {
    if (todayHoliday) { setErrorMessage(`Día feriado: ${todayHoliday.name}. No se pueden agendar citas.`); return; }
    if (isSaturdayAfternoon(selectedDate, hour)) { setErrorMessage("Los sábados cerramos a las 12:00 pm. No se pueden agendar citas después del mediodía."); return; }
    originalTimesRef.current = null;
    if (user && channelRef.current) {
      const slot = `${person}-${hour}-${selectedDate.toISOString().split("T")[0]}`;
      currentSlotRef.current = slot;
      channelRef.current.send({ type: "broadcast", event: "slot-reserved", payload: { action: "reserve", slot, user } });
    }
    const prefill = pendingFromWaiting;
    if (prefill) {
      pendingWaitingIdRef.current = prefill.id;
      setPendingFromWaiting(null);
      setPendingTasksForModal((prefill.pending_tasks ?? []).map(t => ({ text: t })));
    } else {
      setPendingTasksForModal([]);
    }
    const staffMember = staff.find(s => s.name === person);
    setCurrentTask({
      ...currentTask,
      start_time: hour,
      assigned_person: person,
      staff_id: staffMember?.id,
      name: prefill?.name ?? "",
      phone: prefill?.phone ?? "",
      description: prefill?.description ?? "",
      vehicle: prefill?.vehicle ?? "",
      status: "pending",
    });
    setIsModalOpen(true);
    setIsNewTask(true);
  };

  const handleModalClose = () => {
    setErrorMessage("");
    setSaving(false);
    pendingWaitingIdRef.current = null;
    setPendingTasksForModal([]);
    if (channelRef.current && currentSlotRef.current) { channelRef.current.send({ type: "broadcast", event: "slot-reserved", payload: { action: "release", slot: currentSlotRef.current, user } }); currentSlotRef.current = null; }
    setIsModalOpen(false);
  };

  // Waiting list handlers
  const saveWaiting = async () => {
    if (!waitingForm.name.trim() || !waitingForm.phone.trim() || !waitingForm.vehicle.trim() || waitingTasks.length === 0) return;
    if (waitingForm.phone.replace(/\D/g, "").length < 8) return;
    const entryId = editingWaiting ? editingWaiting.id : uuidv4();
    const payload = { ...waitingForm, pending_tasks: waitingTasks };
    if (editingWaiting) {
      await supabase.from("waiting_list").update(payload).eq("id", entryId);
    } else {
      await supabase.from("waiting_list").insert({ id: entryId, ...payload });
    }
    setIsWaitingModalOpen(false);
    setEditingWaiting(null);
    setWaitingForm({ name: "", phone: "", vehicle: "", description: "", status: "waiting" });
    setWaitingTasks([]);
    setNewWaitingTaskText("");
    fetchWaitingList();
  };

  const deleteWaiting = async (id: string) => {
    await supabase.from("waiting_list").delete().eq("id", id);
    if (pendingFromWaiting?.id === id) setPendingFromWaiting(null);
    fetchWaitingList();
  };

  const markContacted = async () => {
    if (!contactingEntry) return;
    const updates: Record<string, string> = { status: "contacted" };
    if (contactReason.trim()) updates.description = contactReason.trim();
    await supabase.from("waiting_list").update(updates).eq("id", contactingEntry.id);
    if (pendingFromWaiting?.id === contactingEntry.id) setPendingFromWaiting(null);
    setContactingEntry(null);
    setContactReason("");
    fetchWaitingList();
  };

  const dateStr = selectedDate.toISOString().split("T")[0];
  const prevDay = () => setSelectedDate((d) => { const n = new Date(d); n.setDate(n.getDate() - 1); return n; });
  const nextDay = () => setSelectedDate((d) => { const n = new Date(d); n.setDate(n.getDate() + 1); return n; });

  if (isLoading) return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 h-full bg-white">
      <div className="relative flex items-center justify-center w-16 h-16">
        <div className="absolute w-16 h-16 rounded-full border-4 border-[#07C3F8]/20" />
        <div className="absolute w-16 h-16 rounded-full border-4 border-transparent border-t-[#07C3F8] animate-spin" />
        <div className="w-6 h-6 rounded-full bg-[#07C3F8]/10 flex items-center justify-center">
          <div className="w-2.5 h-2.5 rounded-full bg-[#07C3F8]" />
        </div>
      </div>
      <p className="text-sm text-gray-400 font-medium">Cargando agenda…</p>
    </div>
  );

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Date navigation bar */}
      <div className="flex items-center justify-between px-5 py-3 bg-white border-b border-gray-200 shrink-0">
        <h1 className="text-sm md:text-base font-semibold text-gray-900 capitalize">
          {selectedDate.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
        </h1>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            <button onClick={prevDay} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 hover:text-gray-900 transition-colors">
              <ChevronLeft size={16} />
            </button>
            <button onClick={() => setSelectedDate(new Date())} className="px-3 py-1 text-sm font-medium bg-[#07C3F8]/10 text-[#07C3F8] rounded-lg hover:bg-[#07C3F8]/20 transition-colors">
              Hoy
            </button>
            <button onClick={nextDay} className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-500 hover:text-gray-900 transition-colors">
              <ChevronRight size={16} />
            </button>
          </div>
          <div className="flex items-center gap-0.5 bg-gray-100 rounded-lg p-0.5 ml-1">
            <button
              onClick={() => setWeekView(false)}
              className={`px-3 py-1 text-sm font-medium rounded-md transition-colors ${!weekView ? "bg-white shadow-sm text-gray-900" : "text-gray-500 hover:text-gray-700"}`}
            >
              Día
            </button>
            <button
              onClick={() => setWeekView(true)}
              className={`px-3 py-1 text-sm font-medium rounded-md transition-colors ${weekView ? "bg-white shadow-sm text-gray-900" : "text-gray-500 hover:text-gray-700"}`}
            >
              Semana
            </button>
          </div>
          <button
            onClick={() => { setSettingsPhone(businessPhone); setSettingsOpen(true); }}
            title="Configurar número del negocio"
            className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition-colors ml-1"
          >
            <Settings size={16} />
          </button>
        </div>
      </div>

      {/* Main layout: calendar sidebar + content */}
      <div className="flex flex-1 overflow-hidden">
        {/* Calendar sidebar — desktop only */}
        <div className="hidden lg:flex flex-col items-center p-4 bg-gray-50 border-r border-gray-200 shrink-0">
          <DatePicker
            selected={selectedDate}
            onChange={(date) => setSelectedDate(date || new Date())}
            inline
            dayClassName={(date) => {
              const ds = format(date, "yyyy-MM-dd");
              return holidays.some(h => h.date === ds) ? "holiday-day" : "";
            }}
          />
          <div className="mt-4 w-full space-y-1.5 px-1">
            <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Estados</p>
            {[
              { bg: "bg-sky-200",     label: "Pendiente",   desc: "Sin confirmar" },
              { bg: "bg-indigo-200",  label: "Confirmada",  desc: "Cliente confirmó" },
              { bg: "bg-amber-200",   label: "En proceso",  desc: "Trabajo iniciado" },
              { bg: "bg-emerald-200", label: "Completada",  desc: "Trabajo finalizado" },
              { bg: "bg-rose-200",    label: "Entregado",   desc: "Vehículo entregado al cliente" },
              { bg: "bg-violet-200",  label: "Reservando",  desc: "Otro usuario agendando" },
            ].map(({ bg, label, desc }) => (
              <div key={label} className="flex items-center gap-2">
                <span className={`w-3 h-3 rounded-sm shrink-0 ${bg}`} />
                <div>
                  <span className="text-xs font-medium text-gray-700">{label}</span>
                  <span className="text-xs text-gray-400"> — {desc}</span>
                </div>
              </div>
            ))}
          </div>
          {!weekView && (
            <div className="mt-5 w-full space-y-2.5 px-1">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Carga del día</p>
              {dailyLoad.map(({ person, occupied, total }) => {
                const pct = total > 0 ? occupied / total : 0;
                const barColor = pct < 0.4 ? "bg-emerald-400" : pct < 0.7 ? "bg-amber-400" : "bg-red-400";
                return (
                  <div key={person}>
                    <div className="flex justify-between items-center mb-0.5">
                      <span className="text-xs font-medium text-gray-700">{person}</span>
                      <span className="text-xs text-gray-400">{occupied}/{total}</span>
                    </div>
                    <div className="h-1.5 bg-gray-200 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${Math.round(pct * 100)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Schedule grid + waiting list */}
        <div className="flex-1 overflow-auto p-4">

          {/* Holiday banner */}
          {todayHoliday && (
            <div className="mb-4 flex items-center gap-3 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
              <span className="text-lg">🎉</span>
              <p className="text-sm font-medium text-red-700">Feriado: <span className="font-bold">{todayHoliday.name}</span> — No se pueden agendar citas este día.</p>
            </div>
          )}

          {/* Pending-from-waiting banner */}
          {pendingFromWaiting && (
            <div className="mb-4 flex items-center justify-between gap-3 bg-[#07C3F8]/10 border border-[#07C3F8]/30 rounded-xl px-4 py-3">
              <p className="text-sm font-medium text-[#07C3F8]">
                Selecciona un slot para <span className="font-bold">{pendingFromWaiting.name}</span> — haz clic en cualquier celda disponible
              </p>
              <button onClick={() => setPendingFromWaiting(null)} className="shrink-0 text-[#07C3F8] hover:text-[#06aad9] transition-colors">
                <X size={16} />
              </button>
            </div>
          )}

          {/* Schedule grid (day view) or Week table */}
          {weekView ? (
            <div className="rounded-xl border border-gray-200 overflow-hidden shadow-sm mb-8">
              {weekLoading ? (
                <div className="p-8 text-center text-sm text-gray-400 animate-pulse">Cargando semana...</div>
              ) : (
                <table className="min-w-full">
                  <thead>
                    <tr className="bg-gray-50 border-b border-gray-200">
                      <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider w-28">Técnico</th>
                      {weekDays.map(day => (
                        <th key={day.toISOString()} className="px-3 py-3 text-center text-xs font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap">
                          {format(day, "EEE d", { locale: es })}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {PEOPLE.map(person => (
                      <tr key={person} className="hover:bg-gray-50 transition-colors">
                        <td className="px-4 py-3 text-sm font-medium text-gray-900">{person}</td>
                        {weekDays.map(day => {
                          const dayKey = day.toISOString().split("T")[0];
                          const count = weekData[person]?.[dayKey] ?? 0;
                          const cellStyle = count === 0
                            ? "bg-gray-100 text-gray-400"
                            : count <= 3 ? "bg-emerald-100 text-emerald-700"
                            : count <= 6 ? "bg-amber-100 text-amber-700"
                            : "bg-red-100 text-red-700";
                          return (
                            <td
                              key={dayKey}
                              className="px-3 py-3 text-center cursor-pointer hover:opacity-75 transition-opacity"
                              onClick={() => { setSelectedDate(day); setWeekView(false); }}
                            >
                              <span className={`inline-flex items-center justify-center w-8 h-8 rounded-lg text-sm font-semibold ${cellStyle}`}>
                                {count || "—"}
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-gray-200 overflow-clip shadow-sm mb-8" style={{ minWidth: `calc(72px + ${PEOPLE.length} * 160px)` }}>
              {/* Grid header */}
              <div className="grid sticky top-0 z-[50] bg-gray-50 border-b border-gray-200" style={{ gridTemplateColumns: GRID_COLS }}>
                <div className="text-center py-3 border-r border-gray-200 sticky left-0 z-[60] bg-gray-50 text-xs font-semibold text-gray-400 uppercase tracking-wider">Hora</div>
                {PEOPLE.map((person) => (
                  <div key={person} className="text-center py-3 border-r border-gray-200 last:border-r-0 text-xs font-semibold text-gray-700 uppercase tracking-wider">{person}</div>
                ))}
              </div>

              {/* Hour rows */}
              {HOURS.map((hour, hourIndex) => {
                if (selectedDate.getDay() === 6 && toMin(hour) > 720) return null;
                const isSatNoon = selectedDate.getDay() === 6 && hour === "12:00";
                return (
                <div key={hour} className={`grid last:border-b-0 ${isSatNoon ? "border-t-2 border-t-gray-400 bg-gray-100" : `border-b border-gray-100 ${hourIndex % 2 ? "bg-white" : "bg-gray-50/30"}`}`} style={{ gridTemplateColumns: GRID_COLS }}>
                  <div className="text-center text-xs py-3 border-r border-gray-200 sticky left-0 z-[40] bg-inherit font-mono flex flex-col items-center justify-center gap-0.5">
                    <span className={isSatNoon ? "text-gray-600 font-semibold" : "text-gray-400"}>{fmtTime(hour)}</span>
                    {isSatNoon && <span className="text-[9px] text-gray-400 uppercase tracking-wide">cierre</span>}
                  </div>
                  {PEOPLE.map((person) => {
                    const task = notesIndex.get(`${person}-${hour}`);
                    const isFirstHour = task && getFirstHourIndex(task.start_time) === hourIndex;
                    const isLastHour  = task && getLastHourIndex(task.end_time) === hourIndex;
                    const status = task?.status;
                    const slotKey = `${person}-${hour}-${dateStr}`;
                    const reservingUser = !task && reservingSlots[slotKey] && reservingSlots[slotKey] !== user ? reservingSlots[slotKey] : null;
                    const sm = staffMap.get(person);
                    const nextHalf = HOURS[hourIndex + 1] ?? "24:00";
                    const isLunch = !isSatNoon && !!sm?.lunch_start && !!sm?.lunch_end
                      ? timesOverlap(hour, nextHalf, sm.lunch_start, sm.lunch_end)
                      : false;

                    const accentColor =
                      status === "pending"   ? "#38bdf8"
                      : status === "confirmed" ? "#818cf8"
                      : status === "active"    ? "#fbbf24"
                      : status === "done"      ? "#34d399"
                      : status === "delivered" ? "#f43f5e"
                      : status === "cancelled" ? "#ef4444"
                      : "transparent";

                    const isDropping = dragging && dropTarget === person && person !== dragging.assigned_person;
                    const isDropConflict = isDropping && notes.some(n =>
                      n.id !== dragging!.id && n.assigned_person === person &&
                      timesOverlap(n.start_time, n.end_time, dragging!.start_time, dragging!.end_time)
                    );

                    const cellBase = "cursor-pointer border-r border-gray-100 last:border-r-0 transition-colors overflow-hidden min-w-0";
                    const cellBg = isDropConflict
                      ? "bg-red-50 border-2 border-red-300"
                      : isDropping
                      ? "bg-green-50 border-2 border-green-300"
                      : reservingUser
                      ? "bg-violet-50 hover:bg-violet-100"
                      : pendingFromWaiting && !task
                      ? "bg-green-50 hover:bg-green-100 border-dashed border-green-300"
                      : status === "pending"   ? "bg-sky-50 hover:bg-sky-100"
                      : status === "confirmed" ? "bg-indigo-50 hover:bg-indigo-100"
                      : status === "active"    ? "bg-amber-50 hover:bg-amber-100"
                      : status === "done"      ? "bg-emerald-50 hover:bg-emerald-100"
                      : status === "delivered" ? "bg-rose-50 hover:bg-rose-100"
                      : status === "cancelled" ? "bg-red-50 hover:bg-red-100"
                      : isLunch ? ""
                      : isSatNoon && !task ? "cursor-not-allowed"
                      : "hover:bg-[#07C3F8]/5";

                    return (
                      <div
                        key={`${person}-${hour}`}
                        draggable={!!task}
                        className={`group ${cellBase} ${cellBg}`}
                        onDragStart={(e) => { if (task) { e.dataTransfer.effectAllowed = "move"; setDragging(task); } }}
                        onDragEnd={() => { setDragging(null); setDropTarget(null); }}
                        onDragOver={(e) => { if (dragging && person !== dragging.assigned_person) { e.preventDefault(); setDropTarget(person); } }}
                        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropTarget(null); }}
                        onDrop={(e) => { e.preventDefault(); handleDrop(person); }}
                        onClick={() => !dragging && !isSatNoon && (task ? canEdit && (setCurrentTask(task), setIsNewTask(false), originalTimesRef.current = { start_time: task.start_time, end_time: task.end_time, assigned_person: task.assigned_person }, setIsModalOpen(true)) : canCreateNew && handleNewTaskClick(hour, person))}
                        style={{
                          minHeight: "3.25rem",
                          borderBottom: isLastHour ? `2px solid ${accentColor}` : undefined,
                          borderLeft: task ? `3px solid ${accentColor}` : undefined,
                          backgroundImage: isLunch
                            ? "repeating-linear-gradient(45deg, transparent, transparent 4px, rgba(168,85,247,0.12) 4px, rgba(168,85,247,0.12) 8px)"
                            : undefined,
                          backgroundColor: isLunch && !task ? "rgba(245,243,255,0.8)" : undefined,
                        }}
                      >
                        {isFirstHour && (
                          <div className="px-2 pt-2 pb-2 flex flex-col gap-1 min-w-0 overflow-hidden">
                            <div className="flex items-start justify-between gap-1 min-w-0">
                              <p className="text-xs font-bold truncate leading-tight text-gray-900">{task.name || "—"}</p>
                              <div className="flex items-center gap-0.5 shrink-0">
                                {status === "pending" && (
                                  <button
                                    onClick={(e) => { e.stopPropagation(); task.id != null && confirmAppt(task.id); }}
                                    title="Confirmar cita"
                                    className="w-5 h-5 rounded-full bg-indigo-100 hover:bg-indigo-200 flex items-center justify-center transition-colors"
                                  >
                                    <svg viewBox="0 0 10 10" width="10" height="10" fill="none" stroke="#6366f1" strokeWidth="1.5"><path d="M2 5l2 2 4-4"/></svg>
                                  </button>
                                )}
                                <button
                                  onClick={(e) => { e.stopPropagation(); openPreviewAppt(task); }}
                                  title="Vista previa / imprimir"
                                  className="w-5 h-5 rounded-full bg-gray-100 hover:bg-emerald-100 flex items-center justify-center transition-colors"
                                >
                                  <Printer size={10} className="text-gray-400" />
                                </button>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 min-w-0">
                              <span className="text-[11px] font-mono text-gray-500 whitespace-nowrap">{fmtTime(task.start_time)}–{fmtTime(task.end_time)}</span>
                              {task.vehicle && <span className="text-[11px] text-gray-400 truncate">· {task.vehicle}</span>}
                            </div>
                            {task.placa && <span className="text-[11px] text-gray-500 font-mono">🔖 {task.placa}</span>}
                            {(() => {
                              if (role === "tecnico") return null;
                              const total = (task.appointment_tasks ?? []).reduce((s, t) => s + (t.price ?? 0), 0);
                              if (total <= 0) return null;
                              const abono = task.abono ?? 0;
                              const saldo = Math.max(0, total - abono);
                              return (
                                <div className="flex flex-col gap-0.5 mt-0.5 border-t border-gray-100 pt-0.5">
                                  <div className="flex justify-between items-center">
                                    <span className="text-[10px] text-gray-400">Total</span>
                                    <span className="text-[11px] font-semibold text-emerald-600">₡{total.toLocaleString("es-CR")}</span>
                                  </div>
                                  {abono > 0 && (
                                    <>
                                      <div className="flex justify-between items-center">
                                        <span className="text-[10px] text-gray-400">Abono</span>
                                        <span className="text-[11px] text-blue-500">−₡{abono.toLocaleString("es-CR")}</span>
                                      </div>
                                      <div className="flex justify-between items-center border-t border-gray-100 pt-0.5">
                                        <span className="text-[10px] font-semibold text-gray-500">Saldo</span>
                                        <span className={`text-[11px] font-bold ${saldo === 0 ? "text-emerald-500" : "text-orange-500"}`}>
                                          ₡{saldo.toLocaleString("es-CR")}
                                        </span>
                                      </div>
                                    </>
                                  )}
                                </div>
                              );
                            })()}
                            {task.appointment_tasks && task.appointment_tasks.length > 0 && (
                              <ul className="space-y-0.5">
                                {task.appointment_tasks.map(t => (
                                  <li key={t.id} className="flex items-start gap-1">
                                    <span className={`mt-px shrink-0 w-2.5 h-2.5 rounded-sm border flex items-center justify-center ${t.completed ? "bg-emerald-400 border-emerald-400" : "border-gray-300 bg-white"}`}>
                                      {t.completed && <svg viewBox="0 0 8 8" width="6" height="6" fill="white"><path d="M1 4l2 2 4-4"/></svg>}
                                    </span>
                                    <span className={`text-[11px] leading-tight truncate ${t.completed ? "line-through text-gray-300" : "text-gray-600"}`}>{t.description}</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                            {task.description && <p className="text-[11px] text-gray-400 truncate leading-tight italic">{task.description}</p>}
                          </div>
                        )}
                        {reservingUser && <div className="px-2 py-1.5 text-[11px] text-violet-500 font-medium truncate">Agendando… ({reservingUser})</div>}
                        {isLunch && !reservingUser && (
                          <div className="px-1.5 py-0.5 mx-1.5 mb-1 inline-flex items-center gap-1 rounded-full bg-purple-100 border border-purple-200">
                            <span className="text-[10px]">🍽</span>
                            <span className="text-[10px] text-purple-600 font-semibold">Almuerzo</span>
                          </div>
                        )}
                        {pendingFromWaiting && !task && !reservingUser && (
                          <div className="hidden group-hover:flex px-2 py-1.5 items-center justify-center text-[11px] text-green-600 font-medium h-full">+ Agendar aquí</div>
                        )}
                      </div>
                    );
                  })}
                </div>
                );
              })}
            </div>
          )}

          {/* Waiting list */}
          {(role === "admin" || role === "asistente") && <div>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold text-gray-900">Lista de espera</h2>
                <span className="bg-gray-100 text-gray-500 text-xs font-semibold px-2 py-0.5 rounded-full">{waitingList.length}</span>
              </div>
              <button
                onClick={() => { setEditingWaiting(null); setWaitingForm({ name: "", phone: "", vehicle: "", description: "", status: "waiting" }); setWaitingTasks([]); setNewWaitingTaskText(""); setIsWaitingModalOpen(true); }}
                className="flex items-center gap-2 bg-[#07C3F8] hover:bg-[#06aad9] text-white font-semibold px-3 py-2 text-sm rounded-xl shadow-sm transition-colors"
              >
                <Plus size={14} /> Agregar
              </button>
            </div>

            {waitingList.length === 0 ? (
              <div className="bg-white border-2 border-dashed border-gray-200 rounded-2xl p-10 text-center text-gray-400 text-sm">
                No hay clientes en lista de espera
              </div>
            ) : (
              <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="min-w-full">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-200">
                        <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider w-8">#</th>
                        {["Nombre", "Teléfono", "Vehículo", "Tareas", "Notas", "Registrado", "Estado", ""].map(h => (
                          <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {waitingList.map((entry, idx) => (
                        <tr key={entry.id} className={`transition-colors ${pendingFromWaiting?.id === entry.id ? "bg-[#07C3F8]/5" : "hover:bg-gray-50"}`}>
                          <td className="px-4 py-3 text-sm text-gray-400 font-mono">{idx + 1}</td>
                          <td className="px-4 py-3 text-sm font-medium text-gray-900">{entry.name}</td>
                          <td className="px-4 py-3 text-sm text-gray-500">
                            <div className="flex items-center gap-1.5">
                              <span>{entry.phone}</span>
                              {entry.phone && (
                                <a href={waUrl(entry.phone)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp a ${entry.name}`} className="shrink-0 opacity-60 hover:opacity-100 transition-opacity">
                                  <WaIcon />
                                </a>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-sm text-gray-500">{entry.vehicle}</td>
                          <td className="px-4 py-3">
                            {(entry.pending_tasks ?? []).length === 0 ? (
                              <span className="text-xs text-gray-300">—</span>
                            ) : (
                              <ul className="space-y-0.5">
                                {(entry.pending_tasks ?? []).map((t, i) => (
                                  <li key={i} className="flex items-center gap-1.5">
                                    <span className="w-1.5 h-1.5 rounded-full bg-gray-300 shrink-0" />
                                    <span className="text-xs text-gray-600 whitespace-nowrap">{t}</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </td>
                          <td className="px-4 py-3 text-sm text-gray-500 max-w-xs truncate">{entry.description}</td>
                          <td className="px-4 py-3 text-sm text-gray-400 whitespace-nowrap">
                            {format(new Date(entry.created_at), "dd/MM/yyyy", { locale: es })}
                          </td>
                          <td className="px-4 py-3">
                            <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-semibold ${waitingStatusStyle[entry.status]}`}>
                              {waitingStatusLabel[entry.status]}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => setPendingFromWaiting(pendingFromWaiting?.id === entry.id ? null : entry)}
                                title="Agendar"
                                className={`p-1.5 rounded-lg transition-colors ${pendingFromWaiting?.id === entry.id ? "text-[#07C3F8] bg-[#07C3F8]/10" : "text-gray-400 hover:text-[#07C3F8] hover:bg-[#07C3F8]/10"}`}
                              >
                                <CalendarPlus size={14} />
                              </button>
                              <button
                                onClick={() => { setContactingEntry(entry); setContactReason(""); }}
                                title="Marcar como contactado"
                                className="p-1.5 rounded-lg text-gray-400 hover:text-blue-600 hover:bg-blue-50 transition-colors"
                              >
                                <PhoneCall size={14} />
                              </button>
                              <button
                                onClick={() => { setEditingWaiting(entry); setWaitingForm({ name: entry.name, phone: entry.phone, vehicle: entry.vehicle, description: entry.description, status: entry.status }); setWaitingTasks(entry.pending_tasks ?? []); setNewWaitingTaskText(""); setIsWaitingModalOpen(true); }}
                                className="p-1.5 rounded-lg text-gray-400 hover:text-[#07C3F8] hover:bg-[#07C3F8]/10 transition-colors"
                              >
                                <Edit size={14} />
                              </button>
                              <button
                                onClick={() => deleteWaiting(entry.id)}
                                className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>}

        </div>
      </div>

      {isModalOpen && (
        <TaskModal isOpen={isModalOpen} onClose={handleModalClose} onSave={handleSaveNote} task={currentTask} setTask={setCurrentTask} isNewTask={isNewTask} onDelete={canEdit && role !== "tecnico" ? handleDeleteNote : undefined} hideFinancials={role === "tecnico"} readOnly={role === "tecnico" && !isNewTask} errorMessage={errorMessage} businessPhone={businessPhone} appointmentDate={selectedDate} supabase={supabase} initialPendingTasks={pendingTasksForModal} onMoveToWaiting={!isNewTask ? handleMoveToWaiting : undefined} staffList={PEOPLE} onCancel={!isNewTask ? handleCancelAppointment : undefined} saving={saving} onPrint={!isNewTask && currentTask ? () => openPreviewAppt(currentTask as Appointment) : undefined} />
      )}

      {/* Appointment preview modal */}
      {previewAppt && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl flex flex-col overflow-hidden max-h-[90vh]" style={{ width: "700px" }}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 bg-gray-50 shrink-0">
              <h2 className="text-base font-semibold text-gray-900">Vista previa — {previewAppt.name}</h2>
              <button onClick={() => setPreviewAppt(null)} className="text-gray-400 hover:text-gray-700 p-1.5 rounded-lg hover:bg-gray-200 transition-colors">
                <X size={16} />
              </button>
            </div>
            <div className="overflow-y-auto flex-1 bg-gray-100 p-4 flex justify-center">
              <iframe
                srcDoc={previewApptHtml}
                title="Vista previa comprobante"
                style={{ width: "620px", minHeight: "500px", border: "1px solid #e5e7eb", background: "#fff", borderRadius: "4px" }}
                onLoad={e => {
                  const iframe = e.currentTarget;
                  const body = iframe.contentDocument?.body;
                  if (body) iframe.style.height = body.scrollHeight + 32 + "px";
                }}
              />
            </div>
            <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-100 bg-gray-50 shrink-0">
              <button onClick={() => setPreviewAppt(null)} className="px-4 py-2 text-sm font-medium rounded-xl text-gray-600 hover:bg-gray-100 transition-colors">
                Cerrar
              </button>
              <button
                onClick={() => { setPreviewAppt(null); printApptThermal(previewAppt, 58); }}
                className="flex items-center gap-2 px-3 py-2 text-sm font-semibold rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white transition-colors"
              >
                <Printer size={14} /> POS08
              </button>
              <button
                onClick={() => { setPreviewAppt(null); printApptThermal(previewAppt, 80); }}
                className="flex items-center gap-2 px-3 py-2 text-sm font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
              >
                <Printer size={14} /> POS-76C
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings modal */}
      {settingsOpen && (
        <Modal isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} title="Configuración">
          <div className="space-y-4">
            <div>
              <label className={lbl}>Número del negocio (WhatsApp)</label>
              <input
                className={inp}
                placeholder="Ej: 88001122 o 50688001122"
                value={settingsPhone}
                onChange={e => setSettingsPhone(e.target.value)}
              />
              <p className="text-xs text-gray-400 mt-1.5">Se incluye en el mensaje de confirmación de citas.</p>
            </div>
            <div className="flex justify-end pt-2">
              <button
                onClick={async () => {
                  await setAppSetting("business_phone", settingsPhone);
                  setBusinessPhone(settingsPhone);
                  setSettingsOpen(false);
                }}
                className="px-5 py-2 text-sm font-semibold rounded-xl bg-[#07C3F8] hover:bg-[#06aad9] text-white transition-colors"
              >
                Guardar
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Waiting list add/edit modal */}
      {isWaitingModalOpen && (
        <Modal isOpen={isWaitingModalOpen} onClose={() => { setIsWaitingModalOpen(false); setEditingWaiting(null); setWaitingTasks([]); setNewWaitingTaskText(""); }} title={editingWaiting ? "Editar cliente" : "Agregar a lista de espera"}>
          <div className="space-y-3">
            {/* Teléfono + WA */}
            <div>
              <label className={lbl}>Teléfono</label>
              <div className="flex items-center gap-2">
                <input className={inp} value={waitingForm.phone} onChange={e => setWaitingForm({ ...waitingForm, phone: e.target.value })} />
                {waitingForm.phone && (
                  <a
                    href={waUrl(waitingForm.phone)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="WhatsApp"
                    className="shrink-0 flex items-center justify-center w-9 h-9 rounded-xl bg-[#25D366]/10 hover:bg-[#25D366]/20 transition-colors"
                  >
                    <WaIcon />
                  </a>
                )}
              </div>
            </div>
            {/* Nombre */}
            <div><label className={lbl}>Nombre</label><input className={inp} value={waitingForm.name} onChange={e => setWaitingForm({ ...waitingForm, name: e.target.value })} /></div>
            {/* Vehículo */}
            <div><label className={lbl}>Vehículo</label><input className={inp} value={waitingForm.vehicle} onChange={e => setWaitingForm({ ...waitingForm, vehicle: e.target.value })} /></div>
            {/* Tareas */}
            <div className="border-t border-gray-100 pt-3">
              <div className="flex items-center gap-2 mb-3">
                <span className="text-xs font-semibold uppercase tracking-wide text-gray-500 flex-1">Tareas</span>
                <input
                  type="text"
                  value={newWaitingTaskText}
                  onChange={e => setNewWaitingTaskText(e.target.value)}
                  onKeyDown={e => {
                    if (e.key !== "Enter") return;
                    const text = newWaitingTaskText.trim();
                    if (text) { setWaitingTasks(prev => [...prev, text]); setNewWaitingTaskText(""); }
                  }}
                  placeholder="Nueva tarea…"
                  className="flex-1 text-sm border border-gray-200 rounded-lg px-2 py-1 focus:outline-none focus:ring-1 focus:ring-[#07C3F8]"
                />
                <button
                  onClick={() => {
                    const text = newWaitingTaskText.trim();
                    if (text) { setWaitingTasks(prev => [...prev, text]); setNewWaitingTaskText(""); }
                  }}
                  disabled={!newWaitingTaskText.trim()}
                  className="p-1.5 rounded-lg bg-[#07C3F8] text-white hover:bg-[#06aad9] disabled:opacity-40 transition-colors"
                  aria-label="Agregar tarea"
                >
                  <Plus size={16} />
                </button>
              </div>
              {waitingTasks.length === 0 ? (
                <p className="text-xs text-gray-400 text-center py-2">Sin tareas aún</p>
              ) : (
                <ul className="space-y-2">
                  {waitingTasks.map((text, idx) => (
                    <li key={idx} className="flex items-center gap-2">
                      <span className="flex-1 text-sm text-gray-700">{text}</span>
                      <button
                        onClick={() => setWaitingTasks(prev => prev.filter((_, i) => i !== idx))}
                        className="shrink-0 p-1.5 rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50 transition-colors"
                        aria-label="Eliminar tarea"
                      >
                        <Trash2 size={16} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {/* Estado */}
            <div>
              <label className={lbl}>Estado</label>
              <select className={inp} value={waitingForm.status} onChange={e => setWaitingForm({ ...waitingForm, status: e.target.value as WaitingEntry["status"] })}>
                <option value="waiting">En espera</option>
                <option value="contacted">Contactado</option>
              </select>
            </div>
            {/* Notas */}
            <div><label className={lbl}>Notas</label><textarea className={inp} value={waitingForm.description} onChange={e => setWaitingForm({ ...waitingForm, description: e.target.value })} /></div>
            {/* Footer */}
            <div className="flex justify-end gap-2 pt-2">
              {editingWaiting && (
                <button onClick={() => { deleteWaiting(editingWaiting.id); setIsWaitingModalOpen(false); setEditingWaiting(null); setWaitingTasks([]); }} className="px-4 py-2 text-sm font-medium rounded-xl bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 transition-colors">
                  Eliminar
                </button>
              )}
              <button
                onClick={saveWaiting}
                disabled={!waitingForm.name.trim() || !waitingForm.phone.trim() || !waitingForm.vehicle.trim() || waitingTasks.length === 0}
                className="px-5 py-2 text-sm font-semibold rounded-xl bg-[#07C3F8] hover:bg-[#06aad9] text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Guardar
              </button>
            </div>
          </div>
        </Modal>
      )}

      {errorMessage && !isModalOpen && (
        <div className="text-red-600 text-center p-3 bg-red-50 border-t border-red-200 text-sm shrink-0">{errorMessage}</div>
      )}

      {contactingEntry && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6">
            <div className="flex items-center justify-center w-12 h-12 rounded-full bg-blue-100 mx-auto mb-4">
              <PhoneCall size={22} className="text-blue-600" />
            </div>
            <h2 className="text-base font-semibold text-gray-900 text-center mb-1">¿Marcar como contactado?</h2>
            <p className="text-sm text-gray-500 text-center mb-4">
              <span className="font-medium text-gray-700">{contactingEntry.name}</span> saldrá de la lista de espera.
            </p>
            <div className="mb-5">
              <label className={lbl}>Motivo / nota <span className="text-gray-400 font-normal">(opcional)</span></label>
              <textarea
                rows={3}
                className="w-full text-sm border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-blue-300 resize-none"
                placeholder="Ej: Se acordó reagendar para la próxima semana..."
                value={contactReason}
                onChange={e => setContactReason(e.target.value)}
              />
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => { setContactingEntry(null); setContactReason(""); }}
                className="flex-1 py-2.5 text-sm font-medium rounded-xl bg-gray-100 text-gray-600 border border-gray-200 hover:bg-gray-200 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={markContacted}
                className="flex-1 py-2.5 text-sm font-semibold rounded-xl bg-blue-500 hover:bg-blue-600 text-white transition-colors"
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Agenda;
