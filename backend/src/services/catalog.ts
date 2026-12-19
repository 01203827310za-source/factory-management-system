import { colorKey } from './modelCosts';
// ============================================
// الكتالوج (pure; routes load rows).
//   • a design (T-101…) is printed on the plain stock pieces when ordered
//   • an order says which designs it is for in sales.designs ("T-104, T-107")
//   • the catalog shows: designs (best sellers first; a design nobody ordered in N days, and older than N days,
//     is hidden on its own — not deleted), the printable plain pieces with the colours in stock, and ready models
// ============================================

export interface CatalogSettings {
  whatsapp: string;                         // 01XXXXXXXXX
  prices: Record<string, number>;           // per piece, by model code
  printable: string[];                      // plain pieces a design is printed on
  ready: string[];                          // sold as they are (pre-printed / plain)
  plain: string[];                          // the «سادة» tab: plain pieces, colours from stock
  names: Record<string, string>;            // the name shops see for a piece (else its stock-card name)
  plain_prices: Record<string, number>;     // per piece; a plain piece with no price is not shown
  on_order: string[];                       // made to order: its design photos never show «خلص», whatever the stock
  hide_after_days: number;
}
export const DEFAULT_SETTINGS: CatalogSettings = {
  whatsapp: '01055521381',
  prices: { '1001': 490, '1002': 410, '1003': 520, '1006': 385, '1007': 385, '1008': 385, '1009': 370, '1004': 850 },
  printable: ['1001', '1002', '1003', '1004', '1006', '1007', '1008', '1009'],   // pieces a catalog photo can be: plain ones printed on order, and the ready Burberry
  ready: [],                                // no "ready to ship" section — the catalog is the photos only
  plain: ['1001', '1002', '1003', '1005', '1004'],
  names: { '1006': 'بربري تطريز', '1007': 'ريبرسنت', '1008': 'فيك فريندز', '1009': 'بنطلون locco تطريز' },
  plain_prices: { '1001': 385, '1002': 340, '1003': 450, '1005': 370, '1004': 750 },
  on_order: ['1004'],                       // tracksuits are cut when ordered
  hide_after_days: 14,
};
export function mergeSettings(raw: unknown): CatalogSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<CatalogSettings>;
  return {
    whatsapp: typeof r.whatsapp === 'string' ? r.whatsapp : DEFAULT_SETTINGS.whatsapp,
    prices: { ...DEFAULT_SETTINGS.prices, ...(r.prices ?? {}) },
    printable: DEFAULT_SETTINGS.printable,       // not editable from the page — set in code
    ready: Array.isArray(r.ready) ? r.ready.map(String) : DEFAULT_SETTINGS.ready,
    plain: DEFAULT_SETTINGS.plain,
    names: DEFAULT_SETTINGS.names,
    plain_prices: { ...DEFAULT_SETTINGS.plain_prices, ...(r.plain_prices ?? {}) },
    on_order: DEFAULT_SETTINGS.on_order,       // set in code
    hide_after_days: Number.isFinite(Number(r.hide_after_days)) && Number(r.hide_after_days) >= 3 ? Number(r.hide_after_days) : DEFAULT_SETTINGS.hide_after_days,
  };
}

const AR = '٠١٢٣٤٥٦٧٨٩';
const toLatin = (s: string) => s.replace(/[٠-٩]/g, d => String(AR.indexOf(d)));
/** "t104، T-107 , ت-٩٩" → ["T-104","T-107","T-99"] (unique, in order). */
export function parseDesignCodes(raw: string | null | undefined): string[] {
  const out: string[] = [];
  for (const m of toLatin(String(raw ?? '')).matchAll(/(?:^|[^a-z0-9])(?:t|ت)\s*-?\s*(\d{1,5})/gi)) {
    const code = `T-${Number(m[1])}`;
    if (!out.includes(code)) out.push(code);
  }
  return out;
}
export const nextDesignCode = (codes: string[]) => `T-${codes.filter(c => c.startsWith('T-')).reduce((n, c) => Math.max(n, Number(c.replace(/\D/g, '')) || 100), 100) + 1}`;
export const nextPlainCode = (codes: string[]) => `S-${codes.filter(c => c.startsWith('S-')).reduce((n, c) => Math.max(n, Number(c.replace(/\D/g, '')) || 0), 0) + 1}`;

type SaleRow = { designs?: string | null; order_status: string; created_at: Date | string };
const cairoYmd = (d: Date | string) => new Date(new Date(d).getTime() + 2 * 3600_000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000);

