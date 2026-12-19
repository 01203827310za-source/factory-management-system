import { test, assert } from './harness';
import { parseDesignCodes, nextDesignCode, designStats, designViews, catalogModels, mergeSettings, designOffer, stockFlips, withPlainPhotos, nextPlainCode, designStock } from '../src/services/catalog';
import { permissionForRequest } from '../src/services/rbacService';

test('catalog: design codes from free text', () => {
  assert.deepEqual(parseDesignCodes('t104، T-107 , ت-٩٩ و T-104'), ['T-104', 'T-107', 'T-99']);
  assert.deepEqual(parseDesignCodes(''), []);
  assert.equal(nextDesignCode([]), 'T-101');
  assert.equal(nextDesignCode(['T-101', 'T-130', 'T-7']), 'T-131');
});

test('catalog: best sellers first, unordered old designs hide themselves, manual hide wins', () => {
  const sales = [
    { designs: 'T-101', order_status: 'تم الصرف', created_at: '2026-12-09T10:00:00Z' },
    { designs: 'T-101, T-102', order_status: 'لم يتم الصرف', created_at: '2026-12-10T10:00:00Z' },
    { designs: 'T-103', order_status: 'تم الإلغاء', created_at: '2026-12-10T10:00:00Z' },
    { designs: 'T-104', order_status: 'تم الصرف', created_at: '2026-11-01T10:00:00Z' },
  ];
  const st = designStats(sales, '2026-12-11', 14);
  assert.equal(st.get('T-101')!.orders_recent, 2); assert.equal(st.get('T-103'), undefined); assert.equal(st.get('T-104')!.orders_recent, 0);
  const d = (id: number, code: string, created: string, active = true) => ({ id, code, title: '', model_code: '1001', active, created_at: `${created}T10:00:00Z` });
  const v = designViews([d(1, 'T-101', '2026-11-01'), d(2, 'T-102', '2026-11-01'), d(3, 'T-103', '2026-12-10'), d(4, 'T-104', '2026-11-01'), d(5, 'T-105', '2026-12-01', false)], st, '2026-12-11', 14);
  assert.deepEqual(v.filter(x => x.shown).map(x => x.code), ['T-101', 'T-102', 'T-103']);
  assert.equal(v.find(x => x.code === 'T-104')!.hidden_reason, 'no_orders');
  assert.equal(v.find(x => x.code === 'T-105')!.hidden_reason, 'manual');
  assert.equal(v.find(x => x.code === 'T-101')!.popular, true);
  assert.equal(v.find(x => x.code === 'T-103')!.popular, false);
});

test('catalog: models show priced colours in stock, low under a series', () => {
  const m = catalogModels(['1001', '1004', '9999'],
    [{ code: '1001', name: 'هودي', color: 'اسود', available: 32 }, { code: '1001', name: 'هودي', color: 'لبني', available: 0 }, { code: '1001', name: 'هودي', color: 'بني', available: 1 }, { code: '1004', name: 'ترنج', color: 'اسود', available: 0 }],
    mergeSettings({}).prices);
  assert.deepEqual(m.map(x => [x.code, x.price, x.colors.map(c => `${c.color}${c.low ? '*' : ''}`)]), [['1001', 490, ['اسود', 'بني*']]]);
  assert.equal(mergeSettings({ prices: { '1001': 500 } }).prices['1002'], 410);
});

test('catalog: staff permissions; the public catalog is outside them', () => {
  assert.equal(permissionForRequest('GET', '/designs'), 'sales.view');
  assert.equal(permissionForRequest('POST', '/designs'), 'sales.create');
  assert.equal(permissionForRequest('PUT', '/designs/settings'), 'sales.edit');
});

