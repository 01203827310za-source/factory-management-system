// ============================================
// Customers (العملاء)
//   GET  /api/customers            shops built from every season's orders + «كلّم النهارده» + «استلموا — خد رأيهم»
//   POST /api/customers/contacts   record a follow-up (re-order call or feedback on a delivered order)
//
// Permissions (rbacService): reading = sales.view; recording a follow-up = sales.create.
// Nothing here edits an order or any money: a follow-up is a NEW row with the user who made it.
// ============================================

import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticate } from '../middleware/auth';
import { logAudit } from '../services/auditHelper';
import { cairoToday } from '../services/charity';
import { buildCustomers, buildFeedback, validateContact } from '../services/customers';

const router = Router();
router.use(authenticate);

router.get('/', async (_req: Request, res: Response) => {
  try {
    const [sales, returns_, collections, contacts] = await Promise.all([
      prisma.sale.findMany({ orderBy: { id: 'asc' } }),
      prisma.returnItem.findMany({ select: { order_number: true, model_qty: true } }),
      prisma.shippingCollection.findMany({ select: { sale_id: true, collected_date: true, amount: true } }),
      prisma.customerContact.findMany({ orderBy: { id: 'asc' } }),
    ]);
    const today = cairoToday();
    const customers = buildCustomers({ sales: sales as never, returns_, contacts, today });
    const feedback = buildFeedback({ sales: sales as never, collections, contacts, today });
    res.json({ today, customers, feedback });
  } catch (err) {
    console.error('customers list failed', err);
    res.status(500).json({ message: 'خطأ في تحميل العملاء' });
  }
});

router.get('/contacts/:phone', async (req: Request, res: Response) => {
  try {
    const rows = await prisma.customerContact.findMany({ where: { phone: String(req.params.phone) }, orderBy: { id: 'desc' }, take: 50 });
    res.json(rows);
  } catch {
    res.status(500).json({ message: 'خطأ في تحميل المتابعات' });
  }
});

router.post('/contacts', async (req: Request, res: Response) => {
  const v = validateContact(req.body ?? {});
  if (!v.ok) return res.status(400).json({ message: v.message });
  try {
    if (v.value.sale_id) {
      const sale = await prisma.sale.findUnique({ where: { id: v.value.sale_id }, select: { id: true } });
      if (!sale) return res.status(404).json({ message: 'الأوردر غير موجود' });
    }
    const row = await prisma.customerContact.create({ data: { ...v.value, created_by: req.user?.username ?? '' } });
    logAudit({ user: req.user, module: 'Customers', action: 'CREATE', record_id: row.id, after_data: row,
      description: `متابعة عميل ${row.phone}: ${row.status}` });
    res.status(201).json(row);
  } catch (err) {
    console.error('customer contact failed', err);
    res.status(500).json({ message: 'خطأ في حفظ المتابعة' });
  }
});

export default router;
