export function getStockStatusLabel(items: Array<{ quantity: number | null }>): string {
  if (items.length === 0) return "Todo en stock";
  const outOfStock = items.filter(b => (b.quantity ?? 0) === 0).length;
  const lowStock = items.filter(b => (b.quantity ?? 0) > 0).length;
  if (outOfStock > 0 && lowStock > 0) return "Agotadas o con stock bajo";
  if (outOfStock > 0) return "Referencias agotadas";
  return "Stock bajo";
}
