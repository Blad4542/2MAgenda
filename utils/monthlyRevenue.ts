export function buildMonthlyRevenue(
  appointments: Array<{ id: string; appointment_date: string }>,
  priceMap: Record<string, number>,
  today: Date
): Array<{ month: string; ingresos: number }> {
  const monthlyMap: Record<string, number> = {};
  for (let i = 5; i >= 0; i--) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    const key = d.toLocaleDateString("es-CR", { month: "short", year: "2-digit" });
    monthlyMap[key] = 0;
  }
  for (const a of appointments) {
    const d = new Date(a.appointment_date);
    const key = d.toLocaleDateString("es-CR", { month: "short", year: "2-digit" });
    if (key in monthlyMap) {
      monthlyMap[key] += priceMap[a.id] ?? 0;
    }
  }
  return Object.entries(monthlyMap).map(([month, ingresos]) => ({ month, ingresos }));
}
