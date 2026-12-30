import { Router } from 'express';
import prisma from '../lib/prisma';
import { authenticate, requireManager } from '../middleware/auth';
import { logAudit } from '../services/auditHelper';
import { computeTurkeySummary, TURKEY_KINDS } from '../services/turkey';
import { getSeasonId } from '../services/seasonContext';

export const turkeyRouter = Router();

// The money is the factory's: شراء / مصروف take cash out, بيع brings it back, as a row in المصروفات والإيرادات
// (operation «ديوك رومي»). نافق moves no money. The row is created, changed and removed with its entry.
const OP = 'ديوك رومي';
type Clean = { date: string; kind: string; qty: number; amount: number; weight_kg: number; category: string; note: string };
function cashRow(d: Clean) {
  if (d.kind === 'نافق' || d.amount <= 0) return null;
  const parts = [OP, d.kind, d.category, d.kind !== 'مصروف' && d.qty ? `${d.qty} ديك` : '', d.note].filter(Boolean);
  return { date: d.date, operation_type: OP, statement: parts.join(' - '),
    amount_in: d.kind === 'بيع' ? d.amount : 0, amount_out: d.kind === 'بيع' ? 0 : d.amount };
}
async function syncCash(tx: any, expenseId: number | null, d: Clean | null, seasonId: number): Promise<number | null> {
  const row = d ? cashRow(d) : null;
  if (expenseId && row) { await tx.expenseRevenue.update({ where: { id: expenseId }, data: row }); return expenseId; }
  if (expenseId && !row) { await tx.expenseRevenue.delete({ where: { id: expenseId } }).catch(() => null); return null; }
  if (!expenseId && row) return (await tx.expenseRevenue.create({ data: { ...row, season_id: seasonId } })).id;
  return null;
}
turkeyRouter.use(authenticate);

function clean(body: any) {
  const kind = String(body?.kind ?? '').trim();
  if (!(TURKEY_KINDS as readonly string[]).includes(kind)) return { error: 'النوع لازم يكون شراء أو مصروف أو نافق أو بيع' };
  const date = String(body?.date ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: 'التاريخ مش مظبوط' };
  const qty = Math.round(Number(body?.qty) || 0);
  const amount = Number(body?.amount) || 0;
  const weight_kg = Number(body?.weight_kg) || 0;
  if (qty < 0 || amount < 0 || weight_kg < 0) return { error: 'الأرقام لازم تكون موجبة' };
  if ((kind === 'شراء' || kind === 'نافق' || kind === 'بيع') && qty <= 0) return { error: 'اكتب العدد' };
  if ((kind === 'مصروف' || kind === 'بيع') && amount <= 0) return { error: 'اكتب المبلغ' };
  return { data: { date, kind, qty, amount, weight_kg, category: String(body?.category ?? '').trim(), note: String(body?.note ?? '').trim() } };
}

turkeyRouter.get('/', async (_req, res) => {
  try {
    const entries = await prisma.turkeyEntry.findMany({ orderBy: [{ date: 'asc' }, { id: 'asc' }] });
    return res.json({ entries, summary: computeTurkeySummary(entries) });
  } catch { return res.status(500).json({ message: 'خطأ في جلب البيانات' }); }
});

turkeyRouter.post('/', requireManager, async (req, res) => {
  const c = clean(req.body);
  if (c.error) return res.status(400).json({ message: c.error });
  try {
    const seasonId = await getSeasonId(req);
    const rec = await prisma.$transaction(async tx => {
      const expense_id = await syncCash(tx, null, c.data!, seasonId);
      return tx.turkeyEntry.create({ data: { ...c.data!, expense_id } });
    });
    logAudit({ user: req.user, module: 'Turkey', action: 'CREATE', record_id: rec.id, after_data: rec, description: `ديوك رومي: ${rec.kind}` });
    return res.status(201).json(rec);
  } catch { return res.status(500).json({ message: 'خطأ في الإضافة' }); }
});

turkeyRouter.put('/:id', requireManager, async (req, res) => {
  const id = parseInt(req.params.id as string);
  const c = clean(req.body);
  if (c.error) return res.status(400).json({ message: c.error });
  try {
    const before = await prisma.turkeyEntry.findUnique({ where: { id } });
    if (!before) return res.status(404).json({ message: 'مش موجود' });
    const seasonId = await getSeasonId(req);
    const rec = await prisma.$transaction(async tx => {
      const expense_id = await syncCash(tx, before.expense_id, c.data!, seasonId);
      return tx.turkeyEntry.update({ where: { id }, data: { ...c.data!, expense_id } });
    });
    logAudit({ user: req.user, module: 'Turkey', action: 'UPDATE', record_id: id, before_data: before, after_data: rec, description: `تعديل ديوك رومي: ${rec.kind}` });
    return res.json(rec);
  } catch { return res.status(500).json({ message: 'خطأ في التحديث' }); }
});

turkeyRouter.delete('/:id', requireManager, async (req, res) => {
  const id = parseInt(req.params.id as string);
  try {
    const before = await prisma.turkeyEntry.findUnique({ where: { id } });
    if (!before) return res.status(404).json({ message: 'مش موجود' });
    await prisma.$transaction(async tx => {
      await syncCash(tx, before.expense_id, null, 0);
      await tx.turkeyEntry.delete({ where: { id } });
    });
    logAudit({ user: req.user, module: 'Turkey', action: 'DELETE', record_id: id, before_data: before, description: `حذف ديوك رومي: ${before?.kind}` });
    return res.json({ message: 'تم الحذف' });
  } catch { return res.status(500).json({ message: 'خطأ في الحذف' }); }
});
