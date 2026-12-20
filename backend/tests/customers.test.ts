import { test, assert } from './harness';
import {
  normalizePhone, whatsappLink, buildCustomers, buildFeedback, isDueToday, segmentOf, validateContact,
  type SaleLike, type ContactLike,
} from '../src/services/customers';

const sale = (over: Partial<SaleLike> & { id: number }): SaleLike => ({
  order_number: String(over.id), client: 'محل', mobile: '01012345678', invoice_value: 1540,
  order_status: 'تم الصرف', delivery_method: 'ايرجنت', shipping_number: '', shipping_collected_date: null,
  created_at: '2026-11-01T10:00:00Z', model1_code: '1001', model1_qty: 4, model1_color: 'اسود', ...over,
});
const contact = (over: Partial<ContactLike> & { id: number }): ContactLike => ({
  phone: '01012345678', kind: 'reorder', sale_id: null, status: 'اتبعتله', note: '', created_by: 'a',
  created_at: '2026-12-01T10:00:00Z', ...over,
});

test('customers: phone normalization collapses Arabic digits, spaces and +20', () => {
  assert.equal(normalizePhone('٠١٠٣٤٦٥٤٣٧٢'), '01034654372');
  assert.equal(normalizePhone('+20 103 465 4372'), '01034654372');
  assert.equal(normalizePhone('01034654372'), '01034654372');
  assert.equal(normalizePhone('12345'), '');
  assert.equal(normalizePhone(''), '');
  assert.ok(whatsappLink('01034654372', 'اهلا').startsWith('https://wa.me/201034654372?text='));
});

test('customers: one customer per phone across spellings, walk-ins and account orders excluded', () => {
  const sales = [
    sale({ id: 1, mobile: '01034654372', client: 'مهند الشهاوى', invoice_value: 1000, created_at: '2026-10-01T10:00:00Z' }),
    sale({ id: 2, mobile: '٠١٠٣٤٦٥٤٣٧٢', client: 'مهند الشهاوي - دمياط', invoice_value: 2000, created_at: '2026-11-20T10:00:00Z' }),
    sale({ id: 3, mobile: '', client: 'عميل مصنع', delivery_method: 'مصنع' }),
    sale({ id: 4, mobile: '01111111111', client: 'حساب عميل عبده', order_status: 'حساب عميل' }),
    sale({ id: 5, mobile: '01222222222', order_status: 'تم الإلغاء' }),
  ];
  const cs = buildCustomers({ sales, returns_: [{ order_number: '2', model_qty: 3 }], contacts: [], today: '2026-12-11' });
  assert.equal(cs.length, 1);
  assert.equal(cs[0].name, 'مهند الشهاوي');
  assert.equal(cs[0].orders, 2);
  assert.equal(cs[0].total, 3000);
  assert.equal(cs[0].returned_pieces, 3);
  assert.equal(cs[0].days_since, 21);
  assert.equal(cs[0].segment, 'followup');
  assert.equal(cs[0].vip, true);
});

test('customers: segments by days since last order', () => {
  assert.equal(segmentOf(0), 'active');
  assert.equal(segmentOf(13), 'active');
  assert.equal(segmentOf(14), 'followup');
  assert.equal(segmentOf(45), 'followup');
  assert.equal(segmentOf(46), 'dormant');
});

