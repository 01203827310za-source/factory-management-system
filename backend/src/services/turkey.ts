// Turkey flock math — one flock, kept apart from the factory's books.
export const TURKEY_KINDS = ['شراء', 'مصروف', 'نافق', 'بيع'] as const;
export type TurkeyKind = (typeof TURKEY_KINDS)[number];

export interface TurkeyEntryLike {
  kind: string; qty: number; weight_kg: number; amount: number; category: string;
}

export interface TurkeySummary {
  bought: number; dead: number; sold: number; alive: number;
  mortality_pct: number;
  purchase_cost: number; expenses: number; expenses_by_category: Record<string, number>;
  total_cost: number;
  cost_per_survivor: number;      // everything spent ÷ birds that didn't die
  revenue: number; sold_kg: number;
  avg_price_per_bird: number; avg_price_per_kg: number;
  cost_of_sold: number; profit_on_sold: number;   // profit on the birds already sold
  remaining_cost: number;          // cost still sitting in the live birds
  cash_profit: number;             // revenue − everything spent so far
  breakeven_per_remaining: number; // price per live bird to get all the money back
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function computeTurkeySummary(entries: TurkeyEntryLike[]): TurkeySummary {
  let bought = 0, dead = 0, sold = 0, purchase = 0, expenses = 0, revenue = 0, soldKg = 0;
  const byCat: Record<string, number> = {};
  for (const e of entries) {
    const q = Math.max(0, Math.round(Number(e.qty) || 0));
    const a = Math.max(0, Number(e.amount) || 0);
    switch (e.kind) {
      case 'شراء': bought += q; purchase += a; break;
      case 'مصروف': { expenses += a; const c = (e.category || 'أخرى').trim() || 'أخرى'; byCat[c] = (byCat[c] || 0) + a; break; }
      case 'نافق': dead += q; break;
      case 'بيع': sold += q; revenue += a; soldKg += Math.max(0, Number(e.weight_kg) || 0); break;
    }
  }
  const survivors = Math.max(0, bought - dead);
  const alive = Math.max(0, bought - dead - sold);
  const total = purchase + expenses;
  const perSurvivor = survivors > 0 ? total / survivors : 0;
  const costOfSold = perSurvivor * sold;
  return {
    bought, dead, sold, alive,
    mortality_pct: bought > 0 ? r2((dead / bought) * 100) : 0,
    purchase_cost: r2(purchase), expenses: r2(expenses),
    expenses_by_category: Object.fromEntries(Object.entries(byCat).map(([k, v]) => [k, r2(v)])),
    total_cost: r2(total),
    cost_per_survivor: r2(perSurvivor),
    revenue: r2(revenue), sold_kg: r2(soldKg),
    avg_price_per_bird: sold > 0 ? r2(revenue / sold) : 0,
    avg_price_per_kg: soldKg > 0 ? r2(revenue / soldKg) : 0,
    cost_of_sold: r2(costOfSold),
    profit_on_sold: r2(revenue - costOfSold),
    remaining_cost: r2(perSurvivor * alive),
    cash_profit: r2(revenue - total),
    breakeven_per_remaining: alive > 0 ? r2(Math.max(0, total - revenue) / alive) : 0,
  };
}
