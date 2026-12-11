import { test, assert } from './harness';
import { refundsPaid, returnValueByOrder, returnedPieces, orderKey } from '../src/services/salesReturns';
import { monthlySalesByModel } from '../src/services/monthlySales';

const sale = (order_number: string, invoice_value: number, lines: [string, number, string][], extra: Record<string, unknown> = {}) => {
  const s: Record<string, unknown> = { id: Math.floor(Math.random() * 1e9), order_number, invoice_value, order_status: 'تم الصرف', created_at: new Date('2026-12-01T10:00:00Z'), shipping_collected_date: '2026-12-07', ...extra };
  lines.forEach(([code, qty, color], i) => { s[`model${i + 1}_code`] = code; s[`model${i + 1}_qty`] = qty; s[`model${i + 1}_color`] = color; });
  return s as any;
};

test('net sales: refunds are the «مرتجع» expenses only', () => {
  assert.equal(refundsPaid([
    { statement: 'مرتجع فرح سامي - اوردر ١١٧', amount_out: 16940, date: '2026-12-11' },
    { statement: 'مرتجعات', amount_out: 500, date: '2026-11-19' },
    { statement: 'شحن', amount_out: 125, date: '2026-12-09' },
  ]), 17440);
  assert.equal(refundsPaid([{ statement: 'مرتجع', amount_out: 100, date: '2026-11-01' }], '2026-12-01'), 0);
  assert.equal(orderKey('١١٧ '), '117');
});

test('net sales: a returned order credits its value back at the average piece price, never above the invoice', () => {
  const sales = [sale('١١٧', 16940, [['1001', 28, 'اسود'], ['1001', 8, 'بيرجاندي'], ['1001', 4, 'ابيض'], ['1001', 4, 'شانيه']]), sale('١١٥', 14280, [['1006', 18, 'ابيض'], ['1006', 16, 'اسود']])];
  const v = returnValueByOrder(sales, [
    { order_number: '١١٧', model_code: '1001', model_color: 'اسود', model_qty: 27 },
    { order_number: '١١٧', model_code: '1001', model_color: 'بيرجاندي', model_qty: 8 },
    { order_number: '117', model_code: '1001', model_color: 'ابيض', model_qty: 4 },
    { order_number: '١١٥', model_code: '1006', model_color: 'ابيض', model_qty: 18 },
    { order_number: '١١٥', model_code: '1006', model_color: 'اسود', model_qty: 16 },
    { order_number: '', model_code: '1008', model_color: 'اسود', model_qty: 4 },        // no order: pieces only
    { order_number: '١١٥', model_code: '1006', model_color: 'اسود', model_qty: 5 },     // more than sold: capped
  ]);
  assert.deepEqual(v.get('117'), { qty: 39, value: 15015 });
  assert.deepEqual(v.get('115'), { qty: 39, value: 14280 });
  assert.equal(v.size, 2);
});

test('net sales: returned pieces come off the monthly pieces sold (by return date) and the all-time count', () => {
  const sales = [sale('١١٥', 14280, [['1006', 18, 'ابيض'], ['1006', 16, 'اسود']], { shipping_collected_date: '2026-11-30' })];
  const ret = [
    { order_number: '١١٥', model_code: '1006', model_color: 'ابيض', model_qty: 18, date: '2026-12-08' },
    { order_number: '١١٥', model_code: '1006', model_color: 'اسود', model_qty: 16, date: '2026-12-08' },
  ];
  const nov = monthlySalesByModel(sales, '2026-11', new Map(), ret);
  assert.equal(nov.rows[0].qty, 34); assert.equal(nov.rows[0].all_time_qty, 0); assert.equal(nov.total_returned, 0);
  const dec = monthlySalesByModel(sales, '2026-12', new Map(), ret);
  assert.equal(dec.rows[0].qty, -34); assert.equal(dec.rows[0].returned_qty, 34); assert.equal(dec.total_returned, 34);
  assert.equal(returnedPieces(ret, '2026-12-01', '2026-12-31').get('1006')!.qty, 34);
});