test('catalog: a photo sells in its own colour only, while that colour is in stock', () => {
  const models = catalogModels(['1001'],
    [{ code: '1001', name: 'هودي', color: 'شانيه', available: 30 }, { code: '1001', name: 'هودي', color: 'لبني', available: 0 }, { code: '1001', name: 'هودي', color: 'بيرجاندي', available: 3 }],
    mergeSettings({}).prices);
  assert.deepEqual(designOffer({ model_code: '1001', color: 'شانية' }, models), { color: 'شانيه', low: false });
  assert.deepEqual(designOffer({ model_code: '1001', color: 'بيرجاندى' }, models), { color: 'بيرجاندي', low: true, pieces: 3 });
  assert.equal(designOffer({ model_code: '1001', color: 'لبني' }, models), null);
  assert.equal(designOffer({ model_code: '1001', color: '' }, models), null);
  assert.equal(designOffer({ model_code: '1002', color: 'شانيه' }, models), null);
  assert.equal(mergeSettings({}).whatsapp, '01055521381');
});

test('catalog: the ready Burberry is a catalog piece at 385; the piece list is fixed in code', () => {
  const s = mergeSettings({ printable: ['1001'] });
  assert.deepEqual(s.printable, ['1001', '1002', '1003', '1004', '1006', '1007', '1008', '1009']);
  assert.equal(s.prices['1006'], 385);
});

test('catalog: a photo whose colour comes back is relisted; plain prices per piece', () => {
  const models = catalogModels(['1001'], [{ code: '1001', name: 'هودي', color: 'اسود', available: 5 }, { code: '1001', name: 'هودي', color: 'لبني', available: 0 }], mergeSettings({}).prices);
  const flips = stockFlips([
    { id: 1, model_code: '1001', color: 'اسود', out_of_stock: true },   // back in stock → relist
    { id: 2, model_code: '1001', color: 'لبني', out_of_stock: false },  // ran out → mark out
    { id: 3, model_code: '1001', color: 'اسود', out_of_stock: false },  // unchanged
  ], models);
  assert.deepEqual(flips, [{ id: 1, out_of_stock: false, relist: true }, { id: 2, out_of_stock: true, relist: false }]);
  const v = designViews([{ id: 1, code: 'T-101', title: '', model_code: '1001', active: true, created_at: '2026-10-01T10:00:00Z', listed_at: '2026-12-10T10:00:00Z' }], new Map(), '2026-12-11', 14);
  assert.equal(v[0].shown, true);
  const s = mergeSettings({ plain_prices: { '1001': 400 } });
  assert.equal(s.plain_prices['1001'], 400); assert.equal(s.plain_prices['1005'], 370);
  assert.deepEqual(mergeSettings({}).plain_prices, { '1001': 385, '1002': 340, '1003': 450, '1005': 370, '1004': 750 });
});

test('catalog: plain colour photos (newest wins), S- codes apart from T- codes', () => {
  const models = catalogModels(['1001'], [{ code: '1001', name: 'هودي', color: 'شانيه', available: 30 }, { code: '1001', name: 'هودي', color: 'اسود', available: 2 }], { '1001': 385 });
  const m = withPlainPhotos(models, [
    { code: 'S-1', model_code: '1001', color: 'شانية', created_at: '2026-12-10T10:00:00Z' },
    { code: 'S-2', model_code: '1001', color: 'شانيه', created_at: '2026-12-11T10:00:00Z' },
    { code: 'S-3', model_code: '1002', color: 'اسود', created_at: '2026-12-11T10:00:00Z' },
  ], c => `/img/${c}`);
  assert.deepEqual(m[0].colors, [{ color: 'شانيه', low: false, image: '/img/S-2' }, { color: 'اسود', low: true, pieces: 2 }]);
  assert.equal(nextPlainCode(['T-101', 'S-4']), 'S-5');
  assert.equal(nextDesignCode(['T-102', 'S-9']), 'T-103');
});

test('catalog: a made-to-order piece (tracksuit) keeps its photos on sale with no stock', () => {
  const stock = [{ code: '1004', name: 'ترنج', color: 'اسود', available: 0 }, { code: '1001', name: 'هودي', color: 'اسود', available: 0 }];
  const models = catalogModels(['1001', '1004'], designStock(stock, mergeSettings({}).on_order), { '1001': 490, '1004': 850 }, true);
  assert.deepEqual(designOffer({ model_code: '1004', color: 'اسود' }, models), { color: 'اسود', low: false });
  assert.equal(designOffer({ model_code: '1001', color: 'اسود' }, models)?.sold_out, true);
});
