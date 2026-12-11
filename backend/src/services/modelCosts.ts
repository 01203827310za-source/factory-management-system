// ============================================
// تكلفة الموديل + القماش للتشغيلة (pure; routes load the rows).
//   • kg per piece of a model, from its past cuts: Σ kg_consumed ÷ Σ pieces of the cuts whose cut number
//     produced that model (a cut that produced several models — e.g. trousers + trench — counts for each)
//   • fabric price: weighted average of the season's fabric purchases
//   • labour / printing: season spend in the expense ledger ÷ pieces produced — a rough suggestion only
//   • the cost the owner saved (model_costs) always wins over a suggestion
// ============================================

export interface CostParts {
  kg_per_piece: number;
  fabric_price_per_kg: number;
  labor: number;
  printing: number;
  accessories: number;
  other: number;
}
export interface ModelCostRow {
  code: string;
  name: string;
  saved: (CostParts & { note: string; updated_by: string; updated_at: string }) | null;
  suggested: CostParts & { kg_basis: { kg: number; pieces: number } };
  fabric_cost: number;          // kg × price of the parts in use (saved, else suggested)
  total: number;                // the full piece cost in use
  card_cost: number | null;     // cost_per_piece on the stock cards now (null when the cards disagree)
  card_costs: number[];
}

type CutRow = { cut_number: number; kg_consumed: number; total_pieces: number; color: string; material_type: string };
type ProdRow = { cut_number: number; model_code: string; qty_received: number };
type PurchaseRow = { quantity_kg: number; price_per_kg: number };
type ExpenseRow = { statement: string; amount_out: number };
type CardRow = { model_code: string; product_name: string; cost_per_piece: number };
type SavedRow = CostParts & { model_code: string; note: string; updated_by: string; updated_at: Date | string };

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
export const LABOR_WORDS = ['مصنعي', 'خياط', 'قص '];
export const PRINT_WORDS = ['طباع', 'تطريز'];

export function partsTotal(p: CostParts): number {
  return round(p.kg_per_piece * p.fabric_price_per_kg + p.labor + p.printing + p.accessories + p.other, 2);
}

/** kg of fabric per piece, per model code, from the cuts. */
export function kgPerPieceByModel(cuts: CutRow[], prods: ProdRow[]): Map<string, { kg: number; pieces: number; perPiece: number }> {
  const modelsOfCut = new Map<number, Set<string>>();
  for (const p of prods) {
    const set = modelsOfCut.get(p.cut_number) ?? new Set<string>();
    set.add(String(p.model_code).trim());
    modelsOfCut.set(p.cut_number, set);
  }
  const acc = new Map<string, { kg: number; pieces: number }>();
  for (const c of cuts) {
    const kg = Number(c.kg_consumed) || 0, pieces = Number(c.total_pieces) || 0;
    if (!(kg > 0) || !(pieces > 0)) continue;
    for (const code of modelsOfCut.get(c.cut_number) ?? []) {
      const a = acc.get(code) ?? { kg: 0, pieces: 0 };
      a.kg += kg; a.pieces += pieces;
      acc.set(code, a);
    }
  }
  const out = new Map<string, { kg: number; pieces: number; perPiece: number }>();
  for (const [code, a] of acc) out.set(code, { ...a, perPiece: round(a.kg / a.pieces, 3) });
  return out;
}

