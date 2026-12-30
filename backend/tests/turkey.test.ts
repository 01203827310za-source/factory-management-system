import { describe, it, expect } from 'vitest';
import { computeTurkeySummary } from '../src/services/turkey';

const e = (kind: string, qty = 0, amount = 0, weight_kg = 0, category = '') => ({ kind, qty, amount, weight_kg, category });

describe('computeTurkeySummary', () => {
  it('spreads all costs over the birds that survived', () => {
    const s = computeTurkeySummary([
      e('شراء', 100, 50000), e('مصروف', 0, 20000, 0, 'علف'), e('مصروف', 0, 2000, 0, 'علاج'),
      e('نافق', 4), e('بيع', 40, 60000, 400),
    ]);
    expect(s.bought).toBe(100); expect(s.dead).toBe(4); expect(s.sold).toBe(40); expect(s.alive).toBe(56);
    expect(s.total_cost).toBe(72000);
    expect(s.cost_per_survivor).toBe(750);          // 72000 / 96
    expect(s.cost_of_sold).toBe(30000);
    expect(s.profit_on_sold).toBe(30000);
    expect(s.remaining_cost).toBe(42000);
    expect(s.cash_profit).toBe(-12000);
    expect(s.breakeven_per_remaining).toBe(214.29); // 12000 / 56
    expect(s.avg_price_per_kg).toBe(150);
    expect(s.expenses_by_category).toEqual({ 'علف': 20000, 'علاج': 2000 });
    expect(s.mortality_pct).toBe(4);
  });
  it('is all zeros when empty', () => {
    const s = computeTurkeySummary([]);
    expect(s.alive).toBe(0); expect(s.cost_per_survivor).toBe(0); expect(s.breakeven_per_remaining).toBe(0);
  });
});
