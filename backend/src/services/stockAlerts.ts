// ============================================
// What the owner's phone is told (pure — the scheduler loads the data, tests feed fixtures):
//   • low stock: a model+colour that is selling (or that an order is waiting for) and has < 2 series free
//   • big stock: lots of pieces that barely move → advice on what to push
//   • the orders being prepared, each ready or short
// Stock figures come from computeStockPositions (the same numbers the stock screen shows).
// ============================================

import { saleSlots, type StockContext } from './readyStockPositions';

export const LOW_STOCK_PIECES = 8;        // two series
export const BIG_STOCK_PIECES = 40;       // ten series
export const BIG_STOCK_COVER_DAYS = 45;   // at the current pace it would take 1.5 months to sell
export const VELOCITY_DAYS = 14;
export const MOVING_DAYS = 30;            // sold something in the last month → it's a live item

export interface StockLine {
  key: string;
  code: string;
  name: string;       // e.g. "هودي"
  color: string;
  available: number;  // free to sell now
  pending: number;    // orders still waiting for pieces that don't exist
  sold14: number;
  sold30: number;
  unit_cost: number;
  cover_days: number | null; // available ÷ daily pace; null when nothing sold
}

export interface PreparingOrder {
  sale_id: number;
  order_number: string;
  client: string;
  pieces: number;
  short: number;      // pieces still to be produced
  days_waiting: number;
}

type SaleRow = { id: number; order_number: string; client: string; order_status: string; created_at: Date | string; [k: string]: unknown };

const dayMs = 86400_000;
const cairoYmd = (d: Date | string) => new Date(new Date(d).getTime() + 2 * 3600_000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / dayMs);
const cleanName = (s: string) => String(s ?? '').split(' - ')[0].split('[')[0].trim();

/** One line per model+colour, with how fast it sells. */
export function stockLines(ctx: StockContext, sales: SaleRow[], today: string): StockLine[] {
  const lines = new Map<string, StockLine>();
  for (const p of ctx.positions) {
    const l = lines.get(p.key) ?? {
      key: p.key, code: p.row.model_code, name: p.row.product_name || p.row.model_code, color: p.row.color || '',
      available: 0, pending: 0, sold14: 0, sold30: 0, unit_cost: Number(p.row.cost_per_piece) || 0, cover_days: null,
    };
    l.available += Math.max(0, p.available);
    lines.set(p.key, l);
  }
  for (const [key, pending] of ctx.pendingByKey) {
    const l = lines.get(key);
    if (l) l.pending = pending;
  }
  for (const s of sales) {
    if (s.order_status === 'تم الإلغاء') continue;
    const age = daysBetween(cairoYmd(s.created_at), today);
    if (age < 0 || age >= MOVING_DAYS) continue;
    for (const slot of saleSlots(s)) {
      const l = lines.get(ctx.keyOf(slot.code, slot.color));
      if (!l) continue;
      l.sold30 += slot.qty;
      if (age < VELOCITY_DAYS) l.sold14 += slot.qty;
    }
  }
  for (const l of lines.values()) {
    l.cover_days = l.sold14 > 0 ? Math.round(l.available / (l.sold14 / VELOCITY_DAYS)) : null;
  }
  return [...lines.values()];
}

/** Selling items about to run out, and anything an order is waiting for. Worst first. */
export function lowStock(lines: StockLine[]): StockLine[] {
  return lines
    .filter(l => l.pending > 0 || (l.available < LOW_STOCK_PIECES && l.sold30 > 0))
    .sort((a, b) => b.pending - a.pending || a.available - b.available || b.sold14 - a.sold14);
}

/** Lots of pieces that will take long to sell at the current pace. Most money tied up first. */
export function bigStock(lines: StockLine[]): StockLine[] {
  return lines
    .filter(l => l.available >= BIG_STOCK_PIECES && (l.cover_days === null || l.cover_days > BIG_STOCK_COVER_DAYS))
    .sort((a, b) => b.available * b.unit_cost - a.available * a.unit_cost);
}

