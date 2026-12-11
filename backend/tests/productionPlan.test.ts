import { test, assert } from './harness';
import { buildProductionPlan, planSummary } from '../src/services/productionPlan';
import type { StockContext } from '../src/services/readyStockPositions';
import { permissionForRequest } from '../src/services/rbacService';
import { lowStockAlert } from '../src/services/stockAlerts';

const pos = (code: string, color: string, available: number) => ({
  row: { model_code: code, product_name: code === '1001' ? 'هودي' : 'جاكيت', color, cost_per_piece: 250 } as never,
  key: `${code}|${color}`, primary: true, supply: 0, sold: 0, actual: available, reserved: 0, pending: 0, available,
});
const ctx = (p: ReturnType<typeof pos>[], pending: [string, number][] = []): StockContext => ({
  positions: p as never, keyOf: (c, col) => `${c}|${col}`, reservedByKey: new Map(), pendingByKey: new Map(pending), allocations: new Map(),
});
const sale = (created: string, code: string, color: string, qty: number, status = 'تم الصرف') =>
  ({ order_status: status, created_at: `${created}T10:00:00Z`, model1_code: code, model1_color: color, model1_qty: qty }) as never;

test('plan: pace over the window, net of returns, rounded up to series', () => {
  const plan = buildProductionPlan({
    ctx: ctx([pos('1001', 'اسود', 10), pos('1003', 'ابيض', 54)]),
    sales: [sale('2026-12-01', '1001', 'اسود', 20), sale('2026-12-10', '1001', 'اسود', 12), sale('2026-11-20', '1001', 'اسود', 100), sale('2026-12-05', '1001', 'اسود', 8, 'تم الإلغاء')],
    returns_: [{ date: '2026-12-08', model_code: '1001', model_color: 'اسود', model_qty: 4 }],
    today: '2026-12-11',
  });
  assert.equal(plan.window_days, 14); assert.equal(plan.cover_days, 21); assert.equal(plan.from, '2026-11-28');
  const l = plan.models[0].lines[0];
  assert.equal(l.sold, 32); assert.equal(l.returned, 4); assert.equal(l.net, 28);
  assert.equal(l.daily, 2); assert.equal(l.cover_days, 5);
  assert.equal(l.to_cut, 32); // 2×21 − 10 = 32 → 8 series
  assert.equal(l.status, 'cut');
  assert.deepEqual(plan.idle.map(i => i.key), ['1003|ابيض']);
  assert.equal(plan.total_to_cut, 32);
});

test('plan: orders waiting for missing pieces are added; enough stock means nothing to cut', () => {
  const plan = buildProductionPlan({
    ctx: ctx([pos('1004', 'اسود', 0), pos('1001', 'شانيه', 100)], [['1004|اسود', 4]]),
    sales: [sale('2026-12-09', '1001', 'شانيه', 14)], returns_: [], today: '2026-12-11', windowDays: 7, coverDays: 14,
  });
  const trench = plan.models.find(m => m.code === '1004')!.lines[0];
  assert.equal(trench.to_cut, 4);
  const hoodie = plan.models.find(m => m.code === '1001')!.lines[0];
  assert.equal(hoodie.to_cut, 0); assert.equal(hoodie.status, 'ok');
  assert.ok(planSummary(plan)!.includes('1004') === false && planSummary(plan)!.includes('4'));
});

test('plan: bad window/cover fall back to defaults', () => {
  const plan = buildProductionPlan({ ctx: ctx([]), sales: [], returns_: [], today: '2026-12-11', windowDays: 'x', coverDays: 999 });
  assert.equal(plan.window_days, 14); assert.equal(plan.cover_days, 21);
  assert.equal(planSummary(plan), null);
});

test('plan: permission and the low-stock alert says how many more', () => {
  assert.equal(permissionForRequest('GET', '/production-plan'), 'model_prod.view');
  const many = Array.from({ length: 7 }, (_, i) => ({ key: String(i), code: '1001', name: 'هودي', color: String(i), available: 0, pending: 0, sold14: 1, sold30: 1, unit_cost: 250, cover_days: 0 }));
  const m = lowStockAlert(many)!;
  assert.ok(m.body.includes('+ 2 ألوان تانية')); assert.ok(m.title.includes('7'));
  assert.equal(m.url, '/#ready-stock');
});
