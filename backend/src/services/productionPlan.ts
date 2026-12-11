// ============================================
// خطة الإنتاج — what to cut next, per model and colour (pure; the route loads the rows).
//   net sold     = pieces ordered in the last `windowDays` − pieces returned in the same days
//   daily pace   = net sold ÷ windowDays
//   to cut       = pace × coverDays + pieces orders still wait for − available now,
//                  rounded UP to whole series (4 pieces), never below 0
//   idle         = pieces on the shelf that sold nothing in the window (don't cut — sell them)
// ============================================

import { saleSlots, type StockContext } from './readyStockPositions';

export const SERIES = 4;
export const DEFAULT_WINDOW_DAYS = 14;
export const DEFAULT_COVER_DAYS = 21;

export interface PlanLine {
  key: string;
  code: string;
  name: string;
  color: string;
  sold: number;        // ordered in the window
  returned: number;    // came back in the window
  net: number;         // sold − returned (not below 0)
  daily: number;       // net ÷ window, 1 decimal
  available: number;
  pending: number;     // orders waiting for pieces that don't exist
  cover_days: number | null; // available ÷ daily; null when nothing sells
  to_cut: number;      // whole series
  status: 'cut' | 'ok' | 'idle';
  unit_cost: number;
}
export interface PlanModel { code: string; name: string; to_cut: number; lines: PlanLine[]; }
export interface ProductionPlan {
  window_days: number;
  cover_days: number;
  from: string;
  to: string;
  models: PlanModel[];
  idle: PlanLine[];
  total_to_cut: number;
}

type SaleRow = { order_status: string; created_at: Date | string; [k: string]: unknown };
type ReturnRow = { date: string; model_code: string; model_color: string; model_qty: number };

const cairoYmd = (d: Date | string) => new Date(new Date(d).getTime() + 2 * 3600_000).toISOString().slice(0, 10);
const addDays = (ymd: string, n: number) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);
const clampInt = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= lo && n <= hi ? n : dflt;
};

export function buildProductionPlan(input: {
  ctx: StockContext;
  sales: SaleRow[];
  returns_: ReturnRow[];
  today: string;
  windowDays?: unknown;
  coverDays?: unknown;
}): ProductionPlan {
  const windowDays = clampInt(input.windowDays, 3, 90, DEFAULT_WINDOW_DAYS);
  const coverDays = clampInt(input.coverDays, 7, 90, DEFAULT_COVER_DAYS);
  const from = addDays(input.today, -(windowDays - 1));
  const inWindow = (ymd: string) => ymd >= from && ymd <= input.today;
  const { ctx } = input;

  const lines = new Map<string, PlanLine>();
  const lineFor = (key: string): PlanLine | undefined => lines.get(key);
  for (const p of ctx.positions) {
    const l = lines.get(p.key) ?? {
      key: p.key, code: p.row.model_code, name: p.row.product_name || p.row.model_code, color: p.row.color || '',
      sold: 0, returned: 0, net: 0, daily: 0, available: 0, pending: 0, cover_days: null, to_cut: 0,
      status: 'ok' as const, unit_cost: Number(p.row.cost_per_piece) || 0,
    };
    l.available += Math.max(0, p.available);
    lines.set(p.key, l);
  }
  for (const [key, pending] of ctx.pendingByKey) {
    const l = lineFor(key);
    if (l) l.pending = pending;
  }
  for (const s of input.sales) {
    if (s.order_status === 'تم الإلغاء' || !inWindow(cairoYmd(s.created_at))) continue;
    for (const slot of saleSlots(s)) {
      const l = lineFor(ctx.keyOf(slot.code, slot.color));
      if (l) l.sold += slot.qty;
    }
  }
  for (const r of input.returns_) {
    if (!inWindow(String(r.date ?? '').slice(0, 10))) continue;
    const l = lineFor(ctx.keyOf(r.model_code, r.model_color));
    if (l) l.returned += Number(r.model_qty) || 0;
  }

  for (const l of lines.values()) {
    l.net = Math.max(0, l.sold - l.returned);
    const pace = l.net / windowDays;
    l.daily = Math.round(pace * 10) / 10;
    l.cover_days = pace > 0 ? Math.floor(l.available / pace) : null;
    const need = pace * coverDays + l.pending - l.available;
    l.to_cut = need > 0 ? Math.ceil(need / SERIES) * SERIES : 0;
    l.status = l.to_cut > 0 ? 'cut' : l.net === 0 && l.available > 0 ? 'idle' : 'ok';
  }

  const byCode = new Map<string, PlanModel>();
  for (const l of lines.values()) {
    if (l.net === 0 && l.pending === 0) continue; // not selling: either idle (listed apart) or nothing at all
    const m = byCode.get(l.code) ?? { code: l.code, name: l.name, to_cut: 0, lines: [] };
    m.lines.push(l);
    m.to_cut += l.to_cut;
    byCode.set(l.code, m);
  }
  const models = [...byCode.values()]
    .map(m => ({ ...m, lines: m.lines.sort((a, b) => b.to_cut - a.to_cut || b.net - a.net) }))
    .sort((a, b) => b.to_cut - a.to_cut || a.code.localeCompare(b.code));
  const idle = [...lines.values()].filter(l => l.status === 'idle')
    .sort((a, b) => b.available * b.unit_cost - a.available * a.unit_cost);

  return {
    window_days: windowDays, cover_days: coverDays, from, to: input.today,
    models, idle, total_to_cut: models.reduce((n, m) => n + m.to_cut, 0),
  };
}

/** One line for the morning notification: the most urgent cuts. */
export function planSummary(plan: ProductionPlan, max = 4): string | null {
  const urgent = plan.models.flatMap(m => m.lines).filter(l => l.to_cut > 0)
    .sort((a, b) => (a.cover_days ?? 0) - (b.cover_days ?? 0) || b.to_cut - a.to_cut)
    .slice(0, max);
  if (!urgent.length) return null;
  return `✂️ محتاج تقص: ${urgent.map(l => `${l.name} ${l.color} ${l.to_cut}`.replace(/\s+/g, ' ')).join('، ')}`;
}
