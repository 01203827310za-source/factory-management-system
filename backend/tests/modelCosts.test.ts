import { test, assert } from './harness';
import { buildModelCosts, kgPerPieceByModel, partsTotal, validateCostParts, fabricNeeds, colorKey } from '../src/services/modelCosts';
import { lateWaybills, lateWaybillsMessage } from '../src/services/lateWaybills';
import { permissionForRequest } from '../src/services/rbacService';

test('model cost: kg per piece from the cuts of the model, shared cuts count for each model', () => {
  const kg = kgPerPieceByModel(
    [{ cut_number: 1, kg_consumed: 70, total_pieces: 100, color: 'اسود', material_type: 'ملتون' },
     { cut_number: 2, kg_consumed: 30, total_pieces: 0, color: 'اسود', material_type: 'ملتون' },
     { cut_number: 3, kg_consumed: 13, total_pieces: 20, color: 'اسود', material_type: 'ملتون' }],
    [{ cut_number: 1, model_code: '1001', qty_received: 100 }, { cut_number: 3, model_code: '1004', qty_received: 10 }, { cut_number: 3, model_code: '1005', qty_received: 10 }],
  );
  assert.equal(kg.get('1001')!.perPiece, 0.7);
  assert.equal(kg.get('1004')!.perPiece, 0.65);
  assert.equal(kg.get('1005')!.perPiece, 0.65);
});

test('model cost: suggestions, saved parts win, total and cards that disagree', () => {
  const rows = buildModelCosts({
    cards: [{ model_code: '1001', product_name: 'هودي', cost_per_piece: 250 }, { model_code: '1001', product_name: 'هودي', cost_per_piece: 250 },
            { model_code: '1003', product_name: 'جاكيت', cost_per_piece: 300 }, { model_code: '1003', product_name: 'جاكيت', cost_per_piece: 280 }],
    cuts: [{ cut_number: 1, kg_consumed: 70, total_pieces: 100, color: 'اسود', material_type: 'ملتون' }],
    prods: [{ cut_number: 1, model_code: '1001', qty_received: 100 }],
    purchases: [{ quantity_kg: 10, price_per_kg: 300 }, { quantity_kg: 30, price_per_kg: 320 }],
    expenses: [{ statement: 'مصنعيه', amount_out: 3000 }, { statement: 'طباعه', amount_out: 2000 }, { statement: 'ايجار', amount_out: 9000 }],
    saved: [{ model_code: '1003', kg_per_piece: 0.8, fabric_price_per_kg: 300, labor: 40, printing: 30, accessories: 15, other: 0, note: '', updated_by: 'a', updated_at: '2026-12-11' }],
  });
  const h = rows.find(r => r.code === '1001')!;
  assert.equal(h.suggested.kg_per_piece, 0.7);
  assert.equal(h.suggested.fabric_price_per_kg, 315);
  assert.equal(h.suggested.labor, 0); assert.equal(h.suggested.printing, 0);
  assert.equal(h.total, 0.7 * 315);
  assert.equal(h.card_cost, 250);
  const j = rows.find(r => r.code === '1003')!;
  assert.equal(j.total, 0.8 * 300 + 40 + 30 + 15);
  assert.equal(j.card_cost, null); assert.deepEqual(j.card_costs, [280, 300]);
  assert.equal(partsTotal({ kg_per_piece: 0, fabric_price_per_kg: 0, labor: 1, printing: 2, accessories: 3, other: 4 }), 10);
  assert.equal(validateCostParts({ kg_per_piece: 700 }).ok, false);
  assert.equal(validateCostParts({ labor: -1 }).ok, false);
  assert.equal(validateCostParts({ kg_per_piece: '0.7', labor: '' }).ok, true);
});