/** Selling fast and will run out within two weeks — worth a production run. */
export function fastMovers(lines: StockLine[]): StockLine[] {
  return lines
    .filter(l => l.sold14 >= LOW_STOCK_PIECES && l.cover_days !== null && l.cover_days < VELOCITY_DAYS)
    .sort((a, b) => b.sold14 - a.sold14);
}

export function preparingOrders(ctx: StockContext, sales: SaleRow[], today: string): PreparingOrder[] {
  return sales
    .filter(s => s.order_status === 'تم الحجز')
    .map(s => {
      const alloc = ctx.allocations.get(s.id);
      const pieces = saleSlots(s).reduce((n, x) => n + x.qty, 0);
      return {
        sale_id: s.id,
        order_number: s.order_number,
        client: cleanName(s.client),
        pieces,
        short: alloc?.pending ?? 0,
        days_waiting: Math.max(0, daysBetween(cairoYmd(s.created_at), today)),
      };
    })
    .filter(o => o.pieces > 0)
    .sort((a, b) => b.days_waiting - a.days_waiting);
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const label = (l: StockLine) => `${l.name} ${l.color}`.trim();

export interface PushMessage { title: string; body: string; url: string; tag: string; }

export function preparingMessage(orders: PreparingOrder[]): PushMessage | null {
  if (orders.length === 0) return null;
  const ready = orders.filter(o => o.short === 0).length;
  const lines = orders.slice(0, 6).map(o =>
    `${o.order_number} ${o.client} — ${o.pieces} قطعة ${o.short ? `(ناقص ${o.short})` : '✓ جاهز'}${o.days_waiting >= 3 ? ` • بقاله ${o.days_waiting} يوم` : ''}`);
  if (orders.length > 6) lines.push(`+ ${orders.length - 6} أوردر تاني`);
  return {
    title: `📦 ${orders.length} أوردر في التجهيز — ${ready} جاهز للشحن`,
    body: lines.join('\n'),
    url: '/#sales',
    tag: 'daily-preparing',
  };
}

/** `planLine` (from the production plan) replaces the simpler «fast movers» line when given. */
export function stockAdviceMessage(lines: StockLine[], planLine?: string | null): PushMessage | null {
  const low = lowStock(lines).slice(0, 4);
  const big = bigStock(lines).slice(0, 3);
  const fast = planLine ? [] : fastMovers(lines).filter(f => !low.some(l => l.key === f.key)).slice(0, 2);
  const parts: string[] = [];
  if (planLine) parts.push(planLine);
  if (low.length) parts.push(`⚠️ قرب يخلص: ${low.map(l => `${label(l)} (${l.available}${l.pending ? ` وناقص ${l.pending}` : ''})`).join('، ')}`);
  if (fast.length) parts.push(`🔥 بيتباع بسرعة — جهّز تشغيلة: ${fast.map(l => `${label(l)} (باقي ${l.available}، اتباع ${l.sold14} في أسبوعين)`).join('، ')}`);
  if (big.length) parts.push(`💡 ركّز على بيع: ${big.map(l => `${label(l)} ${l.available} قطعة ≈ ${fmt(l.available * l.unit_cost)} ج واقفين${l.cover_days ? ` (تخلص في ${l.cover_days} يوم)` : ' (ما اتباعش منه في أسبوعين)'}`).join('، ')}`);
  if (!parts.length) return null;
  return { title: '📊 المخزون النهارده', body: parts.join('\n'), url: planLine ? '/#production-plan' : '/#ready-stock', tag: 'daily-stock' };
}

/** Immediate alert for items that just became low (the caller drops keys already alerted in the last day). */
export function lowStockAlert(newlyLow: StockLine[]): PushMessage | null {
  if (!newlyLow.length) return null;
  const shown = newlyLow.slice(0, 5).map(l =>
    `${label(l)}: فاضل ${l.available}${l.pending ? ` — وفيه أوردر مستني ${l.pending}` : ''}`);
  if (newlyLow.length > 5) shown.push(`+ ${newlyLow.length - 5} ألوان تانية — افتح المخزون`);
  return { title: `⚠️ ${newlyLow.length === 1 ? 'موديل قرب يخلص' : `${newlyLow.length} ألوان قربت تخلص`}`, body: shown.join('\n'), url: '/#ready-stock', tag: 'low-stock' };
}
