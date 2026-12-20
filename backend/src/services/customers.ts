// ============================================
// Customers (shops) built from the orders — nothing is typed in by hand.
//   • one customer per normalized phone number (Arabic/English digits, spaces, +20 all collapse)
//   • segments by days since the last order, VIP = top 10 by purchases
//   • «كلّم النهارده»: shops due for a re-order call
//   • «استلموا — خد رأيهم»: orders whose money just came in from the courier, waiting for feedback
// Follow-ups are rows in customer_contacts (kind = reorder | feedback); the latest row is the current state.
// Pure functions only: the route loads the rows, tests feed fixtures.
// ============================================

export const SEGMENT_ACTIVE_DAYS = 14;     // ordered within two weeks
export const SEGMENT_DORMANT_DAYS = 45;    // more than a month and a half
export const VIP_COUNT = 10;
export const RECONTACT_AFTER_DAYS = 60;    // a shop that was messaged doesn't come back for two months (owner's rule)
export const NOT_INTERESTED_PAUSE_DAYS = 60;
export const FEEDBACK_WINDOW_DAYS = 30;    // collected within the last month

export const REORDER_STATUSES = ['اتبعتله', 'رد', 'طلب', 'مش مهتم'] as const;
export const FEEDBACK_STATUSES = ['اتبعتله', 'رأيه كويس', 'عنده مشكلة', 'ما ردش'] as const;
export type ContactKind = 'reorder' | 'feedback';

const MODEL_NAMES: Record<string, string> = {
  '1001': 'هودي', '1002': 'راوند', '1003': 'جاكيت', '1004': 'ترنج', '1005': 'بنطلون',
  '1006': 'بربري', '1007': 'ريبرسنت', '1008': 'فيك فريندز', '1009': 'بنطلون لوكو', '6789': 'بوكسي فيت', defo1: 'قطاعي',
};
const SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export interface SaleLike {
  id: number;
  order_number: string;
  client: string;
  mobile?: string | null;
  invoice_value: number;
  order_status: string;
  delivery_method?: string | null;
  shipping_number?: string | null;
  shipping_collected_date?: string | null;
  created_at: Date | string;
  [key: string]: unknown;
}
export interface ReturnLike { order_number?: string | null; model_qty: number; }
export interface CollectionLike { sale_id: number; collected_date: string; amount: number; }
export interface ContactLike {
  id: number;
  phone: string;
  kind: string;
  sale_id: number | null;
  status: string;
  note: string;
  created_by: string;
  created_at: Date | string;
}

const DIGITS: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

/** Egyptian mobile → 01XXXXXXXXX, or '' when it isn't one. */
export function normalizePhone(raw: string | null | undefined): string {
  const digits = String(raw ?? '').replace(/[٠-٩۰-۹]/g, d => DIGITS[d]).replace(/\D/g, '');
  const last10 = digits.slice(-10);
  if (last10.length !== 10 || !last10.startsWith('1')) return '';
  return `0${last10}`;
}

/** wa.me link for an Egyptian mobile, with a prefilled message. */
export function whatsappLink(phone: string, text: string): string {
  const p = normalizePhone(phone);
  if (!p) return '';
  return `https://wa.me/2${p}?text=${encodeURIComponent(text)}`;
}

/** Walk-ins and the «حساب عميل» account are not shops to call. */
export function isCallableSale(s: SaleLike): boolean {
  if (s.order_status === 'تم الإلغاء') return false;
  if (!(Number(s.invoice_value) > 0)) return false;
  if (s.order_status === 'حساب عميل') return false;
  if ((s.delivery_method ?? '') === 'مصنع') return false;
  if (String(s.client ?? '').includes('مصنع')) return false;
  return true;
}

const cairoDate = (d: Date | string) => new Date(new Date(d).getTime() + 2 * 3600_000).toISOString().slice(0, 10);
const dayDiff = (fromYmd: string, toYmd: string) =>
  Math.round((Date.parse(`${toYmd}T00:00:00Z`) - Date.parse(`${fromYmd}T00:00:00Z`)) / 86400_000);
