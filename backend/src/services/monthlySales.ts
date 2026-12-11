// ============================================
// «المبيعات الشهرية حسب الموديل» — pieces sold per model in a month, from orders whose CURRENT status is «تم الصرف».
//
// Month of a sale = the day the shipping company's payout was recorded (sales.shipping_collected_date): it is set when the order
// reaches «تم الصرف», cleared if it leaves that status, and is the same date the monthly charity uses (collectionMonth).
// Orders from before that column existed have no date; they fall back to the creation day and are counted as `estimated`.
//
// Pieces come straight from the order lines (model{i}_qty, every slot). Money, reservations, shipped-but-unpaid, prepared and cancelled
// orders never contribute. The report is derived from the final order data on every request, so editing or cancelling an
// order changes it with no extra bookkeeping. The orders carry no size field, so there is no size breakdown.
// ============================================
import type { Sale } from '@prisma/client';
import { collectionMonth } from './charity';
import { saleLinesOf } from '../utils/saleLines';
import { returnedPieces } from './salesReturns';

/** ORDERED pieces per line (sales view): includes the sales-only extra that stock never sees. */
const orderedSlots = (s: Sale) => saleLinesOf(s as unknown as Record<string, unknown>)
  .filter(l => l.code && l.qty > 0).map(({ code, qty, color }) => ({ code, qty, color }));

export const STATUS_PAID_OUT = 'تم الصرف';

export type ModelSalesRow = {
  model_code: string;
  model_name: string;
  qty: number;
  order_count: number;
  all_time_qty: number;
  /** pieces that came back in the month (by the return's date); qty above is already net of them */
  returned_qty: number;
  colors: { color: string; qty: number }[];
};

export type MonthlyModelSales = {
  month: string;
  rows: ModelSalesRow[];
  total_qty: number;
  order_count: number;
  total_returned: number;
  estimated_orders: number;
  available_months: string[];
};

const key = (s: string) => s.trim().toLowerCase();

export function monthlySalesByModel(sales: Sale[], month: string, modelNames: Map<string, string> = new Map(),
  returns_: { order_number: string; model_code: string; model_color: string; model_qty: number; date: string }[] = []): MonthlyModelSales {
  const paid = sales.filter(s => s.order_status === STATUS_PAID_OUT);
  const rows = new Map<string, ModelSalesRow & { orders: Set<number>; colorMap: Map<string, number> }>();
  const months = new Set<string>();
  const monthOrders = new Set<number>();
  let estimated = 0;

  for (const s of paid) {
    const { month: m, estimated: est } = collectionMonth(s);
    months.add(m);
    const inMonth = m === month;
    if (inMonth) { monthOrders.add(s.id); if (est) estimated += 1; }
    for (const slot of orderedSlots(s)) {
      const k = key(slot.code);
      const row = rows.get(k) ?? { model_code: slot.code.trim(), model_name: modelNames.get(k) ?? '', qty: 0, order_count: 0, all_time_qty: 0, returned_qty: 0, colors: [], orders: new Set<number>(), colorMap: new Map<string, number>() };
      row.all_time_qty += slot.qty;
      if (inMonth) {
        row.qty += slot.qty;
        row.orders.add(s.id);
        const c = slot.color.trim();
        row.colorMap.set(c, (row.colorMap.get(c) ?? 0) + slot.qty);
      }
      rows.set(k, row);
    }
  }

  // Returns come off the pieces sold: all of them off the all-time count, the month's (by return date) off the month.
  const [y, mm] = month.split('-').map(Number);
  const monthEnd = `${month}-${String(new Date(Date.UTC(y, mm, 0)).getUTCDate()).padStart(2, '0')}`;
  const inMonthRet = returnedPieces(returns_, `${month}-01`, monthEnd);
  for (const [k, e] of returnedPieces(returns_)) {
    const row = rows.get(k) ?? { model_code: k, model_name: modelNames.get(k) ?? '', qty: 0, order_count: 0, all_time_qty: 0, returned_qty: 0, colors: [], orders: new Set<number>(), colorMap: new Map<string, number>() };
    row.all_time_qty -= e.qty;
    const m = inMonthRet.get(k);
    if (m) {
      row.qty -= m.qty; row.returned_qty += m.qty;
      for (const [c, q] of m.colors) row.colorMap.set(c, (row.colorMap.get(c) ?? 0) - q);
    }
    rows.set(k, row);
  }

  const out: ModelSalesRow[] = [...rows.values()]
    .filter(r => r.qty !== 0 || r.returned_qty > 0)
    .map(({ orders, colorMap, ...r }) => ({
      ...r, order_count: orders.size,
      colors: [...colorMap.entries()].filter(([, qty]) => qty !== 0).map(([color, qty]) => ({ color, qty })).sort((a, b) => b.qty - a.qty),
    }))
    .sort((a, b) => b.qty - a.qty || a.model_code.localeCompare(b.model_code));

  return {
    month, rows: out,
    total_qty: out.reduce((n, r) => n + r.qty, 0),
    total_returned: out.reduce((n, r) => n + r.returned_qty, 0),
    order_count: monthOrders.size,
    estimated_orders: estimated,
    available_months: [...months].sort().reverse(),
  };
}