export interface DesignStat { orders_recent: number; orders_total: number; last_order: string | null; }
export function designStats(sales: SaleRow[], today: string, days: number): Map<string, DesignStat> {
  const out = new Map<string, DesignStat>();
  for (const s of sales) {
    if (s.order_status === 'تم الإلغاء') continue;
    const d = cairoYmd(s.created_at);
    for (const code of parseDesignCodes(s.designs)) {
      const st = out.get(code) ?? { orders_recent: 0, orders_total: 0, last_order: null };
      st.orders_total++;
      if (daysBetween(d, today) < days) st.orders_recent++;
      if (!st.last_order || d > st.last_order) st.last_order = d;
      out.set(code, st);
    }
  }
  return out;
}

export interface DesignRow { id: number; code: string; title: string; model_code: string; color?: string; active: boolean; created_at: Date | string; listed_at?: Date | string | null; grp?: string; price?: number | null; }
export interface DesignView extends DesignRow, DesignStat { age_days: number; shown: boolean; hidden_reason: '' | 'manual' | 'no_orders'; popular: boolean; }
export function designViews(designs: DesignRow[], stats: Map<string, DesignStat>, today: string, hideAfter: number): DesignView[] {
  const views = designs.map(d => {
    const st = stats.get(d.code) ?? { orders_recent: 0, orders_total: 0, last_order: null };
    const age = Math.max(0, daysBetween(cairoYmd(d.listed_at ?? d.created_at), today));   // counted from when it was last (re)listed
    const stale = age >= hideAfter && st.orders_recent === 0;
    const hidden_reason: DesignView['hidden_reason'] = !d.active ? 'manual' : stale ? 'no_orders' : '';
    return { ...d, ...st, age_days: age, shown: hidden_reason === '', hidden_reason, popular: false };
  });
  // the top three by recent orders get the 🔥
  [...views].filter(v => v.shown && v.orders_recent > 0).sort((a, b) => b.orders_recent - a.orders_recent).slice(0, 3).forEach(v => { v.popular = true; });
  return views.sort((a, b) => Number(b.shown) - Number(a.shown) || b.orders_recent - a.orders_recent || String(b.created_at).localeCompare(String(a.created_at)));
}

export interface StockColor { code: string; name: string; color: string; available: number; }
export interface CatalogColor { color: string; low: boolean; pieces?: number; image?: string; sold_out?: boolean; }
export interface CatalogModel { code: string; name: string; price: number; colors: CatalogColor[]; }
export function catalogModels(codes: string[], stock: StockColor[], prices: Record<string, number>, withSoldOut = false): CatalogModel[] {
  return codes.map(code => {
    const rows = stock.filter(s => s.code === code);
    const colors: CatalogColor[] = rows.filter(r => r.available > 0).sort((a, b) => b.available - a.available)
      // under a series: the shop can only take what is left (e.g. 2 pieces), so the count is shown and the order is for those
      .map(r => (r.available < 4 ? { color: r.color, low: true, pieces: r.available } : { color: r.color, low: false }));
    // the shop still sees a colour that ran out — marked «خلص» — instead of it vanishing
    if (withSoldOut) for (const r of rows) if (r.available <= 0 && !colors.some(c => c.color === r.color)) colors.push({ color: r.color, low: false, sold_out: true });
    return { code, name: rows[0]?.name ?? code, price: Number(prices[code]) || 0, colors };
  }).filter(m => m.price > 0 && m.colors.length > 0);
}

/** Stock as the design photos see it: a made-to-order piece always has its colours. */
export function designStock(stock: StockColor[], onOrder: string[]): StockColor[] {
  return stock.map(s => (onOrder.includes(s.code) ? { ...s, available: Math.max(s.available, 999) } : s));
}

/** A photo is sold in its own colour only: the colour as the stock spells it, while that piece has it; else null. */
export function designOffer(d: { model_code: string; color?: string }, models: CatalogModel[]): CatalogColor | null {
  const m = models.find(x => x.code === d.model_code);
  if (!m || !d.color) return null;
  return m.colors.find(c => colorKey(c.color) === colorKey(d.color!)) ?? null;
}

/** Photos whose stock state flipped: out → back in gets a fresh listed_at (so it isn't hidden for old no-orders days). */
export function stockFlips(designs: { id: number; model_code: string; color?: string; out_of_stock?: boolean }[], models: CatalogModel[]) {
  const out: { id: number; out_of_stock: boolean; relist: boolean }[] = [];
  for (const d of designs) {
    const isOut = !designOffer(d, models);
    if (isOut !== !!d.out_of_stock) out.push({ id: d.id, out_of_stock: isOut, relist: !isOut });
  }
  return out;
}

/** The newest photo of each plain piece/colour goes above that colour in the «السادة» tab. */
export function withPlainPhotos(models: CatalogModel[], photos: { code: string; model_code: string; color: string; created_at: Date | string }[], url: (code: string) => string): CatalogModel[] {
  const newest = [...photos].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return models.map(m => ({
    ...m,
    colors: m.colors.map(c => {
      const p = newest.find(x => x.model_code === m.code && colorKey(x.color) === colorKey(c.color));
      return p ? { ...c, image: url(p.code) } : c;
    }),
  }));
}