const cleanName = (client: string) => String(client ?? '').split(' - ')[0].replace(/^[\s,،]+|[\s,،]+$/g, '').trim();

export type Segment = 'active' | 'followup' | 'dormant';
export const segmentOf = (days: number): Segment =>
  days < SEGMENT_ACTIVE_DAYS ? 'active' : days <= SEGMENT_DORMANT_DAYS ? 'followup' : 'dormant';

export interface ContactState { status: string; note: string; at: string; by: string; }
export interface Customer {
  phone: string;
  name: string;
  orders: number;
  total: number;
  first_order: string;
  last_order: string;
  days_since: number;
  segment: Segment;
  vip: boolean;
  models: string;              // e.g. "هودي 24، جاكيت 16"
  returned_pieces: number;
  at_courier: number;          // money still at the courier for this shop
  last_order_number: string;
  reorder: ContactState | null;
  due_today: boolean;
}
export interface FeedbackItem {
  sale_id: number;
  order_number: string;
  phone: string;
  name: string;
  invoice_value: number;
  shipping_number: string;
  collected_date: string;
  models: string;
  feedback: ContactState | null;
}

function modelsOf(sales: SaleLike[]): string {
  const counts = new Map<string, number>();
  for (const s of sales) {
    for (const i of SLOTS) {
      const code = String(s[`model${i}_code`] ?? '').trim();
      const qty = Number(s[`model${i}_qty`] ?? 0);
      if (!code || !(qty > 0)) continue;
      const name = MODEL_NAMES[code.toLowerCase()] ?? MODEL_NAMES[code] ?? code;
      counts.set(name, (counts.get(name) ?? 0) + qty);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, q]) => `${n} ${q}`).join('، ');
}

function latestContacts(contacts: ContactLike[]) {
  const reorder = new Map<string, ContactLike>();
  const feedback = new Map<number, ContactLike>();
  const sorted = [...contacts].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime() || a.id - b.id);
  for (const c of sorted) {
    if (c.kind === 'reorder') reorder.set(normalizePhone(c.phone), c);
    else if (c.kind === 'feedback' && c.sale_id) feedback.set(c.sale_id, c);
  }
  return { reorder, feedback };
}
const stateOf = (c?: ContactLike): ContactState | null =>
  c ? { status: c.status, note: c.note, at: cairoDate(c.created_at), by: c.created_by } : null;

export function buildCustomers(input: {
  sales: SaleLike[];
  returns_: ReturnLike[];
  contacts: ContactLike[];
  today: string; // YYYY-MM-DD (Cairo)
}): Customer[] {
  const groups = new Map<string, SaleLike[]>();
  for (const s of input.sales) {
    if (!isCallableSale(s)) continue;
    const phone = normalizePhone(s.mobile);
    if (!phone) continue;
    const list = groups.get(phone) ?? [];
    list.push(s);
    groups.set(phone, list);
  }
  const returnedByOrder = new Map<string, number>();
  for (const r of input.returns_) {
    const key = String(r.order_number ?? '').trim();
    if (key) returnedByOrder.set(key, (returnedByOrder.get(key) ?? 0) + Number(r.model_qty || 0));
  }
  const { reorder } = latestContacts(input.contacts);

  const customers: Customer[] = [];
  for (const [phone, list] of groups) {
    list.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime() || a.id - b.id);
    const last = list[list.length - 1];
    const lastOrder = cairoDate(last.created_at);
    const days = Math.max(0, dayDiff(lastOrder, input.today));
    const contact = reorder.get(phone);
    customers.push({
      phone,
      name: cleanName(last.client) || cleanName(list[0].client),
      orders: list.length,
      total: list.reduce((n, s) => n + Number(s.invoice_value || 0), 0),
      first_order: cairoDate(list[0].created_at),
      last_order: lastOrder,
      days_since: days,
      segment: segmentOf(days),
      vip: false,
      models: modelsOf(list),
      returned_pieces: list.reduce((n, s) => n + (returnedByOrder.get(String(s.order_number).trim()) ?? 0), 0),
      at_courier: list.filter(s => s.order_status === 'لم يتم الصرف').length,
      last_order_number: last.order_number,
      reorder: stateOf(contact),
      due_today: false,
    });
  }
  customers.sort((a, b) => b.total - a.total);
  customers.slice(0, VIP_COUNT).forEach(c => { c.vip = true; });
  for (const c of customers) c.due_today = isDueToday(c, input.today);
  return customers;
}

