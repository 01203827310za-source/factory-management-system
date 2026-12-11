// ============================================
// Late waybills: orders shipped with the courier («لم يتم الصرف») whose money hasn't come in after N days.
// Shipping day = the first SHIP movement of the order (written when it left the factory); orders older than
// the movement ledger fall back to the day the order was created.
// ============================================

export const LATE_AFTER_DAYS = Number(process.env.LATE_WAYBILL_DAYS ?? 10);

export interface LateWaybill {
  sale_id: number;
  order_number: string;
  client: string;
  phone: string;
  shipping_number: string;
  shipped_on: string;
  days: number;
  due: number; // still to collect from the courier
}

type SaleRow = {
  id: number; order_number: string; client: string; mobile?: string | null; order_status: string;
  awaiting_stock?: boolean | null; shipping_number?: string | null; invoice_value: number;
  deposit_paid?: number | null; shipping_collected?: number | null; created_at: Date | string;
};
type MoveRow = { sale_id: number; movement_type: string; created_at: Date | string };

const cairoYmd = (d: Date | string) => new Date(new Date(d).getTime() + 2 * 3600_000).toISOString().slice(0, 10);
const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000);

export function lateWaybills(sales: SaleRow[], moves: MoveRow[], today: string, after = LATE_AFTER_DAYS): LateWaybill[] {
  const firstShip = new Map<number, string>();
  for (const m of moves) {
    if (m.movement_type !== 'SHIP') continue;
    const d = cairoYmd(m.created_at);
    const prev = firstShip.get(m.sale_id);
    if (!prev || d < prev) firstShip.set(m.sale_id, d);
  }
  const out: LateWaybill[] = [];
  for (const s of sales) {
    if (s.order_status !== 'لم يتم الصرف' || s.awaiting_stock) continue;
    const due = Math.round((Number(s.invoice_value) || 0) - (Number(s.deposit_paid) || 0) - (Number(s.shipping_collected) || 0));
    if (due <= 0) continue; // fully paid up front: nothing to wait for
    const shipped = firstShip.get(s.id) ?? cairoYmd(s.created_at);
    const d = days(shipped, today);
    if (d < after) continue;
    out.push({
      sale_id: s.id, order_number: s.order_number, client: String(s.client ?? '').split(' - ')[0].split('[')[0].trim(),
      phone: String(s.mobile ?? ''), shipping_number: String(s.shipping_number ?? ''), shipped_on: shipped, days: d, due,
    });
  }
  return out.sort((a, b) => b.days - a.days);
}

export function lateWaybillsMessage(list: LateWaybill[]) {
  if (!list.length) return null;
  const total = list.reduce((n, l) => n + l.due, 0);
  const lines = list.slice(0, 5).map(l => `${l.order_number} ${l.client} — ${l.due.toLocaleString('en-US')} ج • بقاله ${l.days} يوم (${l.shipping_number || 'من غير بوليصة'})`);
  if (list.length > 5) lines.push(`+ ${list.length - 5} بوليصة تانية`);
  return {
    title: `🚚 ${list.length} بوليصة متأخرة عند شركة الشحن — ${total.toLocaleString('en-US')} ج`,
    body: lines.join('\n'),
    url: '/#dashboard',
    tag: 'late-waybills',
  };
}