export function buildModelCosts(input: {
  cards: CardRow[];
  cuts: CutRow[];
  prods: ProdRow[];
  purchases: PurchaseRow[];
  expenses: ExpenseRow[];
  saved: SavedRow[];
}): ModelCostRow[] {
  const kg = kgPerPieceByModel(input.cuts, input.prods);
  const kgBought = input.purchases.reduce((n, p) => n + (Number(p.quantity_kg) || 0), 0);
  const fabricPrice = kgBought > 0
    ? round(input.purchases.reduce((n, p) => n + (Number(p.quantity_kg) || 0) * (Number(p.price_per_kg) || 0), 0) / kgBought, 2)
    : 0;
  const produced = input.prods.reduce((n, p) => n + (Number(p.qty_received) || 0), 0);
  const spend = (words: string[]) => input.expenses
    .filter(e => words.some(w => String(e.statement ?? '').includes(w)))
    .reduce((n, e) => n + (Number(e.amount_out) || 0), 0);
  void produced; void spend; // kept for a later per-piece suggestion

  const models = new Map<string, { name: string; costs: number[] }>();
  for (const c of input.cards) {
    const code = String(c.model_code).trim();
    if (!code) continue;
    const m = models.get(code) ?? { name: c.product_name || code, costs: [] };
    m.costs.push(Number(c.cost_per_piece) || 0);
    models.set(code, m);
  }
  const savedByCode = new Map(input.saved.map(s => [String(s.model_code).trim(), s]));

  // A model with no cuts of its own borrows from the base model it is made like (a printed round is a round);
  // a trench is a jacket + trousers, so it takes both.
  const byName = (word: string) => [...models.entries()].find(([c, m]) => m.name.includes(word) && kg.has(c))?.[0];
  const baseOf = (name: string): string[] => {
    if (name.includes('ترنج')) return [byName('جاكيت'), byName('بنطلون')].filter((c): c is string => !!c);
    for (const w of ['راوند', 'هودي', 'جاكيت', 'بنطلون']) if (name.includes(w)) { const c = byName(w); if (c) return [c]; }
    return [];
  };

  return [...models.entries()].map(([code, m]) => {
    const isSet = m.name.includes('ترنج');
    const base = isSet || !kg.has(code) ? baseOf(m.name) : [];
    const own = kg.get(code);
    const k = base.length
      ? { perPiece: round(base.reduce((n, c) => n + kg.get(c)!.perPiece, 0), 3), kg: base.reduce((n, c) => n + kg.get(c)!.kg, 0), pieces: kg.get(base[0])!.pieces }
      : own;
    const parts = isSet ? Math.max(1, base.length) : 1;
    const suggested = {
      kg_per_piece: k?.perPiece ?? 0,
      fabric_price_per_kg: fabricPrice,
      // Labour and printing are not suggested: the ledger doesn't hold them per piece (owner: a hoodie's
      // labour alone is 45, the ledger average gives 12). They stay 0 until the owner types them.
      labor: 0,
      printing: 0,
      accessories: 0,
      other: 0,
      kg_basis: { kg: round(k?.kg ?? 0, 1), pieces: k?.pieces ?? 0 },
    };
    const s = savedByCode.get(code);
    const saved = s ? {
      kg_per_piece: s.kg_per_piece, fabric_price_per_kg: s.fabric_price_per_kg, labor: s.labor, printing: s.printing,
      accessories: s.accessories, other: s.other, note: s.note, updated_by: s.updated_by,
      updated_at: new Date(s.updated_at).toISOString().slice(0, 10),
    } : null;
    const inUse: CostParts = saved ?? suggested;
    const distinct = [...new Set(m.costs)];
    return {
      code, name: m.name, saved, suggested,
      fabric_cost: round(inUse.kg_per_piece * inUse.fabric_price_per_kg, 2),
      total: partsTotal(inUse),
      card_cost: distinct.length === 1 ? distinct[0] : null,
      card_costs: distinct.sort((a, b) => a - b),
    };
  }).sort((a, b) => a.code.localeCompare(b.code));
}

export function validateCostParts(body: Record<string, unknown>): { ok: true; value: CostParts & { note: string } } | { ok: false; message: string } {
  const out: Record<string, number> = {};
  for (const f of ['kg_per_piece', 'fabric_price_per_kg', 'labor', 'printing', 'accessories', 'other'] as const) {
    const v = body[f] === '' || body[f] == null ? 0 : Number(body[f]);
    if (!Number.isFinite(v) || v < 0) return { ok: false, message: `قيمة غير صحيحة: ${f}` };
    out[f] = v;
  }
  if (out.kg_per_piece > 5) return { ok: false, message: 'كيلو القماش للقطعة كبير جدًا — اكتبه بالكيلو (مثلًا 0.7)' };
  return { ok: true, value: { ...(out as unknown as CostParts), note: String(body.note ?? '').slice(0, 300) } };
}

// ---------- fabric needed for the production plan ----------

/** One key per colour regardless of spelling: «بيرجاندى» = «بيرجاندي», «بنى» = «بني». */
export const colorKey = (c: string) => String(c ?? '')
  .replace(/[ىي]/g, 'ي').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/\s+/g, '').trim();

