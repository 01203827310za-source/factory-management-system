import { test, assert } from './harness';
import { stockLines, lowStock, bigStock, fastMovers, preparingOrders, preparingMessage, stockAdviceMessage, lowStockAlert } from '../src/services/stockAlerts';
import type { StockContext } from '../src/services/readyStockPositions';
import { permissionForRequest } from '../src/services/rbacService';

const pos = (key: string, code: string, color: string, available: number, cost = 250) => ({
  row: { model_code: code, product_name: code === '1001' ? 'هودي' : 'ترنج', color, cost_per_piece: cost } as never,
  key, primary: true, supply: 0, sold: 0, actual: available, reserved: 0, pending: 0, available,
});
const ctx = (positions: ReturnType<typeof pos>[], pending: [string, number][] = [], allocations: [number, number][] = []): StockContext => ({
  positions: positions as never,
  keyOf: (code, color) => `${code}|${color}`,
  reservedByKey: new Map(),
  pendingByKey: new Map(pending),
  allocations: new Map(allocations.map(([id, p]) => [id, { sale_id: id, slots: [], requested: 0, reserved: 0, pending: p }])),
});
const sale = (id: number, created: string, slots: [string, string, number][], status = 'لم يتم الصرف') => {
  const s: Record<string, unknown> = { id, order_number: String(id), client: `محل ${id} - القاهرة`, order_status: status, created_at: `${created}T10:00:00Z` };
  slots.forEach(([c, col, q], i) => { s[`model${i + 1}_code`] = c; s[`model${i + 1}_color`] = col; s[`model${i + 1}_qty`] = q; });
  return s as never;
};

test('alerts: low stock = selling items under two series, and anything an order waits for', () => {
  const c = ctx([pos('1001|اسود', '1001', 'اسود', 5), pos('1001|ابيض', '1001', 'ابيض', 3), pos('1004|اسود', '1004', 'اسود', 0)], [['1004|اسود', 4]]);
  const sales = [sale(1, '2026-12-05', [['1001', 'اسود', 4]])];
  const lines = stockLines(c, sales, '2026-12-11');
  const low = lowStock(lines).map(l => l.key);
  assert.deepEqual(low, ['1004|اسود', '1001|اسود']); // white sold nothing in a month → not an alert
});

test('alerts: big stock that barely moves is advice, fast movers need a run', () => {
  const c = ctx([pos('1001|اسود', '1001', 'اسود', 60), pos('1001|شانيه', '1001', 'شانيه', 10)]);
  const sales = [sale(1, '2026-12-05', [['1001', 'اسود', 4], ['1001', 'شانيه', 16]])];
  const lines = stockLines(c, sales, '2026-12-11');
  assert.deepEqual(bigStock(lines).map(l => l.key), ['1001|اسود']); // 60 at 4/2 weeks → 210 days
  assert.deepEqual(fastMovers(lines).map(l => l.key), ['1001|شانيه']); // 10 left at 16 in two weeks → about 9 days
});

test('alerts: preparing orders, ready or short, oldest first, and the messages', () => {
  const c = ctx([], [], [[2, 3]]);
  const sales = [sale(1, '2026-12-10', [['1001', 'اسود', 4]], 'تم الحجز'), sale(2, '2026-12-05', [['1004', 'اسود', 4]], 'تم الحجز'), sale(3, '2026-12-01', [['1001', 'اسود', 4]])];
  const orders = preparingOrders(c, sales, '2026-12-11');
  assert.deepEqual(orders.map(o => [o.sale_id, o.short, o.days_waiting]), [[2, 3, 6], [1, 0, 1]]);
  assert.equal(orders[0].client, 'محل 2');
  const m = preparingMessage(orders)!;
  assert.ok(m.title.includes('2 أوردر') && m.title.includes('1 جاهز'));
  assert.ok(m.body.includes('ناقص 3') && m.body.includes('✓ جاهز'));
  assert.equal(preparingMessage([]), null);
  assert.equal(lowStockAlert([]), null);
  assert.equal(stockAdviceMessage([]), null);
});

test('notifications: everyone who sees the dashboard can turn them on', () => {
  assert.equal(permissionForRequest('POST', '/notifications/subscribe'), 'dashboard.view');
  assert.equal(permissionForRequest('GET', '/notifications/preview'), 'dashboard.view');
});