test('customers: due today skips active, shops with money at the courier, and recent contacts', () => {
  const base = { segment: 'followup' as const, at_courier: 0, reorder: null, last_order: '2026-11-01' };
  assert.equal(isDueToday(base, '2026-12-11'), true);
  assert.equal(isDueToday({ ...base, segment: 'active' }, '2026-12-11'), false);
  assert.equal(isDueToday({ ...base, at_courier: 1 }, '2026-12-11'), false);
  assert.equal(isDueToday({ ...base, reorder: { status: 'اتبعتله', note: '', at: '2026-12-08', by: '' } }, '2026-12-11'), false);
  assert.equal(isDueToday({ ...base, reorder: { status: 'اتبعتله', note: '', at: '2026-12-01', by: '' } }, '2026-12-11'), false);   // messaged 10 days ago: not again for two months
  assert.equal(isDueToday({ ...base, last_order: '2026-09-01', reorder: { status: 'اتبعتله', note: '', at: '2026-10-01', by: '' } }, '2026-12-11'), true);   // 71 days on: due again
  assert.equal(isDueToday({ ...base, reorder: { status: 'مش مهتم', note: '', at: '2026-11-20', by: '' } }, '2026-12-11'), false);
  // contacted before their latest order → a new cycle
  assert.equal(isDueToday({ ...base, last_order: '2026-11-25', reorder: { status: 'طلب', note: '', at: '2026-11-24', by: '' } }, '2026-12-11'), true);
});

test('customers: latest reorder contact is the state', () => {
  const cs = buildCustomers({
    sales: [sale({ id: 1 })], returns_: [], today: '2026-12-11',
    contacts: [contact({ id: 1, status: 'اتبعتله', created_at: '2026-12-01T10:00:00Z' }), contact({ id: 2, phone: '٠١٠١٢٣٤٥٦٧٨', status: 'رد', note: 'عايز بوكسي', created_at: '2026-12-02T10:00:00Z' })],
  });
  assert.equal(cs[0].reorder?.status, 'رد');
  assert.equal(cs[0].reorder?.note, 'عايز بوكسي');
});

test('feedback: shipped orders collected in the last 30 days, waiting ones first', () => {
  const sales = [
    sale({ id: 10, shipping_number: '3719107', shipping_collected_date: '2026-12-07' }),
    sale({ id: 11, shipping_number: '3719114', shipping_collected_date: '2026-12-08', mobile: '01099999999' }),
    sale({ id: 12, shipping_number: '', shipping_collected_date: '2026-12-08' }),                 // not shipped (walk-in style)
    sale({ id: 13, shipping_number: '1', shipping_collected_date: '2026-10-01' }),                 // too old
    sale({ id: 14, shipping_number: '2', order_status: 'لم يتم الصرف' }),                          // not collected
    sale({ id: 15, shipping_number: '3', shipping_collected_date: null }),                         // date only in collections
  ];
  const items = buildFeedback({
    sales, today: '2026-12-11',
    collections: [{ sale_id: 15, collected_date: '2026-12-09', amount: 500 }],
    contacts: [contact({ id: 1, kind: 'feedback', sale_id: 11, status: 'رأيه كويس' })],
  });
  assert.deepEqual(items.map(i => i.sale_id), [15, 10, 11]);
  assert.equal(items[2].feedback?.status, 'رأيه كويس');
});

test('customers: contact validation', () => {
  assert.equal(validateContact({ kind: 'reorder', phone: '٠١٠١٢٣٤٥٦٧٨', status: 'طلب' }).ok, true);
  assert.equal(validateContact({ kind: 'reorder', phone: '010', status: 'طلب' }).ok, false);
  assert.equal(validateContact({ kind: 'reorder', phone: '01012345678', status: 'رأيه كويس' }).ok, false);
  assert.equal(validateContact({ kind: 'feedback', phone: '01012345678', status: 'رأيه كويس' }).ok, false); // needs sale_id
  assert.equal(validateContact({ kind: 'feedback', phone: '01012345678', status: 'عنده مشكلة', sale_id: 5, note: 'المقاس صغير' }).ok, true);
});

import { permissionForRequest } from '../src/services/rbacService';
test('customers: permissions follow the orders (view to read, create to record a follow-up)', () => {
  assert.equal(permissionForRequest('GET', '/customers'), 'sales.view');
  assert.equal(permissionForRequest('GET', '/customers/contacts/01012345678'), 'sales.view');
  assert.equal(permissionForRequest('POST', '/customers/contacts'), 'sales.create');
});