export interface FabricNeed { color: string; needed_kg: number; available_kg: number; short_kg: number; }

export function fabricNeeds(
  cuts: { code: string; color: string; pieces: number }[],
  kgPerPiece: (code: string) => number,
  fabricAvailable: { color: string; available: number }[],
): FabricNeed[] {
  const need = new Map<string, { color: string; kg: number }>();
  for (const c of cuts) {
    const per = kgPerPiece(c.code);
    if (!(c.pieces > 0) || !(per > 0)) continue;
    const k = colorKey(c.color);
    const n = need.get(k) ?? { color: c.color, kg: 0 };
    n.kg += c.pieces * per;
    need.set(k, n);
  }
  const have = new Map<string, number>();
  for (const f of fabricAvailable) have.set(colorKey(f.color), (have.get(colorKey(f.color)) ?? 0) + Math.max(0, Number(f.available) || 0));
  return [...need.entries()].map(([k, n]) => {
    const available = round(have.get(k) ?? 0, 1);
    const needed = round(n.kg, 1);
    return { color: n.color, needed_kg: needed, available_kg: available, short_kg: round(Math.max(0, needed - available), 1) };
  }).sort((a, b) => b.short_kg - a.short_kg || b.needed_kg - a.needed_kg);
}

// ---------- running costs per piece (rent, salaries, transport, ads…) ----------
// Not part of a model's cost (it would count those expenses twice); shown beside it so prices cover them.
// Rolling window: operating expenses of the last N days ÷ net pieces sold in the same days.
export const OVERHEAD_DAYS = 30;
const DIRECT_WORDS = ['قماش', 'مصنعي', 'طباع', 'تطريز', 'باترون', 'ديربي', 'سوست', 'خياط'];
const isDirect = (st: string) => DIRECT_WORDS.some(w => st.includes(w)) || /(^|\s)قص(\s|$)/.test(st);
const isRefund = (st: string) => st.includes('مرتجع');

export interface Overhead {
  days: number; from: string; to: string;
  expenses: number; pieces: number; per_piece: number | null;
  top: { statement: string; amount: number }[];
}

export function overheadPerPiece(input: {
  expenses: { date: string; operation_type: string; statement: string; amount_out: number }[];
  sales: { order_status: string; created_at: Date | string; [k: string]: unknown }[];
  returns_: { date: string; model_qty: number }[];
  today: string;
  days?: number;
  slotsOf: (s: Record<string, unknown>) => { qty: number }[];
}): Overhead {
  const days = input.days ?? OVERHEAD_DAYS;
  const from = new Date(Date.parse(`${input.today}T00:00:00Z`) - (days - 1) * 86400_000).toISOString().slice(0, 10);
  const inWin = (d: string) => d >= from && d <= input.today;
  const byStatement = new Map<string, number>();
  let expenses = 0;
  for (const e of input.expenses) {
    const st = String(e.statement ?? '').trim();
    if (e.operation_type !== 'مصروف تشغيل' || !(e.amount_out > 0) || !inWin(String(e.date).slice(0, 10))) continue;
    if (isDirect(st) || isRefund(st)) continue;
    expenses += e.amount_out;
    const key = st.split(/[-—:(]/)[0].trim() || st;
    byStatement.set(key, (byStatement.get(key) ?? 0) + e.amount_out);
  }
  const cairo = (d: Date | string) => new Date(new Date(d).getTime() + 2 * 3600_000).toISOString().slice(0, 10);
  let pieces = 0;
  for (const s of input.sales) {
    if (s.order_status === 'تم الإلغاء' || !inWin(cairo(s.created_at))) continue;
    pieces += input.slotsOf(s).reduce((n, x) => n + x.qty, 0);
  }
  for (const r of input.returns_) if (inWin(String(r.date).slice(0, 10))) pieces -= Number(r.model_qty) || 0;
  pieces = Math.max(0, pieces);
  return {
    days, from, to: input.today, expenses: Math.round(expenses), pieces,
    per_piece: pieces > 0 ? Math.round(expenses / pieces) : null,
    top: [...byStatement.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([statement, amount]) => ({ statement, amount: Math.round(amount) })),
  };
}