test('fabric needs: by colour whatever the spelling, short = needed − in the warehouse', () => {
  const n = fabricNeeds(
    [{ code: '1001', color: 'بيرجاندي', pieces: 40 }, { code: '1003', color: 'بيرجاندي', pieces: 0 }, { code: '1001', color: 'اسود', pieces: 20 }, { code: '9999', color: 'اسود', pieces: 8 }],
    code => (code === '1001' ? 0.7 : 0),
    [{ color: 'بيرجاندى', available: 10 }, { color: 'اسود', available: 50 }, { color: 'اسود', available: -3 }],
  );
  assert.deepEqual(n.map(x => [colorKey(x.color), x.needed_kg, x.available_kg, x.short_kg]), [[colorKey('بيرجاندي'), 28, 10, 18], ['اسود', 14, 50, 0]]);
});

test('late waybills: shipped with money due, N days since the first SHIP movement', () => {
  const sale = (id: number, over: Record<string, unknown> = {}) => ({ id, order_number: String(id), client: `محل ${id} - طنطا`, mobile: '0100', order_status: 'لم يتم الصرف', shipping_number: `w${id}`, invoice_value: 2000, deposit_paid: 500, shipping_collected: 0, created_at: '2026-11-20T10:00:00Z', ...over });
  const list = lateWaybills(
    [sale(1), sale(2), sale(3, { invoice_value: 500 }), sale(4, { awaiting_stock: true }), sale(5, { order_status: 'تم الصرف' }), sale(6, { created_at: '2026-11-25T10:00:00Z' })],
    [{ sale_id: 1, movement_type: 'SHIP', created_at: '2026-11-28T10:00:00Z' }, { sale_id: 2, movement_type: 'SHIP', created_at: '2026-12-05T10:00:00Z' }],
    '2026-12-11', 10,
  );
  assert.deepEqual(list.map(l => [l.sale_id, l.days, l.due]), [[6, 16, 1500], [1, 13, 1500]]);
  assert.equal(list[0].client, 'محل 6');
  const m = lateWaybillsMessage(list)!;
  assert.ok(m.title.includes('2 بوليصة') && m.title.includes('3,000'));
  assert.equal(lateWaybillsMessage([]), null);
});

test('model costs and late waybills permissions', () => {
  assert.equal(permissionForRequest('GET', '/model-costs'), 'model_prod.view');
  assert.equal(permissionForRequest('PUT', '/model-costs/1001'), 'model_prod.edit');
  assert.equal(permissionForRequest('GET', '/late-waybills'), 'sales.view');
});

import { overheadPerPiece } from '../src/services/modelCosts';
test('overhead: running expenses of the last 30 days ÷ net pieces sold, direct costs and refunds left out', () => {
  const o = overheadPerPiece({
    expenses: [
      { date: '2026-12-02', operation_type: 'مصروف تشغيل', statement: 'ايجار', amount_out: 2500 },
      { date: '2026-12-01', operation_type: 'مصروف تشغيل', statement: 'بنزين', amount_out: 500 },
      { date: '2026-12-01', operation_type: 'مصروف تشغيل', statement: 'قماش', amount_out: 40000 },
      { date: '2026-12-01', operation_type: 'مصروف تشغيل', statement: 'مصنعيه', amount_out: 3000 },
      { date: '2026-12-01', operation_type: 'مصروف تشغيل', statement: 'قص', amount_out: 450 },
      { date: '2026-12-01', operation_type: 'مصروف تشغيل', statement: 'مرتجع', amount_out: 9000 },
      { date: '2026-12-01', operation_type: 'صدقة', statement: 'صدقة', amount_out: 1000 },
      { date: '2026-10-01', operation_type: 'مصروف تشغيل', statement: 'ايجار', amount_out: 2500 },
    ],
    sales: [{ order_status: 'تم الصرف', created_at: '2026-12-05T10:00:00Z', q: 120 }, { order_status: 'تم الإلغاء', created_at: '2026-12-05T10:00:00Z', q: 50 }],
    returns_: [{ date: '2026-12-06', model_qty: 20 }],
    today: '2026-12-11',
    slotsOf: s => [{ qty: Number(s.q) }],
  });
  assert.equal(o.expenses, 3000); assert.equal(o.pieces, 100); assert.equal(o.per_piece, 30);
  assert.deepEqual(o.top.map(t => t.statement), ['ايجار', 'بنزين']);
  assert.equal(o.from, '2026-11-12');
});
