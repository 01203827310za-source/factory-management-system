// ============================================
// صافي المبيعات — what was sold minus what came back.
//   • money: refunds are recorded as expenses whose statement says «مرتجع» (so profit already counts them —
//     never subtract them from profit again); net sales = sales that left the factory − those refunds
//   • pieces: every return row (with or without an order number) comes off the pieces sold, per model / colour
//   • per marketer / client: only returns tied to an order number can be credited back to that order's
//     marketer / client, valued at the order's average price per piece (sales don't store a price per line)
// ============================================

const AR = '٠١٢٣٤٥٦٧٨٩';
export const orderKey = (n: string | null | undefined) =>
  String(n ?? '').replace(/[٠-٩]/g, d => String(AR.indexOf(d))).replace(/\s+/g, '').trim();

type ExpenseRow = { statement: string; amount_out: number; amount_in?: number; date?: string };
/** Money paid back to customers for returns (expenses whose statement mentions «مرتجع»). */
export function refundsPaid(expenses: ExpenseRow[], from?: string, to?: string): number {
  return expenses
    .filter(e => /مرتجع/.test(e.statement || '') && (!from || (e.date ?? '') >= from) && (!to || (e.date ?? '') <= to))
    .reduce((n, e) => n + (Number(e.amount_out) || 0) - (Number(e.amount_in) || 0), 0);
}

type SaleRow = { order_number: string; invoice_value: number; [k: string]: unknown };
type ReturnRow = { order_number: string; model_code: string; model_color: string; model_qty: number; date?: string };

const pieces = (s: SaleRow) => {
  let n = 0;
  for (let i = 1; i <= 10; i++) n += Number(s[`model${i}_qty`]) || 0;
  return n;
};

/** Value of the returned pieces per order (order key → money), at the order's average price per piece; never above the invoice. */
export function returnValueByOrder(sales: SaleRow[], returns_: ReturnRow[]): Map<string, { qty: number; value: number }> {
  const byOrder = new Map<string, SaleRow>();
  for (const s of sales) { const k = orderKey(s.order_number); if (k) byOrder.set(k, s); }
  const out = new Map<string, { qty: number; value: number }>();
  for (const r of returns_) {
    const k = orderKey(r.order_number);
    const s = k ? byOrder.get(k) : undefined;
    if (!s || !(r.model_qty > 0)) continue;
    const total = pieces(s);
    if (!total) continue;
    const cur = out.get(k) ?? { qty: 0, value: 0 };
    cur.qty += r.model_qty;
    cur.value = Math.min(s.invoice_value, Math.round((cur.qty * s.invoice_value) / total));
    out.set(k, cur);
  }
  return out;
}

/** Returned pieces per model code (trimmed, lower-case) and colour, optionally within a date range (by the return's date). */
export function returnedPieces(returns_: ReturnRow[], from?: string, to?: string) {
  const out = new Map<string, { qty: number; colors: Map<string, number> }>();
  for (const r of returns_) {
    if (!(r.model_qty > 0) || !r.model_code) continue;
    const d = r.date ?? '';
    if ((from && d < from) || (to && d > to)) continue;
    const k = r.model_code.trim().toLowerCase();
    const e = out.get(k) ?? { qty: 0, colors: new Map<string, number>() };
    e.qty += r.model_qty;
    const c = (r.model_color || '').trim();
    e.colors.set(c, (e.colors.get(c) ?? 0) + r.model_qty);
    out.set(k, e);
  }
  return out;
}