/** A shop is due when it hasn't ordered in two weeks, has nothing at the courier, and wasn't contacted lately. */
export function isDueToday(c: Pick<Customer, 'segment' | 'at_courier' | 'reorder' | 'last_order'>, today: string): boolean {
  if (c.segment === 'active') return false;
  if (c.at_courier > 0) return false;
  const r = c.reorder;
  if (!r) return true;
  if (r.at < c.last_order) return true; // contacted before their latest order: a new cycle
  const since = dayDiff(r.at, today);
  if (r.status === 'مش مهتم') return since >= NOT_INTERESTED_PAUSE_DAYS;
  return since >= RECONTACT_AFTER_DAYS;
}

export function buildFeedback(input: {
  sales: SaleLike[];
  collections: CollectionLike[];
  contacts: ContactLike[];
  today: string;
}): FeedbackItem[] {
  const lastCollected = new Map<number, string>();
  for (const c of input.collections) {
    if (!(c.amount > 0) || !c.collected_date) continue;
    const prev = lastCollected.get(c.sale_id);
    if (!prev || c.collected_date > prev) lastCollected.set(c.sale_id, c.collected_date);
  }
  const { feedback } = latestContacts(input.contacts);
  const items: FeedbackItem[] = [];
  for (const s of input.sales) {
    if (!isCallableSale(s) || s.order_status !== 'تم الصرف') continue;
    if (!String(s.shipping_number ?? '').trim()) continue; // shipped orders only
    const phone = normalizePhone(s.mobile);
    if (!phone) continue;
    const date = [lastCollected.get(s.id), s.shipping_collected_date ?? undefined]
      .filter((d): d is string => !!d && /^\d{4}-\d{2}-\d{2}/.test(d))
      .map(d => d.slice(0, 10))
      .sort()
      .pop();
    if (!date) continue;
    const age = dayDiff(date, input.today);
    if (age < 0 || age > FEEDBACK_WINDOW_DAYS) continue;
    items.push({
      sale_id: s.id,
      order_number: s.order_number,
      phone,
      name: cleanName(s.client),
      invoice_value: Number(s.invoice_value || 0),
      shipping_number: String(s.shipping_number ?? ''),
      collected_date: date,
      models: modelsOf([s]),
      feedback: stateOf(feedback.get(s.id)),
    });
  }
  // waiting first, newest collection first
  return items.sort((a, b) => Number(!!a.feedback) - Number(!!b.feedback) || b.collected_date.localeCompare(a.collected_date));
}

export function validateContact(body: Record<string, unknown>): { ok: true; value: { phone: string; kind: ContactKind; sale_id: number | null; status: string; note: string } } | { ok: false; message: string } {
  const kind = body.kind === 'feedback' ? 'feedback' : body.kind === 'reorder' ? 'reorder' : null;
  if (!kind) return { ok: false, message: 'نوع المتابعة غير صحيح' };
  const phone = normalizePhone(String(body.phone ?? ''));
  if (!phone) return { ok: false, message: 'رقم التليفون غير صحيح' };
  const status = String(body.status ?? '').trim();
  const allowed: readonly string[] = kind === 'reorder' ? REORDER_STATUSES : FEEDBACK_STATUSES;
  if (!allowed.includes(status)) return { ok: false, message: 'الحالة غير صحيحة' };
  const note = String(body.note ?? '').trim().slice(0, 1000);
  let sale_id: number | null = null;
  if (kind === 'feedback') {
    sale_id = Number(body.sale_id);
    if (!Number.isInteger(sale_id) || sale_id <= 0) return { ok: false, message: 'رقم الأوردر مطلوب للرأي' };
  }
  return { ok: true, value: { phone, kind, sale_id, status, note } };
}
